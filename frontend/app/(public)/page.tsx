import Image from "next/image";
import Link from "next/link";
import { IconArrowUpRight, IconChartArcs, IconTargetArrow, IconUsersGroup } from "@tabler/icons-react";
import { Brand } from "@/src/ui/auth";
import { PublicSignature } from "@/src/ui/immersive/charts";

export default function Home() {
  return <main className="landing immersive-landing">
    <header><Brand/><nav aria-label="Аккаунт"><Link href="/login">Войти</Link><Link className="button" href="/register">Создать аккаунт</Link></nav></header>
    <section className="landing-hero">
      <div className="landing-copy">
        <h1>Семейные финансы <em>в фокусе</em></h1>
        <p>Управляйте общим бюджетом, исследуйте расходы и планируйте накопления в одном пространстве.</p>
        <Link className="button" href="/app">Открыть OptiBud <IconArrowUpRight size={20}/></Link>
      </div>
      <PublicSignature/>
    </section>
    <section className="landing-product" aria-labelledby="preview-title">
      <div>
        <h2 id="preview-title">Вся картина бюджета</h2>
        <p>От одной операции до структуры расходов за месяц. Суммы на графиках можно открыть вплоть до записей в журнале.</p>
        <Image src="/optibud-preview.jpg" alt="Рабочий экран обзора OptiBud с балансом и графиками демонстрационной семьи" width={1440} height={900} sizes="(max-width: 780px) 92vw, 1120px"/>
      </div>
    </section>
    <section className="landing-benefits" aria-label="Возможности">
      <article><IconUsersGroup aria-hidden="true"/><h3>Общий учёт</h3><p>Доходы, расходы и лимиты в одном семейном бюджете.</p></article>
      <article><IconChartArcs aria-hidden="true"/><h3>Аналитика и прогноз</h3><p>Интерактивные графики, отклонения и диапазон будущих расходов.</p></article>
      <article><IconTargetArrow aria-hidden="true"/><h3>Цели накопления</h3><p>Срок, текущий прогресс и рекомендуемый взнос.</p></article>
    </section>
    <footer><Link href="/privacy">Конфиденциальность</Link><Link href="/terms">Условия использования</Link></footer>
  </main>;
}
