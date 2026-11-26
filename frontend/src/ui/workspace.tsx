"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { IconActivity, IconBell, IconChartBar, IconHome, IconListDetails, IconMoon, IconSettings, IconSparkles, IconSun, IconTargetArrow, IconUsers } from "@tabler/icons-react";
import { api, ApiError, clearCsrf, json } from "./api";
import { Brand } from "./auth";
import { ActionForm, ReadState, useRead } from "./common";
import { Dashboard, Analytics } from "./overview";
import { Transactions, TransactionForm, Imports } from "./transactions";
import { BudgetScreen, Goals, HouseholdScreen } from "./planning";
import { Admin, Assistant, Notifications, Settings } from "./settings";
import { Toast, type Notice, type ToastData } from "./immersive/motion";
import type { Household, Page, Profile } from "./types";

const nav = [
  ["overview", "Обзор", IconHome], ["transactions", "Операции", IconListDetails],
  ["analytics", "Аналитика", IconChartBar], ["family", "Семья", IconUsers],
  ["goals", "Цели", IconTargetArrow], ["assistant", "Помощник", IconSparkles],
  ["notifications", "Уведомления", IconBell], ["settings", "Настройки", IconSettings],
] as const;

const themeKey = "optibud-theme";
const systemTheme = () => "light";
const savedTheme = () => localStorage.getItem(themeKey) === "dark" ? "dark" : "light";
function watchTheme(listener: () => void) {
  window.addEventListener(themeKey, listener);
  window.addEventListener("storage", listener);
  return () => { window.removeEventListener(themeKey, listener); window.removeEventListener("storage", listener); };
}

export interface ScreenProps {
  base: string;
  profile: Profile;
  household: Household;
  section: string[];
  notify: Notice;
}

export function Workspace({ section }: { section: string[] }) {
  const router = useRouter();
  const [revision, setRevision] = useState(0);
  const theme = useSyncExternalStore(watchTheme, savedTheme, systemTheme);
  const pathname = usePathname();
  const arrival = useRef<(() => void) | null>(null);
  useEffect(() => { arrival.current?.(); }, [pathname]);
  useEffect(() => () => arrival.current?.(), []);
  const [message, setMessage] = useState<ToastData | null>(null);
  const nextMessage = useRef(0);
  const notify: Notice = useCallback((text, tone = "success") => {
    setMessage({ id: ++nextMessage.current, text, tone });
  }, []);
  const profile = useRead<Profile>("/profile", revision);
  const household = useRead<Household | null>(profile.data ? "/households/current" : null, revision);
  const current = section[0];
  const admin = useRead<{ allowed: boolean }>(profile.data ? "/admin/access" : null);
  const rail = useRef<HTMLElement>(null);
  useEffect(() => {
    const menu = rail.current;
    if (!menu) return;
    function position() {
      const active = menu!.querySelector<HTMLElement>('a[aria-current="page"]');
      if (active) {
        menu!.style.setProperty("--rail-y", active.offsetTop + "px");
        menu!.style.setProperty("--rail-scale", String(active.offsetHeight / 48));
      }
    }
    position();
    const resize = new ResizeObserver(position);
    resize.observe(menu);
    return () => resize.disconnect();
  }, [current, admin.data?.allowed]);
  useEffect(() => {
    if (!profile.data?.id) return;
    const controller = new AbortController();
    let cursor: Set<string> | null = null;
    let pending = false;
    async function check() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const data = await api<Page<{ id: string; type: string; payload: { title?: string } | null }>>("/notifications?limit=12", { signal: controller.signal });
        const latest = cursor && data.items.find(item => !cursor!.has(item.id) && item.payload?.title);
        cursor = new Set(data.items.map(item => item.id));
        if (latest?.payload?.title) notify(latest.payload.title, latest.type === "anomaly" ? "warning" : "info");
      } catch {
        // The notifications page can still be opened if a background refresh fails.
      } finally { pending = false; }
    }
    void check();
    const interval = setInterval(check, 24000);
    document.addEventListener("visibilitychange", check);
    return () => { controller.abort(); clearInterval(interval); document.removeEventListener("visibilitychange", check); };
  }, [profile.data?.id, notify]);
  const title = nav.find(item => item[0] === current)?.[1] ?? "Техническая аналитика";

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    localStorage.setItem(themeKey, next);
    window.dispatchEvent(new Event(themeKey));
  }

  function navigate(event: { preventDefault: () => void }, href: string) {
    if (pathname === href || typeof document.startViewTransition !== "function" ||
        matchMedia("(prefers-reduced-motion: reduce)").matches || document.fullscreenElement) return;
    event.preventDefault();
    arrival.current?.();
    const transition = document.startViewTransition(() => new Promise<void>(resolve => {
      const timeout = setTimeout(finish, 220);
      function finish() {
        clearTimeout(timeout);
        if (arrival.current === finish) arrival.current = null;
        resolve();
      }
      arrival.current = finish;
      router.push(href);
    }));
    void transition.finished.catch(() => arrival.current?.());
  }

  if (profile.error instanceof ApiError && profile.error.status === 401) {
    return <main className="auth-frame"><div className="auth-card"><Brand/><h1>Войдите в аккаунт</h1><p>Ваш финансовый кабинет доступен после входа.</p><Link className="button" href="/login">Войти</Link></div></main>;
  }
  return <div className="workspace" data-theme={theme} data-section={current} data-view={section[1]} suppressHydrationWarning>
    <a className="skip-workspace" href="#work-main">К содержанию</a>
    <aside className="sidebar">
      <Brand href="/app"/>
      <nav aria-label="Разделы" ref={rail}>
        {nav.map(([key, label, Icon]) => <Link href={"/app/" + key} onNavigate={event => navigate(event, "/app/" + key)} key={key} aria-current={current === key ? "page" : undefined}><Icon size={20} stroke={1.6}/><span data-mobile-primary={["overview", "transactions", "analytics", "settings"].includes(key) ? "" : undefined}>{label}</span></Link>)}
        {admin.data?.allowed && <Link href="/app/admin" onNavigate={event => navigate(event, "/app/admin")} aria-current={current === "admin" ? "page" : undefined}><IconActivity size={20}/><span>Система</span></Link>}
      </nav>
      {profile.data && <button className="sidebar-exit" onClick={async () => {
        try { await api("/auth/logout", { method: "POST" }); clearCsrf(); router.push("/login"); router.refresh(); }
        catch (error) { notify((error as Error).message, "error"); }
      }}>Выйти <span aria-hidden="true">↗</span></button>}
    </aside>
    <nav className="mobile-navigation" aria-label="Основные разделы">
      {nav.filter(([name]) => ["overview", "transactions", "analytics", "settings"].includes(name)).map(([name, label, Icon]) =>
        <Link href={"/app/" + name} onNavigate={event => navigate(event, "/app/" + name)} key={name} aria-current={current === name ? "page" : undefined}><Icon size={22}/><span>{label}</span></Link>)}
    </nav>
    <main className="work-main" id="work-main" tabIndex={-1}>
      <header className="topbar"><div><span>{household.data?.name ?? "Мой кабинет"}</span><h1>{title}</h1></div><div className="top-actions">
        <button className="icon-button" aria-label={theme === "light" ? "Тёмная тема" : "Светлая тема"} onClick={toggleTheme}>{theme === "light" ? <IconMoon size={20}/> : <IconSun size={20}/>}</button>
        {profile.data && <Link className="avatar" href="/app/settings" aria-label="Профиль">{profile.data.display_name.slice(0, 2).toUpperCase()}</Link>}
      </div></header>
      {message && <Toast key={message.id} message={message} dismiss={() => setMessage(null)}/>}
      <div className="section-motion" key={section.join("/")}>
      <ReadState pending={profile.pending || household.pending} error={profile.error ?? household.error}>
        {profile.data && current === "admin" ? <Admin notify={notify}/> :
          profile.data && household.data ? <Screen base={"/households/" + household.data.id} profile={profile.data} household={household.data} section={section} notify={notify}/> :
          profile.data && current === "settings" ? <Settings profile={profile.data} notify={notify} /> :
          profile.data && <section className="panel onboarding"><h2>Создайте семью</h2><p className="muted">Добавьте домохозяйство для общего учёта или примите приглашение из письма.</p>
            <ActionForm label="Создать семью" onSubmit={async data => {
              await api("/households", json("POST", { name: data.get("name"), adults_count: Number(data.get("adults")), children_count: Number(data.get("children")) }));
              setRevision(v => v + 1);
              notify("Семья создана.");
            }}>
              <label>Название семьи<input name="name" maxLength={80} required/></label>
              <div className="form-row"><label>Взрослые<input type="number" min="1" max="10" name="adults" defaultValue="1" required/></label><label>Дети<input type="number" min="0" max="20" name="children" defaultValue="0" required/></label></div>
            </ActionForm>
          </section>}
      </ReadState>
      </div>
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
