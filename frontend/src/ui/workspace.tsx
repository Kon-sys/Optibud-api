"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { IconActivity, IconBell, IconChartBar, IconHome, IconListDetails, IconMoon, IconSettings, IconSparkles, IconSun, IconTargetArrow, IconUsers } from "@tabler/icons-react";
import { api, ApiError, clearCsrf, json } from "./api";
import { Brand } from "./auth";
import { ActionForm, ReadState, useRead } from "./common";
import { Dashboard, Analytics } from "./overview";
import { Transactions, TransactionForm, Imports } from "./transactions";
import { BudgetScreen, Goals, HouseholdScreen } from "./planning";
import { Admin, Assistant, Notifications, Settings } from "./settings";
import type { Household, Profile } from "./types";

const nav = [
  ["overview", "Обзор", IconHome], ["transactions", "Операции", IconListDetails],
  ["analytics", "Аналитика", IconChartBar], ["family", "Семья", IconUsers],
  ["goals", "Цели", IconTargetArrow], ["assistant", "Помощник", IconSparkles],
  ["notifications", "Уведомления", IconBell], ["settings", "Настройки", IconSettings],
] as const;

export interface ScreenProps {
  base: string;
  profile: Profile;
  household: Household;
  section: string[];
  notify: (text: string) => void;
}

export function Workspace({ section }: { section: string[] }) {
  const router = useRouter();
  const [revision, setRevision] = useState(0);
  const [theme, setTheme] = useState(() => typeof window === "undefined" ? "light" : localStorage.getItem("optibud-theme") ?? "light");
  const [message, setMessage] = useState("");
  const profile = useRead<Profile>("/profile", revision);
  const household = useRead<Household | null>(profile.data ? "/households/current" : null, revision);
  const current = section[0];
  const admin = useRead<{ allowed: boolean }>(profile.data ? "/admin/access" : null);
  const title = nav.find(item => item[0] === current)?.[1] ?? "Техническая аналитика";

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    localStorage.setItem("optibud-theme", next);
    setTheme(next);
  }

  if (profile.error instanceof ApiError && profile.error.status === 401) {
    return <main className="auth-frame"><div className="auth-card"><Brand/><h1>Войдите в аккаунт</h1><p>Ваш финансовый кабинет доступен после входа.</p><Link className="button" href="/login">Войти</Link></div></main>;
  }
  return <div className="workspace" data-theme={theme} suppressHydrationWarning>
    <aside className="sidebar">
      <Brand href="/app"/>
      <nav aria-label="Разделы">
        {nav.map(([key, label, Icon]) => <Link href={"/app/" + key} key={key} aria-current={current === key ? "page" : undefined}><Icon size={20} stroke={1.6}/><span data-mobile-primary={["overview", "transactions", "analytics", "settings"].includes(key) ? "" : undefined}>{label}</span></Link>)}
        {admin.data?.allowed && <Link href="/app/admin" aria-current={current === "admin" ? "page" : undefined}><IconActivity size={20}/><span>Система</span></Link>}
      </nav>
      {profile.data && <button className="sidebar-exit" onClick={async () => {
        try { await api("/auth/logout", { method: "POST" }); clearCsrf(); router.push("/login"); router.refresh(); }
        catch (error) { setMessage((error as Error).message); }
      }}>Выйти <span aria-hidden="true">↗</span></button>}
    </aside>
    <nav className="mobile-navigation" aria-label="Основные разделы">
      {nav.filter(([name]) => ["overview", "transactions", "analytics", "settings"].includes(name)).map(([name, label, Icon]) =>
        <Link href={"/app/" + name} key={name} aria-current={current === name ? "page" : undefined}><Icon size={22}/><span>{label}</span></Link>)}
    </nav>
    <main className="work-main">
      <header className="topbar"><div><span>{household.data?.name ?? "Мой кабинет"}</span><h1>{title}</h1></div><div className="top-actions">
        <button className="icon-button" aria-label={theme === "light" ? "Тёмная тема" : "Светлая тема"} onClick={toggleTheme}>{theme === "light" ? <IconMoon size={20}/> : <IconSun size={20}/>}</button>
        {profile.data && <Link className="avatar" href="/app/settings" aria-label="Профиль">{profile.data.display_name.slice(0, 2).toUpperCase()}</Link>}
      </div></header>
      {message && <div role="status" className="toast">{message}<button onClick={() => setMessage("")} aria-label="Закрыть уведомление">×</button></div>}
      <ReadState pending={profile.pending || household.pending} error={profile.error ?? household.error}>
        {profile.data && current === "admin" ? <Admin notify={setMessage}/> :
          profile.data && household.data ? <Screen base={"/households/" + household.data.id} profile={profile.data} household={household.data} section={section} notify={setMessage}/> :
          profile.data && current === "settings" ? <Settings profile={profile.data} notify={setMessage} /> :
          profile.data && <section className="panel onboarding"><h2>Создайте семью</h2><p className="muted">Добавьте домохозяйство для общего учёта или примите приглашение из письма.</p>
            <ActionForm label="Создать семью" onSubmit={async data => {
              await api("/households", json("POST", { name: data.get("name"), adults_count: Number(data.get("adults")), children_count: Number(data.get("children")) }));
              setRevision(v => v + 1);
              setMessage("Семья создана.");
            }}>
              <label>Название семьи<input name="name" maxLength={80} required/></label>
              <div className="form-row"><label>Взрослые<input type="number" min="1" max="10" name="adults" defaultValue="1" required/></label><label>Дети<input type="number" min="0" max="20" name="children" defaultValue="0" required/></label></div>
            </ActionForm>
          </section>}
      </ReadState>
    </main>
  </div>;
}

function Screen(props: ScreenProps) {
  const [main, sub, action] = props.section;
  switch (main) {
    case "transactions": {
      if (sub === "new" || action === "edit") return <TransactionForm {...props} id={action === "edit" ? sub : undefined}/>;
      if (sub === "import") return <Imports {...props}/>;
      return <Transactions {...props} id={sub}/>;
    }
    case "family": return sub === "budget" ? <BudgetScreen {...props}/> : <HouseholdScreen {...props}/>;
    case "goals": return <Goals {...props} id={sub}/>;
    case "analytics": return <Analytics {...props}/>;
    case "assistant": return <Assistant {...props}/>;
    case "settings": return <Settings profile={props.profile} notify={props.notify}/>;
    case "notifications": return <Notifications notify={props.notify}/>;
    default: return <Dashboard {...props}/>;
  }
}
