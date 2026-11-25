"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, toForm } from "./api";

export function useRead<T>(path: string | null, revision = 0, retain = false) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: Error }>();
  const key = path + ":" + revision;
  useEffect(() => {
    if (!path) return;
    const signal = new AbortController();
    api<T>(path, { signal: signal.signal }).then(data => setResult({ key, data }), (error: Error) => {
      if (!signal.signal.aborted) setResult({ key, error });
    });
    return () => signal.abort();
  }, [path, key]);
  if (result?.key === key) return { ...result, pending: false };
  const previous = retain && path && result?.key.slice(0, result.key.lastIndexOf(":")).split("?")[0] === path.split("?")[0] ? result.data : undefined;
  return { data: previous, error: undefined, pending: Boolean(path) };
}

export function ReadState({ pending, error, children }: { pending: boolean; error?: Error; children: ReactNode }) {
  if (error) return <p className="notice error" role="alert">{error.message}</p>;
  if (pending) return <div className="skeleton" aria-busy="true" aria-label="Загрузка данных"/>;
  return children;
}

export function ActionForm({ onSubmit, children, label = "Сохранить", className = "" }: {
  onSubmit: (data: FormData) => Promise<void>;
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = toForm(event.currentTarget);
    setPending(true);
    setError("");
    try { await onSubmit(data); }
    catch (e) { setError((e as Error).message); }
    finally { setPending(false); }
  }
  return <form className={className} onSubmit={submit}>
    {children}
    {error && <p className="notice error" role="alert">{error}</p>}
    <button disabled={pending} type="submit">{pending ? "Подождите…" : label}</button>
  </form>;
}

export function Panel({ title, action, children, className = "", spotlight = false }: { spotlight?: boolean; title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={"panel " + className} data-spotlight={spotlight ? "" : undefined}><div className="panel-head"><h2>{title}</h2>{action}</div>{children}</section>;
}
