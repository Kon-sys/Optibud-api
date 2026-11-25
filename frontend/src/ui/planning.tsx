"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { amountText, api, ApiError, json, minor, money, today } from "./api";
import { ActionForm, Panel, ReadState, useRead } from "./common";
import type { Budget, Category, Contribution, Goal, Page } from "./types";
import { AnimatedNumber, GoalProgress } from "./immersive/motion";
import type { ScreenProps } from "./workspace";

type Member = { id: string; display_name: string; role: string; user_id: string };
type Rule = { id: string; pattern: string; match_type: string; priority: number; category_id: string; version: number };
type Invitation = { id: string; email_normalized: string; status: string; expires_at: string };
const owner = (p: ScreenProps["profile"]) => p.membership?.role === "owner";

export function HouseholdScreen({ base, profile, household, notify }: ScreenProps) {
  const [revision, setRevision] = useState(0);
  const members = useRead<Member[]>(base + "/members", revision);
  const invitations = useRead<Invitation[]>(owner(profile) ? base + "/invitations" : null, revision);
  const categories = useRead<Category[]>(base + "/categories", revision);
  const rules = useRead<Rule[]>(base + "/category-rules", revision);
  async function act(path: string, options: RequestInit, message: string) {
    await api(base + path, options);
    setRevision(n => n + 1);
    notify(message);
  }
  return <div className="dash-grid">
    <Panel title={household.name} action={<Link href="/app/family/budget">Бюджет ↗</Link>}><p>{household.adults_count} взрослых · {household.children_count} детей</p><ReadState {...members}><ul className="activity-list">{members.data?.map(row => <li className="member-row" key={row.id}><span>{row.display_name}<small>{row.role === "owner" ? "Владелец" : "Участник"}</small></span>{owner(profile) && row.role !== "owner" && <button className="danger" onClick={async () => {
      if (!confirm("Исключить участника из семьи?")) return;
      try { await act("/members/" + row.id, { method: "DELETE" }, "Участник исключён."); }
      catch (error) { notify((error as Error).message, "error"); }
    }}>Исключить</button>}</li>)}</ul></ReadState>
    {!owner(profile) && <button className="danger" onClick={async () => {
      if (!confirm("Выйти из семьи?")) return;
      try { await act("/leave", { method: "POST" }, "Вы вышли из семьи."); location.reload(); }
      catch (error) { notify((error as Error).message, "error"); }
    }}>Выйти из семьи</button>}
    {owner(profile) && (members.data?.length ?? 0) > 1 && <details><summary>Передать владение</summary><ActionForm label="Передать владение" onSubmit={async data => {
      await act("/transfer-owner", json("POST", Object.fromEntries(data)), "Владелец изменён.");
      location.reload();
    }}><label>Новый владелец<select name="target_member_id" required>{members.data?.filter(m => m.role !== "owner").map(m => <option key={m.id} value={m.id}>{m.display_name}</option>)}</select></label><label>Ваш пароль<input name="password" type="password" required/></label></ActionForm></details>}
    </Panel>
    {owner(profile) && <Panel title="Приглашения"><ActionForm label="Отправить приглашение" onSubmit={async data => { await act("/invitations", json("POST", { email: data.get("email") }), "Приглашение отправлено."); }}><label>Электронная почта<input type="email" name="email" maxLength={254} required/></label></ActionForm>
    <ReadState {...invitations}><ul className="activity-list">{invitations.data?.map(row => <li className="member-row" key={row.id}>{row.email_normalized}{row.status === "pending" && <button className="quiet" onClick={async () => {
      try { await act("/invitations/" + row.id, { method: "DELETE" }, "Приглашение отозвано."); }
      catch (error) { notify((error as Error).message, "error"); }
    }}>Отозвать</button>}</li>)}</ul></ReadState></Panel>}
    <Panel title="Категории"><ReadState {...categories}><ul className="tag-list">{categories.data?.map(c => <li key={c.id}>{c.name}</li>)}</ul></ReadState>
      {owner(profile) && <ActionForm label="Добавить подкатегорию" onSubmit={async data => {
        const parent = categories.data?.find(c => c.id === data.get("parent_id"));
        if (!parent) throw new Error("Выберите родительскую категорию.");
        await act("/categories", json("POST", { ...Object.fromEntries(data), type: parent.type }), "Категория добавлена.");
      }}>
        <label>Название<input name="name" required maxLength={80}/></label><label>Родительская категория<select name="parent_id" required>{categories.data?.filter(c => c.system_code).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      </ActionForm>}
    </Panel>
    <Panel title="Правила категоризации">
      <ReadState {...rules}><ul className="activity-list">{rules.data?.map(rule => <li className="member-row" key={rule.id}>
        <span>{rule.pattern}<small>{categories.data?.find(c => c.id === rule.category_id)?.name}</small></span>
        {owner(profile) && <button className="danger" onClick={async () => {
          if (!confirm("Удалить правило?")) return;
          try { await act("/category-rules/" + rule.id, { method: "DELETE", headers: { "If-Match": String(rule.version) } }, "Правило удалено."); }
          catch (error) { notify((error as Error).message, "error"); }
        }}>Удалить</button>}
      </li>)}</ul></ReadState>
      {owner(profile) && <ActionForm label="Добавить правило" onSubmit={data => act("/category-rules",
        json("POST", { ...Object.fromEntries(data), priority: Number(data.get("priority")) }), "Правило добавлено.")}>
        <label>Совпадение<select name="match_type"><option value="contains">Содержит</option><option value="starts_with">Начинается с</option><option value="equals">Точное</option></select></label>
        <label>Текст<input name="pattern" required maxLength={120}/></label>
        <label>Категория<select name="category_id" required>{categories.data?.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
        <label>Приоритет<input type="number" name="priority" min="0" max="1000" defaultValue="0" required/></label>
      </ActionForm>}
    </Panel>
    {owner(profile) && <Panel title="Полнота истории"><p className="muted">Для прогноза подтвердите завершённые месяцы, за которые внесли все операции.</p>
      <ActionForm label="Подтвердить месяц" onSubmit={data => act("/history-months/" + data.get("month"), json("PUT", { completeness: "complete" }), "Месяц подтверждён.")}><label>Месяц<input type="month" name="month" required/></label></ActionForm>
    </Panel>}
  </div>;
}

export function BudgetScreen({ base, profile, notify }: ScreenProps) {
  const [month, setMonth] = useState(() => typeof window === "undefined" ? today().slice(0, 7) : new URLSearchParams(location.search).get("month") ?? today().slice(0, 7));
  const [revision, setRevision] = useState(0);
  const budget = useRead<Budget>(base + "/budgets/" + month, revision, true);
  const categories = useRead<Category[]>(base + "/categories");
  const missing = budget.error instanceof ApiError && budget.error.status === 404;
  return <Panel spotlight title="Месячный бюджет" action={<div className="button-row"><Link href="/app/family">К семье</Link>
    <a href={"/api" + base + "/exports/budgets"} className="button quiet" download>Экспорт бюджетов CSV</a></div>}>
    <label className="inline">Месяц<input type="month" value={month} onChange={e => e.target.value && setMonth(e.target.value)}/></label>
    <ReadState pending={budget.pending && !budget.data} error={missing ? undefined : budget.error}>
      <div className="signal-list">
        <div>Чистые расходы <strong>{budget.data ? <AnimatedNumber value={budget.data.net_expense_minor}/> : "—"}</strong></div>
        <div>Остаток лимита <strong>{budget.data?.remaining_minor == null ? "Лимит не задан" : <AnimatedNumber value={budget.data.remaining_minor}/>}</strong></div>
        {budget.data?.usage_percent != null && <div>Использовано <strong>{budget.data.usage_percent}%</strong></div>}
      </div>
      {owner(profile) && <ActionForm key={month + ":" + revision} label="Сохранить бюджет" className="entry-form" onSubmit={async data => {
        const limit = data.get("limit"); const planned = data.get("planned");
        const category_limits = [...data].filter(([key, value]) => key.startsWith("limit:") && value).map(([key, value]) => ({ category_id: key.slice(6), limit_minor: minor(value) }));
        const payload = { total_limit_minor: limit ? minor(limit) : null, planned_income_minor: planned ? minor(planned) : null, category_limits };
        const options = json("PUT", payload, budget.data?.version);
        if (missing) options.headers = { "If-None-Match": "*" };
        await api(base + "/budgets/" + month, options);
        setRevision(n => n + 1);
        notify("Бюджет сохранён.");
      }}><div className="form-row"><label>Общий лимит, BYN<input inputMode="decimal" name="limit" defaultValue={amountText(budget.data?.total_limit_minor ?? null)}/></label><label>Доход по плану, BYN<input inputMode="decimal" name="planned" defaultValue={amountText(budget.data?.planned_income_minor ?? null)}/></label></div>
      <details><summary>Лимиты по категориям</summary><div className="form-row">{categories.data?.filter(c => c.type === "expense").map(c => <label key={c.id}>{c.name}<input name={"limit:" + c.id} inputMode="decimal" defaultValue={amountText(budget.data?.category_limits.find(l => l.category_id === c.id)?.limit_minor ?? null)}/></label>)}</div></details>
      </ActionForm>}
    </ReadState>
  </Panel>;
}

export function Goals({ base, profile, notify, id }: ScreenProps & { id?: string }) {
  const router = useRouter();
  const [revision, setRevision] = useState(0);
  const goals = useRead<Page<Goal>>(!id ? base + "/goals" : null, revision);
  const goal = useRead<Goal>(id && id !== "new" ? base + "/goals/" + id : null, revision, true);
  const contributions = useRead<Page<Contribution>>(id && id !== "new" ? base + "/goals/" + id + "/contributions" : null, revision);
  const form = (item?: Goal) => <ActionForm className="entry-form" label={item ? "Сохранить цель" : "Создать цель"} onSubmit={async data => {
    const result = await api<Goal>(base + "/goals" + (item ? "/" + item.id : ""), json(item ? "PATCH" : "POST", { title: data.get("title"), target_minor: minor(data.get("amount")), target_date: data.get("date") }, item?.version));
    if (item) { setRevision(n => n + 1); notify("Цель обновлена."); } else router.push("/app/goals/" + result.id);
  }}><label>Название<input name="title" maxLength={120} required defaultValue={item?.title}/></label><div className="form-row"><label>Нужно накопить, BYN<input name="amount" inputMode="decimal" required defaultValue={amountText(item?.target_minor ?? null)}/></label><label>Срок<input name="date" type="date" required defaultValue={item?.target_date}/></label></div></ActionForm>;

  if (id === "new") return <Panel title="Новая финансовая цель">{owner(profile) ? form() : <p>Создавать цели может владелец семьи.</p>}</Panel>;
  if (id) return <Panel spotlight title={goal.data?.title ?? "Финансовая цель"} action={<Link href="/app/goals">Все цели</Link>}><ReadState pending={goal.pending && !goal.data} error={goal.error}>{goal.data && <>
    <div className="detail-number"><AnimatedNumber value={goal.data.accumulated_minor}/> <small>из {money(goal.data.target_minor)}</small></div><GoalProgress value={goal.data.progress_percent}/>
    <p>Срок {goal.data.target_date}{goal.data.suggested_monthly_minor != null && " · рекомендуемый взнос " + money(goal.data.suggested_monthly_minor)}</p>
    {owner(profile) && <>
      <details><summary>Изменить цель</summary>{form(goal.data)}</details>
      <ActionForm label="Добавить движение" className="entry-form" onSubmit={async data => {
        const contribution = minor(data.get("amount"), true);
        await api(base + "/goals/" + id + "/contributions", json("POST", { id: crypto.randomUUID(), signed_amount_minor: contribution, occurred_on: data.get("date"), note: data.get("note") || null }));
        setRevision(n => n + 1);
        const current = goal.data!;
        const updated = current.accumulated_minor < current.target_minor && contribution > 0
          ? await api<Goal>(base + "/goals/" + id).catch(() => null) : null;
        notify(updated && updated.accumulated_minor >= updated.target_minor ? "Финансовая цель достигнута." : "Движение сохранено.");
      }}><div className="form-row"><label>Сумма, отрицательная для изъятия<input inputMode="decimal" name="amount" required/></label><label>Дата<input type="date" name="date" defaultValue={today()} max={today()} required/></label></div><label>Комментарий<input name="note" maxLength={255}/></label></ActionForm>
    </>}
    <h3>История накоплений</h3><ReadState {...contributions}><ul className="activity-list">{contributions.data?.items.map(row => <li className="member-row" key={row.id}>{row.occurred_on} {row.note}<strong>{money(row.signed_amount_minor)}</strong></li>)}</ul></ReadState>
  </>}</ReadState></Panel>;
  return <Panel spotlight title="Планы и накопления" action={<div className="button-row">
    <a href={"/api" + base + "/exports/goals"} className="button quiet" download>Экспорт целей CSV</a>
    {owner(profile) && <Link className="button" href="/app/goals/new">Новая цель</Link>}</div>}><ReadState {...goals}>
    {goals.data?.items.length ? <ul className="goal-mini">{goals.data.items.map(g => <li key={g.id}><Link href={"/app/goals/" + g.id}>{g.title}</Link><GoalProgress value={g.progress_percent}/><small>{money(g.accumulated_minor)} из {money(g.target_minor)} · {g.target_date}</small></li>)}</ul> : <p className="empty">Финансовых целей пока нет.</p>}
  </ReadState></Panel>;
}
