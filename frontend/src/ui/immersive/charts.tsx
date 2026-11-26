"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconArrowsMaximize, IconBox, IconMinus, IconPlus, IconRotateClockwise } from "@tabler/icons-react";
import { money } from "../api";
import { ReadState, useRead } from "../common";
import type { Forecast, Metric, MonthlyPoint } from "../types";
import { AnimatedNumber, useDemo, useFullscreen } from "./motion";
import type { PlotDatum, PlotKind } from "./scene-types";

const Scene = dynamic(() => import("./scene"), {
  ssr: false,
  loading: () => <p className="spatial-loading" role="status">Загружаем 3D…</p>,
});
const palette = ["#4cd5a6", "#82c8ff", "#a89af6", "#f2bd78", "#48c8c7", "#f192a5", "#9ad483", "#e09ceb"];
const monthLabel = new Intl.DateTimeFormat("ru-BY", { month: "short", year: "numeric", timeZone: "UTC" });
const shortMonth = new Intl.DateTimeFormat("ru-BY", { month: "short", timeZone: "UTC" });
const percent = new Intl.NumberFormat("ru-BY", { style: "percent", maximumFractionDigits: 2 });
const signature: PlotDatum[] = [];
const noSelect = () => {};

export function labelMonth(month: string) {
  return monthLabel.format(new Date(month + "-01T12:00:00Z"));
}

function categoryColor(key: string) {
  let index = 0;
  for (const character of key) index = (index * 31 + character.charCodeAt(0)) >>> 0;
  return palette[index % palette.length];
}

function useVisible() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "140px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}

function Plot({ kind, data, selected, onSelect, center, flat }: {
  kind: Exclude<PlotKind, "signature">;
  data: PlotDatum[];
  selected: string | null;
  onSelect: (id: string) => void;
  center?: ReactNode;
  flat: ReactNode;
}) {
  const [preference, setMode] = useState<"2D" | "3D" | null>(null);
  const demo = useDemo();
  const [failed, setFailed] = useState(false);
  const [reset, setReset] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [mobileRotate, setMobileRotate] = useState(false);
  const [coarse, setCoarse] = useState(false);
  const { ref, visible } = useVisible();
  const { ref: root, expanded, toggle: fullscreen } = useFullscreen<HTMLDivElement>();
  useEffect(() => {
    const input = matchMedia("(pointer: coarse)");
    const update = () => setCoarse(input.matches);
    update();
    input.addEventListener("change", update);
    return () => {
      input.removeEventListener("change", update);
    };
  }, []);
  const resetCamera = () => { setZoom(1); setReset(n => n + 1); };
  const hasValues = data.some(item => item.value !== 0);
  const space = !failed && hasValues && (preference === "3D" || (preference === null && demo && kind === "orbit" && !coarse));
  return <div className="plot" ref={root} data-expanded={expanded}>
    <div className="plot-tools">
      <div className="plot-toggle" role="group" aria-label="Отображение графика">
        <button type="button" aria-pressed={!space} onClick={() => setMode("2D")}>2D</button>
        <button type="button" aria-pressed={space} disabled={failed || !hasValues}
          onClick={() => setMode("3D")}><IconBox size={14}/>3D</button>
      </div>
      <div className="plot-actions">
        {space && <>
          {coarse && <button type="button" aria-pressed={mobileRotate} onClick={() => setMobileRotate(value => !value)}>Вращение</button>}
          <button type="button" aria-label="Отдалить" onClick={() => setZoom(value => Math.max(.66, value - .17))}><IconMinus size={17}/></button>
          <button type="button" aria-label="Приблизить" onClick={() => setZoom(value => Math.min(2.1, value + .17))}><IconPlus size={17}/></button>
          <button type="button" aria-label="Сбросить камеру" onClick={resetCamera}><IconRotateClockwise size={17}/></button>
        </>}
        <button type="button" aria-label={expanded ? "Выйти из полноэкранного режима" : "Развернуть график"} onClick={fullscreen}><IconArrowsMaximize size={17}/></button>
      </div>
    </div>
    {failed && <p className="plot-status" role="status">WebGL недоступен. Открыт двумерный график.</p>}
    <div ref={ref}>{space ? <div className="plot-space">
      {(visible || expanded) && <Scene kind={kind} data={data} selected={selected} reset={reset} zoom={zoom}
        controls={!coarse || mobileRotate} pinch={coarse} onSelect={onSelect} onUnavailable={() => { setFailed(true); setMode("2D"); }}/>}
      {center}
    </div> : flat}</div>
    {space && <p className="plot-status">{coarse ? (mobileRotate ? "Перетащите или сведите пальцы для изменения вида." : "Включите вращение для управления сценой жестом.") : "Перетащите сцену, чтобы изменить угол обзора."}</p>}
  </div>;
}

export function PublicSignature() {
  const { ref, visible } = useVisible();
  const [off, setOff] = useState(false);
  const limited = typeof navigator !== "undefined" &&
    (navigator.hardwareConcurrency < 4 || ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) < 4);
  return <div className="brand-signature" ref={ref}>
    {visible && !off && !limited && <Scene kind="signature" data={signature} selected={null} reset={0} zoom={1.15}
      controls={visible && typeof window !== "undefined" && matchMedia("(pointer: fine)").matches} onSelect={noSelect} onUnavailable={() => setOff(true)} />}
    <span className="signature-text">OptiBud</span>
  </div>;
}

export function Orbit({ data, month, pending = false }: { data: Metric[]; month: string; pending?: boolean }) {
  const [requested, setSelected] = useState<string | null>(null);
  const parts = useMemo(() => data.filter(row => row.gross_expense_minor > 0).map((row, index) => ({
    id: row.category_id ?? "uncategorized", label: row.category_name ?? "Без категории", color: palette[index % palette.length],
    value: row.gross_expense_minor,
  })), [data]);
  if (!parts.length) return <p className="empty">За этот месяц валовых расходов нет.</p>;
  const selected = parts.find(row => row.id === requested);
  const total = parts.reduce((sum, row) => sum + row.value, 0);
  const colors = parts.reduce<{ end: number; stops: string[] }>((geometry, part) => {
    const end = geometry.end + part.value / total * 100;
    return { end, stops: [...geometry.stops, `${part.color} ${geometry.end}% ${end}%`] };
  }, { end: 0, stops: [] }).stops;
  const center = <div className="orbit-value"><span>{selected?.label ?? "Валовые расходы"}</span>
    <strong><AnimatedNumber value={selected?.value ?? total}/></strong>{selected && <small>{percent.format(selected.value / total)} от суммы</small>}</div>;
  return <>
    <Plot kind="orbit" data={parts} selected={selected?.id ?? null} onSelect={setSelected} center={center}
      flat={<div className="orbit-flat"><div className="orbit-ring" style={{ background: "conic-gradient(" + colors.join(", ") + ")" }}/>{center}</div>}/>
    <ul className="orbit-legend" aria-label="Категории расходов">
      {parts.map(part => <li key={part.id}><button type="button" aria-pressed={selected?.id === part.id}
        onClick={() => setSelected(selected?.id === part.id ? null : part.id)}>
        <i style={{ background: part.color }}/><span>{part.label}<small>{percent.format(part.value / total)}</small></span><strong>{money(part.value)}</strong>
      </button></li>)}
    </ul>
    {selected && !pending && selected.id !== "uncategorized" && <Link className="plot-detail-link" href={"/app/transactions?" + new URLSearchParams({ month, category_id: selected.id })}>Операции категории «{selected.label}»</Link>}
  </>;
}

type HistoryProps = { base: string; end: string };

function Bars({ data, labels, selected, onSelect }: { data: PlotDatum[]; labels: string[]; selected: string | null; onSelect: (id: string) => void }) {
  const maximum = Math.max(1, ...data.map(item => item.value));
  const minimum = Math.min(0, ...data.map(item => item.value));
  const range = maximum - minimum;
  const columns = labels.map((label, index) => ({ label, items: data.filter(item => item.column === index) }));
  return <div className="monthly-flat" aria-label="Доходы и расходы по месяцам" style={{ "--chart-zero": -100 * minimum / range + "%" } as React.CSSProperties}>
    {columns.map(({ label, items }) => <div className="monthly-column" key={label}>
      <div className="monthly-pair">{items.map(item => <button type="button" key={item.id} aria-pressed={selected === item.id}
        aria-label={item.label + ", " + money(item.value)} data-negative={item.value < 0} data-zero={item.value === 0} title={item.label + " · " + money(item.value)}
        style={{ "--bar-color": item.color, "--bar-scale": Math.abs(item.value) / range } as React.CSSProperties}
        onClick={() => onSelect(item.id)}><i/></button>)}</div>
      <small>{label}</small>
    </div>)}
  </div>;
}

export function Skyline({ base, end }: HistoryProps) {
  const [months, setMonths] = useState(6);
  const [requested, select] = useState<string | null>(null);
  const result = useRead<MonthlyPoint[]>(base + "/analytics/monthly?" + new URLSearchParams({ end, months: String(months) }), 0, true);
  const rows = result.data;
  const data = useMemo(() => (rows ?? []).flatMap((row, column) => [
    { id: row.month + ":income", label: "Доходы, " + labelMonth(row.month), value: row.income_minor, color: "#45cba0", row: 0, column },
    { id: row.month + ":expense", label: "Чистые расходы, " + labelMonth(row.month), value: row.net_expense_minor, color: "#91aafc", row: 1, column },
  ]), [rows]);
  const selected = data.find(row => row.id === requested);
  return <><div className="chart-subbar"><span><i/> Доходы <i/> Чистые расходы</span>
    <label className="inline">Период<select value={months} onChange={event => setMonths(Number(event.target.value))}><option value={6}>6 месяцев</option><option value={12}>12 месяцев</option></select></label>
  </div><ReadState pending={result.pending && !rows} error={result.error}>{rows?.length ? <>
    <Plot kind="skyline" data={data} selected={selected?.id ?? null} onSelect={select}
      flat={<Bars data={data} labels={rows.map(row => shortMonth.format(new Date(row.month + "-01T12:00:00Z")))}
        selected={selected?.id ?? null} onSelect={select}/>}/>
    {selected && <p className="plot-inspector" aria-live="polite"><span>{selected.label}</span><strong>{money(selected.value)}</strong>
      <Link href={"/app/transactions?month=" + selected.id.slice(0, 7)}>Операции месяца</Link></p>}
    <details className="plot-table"><summary>Данные по месяцам</summary><div className="table-wrap"><table>
      <thead><tr><th>Месяц</th><th>Доходы</th><th>Чистые расходы</th></tr></thead><tbody>{rows.map(row => <tr key={row.month}>
        <th scope="row">{labelMonth(row.month)}</th><td>{money(row.income_minor)}</td><td>{money(row.net_expense_minor)}</td>
      </tr>)}</tbody></table></div></details>
  </> : <p className="empty">Нет истории операций.</p>}</ReadState></>;
}

const uncategorized = "uncategorized";

function mapLandscape(rows: MonthlyPoint[]) {
  const categories = new Map<string, { label: string; magnitude: number }>();
  for (const row of rows) for (const item of row.categories) {
    const key = item.category_id ?? uncategorized;
    categories.set(key, { label: item.category_name ?? "Без категории",
      magnitude: (categories.get(key)?.magnitude ?? 0) + Math.abs(item.net_expense_minor) });
  }
  const ranked = [...categories].sort((a, b) => b[1].magnitude - a[1].magnitude);
  const entries = ranked.flatMap(([id, category], row) => rows.map((period, column) => {
    const entry = period.categories.find(item => (item.category_id ?? uncategorized) === id);
    const prior = rows[column - 1]?.categories.find(item => (item.category_id ?? uncategorized) === id);
    const value = entry?.net_expense_minor ?? 0;
    return { id: period.month + ":" + id, category: id, month: period.month, label: category.label, value, row, column,
      operations: entry?.operations ?? 0, difference: column ? value - (prior?.net_expense_minor ?? 0) : null, color: categoryColor(id) };
  }));
  return { ranked, entries };
}

export function Landscape({ base, end }: HistoryProps) {
  const [months, setMonths] = useState(6);
  const [requested, select] = useState<string | null>(null);
  const result = useRead<MonthlyPoint[]>(base + "/analytics/monthly?" + new URLSearchParams({ end, months: String(months) }), 0, true);
  const rows = result.data;
  const { ranked, entries } = useMemo(() => mapLandscape(rows ?? []), [rows]);
  const mesh = useMemo(() => entries.filter(item => item.row < 10), [entries]);
  const selected = entries.find(item => item.id === requested);
  const peak = Math.max(1, ...entries.map(item => Math.abs(item.value)));
  return <><div className="chart-subbar"><span>Чистые расходы, включая возвраты</span>
    <label className="inline">Период<select value={months} onChange={event => setMonths(Number(event.target.value))}><option value={6}>6 месяцев</option><option value={12}>12 месяцев</option></select></label>
  </div><ReadState pending={result.pending && !rows} error={result.error}>{ranked.length ? <>
    <Plot kind="landscape" data={mesh} selected={selected?.id ?? null} onSelect={select} flat={
      <div className="table-wrap heatmap"><table><thead><tr><th scope="col">Категория</th>{rows?.map(row =>
        <th scope="col" key={row.month}>{labelMonth(row.month)}</th>)}</tr></thead>
        <tbody>{ranked.map(([id, category]) => <tr key={id}><th scope="row">{category.label}</th>
          {entries.filter(item => item.category === id).map(item => <td key={item.id}>
            <button type="button" aria-label={item.label + ", " + labelMonth(item.month) + ", " + money(item.value)}
              aria-pressed={item.id === selected?.id} style={{ "--intensity": Math.abs(item.value) / peak } as React.CSSProperties}
              onClick={() => select(item.id)}>{money(item.value)}</button>
          </td>)}</tr>)}</tbody></table></div>
    }/>
    {ranked.length > 10 && <p className="plot-status">В 3D показаны 10 крупнейших категорий. Полный список доступен в 2D.</p>}
    <p className="plot-status">Время вдоль ряда, категории по глубине, сумма по высоте.</p><div className="landscape-key">{ranked.slice(0, 10).map(([id, category]) =>
      <span key={id}><i style={{ background: categoryColor(id) }}/>{category.label}</span>)}</div>
    {selected && <div className="plot-inspector" aria-live="polite"><span>{selected.label} · {labelMonth(selected.month)}</span><strong>{money(selected.value)}</strong>
      <span>Операций {selected.operations}{selected.difference != null && ` · к прошлому месяцу ${selected.difference > 0 ? "+" : ""}${money(selected.difference)}`}</span></div>}
  </> : <p className="empty">За этот период операций по расходам нет.</p>}</ReadState></>;
}

export function Horizon({ base, forecast, end }: { base: string; forecast: Forecast; end: string }) {
  const [series, setSeries] = useState<"expenses" | "income">("expenses");
  const [active, setActive] = useState<number | null>(null);
  const result = useRead<MonthlyPoint[]>(base + "/analytics/monthly?" + new URLSearchParams({ end, months: "8" }));
  const expense = series === "expenses";
  const rows = result.data;
  const prediction = expense ? forecast.predicted_minor : forecast.predicted_income_minor;
  const lower = expense ? forecast.lower_minor : forecast.income_lower_minor;
  const upper = expense ? forecast.upper_minor : forecast.income_upper_minor;
  if (prediction == null) return null;
  const history = (rows ?? []).map(row => expense ? row.net_expense_minor : row.income_minor);
  const max = Math.max(1, ...history, prediction, upper ?? 0);
  const min = Math.min(0, ...history, lower ?? 0);
  const y = (value: number) => 198 - 166 * (value - min) / (max - min);
  const x = (index: number) => 36 + index * 588 / Math.max(1, history.length);
  const xNow = x(history.length - 1);
  const xNext = x(history.length);
  const line = history.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  const index = active ?? history.length;
  const label = index < history.length && rows ? labelMonth(rows[index].month) : labelMonth(forecast.target_month.slice(0, 7));
  return <div className="horizon">
    <div className="plot-toggle" role="group" aria-label="Ряд прогноза"><button type="button" aria-pressed={expense} onClick={() => setSeries("expenses")}>Расходы</button>
      <button type="button" aria-pressed={!expense} onClick={() => setSeries("income")} disabled={forecast.predicted_income_minor == null}>Доходы</button></div>
    <ReadState {...result}>{history.length > 0 && <><svg className="horizon-chart" viewBox="0 0 670 224" aria-hidden="true">
      {[32, 87, 142, 198].map(position => <line key={position} x1="24" y1={position} x2="650" y2={position} className="horizon-grid"/>)}
      <rect x={xNow} y={16} width={650 - xNow} height={182} className="horizon-future"/>
      <polyline points={line} className="horizon-history"/>
      <line x1={xNow} y1="16" x2={xNow} y2="199" className="horizon-now"/>
      {lower != null && upper != null && <g className="horizon-interval" data-lower={lower} data-upper={upper}>
        <line x1={xNext} x2={xNext} y1={y(upper)} y2={y(lower)}/>
        {[lower, upper].map((boundary, n) => <line key={n} x1={xNext - 8} x2={xNext + 8} y1={y(boundary)} y2={y(boundary)}/>)}
      </g>}
      <line x1={xNow} y1={y(history.at(-1)!)} x2={xNext} y2={y(prediction)} className="horizon-projection"/>
      {[...history, prediction].map((value, pos) => <circle key={pos} cx={x(pos)} cy={y(value)} r={pos === index ? 6 : 3} className="horizon-point"
        onPointerEnter={() => setActive(pos)}/>)}
    </svg><div className="horizon-labels"><span>История</span><span>Текущий месяц · неполный</span><span>Прогноз</span></div>
    <div className="button-row horizon-months" aria-label="Точки графика">{rows?.map((row, pos) => <button key={row.month} type="button" aria-pressed={pos === index}
      onClick={() => setActive(pos)}>{shortMonth.format(new Date(row.month + "-01T12:00:00Z"))}</button>)}
      <button type="button" aria-pressed={index === history.length} onClick={() => setActive(history.length)}>Прогноз</button></div>
    <p className="plot-inspector" aria-live="polite"><span>{label}</span><strong>{money(history[index] ?? prediction)}</strong>
      {index === history.length && lower != null && upper != null && <span>{money(lower)} – {money(upper)}</span>}</p></>}</ReadState>
  </div>;
}
