import Link from "next/link";

export default function NotFound() {
  return <main className="auth-frame"><h1>Страница не найдена</h1><Link className="button" href="/app">Открыть обзор</Link></main>;
}
