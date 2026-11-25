"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ApiError, json, minor, money, today } from "./api";
import { Brand } from "./auth";
import { ActionForm } from "./common";
import type { Household, Transaction } from "./types";

type Command = { operation_id: string; entity_id: string; entity_type: "transaction"; action: "create"; base_version: null; payload: Record<string, unknown> };
type Vault = { family: string; user: string; checkedAt: number; entries: Transaction[]; queue: Command[]; cursor: string };
type Cipher = { salt: Uint8Array<ArrayBuffer>; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
type Result = { operation_id: string; status: string; error?: {message?: string} };
const VALID_MS = 86_400_000;

async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("OptiBudVault", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("encrypted");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function read(): Promise<Cipher | undefined> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("encrypted").objectStore("encrypted").get("current");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

async function write(value?: Cipher) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("encrypted", "readwrite");
      const store = tx.objectStore("encrypted");
      if (value) store.put(value, "current");
      else store.delete("current");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}

async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  const source = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, source,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function save(vault: Vault, key: CryptoKey, salt: Uint8Array<ArrayBuffer>) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(vault)));
  await write({ iv, data, salt });
}

async function snapshot(family: string, user: string, previous: Command[] = []): Promise<Vault> {
  const base = "/households/" + family + "/sync/snapshots";
  const created = await api<{snapshot_id: string; server_time: string}>(base, json("POST", {}));
  const entries: Transaction[] = [];
  let offset: number | null = 0;
  let cursor = "";
  while (offset !== null) {
    const chunk: {items: Transaction[]; next_offset: number | null; cursor: string} = await api(base + "/" + created.snapshot_id + "?offset=" + offset);
    entries.push(...chunk.items);
    offset = chunk.next_offset;
    cursor = chunk.cursor;
  }
  return { family, user, checkedAt: new Date(created.server_time).getTime(), entries, queue: previous, cursor };
}

async function localShell() {
  await navigator.serviceWorker.register("/offline-worker.js");
  const worker = (await navigator.serviceWorker.ready).active;
  const assets = performance.getEntriesByType("resource").map(entry => new URL(entry.name)).filter(url => url.origin === location.origin).map(url => url.pathname);
  if (worker) {
    await new Promise<void>((resolve, reject) => {
      const channel = new MessageChannel();
      const timeout = setTimeout(() => { channel.port1.close(); reject(new Error("Не удалось подготовить офлайн-страницу.")); }, 15000);
      channel.port1.onmessage = event => {
        clearTimeout(timeout);
        channel.port1.close();
        if (event.data) resolve();
        else reject(new Error("Не удалось сохранить ресурсы для работы без сети."));
      };
      worker.postMessage({ type: "cache-shell", assets: [...new Set(assets)] }, [channel.port2]);
    });
  }
}

export function OfflineVault() {
  const [vault, setVault] = useState<Vault>();
  const [key, setKey] = useState<CryptoKey>();
  const [salt, setSalt] = useState<Uint8Array<ArrayBuffer>>();
  const [message, setMessage] = useState("");
  const [configured, setConfigured] = useState<boolean>();
  function update(data: Vault) {
    if (!key || !salt) throw new Error("Разблокируйте хранилище.");
    return save(data, key, salt).then(() => setVault(data));
  }
  async function unlock(data: FormData) {
    const passphrase = String(data.get("passphrase"));
    const current = await read();
    setConfigured(Boolean(current));
    let opened: Vault;
    let proof: CryptoKey;
    let seed: Uint8Array<ArrayBuffer>;
    if (current) {
      seed = current.salt;
      proof = await derive(passphrase, seed);
      try { opened = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: current.iv }, proof, current.data))); }
      catch { throw new Error("Неверная локальная фраза."); }
      let availableOnline = false;
      if (navigator.onLine) {
        const profile = await api<{ id: string; membership: { household_id: string } | null }>("/profile")
          .catch(error => {
            if (error instanceof ApiError && error.status === 401) throw new Error("Войдите в аккаунт, чтобы проверить доступ.");
            if (error instanceof TypeError) return null;
            throw error;
          });
        if (profile) {
          if (profile.id !== opened.user || profile.membership?.household_id !== opened.family) {
            await write();
            throw new Error("Доступ к сохранённому домохозяйству прекращён. Локальный снимок очищен.");
          }
          availableOnline = true;
        }
      }
      if (!availableOnline && (Date.now() - opened.checkedAt > VALID_MS || Date.now() < opened.checkedAt - 300000)) {
        throw new Error("Срок офлайн-доступа истёк. Подключитесь и войдите в аккаунт.");
      }
    } else {
      if (passphrase.length < 12) throw new Error("Нужно не менее 12 символов.");
      const profile = await api<{id: string}>("/profile");
      const family = await api<Household | null>("/households/current");
      if (!family) throw new Error("Сначала создайте семью.");
      seed = crypto.getRandomValues(new Uint8Array(16));
      proof = await derive(passphrase, seed);
      opened = await snapshot(family.id, profile.id);
      await save(opened, proof, seed);
      await localShell();
    }
    setVault(opened);
    setKey(proof);
    setSalt(seed);
  }

  async function sync() {
    if (!vault) return;
    try {
      const base = "/households/" + vault.family + "/sync";
      let queue = vault.queue;
      let rejected = 0;
      if (queue.length) {
        const results = await api<Result[]>(base + "/push", json("POST", { operations: queue }));
        const done = new Set(results.filter(row => row.status === "accepted" || row.status === "replayed").map(row => row.operation_id));
        queue = queue.filter(row => !done.has(row.operation_id));
        rejected = queue.length;
        await update({ ...vault, queue });
      }
      await update(await snapshot(vault.family, vault.user, queue));
      setMessage(rejected ? "Некоторые операции отклонены. Они остались в очереди." : "Синхронизация выполнена.");
    } catch (error) { setMessage((error as Error).message); }
  }

  return <main className="legal">
    <Brand href="/app/settings"/><h1>Офлайн-учёт</h1>
    <p>Локальная копия и очередь зашифрованы отдельной фразой. Без сети доступ действует 24 часа. Потерянную фразу восстановить нельзя.</p>
    {!vault ? <ActionForm onSubmit={unlock} label={configured ? "Разблокировать" : "Открыть локальное хранилище"}>
      <label>Локальная фраза<input type="password" name="passphrase" autoComplete="off" minLength={12} required/></label>
    </ActionForm> : <>
      <div className="button-row"><button onClick={sync}>Синхронизировать</button><button className="quiet" onClick={() => { setVault(undefined); setKey(undefined); }}>Заблокировать</button></div>
      <h2>Ожидают отправки: {vault.queue.length}</h2>
      <ActionForm label="Добавить в очередь" onSubmit={async data => {
        if (Date.now() - vault.checkedAt > VALID_MS) throw new Error("Проверьте доступ по сети.");
        if (vault.queue.length >= 100) throw new Error("Очередь заполнена. Синхронизируйте изменения.");
        const id = crypto.randomUUID();
        const value = minor(data.get("amount"));
        if (value <= 0 || value > 999_999_999_999) throw new Error("Укажите допустимую положительную сумму.");
        await update({ ...vault, queue: [...vault.queue, { operation_id: id, entity_id: id, entity_type: "transaction", action: "create",
          base_version: null, payload: { id, type: data.get("type"), amount_minor: value, operation_date: data.get("date"),
            merchant: data.get("merchant") || null, currency: "BYN" } }] });
        setMessage("Операция сохранена на устройстве.");
      }}><label>Тип<select name="type"><option value="expense">Расход</option><option value="income">Доход</option></select></label><label>Сумма, BYN<input name="amount" inputMode="decimal" required/></label><label>Дата<input type="date" name="date" defaultValue={today()} max={today()} required/></label><label>Получатель<input name="merchant" maxLength={120}/></label></ActionForm>
      <h2>Последние сохранённые операции</h2><ul className="activity-list">{vault.entries.slice(0, 15).map(row => <li key={row.id} className="member-row">{row.merchant || row.description || row.operation_date}<strong>{money(row.amount_minor)}</strong></li>)}</ul>
    </>}
    {message && <p role="status">{message}</p>}
    <div className="button-row"><Link href="/app/settings">К настройкам</Link><button className="danger" onClick={async () => {
      if (confirm("Очистить локальную копию и неотправленные операции?")) { await write(); setVault(undefined); setKey(undefined); setConfigured(false); setMessage("Локальные данные удалены."); }
    }}>Очистить копию</button></div>
  </main>;
}
