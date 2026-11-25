"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, json, money } from "./api";
import { ActionForm, Panel, ReadState, useRead } from "./common";
import type { Page, Profile } from "./types";
import type { ScreenProps } from "./workspace";

type Notify = { notify: (message: string) => void };
type Consent = { purpose: string; enabled: boolean };
type Session = { id: string; device_label: string | null; created_at: string; current: boolean };

export function Settings({ profile, notify }: Notify & { profile: Profile }) {
  const router = useRouter();
  const [revision, setRevision] = useState(0);
  const info = useRead<Profile>("/profile", revision);
  const consents = useRead<Consent[]>("/consents", revision);
  const sessions = useRead<Session[]>("/sessions", revision);
  const labels: Record<string, string> = { assistant: "Финансовый помощник", cross_household_analytics: "Обезличенное сравнение домохозяйств", product_telemetry: "Диагностика продукта" };
  return <div className="dash-grid">
    <Panel title="Профиль"><p className="muted">{profile.email}</p><ActionForm onSubmit={async data => {
      await api("/profile", json("PATCH", { display_name: data.get("name") }, info.data?.version ?? profile.version));
      setRevision(n => n + 1); notify("Профиль обновлён.");
    }}><label>Имя<input name="name" required maxLength={80} defaultValue={profile.display_name}/></label></ActionForm>
    <details><summary>Изменить адрес</summary><ActionForm label="Отправить письмо" onSubmit={async data => {
      await api("/profile/email-change", json("POST", Object.fromEntries(data))); notify("Проверьте новый адрес.");
    }}><label>Новая почта<input type="email" name="new_email" required/></label><label>Пароль<input type="password" name="password" required/></label></ActionForm></details></Panel>
    <Panel title="Согласия"><ReadState {...consents}><div className="rows">{consents.data?.map(c => <div className="member-row" key={c.purpose}><span>{labels[c.purpose] ?? c.purpose}</span><button className="quiet" onClick={async () => {
      try { await api("/consents/" + c.purpose, json("PUT", { enabled: !c.enabled, text_version: "1" })); setRevision(n => n + 1); notify("Настройка сохранена."); }
      catch (error) { notify((error as Error).message); }
    }}>{c.enabled ? "Отключить" : "Разрешить"}</button></div>)}</div></ReadState></Panel>
    <Panel title="Активные сеансы"><ReadState {...sessions}><ul className="activity-list">{sessions.data?.map(row => <li key={row.id} className="member-row"><span>{row.device_label ?? "Браузер"}<small>{row.current ? "Текущий сеанс" : new Date(row.created_at).toLocaleString("ru-BY")}</small></span>{!row.current && <button className="quiet" onClick={async () => {
      try { await api("/sessions/" + row.id, { method: "DELETE" }); setRevision(n => n + 1); }
      catch (error) { notify((error as Error).message); }
    }}>Завершить</button>}</li>)}</ul></ReadState></Panel>
    <Panel title="Управление данными"><div className="button-row"><Link href="/offline">Офлайн-учёт</Link><Link href="/privacy">Политика конфиденциальности</Link></div>
      <details><summary>Запросить удаление аккаунта</summary><p className="muted">Сеансы будут отозваны и вход заблокирован. Общая финансовая история сохранится с обезличенным автором.</p><ActionForm label="Подтвердить удаление" onSubmit={async data => {
        if (!confirm("Удалить аккаунт?")) return;
        await api("/profile/deletion", json("POST", Object.fromEntries(data))); router.push("/login"); router.refresh();
      }}><label>Пароль<input type="password" name="password" required/></label></ActionForm></details>
    </Panel>
  </div>;
}

type AssistantAnswer = { answer: string; available: boolean; facts: { label: string; amount_minor: number }[] };
export function Assistant({ base }: ScreenProps) {
  const [messages, setMessages] = useState<{ question: string; result: AssistantAnswer }[]>([]);
  return <Panel title="Финансовый помощник"><p className="muted">Спросите о бюджете, расходах или накоплениях. Проверенные показатели выводятся вместе с ответом.</p>
    <div className="conversation" aria-live="polite">{messages.map(({ question, result }, i) => <article key={i}><h3>{question}</h3><p>{result.answer}</p><ul>{result.facts.map(f => <li key={f.label}>{f.label}: {money(f.amount_minor)}</li>)}</ul></article>)}</div>
    <ActionForm label="Задать вопрос" className="entry-form" onSubmit={async data => {
      const question = String(data.get("question"));
      const result = await api<AssistantAnswer>(base + "/assistant/questions", json("POST", { question, history: messages.slice(-3).map(m => m.question) }));
      setMessages(m => [...m, { question, result }]);
    }}><label>Ваш вопрос<textarea name="question" maxLength={2000} required placeholder="Что больше всего повлияло на расходы в этом месяце?"/></label></ActionForm>
    <Link href="/app/settings">Управление согласием</Link>
  </Panel>;
}

type Notification = { id: string; type: string; payload: { title?: string } | null; read_at: string | null; created_at: string };
export function Notifications({ notify }: Notify) {
  const [revision, setRevision] = useState(0);
  const list = useRead<Page<Notification>>("/notifications", revision);
  return <Panel title="Центр уведомлений"><ReadState {...list}>{list.data?.items.length ? <ul className="activity-list">{list.data.items.map(row => <li key={row.id} className="member-row"><span>{row.payload?.title ?? "Обновление OptiBud"}<small>{new Date(row.created_at).toLocaleString("ru-BY")}</small></span>{!row.read_at && <button className="quiet" onClick={async () => {
    try { await api("/notifications/" + row.id + "/read", { method: "POST" }); setRevision(n => n + 1); }
    catch (error) { notify((error as Error).message); }
  }}>Прочитано</button>}</li>)}</ul> : <p className="empty">Новых уведомлений нет.</p>}</ReadState></Panel>;
}

type Run = { id: string; kind: string; status: string; statistics: Record<string, unknown>; created_at: string };
type System = { services: Record<string, string>; runs: Run[]; models: Record<string, unknown>[] };

export function Admin({ notify }: Notify) {
  const [revision, setRevision] = useState(0);
  const status = useRead<System>("/admin/system", revision);
  return <ReadState {...status}>{status.data && <div className="dash-grid">
    <Panel title="Состояние сервисов" action={<button className="quiet" onClick={() => setRevision(v => v + 1)}>Обновить</button>}><div className="signal-list">{Object.entries(status.data.services).map(([key, value]) => <div key={key}>{key}<strong>{value}</strong></div>)}</div></Panel>
    <Panel title="Запустить обработку"><ActionForm label="Поставить задачу" onSubmit={async data => {
      await api("/admin/jobs", json("POST", { kind: data.get("kind"), count: Number(data.get("count")) }));
      setRevision(v => v + 1); notify("Задача принята.");
    }}><label>Задание<select name="kind"><option value="synthetic">Синтетический конвейер</option><option value="train">Обучение моделей</option></select></label><label>Количество записей<input name="count" type="number" min="1000" max="1000000" defaultValue="10000" required/></label></ActionForm></Panel>
    <Panel title="Последние обработки"><div className="rows">{status.data.runs.map(row => <article key={row.id}><h3>{row.kind} · {row.status}</h3><pre>{JSON.stringify(row.statistics, null, 2)}</pre></article>)}</div></Panel>
    <Panel title="Модели"><div className="rows">{status.data.models.map((model, key) => <pre key={key}>{JSON.stringify(model, null, 2)}</pre>)}</div></Panel>
  </div>}</ReadState>;
}
