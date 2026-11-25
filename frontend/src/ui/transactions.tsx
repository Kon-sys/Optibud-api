"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, amountText, json, minor, money, monthPeriod, today } from "./api";
import { ActionForm, Panel, ReadState, useRead } from "./common";
import type { Category, Page, Transaction } from "./types";
import type { ScreenProps } from "./workspace";

const types: Record<string, string> = { income: "Доход", expense: "Расход", refund: "Возврат", transfer: "Перевод" };

const categorySources: Record<string, string> = {
  manual: "Ручной выбор", family_rule: "Правило семьи", system_rule: "Системное правило", model: "ML-модель",
};

function CategorySource({ transaction }: { transaction: Transaction }) {
  const source = categorySources[transaction.categorization_method];
  if (!source) return null;
  const confidence = transaction.category_confidence;
  return <small className="muted" title={transaction.category_model_version ?? undefined}>{source}
    {transaction.categorization_method === "model" && confidence != null && " · " + Math.round(Number(confidence) * 100) + "%"}
  </small>;
}

export function Transactions({ base, notify, id }: ScreenProps & { id?: string }) {
  const router = useRouter();
  const [initial] = useState(() => typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search));
  const [filter, setFilter] = useState({ type: initial.get("type") ?? "", month: initial.get("month") ?? "", q: "", category_id: initial.get("category_id") ?? "" });
  const [cursor, setCursor] = useState("");
  const [revision, setRevision] = useState(0);
  const [day, setDay] = useState(initial.get("day") ?? "");
  const dates = day ? { from: day, to: day } : filter.month ? monthPeriod(filter.month) : {};
  const params = new URLSearchParams(Object.fromEntries(Object.entries({ type: filter.type, q: filter.q, category_id: filter.category_id, cursor, ...dates }).filter(([, v]) => v)));
  const list = useRead<Page<Transaction> & { summary: { count: number; cashflow_minor: number } }>(!id ? base + "/transactions?" + params : null, revision);
  const detail = useRead<Transaction>(id ? base + "/transactions/" + id : null);
  const categories = useRead<Category[]>(base + "/categories");

  if (id) return <Panel title="Детали операции" action={<Link href="/app/transactions">К списку</Link>}><ReadState {...detail}>{detail.data && <div className="detail">
    <div className="detail-number">{money(detail.data.amount_minor)}</div>
    <p>{types[detail.data.type]} · {detail.data.operation_date}</p>
    <p>{detail.data.merchant ?? detail.data.description ?? "Без описания"}</p>
    <p>{categories.data?.find(c => c.id === detail.data?.category_id)?.name ?? "Без категории"}<br/><CategorySource transaction={detail.data}/></p>
    <div className="button-row"><Link className="button" href={"/app/transactions/" + id + "/edit"}>Изменить</Link><button className="danger" onClick={async () => {
      if (!confirm("Удалить эту операцию?")) return;
      try { await api(base + "/transactions/" + id, { method: "DELETE", headers: { "If-Match": String(detail.data?.version) } }); notify("Операция удалена."); router.push("/app/transactions"); }
      catch (error) { notify((error as Error).message, "error"); }
    }}>Удалить</button></div>
  </div>}</ReadState></Panel>;

  return <>
    <div className="toolbar"><div className="button-row"><Link className="button" href="/app/transactions/new">Добавить операцию</Link><Link className="button quiet" href="/app/transactions/import">Импорт CSV</Link><a href={"/api" + base + "/exports/transactions"} className="button quiet" download>Экспорт CSV</a></div></div>
    <Panel title="Журнал операций">{day && <p className="muted">Операции за {day}</p>}<ActionForm label="Найти" className="filters" onSubmit={async data => {
      setFilter({ type: String(data.get("type")), month: String(data.get("month")), q: String(data.get("q")), category_id: String(data.get("category_id")) });
      setCursor(""); setDay(""); setRevision(n => n + 1);
    }}>
      <label>Поиск<input name="q" placeholder="Магазин или описание" defaultValue={filter.q}/></label>
      <label>Тип<select name="type" defaultValue={filter.type}><option value="">Все</option>{Object.entries(types).map(([id, title]) => <option value={id} key={id}>{title}</option>)}</select></label>
      <label>Месяц<input name="month" type="month" defaultValue={filter.month}/></label>
      <label>Категория<select name="category_id" defaultValue={filter.category_id}><option value="">Все категории</option>{categories.data?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    </ActionForm>
    <ReadState {...list}>
      {list.data?.items.length ? <>
        <div className="table-wrap"><table><thead><tr><th>Операция</th><th>Категория</th><th>Дата</th><th className="right">Сумма</th></tr></thead><tbody>{list.data.items.map(row => <tr key={row.id}><th scope="row"><Link href={"/app/transactions/" + row.id}>{row.merchant || row.description || types[row.type]}<small>{types[row.type]}</small></Link></th><td>{categories.data?.find(c => c.id === row.category_id)?.name ?? "—"}<CategorySource transaction={row}/></td><td>{row.operation_date}</td><td className={row.type === "income" ? "right positive" : "right"}>{money(row.amount_minor)}</td></tr>)}</tbody></table></div>
        <div className="toolbar"><span>Найдено {list.data.summary.count} · итог {money(list.data.summary.cashflow_minor)}</span><div className="button-row">{cursor && <button className="quiet" onClick={() => setCursor("")}>Первая страница</button>}{list.data.next_cursor && <button className="quiet" onClick={() => setCursor(list.data?.next_cursor ?? "")}>Следующая</button>}</div></div>
      </> : <p className="empty">Операции не найдены.</p>}
    </ReadState></Panel>
  </>;
}

export function TransactionForm({ base, id, notify }: ScreenProps & { id?: string }) {
  const router = useRouter();
  const existing = useRead<Transaction>(id ? base + "/transactions/" + id : null);
  const categories = useRead<Category[]>(base + "/categories");
  const [selectedType, setType] = useState("expense");
  const [operationId] = useState(() => typeof crypto === "undefined" || !crypto.randomUUID ? "" : crypto.randomUUID());
  const type = existing.data?.type ?? selectedType;
  const original = useRead<Page<Transaction>>(type === "refund" && !id ? base + "/transactions?type=expense&limit=100" : null);
  const categorisable = type === "income" || type === "expense";
  const availableCategories = categories.data?.filter(c => c.type === type) ?? [];
  const categoryId = existing.data?.category_id ?? "";
  const unavailableCategory = categoryId && !availableCategories.some(category => category.id === categoryId);
  return <Panel title={id ? "Изменить операцию" : "Новая операция"} action={<Link href="/app/transactions">К журналу</Link>}><ReadState pending={existing.pending || (categorisable && categories.pending)} error={existing.error ?? (categorisable ? categories.error : undefined)}>
    <ActionForm label={id ? "Сохранить изменения" : "Добавить операцию"} className="entry-form" onSubmit={async form => {
      const category = form.get("category");
      const data = {
        amount_minor: minor(form.get("amount")), operation_date: form.get("date"),
        merchant: String(form.get("merchant") ?? "").trim() || null, description: String(form.get("description") ?? "").trim() || null,
        ...(categorisable && (!id || (category && category !== categoryId)) ? { category_id: category || null } : {}),
      };
      const payload = id ? data : { ...data, id: operationId || crypto.randomUUID(), type, currency: "BYN", original_transaction_id: form.get("original") || null };
      const result = await api<Transaction>(base + "/transactions" + (id ? "/" + id : ""), json(id ? "PATCH" : "POST", payload, existing.data?.version));
      notify(id ? "Операция обновлена." : "Операция добавлена.");
      router.push("/app/transactions/" + result.id);
    }}>
      {!id && <label>Тип операции<select value={type} onChange={e => setType(e.target.value)}>{Object.entries(types).map(([id, title]) => <option value={id} key={id}>{title}</option>)}</select></label>}
      <div className="form-row"><label>Сумма, BYN<input name="amount" inputMode="decimal" defaultValue={amountText(existing.data?.amount_minor ?? null)} placeholder="0,00" required/></label><label>Дата<input name="date" type="date" max={today()} defaultValue={existing.data?.operation_date ?? today()} required/></label></div>
      {categorisable && <label>Категория<select key={type} name="category" defaultValue={categoryId}>
        {!id && <option value="">Определить автоматически</option>}
        {id && !categoryId && <option value="">Выберите категорию</option>}
        {unavailableCategory && <option value={categoryId}>Текущая категория</option>}
        {availableCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>}
      {type === "refund" && !id && <label>Исходный расход<select name="original" required><option value="">Выберите покупку</option>{original.data?.items.map(row => <option key={row.id} value={row.id}>{row.operation_date} · {row.merchant ?? "Расход"} · {money(row.amount_minor)}</option>)}</select></label>}
      <label>Получатель<input name="merchant" maxLength={120} defaultValue={existing.data?.merchant ?? ""}/></label>
      <label>Описание<textarea name="description" maxLength={500} defaultValue={existing.data?.description ?? ""}/></label>
    </ActionForm>
  </ReadState></Panel>;
}

type ImportBatch = { id: string; status: string; report: { valid?: number; duplicate?: number; error_count?: number; written?: number; message?: string; errors?: { line: number; message: string }[] } };

export function Imports({ base, notify }: ScreenProps) {
  const [batch, setBatch] = useState<ImportBatch>();
  return <Panel title="Импорт операций из CSV" action={<Link href="/app/transactions">К журналу</Link>}>
    <p className="muted">UTF-8, до 10 МБ и 10 000 строк. Поля external_id, date, type, amount и currency обязательны.</p>
    {!batch && <ActionForm label="Проверить файл" className="entry-form" onSubmit={async data => {
      const file = data.get("file");
      if (!(file instanceof File) || file.size === 0 || file.size > 10 * 1024 * 1024) throw new Error("Выберите CSV размером до 10 МБ.");
      const params = new URLSearchParams({ source: String(data.get("source")), delimiter: String(data.get("delimiter")) });
      setBatch(await api<ImportBatch>(base + "/imports?" + params, { method: "POST", body: file, headers: { "Content-Type": "text/csv" } }));
    }}>
      <label>CSV-файл<input name="file" type="file" accept=".csv,text/csv" required/></label><label>Название источника<input name="source" maxLength={50} required/></label><label>Разделитель<select name="delimiter"><option value=",">Запятая</option><option value=";">Точка с запятой</option></select></label>
    </ActionForm>}
    {batch && <div className="detail">
      {batch.report.message ? <p role="alert">{batch.report.message}</p> : <p>Корректных {batch.report.valid ?? 0} · дубликатов {batch.report.duplicate ?? 0} · ошибок {batch.report.error_count ?? 0}</p>}
      {batch.status === "done" && <p role="status">Импортировано {batch.report.written ?? 0} операций.</p>}
      {batch.report.errors?.length ? <><ul>{batch.report.errors.slice(0, 5).map(row => <li key={row.line}>Строка {row.line}. {row.message}</li>)}</ul><a href={"/api" + base + "/imports/" + batch.id + "/errors"} download>Скачать ошибки</a></> : null}
      {batch.status === "preview" && <>
        <details><summary>Сопоставить колонки</summary><ActionForm label="Проверить сопоставление" className="entry-form" onSubmit={async data => {
          const values = Object.fromEntries(Array.from(data).filter(([, value]) => value));
          setBatch(await api<ImportBatch>(base + "/imports/" + batch.id + "/mapping", json("PUT", values)));
        }}>{["external_id", "date", "type", "amount", "currency", "category", "merchant", "description", "original_external_id"].map(field => <label key={field}>{field}<input name={field} placeholder={field}/></label>)}</ActionForm></details>
        <div className="button-row"><ActionForm label="Импортировать корректные строки" onSubmit={async () => {
          if (batch.report.message) throw new Error("Сначала проверьте сопоставление.");
          setBatch(await api<ImportBatch>(base + "/imports/" + batch.id + "/commit", json("POST", {})));
          notify("Импорт завершён.");
        }}><span/></ActionForm><button className="quiet" onClick={async () => {
          try { await api(base + "/imports/" + batch.id, { method: "DELETE" }); setBatch(undefined); }
          catch (error) { notify((error as Error).message, "error"); }
        }}>Отменить</button></div>
      </>}
      {batch.status === "done" && <button className="quiet" onClick={() => setBatch(undefined)}>Загрузить другой файл</button>}
    </div>}
  </Panel>;
}
