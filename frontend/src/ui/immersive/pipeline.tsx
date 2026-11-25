"use client";

import { useState } from "react";
import { IconBox, IconBrain, IconDatabase, IconLayersIntersect, IconStack2, IconTimeline, IconTransform, IconWaveSine } from "@tabler/icons-react";
import { AnimatedNumber } from "./motion";

const nodes = [
  { name: "PostgreSQL", Icon: IconDatabase, service: "PostgreSQL", stat: null, note: "Журнал операций семьи. Операция и сообщение Outbox записываются одной транзакцией." },
  { name: "Outbox", Icon: IconStack2, service: "Outbox", stat: null, note: "Worker публикует события и отмечает доставку после подтверждения брокера." },
  { name: "Kafka", Icon: IconWaveSine, service: "Kafka", stat: "events", note: "Брокер хранит журнал сообщений. Ключ партиционирования – псевдоним домохозяйства." },
  { name: "Spark", Icon: IconTransform, service: "Spark Streaming", stat: "rows_per_second", note: "Spark проверяет вход, устраняет повторы и сохраняет позицию чтения в checkpoint." },
  { name: "Bronze", Icon: IconBox, service: null, stat: "bronze_rows", note: "Полученные исходные события в Parquet. Здесь можно увидеть повторную доставку." },
  { name: "Silver", Icon: IconLayersIntersect, service: null, stat: "silver_rows", note: "Актуальные версии операций. Удалённые операции исключены." },
  { name: "Gold", Icon: IconTimeline, service: null, stat: "gold_rows", note: "Месячные агрегаты по семье и категории возвращаются в Backend." },
  { name: "ML", Icon: IconBrain, service: "ML", stat: null, note: "Подготовленные данные используются при обучении. Прогноз получает месячные ряды через Backend." },
] as const;

const number = (value: number) => value.toLocaleString("ru-BY", { maximumFractionDigits: 2 });

export function PipelineMap({ services, latest, last }: {
  services: Record<string, string>;
  latest: Record<string, unknown> | null | undefined;
  last: string | null;
}) {
  const [selected, select] = useState<number>(3);
  const node = nodes[selected];
  const value = node.stat ? latest?.[node.stat] : null;
  const status = node.service ? services[node.service] : null;
  return <div className="pipeline-map">
    <p className="muted">Схема архитектуры. Импульсы иллюстрируют маршрут, числа взяты из последней обработки.</p>
    <ol className="pipeline-nodes" aria-label="Компоненты аналитического конвейера">{nodes.map(({ name, Icon, service }, index) => {
      const state = service ? services[service] : null;
      const unavailable = state === "недоступен" || state === "нет свежего сигнала";
      return <li key={name} style={{ "--node": index } as React.CSSProperties}>
        <button type="button" aria-pressed={selected === index} onClick={() => select(index)}>
          <Icon size={25} stroke={1.6}/><span>{name}</span>{state && <i className="pipeline-dot" data-off={unavailable}/>}
        </button></li>;
    })}</ol>
    <div className="pipeline-inspector" aria-live="polite"><div><h3>{node.name}</h3><p>{node.note}</p></div><div>
      {status && <span>{status}</span>}{typeof value === "number" && <strong><AnimatedNumber value={value} format={number}/>{node.stat === "rows_per_second" ? " строк/с" : node.stat === "events" ? " событий" : " строк"}</strong>}
      {last && <small>Снимок {new Date(last).toLocaleString("ru-BY")}</small>}
    </div></div>
  </div>;
}
