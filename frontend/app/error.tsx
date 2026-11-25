"use client";

export default function ErrorView({ reset }: { reset: () => void }) {
  return <main className="auth-frame"><h1>Не удалось открыть страницу</h1><button onClick={reset}>Повторить</button></main>;
}
