"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { IconSparkles } from "@tabler/icons-react";
import { api, json, money } from "./api";
import { ActionForm, Panel, ReadState, useRead } from "./common";
import type { Page, Profile } from "./types";
import { AnimatedNumber, DemoSwitch, type Notice } from "./immersive/motion";
import { PipelineMap } from "./immersive/pipeline";
import type { ScreenProps } from "./workspace";

type Notify = { notify: Notice };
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
      catch (error) { notify((error as Error).message, "error"); }
    }}>{c.enabled ? "Отключить" : "Разрешить"}</button></div>)}</div></ReadState></Panel>
    <Panel title="Активные сеансы"><ReadState {...sessions}><ul className="activity-list">{sessions.data?.map(row => <li key={row.id} className="member-row"><span>{row.device_label ?? "Браузер"}<small>{row.current ? "Текущий сеанс" : new Date(row.created_at).toLocaleString("ru-BY")}</small></span>{!row.current && <button className="quiet" onClick={async () => {
      try { await api("/sessions/" + row.id, { method: "DELETE" }); setRevision(n => n + 1); }
      catch (error) { notify((error as Error).message, "error"); }
    }}>Завершить</button>}</li>)}</ul></ReadState></Panel>
    <Panel title="Интерфейс"><DemoSwitch/></Panel>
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
  const [phase, setPhase] = useState<"idle" | "thinking" | "answer" | "error">("idle");
  const coreState = { idle: "Готов к вопросу", thinking: "Готовим ответ…", answer: "Ответ готов", error: "Помощник временно недоступен" };
  return <Panel className="assistant-studio" title="Финансовый помощник" spotlight><div className="assistant-intro">
    <div className="assistant-core" data-phase={phase} aria-hidden="true"><i/><IconSparkles size={38} stroke={1.35}/></div>
    <div><strong role="status">{coreState[phase]}</strong><p className="muted">Спросите о бюджете, расходах или накоплениях. Проверенные показатели выводятся вместе с ответом.</p></div>
  </div>
    <div className="conversation" aria-live="polite">{messages.map(({ question, result }, i) => <article key={i}><h3>{question}</h3><p>{result.answer}</p>{result.facts.length > 0 && <dl className="assistant-facts">{result.facts.map(f => <div key={f.label}><dt>{f.label}</dt><dd>{money(f.amount_minor)}</dd></div>)}</dl>}</article>)}</div>
    <ActionForm label="Задать вопрос" className="entry-form" onSubmit={async data => {
      const question = String(data.get("question"));
      setPhase("thinking");
      try {
        const result = await api<AssistantAnswer>(base + "/assistant/questions", json("POST", { question, history: messages.slice(-3).map(m => m.question) }));
        setMessages(m => [...m, { question, result }]);
        setPhase(result.available ? "answer" : "error");
      } catch (error) {
        setPhase("error");
        throw error;
      }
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
    catch (error) { notify((error as Error).message, "error"); }
  }}>Прочитано</button>}</li>)}</ul> : <p className="empty">Новых уведомлений нет.</p>}</ReadState></Panel>;
}

type Run = { id: string; kind: string; status: string; statistics: Record<string, unknown> | null; created_at: string };
type Model = { name: string; version: string; trained_at: string; metrics: Record<string, unknown>; config: { source?: { synthetic?: boolean } } };
type System = { services: Record<string, string>; runs: Run[]; models: Model[]; last_stream_at: string | null; spark_heartbeat_at: string | null };

const dateTime = new Intl.DateTimeFormat("ru-BY", { dateStyle: "short", timeStyle: "short" });
const quantity = new Intl.NumberFormat("ru-BY", { maximumFractionDigits: 2 });
const percentage = new Intl.NumberFormat("ru-BY", { style: "percent", maximumFractionDigits: 1 });
const runLabels: Record<string, string> = { stream: "Поток", synthetic: "Пакетная обработка", train: "Обучение" };
const stateLabels: Record<string, string> = { complete: "Готово", failed: "Ошибка", running: "Выполняется", queued: "В очереди", pending: "В очереди" };
const modelLabels: Record<string, string> = { categorization: "Категоризация", isolation: "Isolation Forest", clusters: "Кластеризация" };
const runMetrics: [string, string, string?][] = [
  ["events", "Входные события"], ["bronze_rows", "Строки Bronze"], ["silver_rows", "Строки Silver"],
  ["gold_rows", "Агрегаты Gold"], ["duplicates", "Дубликаты"], ["rejected", "Отклонено"],
  ["seconds", "Обработка", " с"], ["rows_per_second", "Пропускная способность", " строк/с"],
  ["batch_seconds", "Весь пакет", " с"], ["batch_rows_per_second", "Весь пакет", " строк/с"],
  ["input_bytes", "Вход", " байт"], ["bronze_bytes", "Объём Bronze", " байт"],
  ["silver_bytes", "Объём Silver", " байт"], ["gold_bytes", "Объём Gold", " байт"],
];
const qualityMetrics: [string, string, boolean?][] = [
  ["accuracy", "Доля верных ответов", true], ["macro_f1", "Macro-F1"],
  ["precision", "Точность принятых прогнозов", true], ["coverage", "Покрытие", true],
  ["recall", "Полнота", true], ["f1", "F1"], ["silhouette", "Коэффициент силуэта"],
  ["davies_bouldin", "Дэвис — Болдин"], ["calinski_harabasz", "Калински — Харабаш"],
  ["stability_mean_ari", "Устойчивость (ARI)"],
];

function RunDetails({ run }: { run: Run }) {
  const stats = run.statistics ?? {};
  return <article><h3>{runLabels[run.kind] ?? run.kind} · {stateLabels[run.status] ?? run.status}</h3>
    <p className="muted">{dateTime.format(new Date(run.created_at))}</p>
    <dl className="admin-metrics">{runMetrics.map(([key, label, unit]) => {
      const value = stats[key];
      return typeof value === "number" && <div key={key}><dt>{label}</dt><dd><AnimatedNumber value={value} format={quantity.format}/>{unit}</dd></div>;
    })}</dl>
    {run.status === "failed" && typeof stats.error === "string" && <p role="status">{stats.error}</p>}
  </article>;
}

function ModelDetails({ model }: { model: Model }) {
  const measured = model.metrics.isolation_forest;
  const scores = measured && typeof measured === "object" ? { ...model.metrics, ...measured } : model.metrics;
  return <article><h3>{modelLabels[model.name] ?? model.name}</h3>
    <p className="muted">{model.version} · {dateTime.format(new Date(model.trained_at))}</p>
    <dl className="admin-metrics">{qualityMetrics.map(([key, label, percent]) => {
      const value = scores[key];
      return typeof value === "number" && <div key={key}><dt>{measured && key === "precision" ? "Точность" : label}</dt>
        <dd>{(percent ? percentage : quantity).format(value)}</dd></div>;
    })}</dl>
    <details><summary>Данные обучения и проверки</summary><pre>{JSON.stringify({ metrics: model.metrics, config: model.config }, null, 2)}</pre></details>
  </article>;
}

export function Admin({ notify }: Notify) {
  const [revision, setRevision] = useState(0);
  const status = useRead<System>("/admin/system", revision, true);
  const previous = useRef<{ lastStream: string | null; version: string; jobs: Set<string> } | null>(null);
  useEffect(() => {
    const interval = setInterval(() => { if (!document.hidden) setRevision(value => value + 1); }, 24000);
    return () => clearInterval(interval);
  }, []);
  useEffect(() => {
    if (status.pending || !status.data) return;
    const current = {
      lastStream: status.data.last_stream_at,
      version: status.data.models.map(model => model.version).sort().join(","),
      jobs: new Set(status.data.runs.filter(run => run.status === "complete" && run.kind !== "stream").map(run => run.id)),
    };
    const prior = previous.current;
    previous.current = current;
    if (!prior) return;
    if (current.version && current.version !== prior.version) notify("Версии ML-моделей обновлены.", "info");
    else if ([...current.jobs].some(id => !prior.jobs.has(id))) notify("Аналитическое задание завершено.", "info");
    else if (current.lastStream && current.lastStream !== prior.lastStream) notify("Spark обработал новый пакет событий.", "info");
  }, [status.pending, status.data, notify]);
  return <ReadState pending={status.pending && !status.data} error={status.error}>{status.data && <div className="dash-grid">
    <Panel className="pipeline-panel" title="Аналитический конвейер" spotlight>
      <PipelineMap services={status.data.services} latest={status.data.runs.find(run => run.kind === "stream")?.statistics} last={status.data.last_stream_at}/>
    </Panel>
    <Panel title="Состояние сервисов" action={<button className="quiet" onClick={() => setRevision(v => v + 1)}>Обновить</button>}><div className="signal-list">{Object.entries(status.data.services).map(([key, value]) => <div key={key}>{key}<strong>{value}</strong></div>)}
      <div>Последний сигнал Spark<strong>{status.data.spark_heartbeat_at ? dateTime.format(new Date(status.data.spark_heartbeat_at)) : "Ожидается"}</strong></div>
      <div>Последняя потоковая обработка<strong>{status.data.last_stream_at ? dateTime.format(new Date(status.data.last_stream_at)) : "Ожидается"}</strong></div>
    </div></Panel>
    <Panel title="Запустить обработку"><ActionForm label="Поставить задачу" onSubmit={async data => {
      await api("/admin/jobs", json("POST", { kind: data.get("kind"), count: Number(data.get("count")) }));
      setRevision(v => v + 1); notify("Задача принята.");
    }}><label>Задание<select name="kind"><option value="synthetic">Синтетический конвейер</option><option value="train">Обучение моделей</option></select></label><label>Количество записей<input name="count" type="number" min="1000" max="1000000" defaultValue="10000" required/></label></ActionForm></Panel>
    <Panel title="Последние обработки"><div className="rows">{status.data.runs.map(row => <RunDetails key={row.id} run={row}/>)}</div></Panel>
    <Panel title="Модели"><div className="rows">{status.data.models.map(model => <ModelDetails key={model.name} model={model}/>)}</div></Panel>
  </div>}</ReadState>;
}
