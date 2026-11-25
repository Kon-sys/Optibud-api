import Link from "next/link";
import { Brand } from "@/src/ui/auth";

export default function Home() {
  return <main className="landing">
    <header><Brand /><nav aria-label="Аккаунт"><Link href="/login">Войти</Link><Link className="button" href="/register">Создать аккаунт</Link></nav></header>
    <section className="welcome">
      <div><h1>Семейный бюджет <em>под контролем.</em></h1><p>Ведите общий учёт, планируйте накопления и разбирайтесь, как меняются расходы семьи.</p>
      <Link className="button" href="/app">Открыть OptiBud <span aria-hidden="true">↗</span></Link></div>
      <div className="welcome-art" aria-label="Операции, бюджет и накопления">
        <span className="orbit orbit-one"/><span className="orbit orbit-two"/><span className="orbit orbit-three"/>
        <span className="art-text art-a">Операции</span><span className="art-text art-b">Бюджет</span><span className="art-text art-c">Цели</span>
      </div>
    </section>
    <footer><Link href="/privacy">Конфиденциальность</Link><Link href="/terms">Условия использования</Link></footer>
  </main>;
}
