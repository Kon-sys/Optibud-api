"use client";

import Link from "next/link";
import { useState } from "react";
import { IconArrowDownLeft, IconArrowUpRight, IconArrowsMaximize, IconPlus, IconTargetArrow } from "@tabler/icons-react";
import { api, json, money, monthPeriod, today } from "./api";
import { Panel, ReadState, useRead } from "./common";
import type { Anomaly, Category, Forecast, Goal, Metric, Page, Recommendation, Summary, Transaction } from "./types";
import { Horizon, Landscape, Orbit, Skyline } from "./immersive/charts";
import { AnimatedNumber, GoalProgress, useFullscreen } from "./immersive/motion";
import type { ScreenProps } from "./workspace";

const formatCount = (value: number) => Math.round(value).toLocaleString("ru-BY");
const periodName = new Intl.DateTimeFormat("ru-BY", { month: "long", year: "numeric", timeZone: "UTC" });
const dayName = new Intl.DateTimeFormat("ru-BY", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

function formatDay(day: string) { return dayName.format(new Date(day + "T12:00:00Z")); }

function PeriodPicker({ month, onChange }: { month: string; onChange: (value: string) => void }) {
  const [year, current] = today().split("-").map(Number);
  const periods = Array.from({ length: 24 }, (_, index) => new Date(Date.UTC(year, current - index - 1, 1)));
  return <label className="inline">Период<select value={month} onChange={event => onChange(event.target.value)}>
    {periods.map(date => <option key={date.toISOString()} value={date.toISOString().slice(0, 7)}>{periodName.format(date)}</option>)}
  </select></label>;
}

function CategoryChart({ data, month }: { data: Metric[]; month: string }) {
  const max = Math.max(1, ...data.map(row => Math.abs(row.net_expense_minor)));
  if (!data.length) return <p className="empty">За этот месяц расходов пока нет.</p>;
  return <ul className="category-chart">{data.slice(0, 8).map((row, i) => <li key={row.category_id ?? "none"}>
    <Link href={"/app/transactions?" + new URLSearchParams({ month, ...(row.category_id ? { category_id: row.category_id } : {}) })}>
      <span>{row.category_name ?? "Без категории"}</span><strong>{money(row.net_expense_minor)}</strong>
      <span className="bar-track"><i className={"chart-color-" + i % 4} style={{ width: Math.abs(row.net_expense_minor) / max * 100 + "%" }}/></span>
    </Link>
  </li>)}</ul>;
}

type Daily = { day: string; income_minor: number; net_expense_minor: number };

function Trend({ rows, month }: { rows: Daily[]; month: string }) {
  const max = Math.max(1, ...rows.flatMap(row => [Math.abs(row.net_expense_minor), row.income_minor]));
  if (!rows.length) return <p className="empty">Операции за выбранный период появятся здесь.</p>;
  return <>
    <div className="trend-chart" aria-label="Динамика доходов и расходов">{rows.map(row => {
      const label = formatDay(row.day) + ", доходы " + money(row.income_minor) + ", чистые расходы " + money(row.net_expense_minor);
      return <Link href={"/app/transactions?month=" + month + "&day=" + row.day} key={row.day} aria-label={label} title={label}>
        <i style={{ height: row.income_minor / max * 100 + "%" }} /><i style={{ height: Math.abs(row.net_expense_minor) / max * 100 + "%" }} />
      </Link>;
    })}</div>
    <div className="trend-key"><span>Доходы</span><span>Чистые расходы</span></div>
    <details><summary>Данные графика</summary><div className="table-wrap"><table><thead><tr><th>Дата</th><th>Доходы</th><th>Чистые расходы</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.day}><th scope="row">{formatDay(row.day)}</th><td>{money(row.income_minor)}</td><td>{money(row.net_expense_minor)}</td></tr>)}</tbody></table></div>
    </details>
  </>;
}

export function Dashboard({ base, notify }: ScreenProps) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const period = new URLSearchParams(monthPeriod(month)).toString();
  const [ai, setAi] = useState("");
  const [thinking, setThinking] = useState(false);
  const trend = useRead<Daily[]>(base + "/analytics/trend?month=" + month);
  const summary = useRead<Summary>(base + "/analytics/summary?" + period, 0, true);
  const categories = useRead<Metric[]>(base + "/analytics/categories?" + period, 0, true);
  const processed = useRead<{ available: boolean; operations?: number; processed_at?: string }>(base + "/analytics/processed?month=" + month);
  const tx = useRead<Page<Transaction>>(base + "/transactions?limit=5&" + period);
  const goals = useRead<Page<Goal>>(base + "/goals?limit=3");
  const anomalies = useRead<Page<Anomaly>>(base + "/anomalies?limit=1");
  const recs = useRead<Recommendation[]>(base + "/recommendations");
  const forecast = useRead<Forecast>(base + "/forecasts?month=" + nextMonth());
  return <div className="dashboard">
    <div className="toolbar"><PeriodPicker month={month} onChange={setMonth}/><Link className="button" href="/app/transactions/new"><IconPlus size={18}/> Добавить операцию</Link></div>
    <ReadState pending={summary.pending && !summary.data} error={summary.error}>{summary.data && <div className="balance-block" aria-busy={summary.pending}>
      <div className="balance-hero" data-spotlight data-tilt>
        <div className="balance-orbits" aria-hidden="true"><i/><i/><i/></div>
        <span>Баланс за период</span><strong><AnimatedNumber value={summary.data.cashflow_minor}/></strong>
        <Link href={"/app/transactions?month=" + month}>Все операции <IconArrowUpRight size={17}/></Link>
      </div>
      <div className="balance-facts">
        <Link href={"/app/transactions?type=income&month=" + month}><IconArrowDownLeft/><span>Доходы<strong><AnimatedNumber value={summary.data.income_minor}/></strong></span></Link>
        <Link href={"/app/transactions?type=expense&month=" + month}><IconArrowUpRight/><span>Чистые расходы<strong><AnimatedNumber value={summary.data.net_expense_minor}/></strong></span></Link>
        <Link href={"/app/family/budget?month=" + month}><IconTargetArrow/><span>Остаток лимита<strong>{summary.data.budget_remaining_minor == null ? "Не задан" : <AnimatedNumber value={summary.data.budget_remaining_minor}/>}</strong></span></Link>
      </div>
    </div>}</ReadState>
    <div className="dashboard-observatory">
      <Panel className="dashboard-orbit" title="Куда уходят деньги" spotlight action={<Link href="/app/analytics">Аналитика ↗</Link>}>
        <div aria-busy={categories.pending}><ReadState pending={categories.pending && !categories.data} error={categories.error}>
          <Orbit data={categories.data ?? []} month={month} pending={categories.pending}/>
        </ReadState></div>
        {processed.data?.available && <small className="pipeline-status">Обработано Spark: <AnimatedNumber value={processed.data.operations ?? 0} format={formatCount}/> операций</small>}
      </Panel>
      <Panel className="dashboard-skyline" title="Доходы и расходы по месяцам" spotlight><Skyline base={base} end={month}/></Panel>
      <Panel className="dashboard-trend" title="Динамика по дням"><ReadState {...trend}><Trend rows={trend.data ?? []} month={month}/></ReadState></Panel>
    </div>
    <div className="dashboard-details">
      <Panel className="dashboard-goals" title="Финансовые цели" spotlight action={<Link href="/app/goals">Все цели ↗</Link>}><ReadState {...goals}>
        {goals.data?.items.length ? <ul className="goal-mini">{goals.data.items.map(goal => <li key={goal.id}><Link href={"/app/goals/" + goal.id}>{goal.title}</Link><GoalProgress value={goal.progress_percent}/><small>{money(goal.accumulated_minor)} / {money(goal.target_minor)}</small></li>)}</ul> : <p className="empty">Укажите, на что хотите накопить.</p>}
      </ReadState></Panel>
      <Panel className="dashboard-recent" title="Последние операции" action={<Link href="/app/transactions">К операциям ↗</Link>}><ReadState {...tx}>
        {tx.data?.items.length ? <ul className="activity-list">{tx.data.items.map(row => <li key={row.id}><Link href={"/app/transactions/" + row.id}><span>{row.merchant || row.description || "Операция"}<small>{formatDay(row.operation_date)}</small></span><strong>{money(row.amount_minor)}</strong></Link></li>)}</ul> : <p className="empty">Операций пока нет. Начните с первой покупки или дохода.</p>}
      </ReadState></Panel>
      <Panel className="dashboard-signals" title="На что обратить внимание" action={<Link href="/app/assistant">Помощник ↗</Link>}>
        <div className="signal-list">
          <Link href="/app/analytics/forecast"><span>Прогноз расходов</span><strong>{forecast.data?.predicted_minor == null ? "Открыть прогноз" : money(forecast.data.predicted_minor)}</strong></Link>
          <Link href="/app/analytics/anomalies"><span>Аномалии</span><strong>{anomalies.data?.items.length ? anomalies.data.items[0].explanation : "Проверить"}</strong></Link>
          <Link href="/app/analytics/recommendations"><span>Рекомендации</span><strong>{recs.data?.length ? recs.data[0].text : "Открыть"}</strong></Link>
        </div>
        <button className="quiet" disabled={thinking} onClick={async () => {
          setThinking(true);
          try {
            const result = await api<{ answer: string }>(base + "/assistant/questions", json("POST", { question: "Кратко объясни состояние бюджета семьи за текущий месяц." }));
            setAi(result.answer);
          } catch (error) { notify((error as Error).message, "error"); }
          finally { setThinking(false); }
        }}>{thinking ? "Готовим обзор…" : "Обзор текущего месяца от помощника"}</button>
        {ai && <p className="notice" role="status">{ai}</p>}
      </Panel>
    </div>
  </div>;
}

function nextMonth() {
  const [year, month] = today().split("-").map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
}

const percent = (value: number | null) => value == null ? "—" :
  value.toLocaleString("ru-BY", { style: "percent", maximumFractionDigits: 1 });

function ForecastValue({ label, point, lower, upper, level }: {
  label: string; point: number; lower: number | null; upper: number | null; level: number | null;
}) {
  return <article><h3>{label}</h3><strong>{money(point)}</strong>
    <p className="muted">{lower != null && upper != null
      ? `Интервал ${percent(level)} · ${money(lower)} – ${money(upper)}`
      : "Для оценки интервала пока мало истории."}</p>
  </article>;
}

function ForecastResult({ data, categories }: { data: Forecast; categories: Category[] }) {
  if (data.predicted_minor == null)
    return <p className="empty">{data.availability === "insufficient_history"
      ? "Нужно не менее трёх подтверждённых месяцев подряд." : "Прогноз пока не рассчитан."}</p>;
  const names = new Map(categories.map(category => [category.id, category.name]));
  return <>
    {data.availability === "stale" && <p role="status" className="muted">Операции изменились. Обновите прогноз.</p>}
    <div className="rows forecast-values">
      <ForecastValue label="Расходы" point={data.predicted_minor} lower={data.lower_minor} upper={data.upper_minor} level={data.interval_level}/>
      {data.predicted_income_minor != null && <ForecastValue label="Доходы" point={data.predicted_income_minor}
        lower={data.income_lower_minor} upper={data.income_upper_minor} level={data.interval_level}/>}
    </div>
    {data.history_start && data.history_end && <p className="muted">История · {data.history_start.slice(0, 7)} — {data.history_end.slice(0, 7)}</p>}
    {data.evaluation && <details>
      <summary>Качество прогноза на прошлых месяцах</summary>
      <div className="table-wrap"><table>
        <thead><tr><th>Ряд</th><th>Месяцы проверки</th><th>MAE</th><th>RMSE</th><th>WAPE</th><th>Покрытие интервалом</th></tr></thead>
        <tbody>{Object.entries(data.evaluation).map(([key, { metrics }]) => {
          const result = metrics.rolling_selected;
          return result && <tr key={key}>
            <th scope="row">{key === "expenses" ? "Расходы" : key === "income" ? "Доходы" : names.get(key) ?? "Категория"}</th>
            <td>{result.origins}</td><td>{result.mae_minor == null ? "—" : money(Math.round(result.mae_minor))}</td>
            <td>{result.rmse_minor == null ? "—" : money(Math.round(result.rmse_minor))}</td><td>{percent(result.wape)}</td>
            <td>{percent(result.interval_coverage)}{result.interval_origins > 0 ? " · " + result.interval_origins : ""}</td>
          </tr>;
        })}</tbody>
      </table></div>
    </details>}
  </>;
}

export function Analytics({ base, section, notify }: ScreenProps) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [revision, setRevision] = useState(0);
  const { ref: analyticStage, expanded, toggle: fullscreen } = useFullscreen<HTMLElement>();
  const sub = section[1] ?? "expenses";
  const categories = useRead<Metric[]>(sub === "expenses" ? base + "/analytics/categories?" + new URLSearchParams(monthPeriod(month)) : null, 0, true);
  const categoryNames = useRead<Category[]>(sub === "forecast" ? base + "/categories" : null);
  const forecast = useRead<Forecast>(sub === "forecast" ? base + "/forecasts?month=" + nextMonth() : null, revision);
  const anomalies = useRead<Page<Anomaly>>(sub === "anomalies" ? base + "/anomalies" : null, revision);
  const recs = useRead<Recommendation[]>(sub === "recommendations" ? base + "/recommendations" : null, revision);
  const comparison = useRead<{ available: boolean; cohort_size?: number; expense_median_minor?: number; message?: string }>(sub === "comparison" ? base + "/comparisons" : null);
  async function action(path: string, data: unknown) {
    try { await api(base + path, json("PUT", data)); setRevision(v => v + 1); notify("Обратная связь сохранена."); }
    catch (error) { notify((error as Error).message, "error"); }
  }

  return <section className="analytic-stage" aria-label="Аналитика домохозяйства" ref={analyticStage} data-expanded={expanded}>
    <div className="analytic-toolbar">
    <div className="tabs" aria-label="Аналитика">{Object.entries({ expenses: "Расходы", forecast: "Прогноз", anomalies: "Аномалии", recommendations: "Рекомендации", comparison: "Сравнение" }).map(([key, title]) => <Link key={key} href={"/app/analytics/" + key} aria-current={sub === key ? "page" : undefined}>{title}</Link>)}</div>
    <button className="quiet" type="button" onClick={fullscreen}><IconArrowsMaximize size={17}/>
      {expanded ? "Выйти из полноэкранной аналитики" : "Развернуть аналитику"}</button>
    </div>
    {sub === "expenses" && <><Panel title="Структура расходов" spotlight><PeriodPicker month={month} onChange={setMonth}/><ReadState pending={categories.pending && !categories.data} error={categories.error}>
      <Orbit data={categories.data ?? []} month={month} pending={categories.pending}/>
      <details className="plot-table"><summary>Чистые расходы по категориям</summary><CategoryChart data={categories.data ?? []} month={month}/></details>
    </ReadState></Panel><Panel className="analytics-landscape" title="Расходы по категориям и месяцам" spotlight><Landscape base={base} end={month}/></Panel></>}
    {sub === "forecast" && <Panel title="Прогноз на следующий месяц" spotlight action={<button className="quiet" onClick={async () => {
      try { await api(base + "/forecasts/recalculate", json("POST", {})); notify("Прогноз пересчитан.", "info"); setRevision(n => n + 1); }
      catch (error) { notify((error as Error).message, "error"); }
    }}>Пересчитать</button>}><ReadState {...forecast}>
      {forecast.data && <><Horizon base={base} forecast={forecast.data} end={today().slice(0, 7)}/><ForecastResult data={forecast.data} categories={categoryNames.data ?? []}/></>}
    </ReadState></Panel>}
    {sub === "anomalies" && <Panel title="Необычные операции"><ReadState {...anomalies}>{anomalies.data?.items.length ? <div className="rows">{anomalies.data.items.map(row => <article key={row.id}><h3>{row.explanation}</h3><p className="muted">{row.rule_code === "expense_isolation_v2" ? "Обнаружено ML-моделью" : "Статистическое отклонение"}</p><p>{money(row.actual_minor)} · ориентир {money(row.baseline_minor)}</p><div className="button-row">{row.transaction_id && <Link href={"/app/transactions/" + row.transaction_id}>Операция</Link>}<button className="quiet" onClick={() => action("/anomalies/" + row.id + "/feedback", { label: "expected" })}>Это ожидаемо</button><button className="quiet" onClick={() => action("/anomalies/" + row.id + "/feedback", { label: "useful" })}>Полезно</button></div></article>)}</div> : <p className="empty">Активных аномалий нет.</p>}</ReadState></Panel>}
    {sub === "recommendations" && <Panel title="Рекомендации"><ReadState {...recs}>{recs.data?.length ? <div className="rows">{recs.data.map(row => <article key={row.id}><p>{row.text}</p><div className="button-row"><button className="quiet" onClick={() => action("/recommendations/" + row.id + "/feedback", { action: "useful" })}>Полезно</button><button className="quiet" onClick={() => action("/recommendations/" + row.id + "/feedback", { action: "hidden" })}>Скрыть</button></div></article>)}</div> : <p className="empty">Новые рекомендации пока не сформированы.</p>}</ReadState></Panel>}
    {sub === "comparison" && <Panel title="Сравнение с похожими семьями"><ReadState {...comparison}>{comparison.data?.available ? <p>Группа: {comparison.data.cohort_size} семей. Медиана расходов {money(comparison.data.expense_median_minor ?? 0)}.</p> : <p className="empty">{comparison.data?.message ?? "Для сравнения требуется согласие и достаточный размер группы."}</p>}</ReadState></Panel>}
  </section>;
}
