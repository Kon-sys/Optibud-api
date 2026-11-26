"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, clearCsrf, json, toForm } from "./api";

const modes = {
  login: { title: "Вход в OptiBud", button: "Войти", path: "/auth/login" },
  register: { title: "Создать аккаунт", button: "Зарегистрироваться", path: "/auth/register" },
  "forgot-password": { title: "Восстановить пароль", button: "Отправить письмо", path: "/auth/password-reset" },
  "reset-password": { title: "Новый пароль", button: "Сохранить пароль", path: "/auth/password-reset/confirm" },
  "verify-email": { title: "Подтверждение почты", button: "Подтвердить адрес", path: "/auth/verify-email" },
  "confirm-email-change": { title: "Новый адрес почты", button: "Подтвердить адрес", path: "/profile/email-change/confirm" },
  invitation: { title: "Приглашение в семью", button: "Принять приглашение", path: "/invitations/accept" },
};

export type AuthMode = keyof typeof modes;

export function Brand({ href = "/" }: { href?: string }) {
  return <Link href={href} className="brand"><span className="brand-symbol" aria-hidden="true"><i/><i/><i/></span>OptiBud<span className="brand-dot">.</span></Link>;
}

export function AuthScreen({ mode, token }: { mode: AuthMode, token: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [completed, setCompleted] = useState(false);
  const info = modes[mode];
  const email = mode === "login" || mode === "register" || mode === "forgot-password";
  const password = mode === "login" || mode === "register" || mode === "reset-password";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = toForm(event.currentTarget);
    setPending(true);
    setMessage("");
    try {
      const data = Object.fromEntries(form);
      if (mode === "register") { delete data.terms; data.terms_version = "1"; }
      if (mode === "reset-password") { data.new_password = data.password; delete data.password; }
      if (!email) data.token = token;
      await api(info.path, json("POST", data), mode === "invitation");
      if (mode === "login" || mode === "invitation") {
        clearCsrf();
        router.push("/app");
        return;
      }
      setCompleted(true);
      setMessage(mode === "register" ? "Проверьте входящие письма, чтобы подтвердить адрес."
        : mode === "forgot-password" ? "Если аккаунт существует, письмо с инструкцией будет отправлено."
        : "Готово. Теперь можно войти.");
    } catch (error) {
      setMessage(mode === "invitation" && !token ? "Откройте ссылку из письма." : (error as Error).message);
    } finally { setPending(false); }
  }

  return <main className="auth-frame access-layout" data-mode={mode}>
    <aside className="access-art" aria-hidden="true"><span/><span/><span/><i/></aside>
    <div className="auth-card">
      <Brand />
      <h1>{info.title}</h1>
      {completed ? <p role="status">{message}</p> : <form onSubmit={submit}>
        {email && <label>Электронная почта<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>}
        {password && <label>{mode === "reset-password" ? "Новый пароль" : "Пароль"}<input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "login" ? 1 : 12} maxLength={128}/></label>}
        {mode === "register" && <label className="check"><input name="terms" type="checkbox" required/> Принимаю <Link href="/terms">условия использования</Link></label>}
        {!email && !token && <p className="muted">Откройте ссылку из письма.</p>}
        {message && <p role="alert" className="notice error">{message}</p>}
        <button disabled={pending || (!email && !token)}>{pending ? "Подождите…" : info.button}</button>
      </form>}
      <div className="auth-links">
        {mode === "login" ? <><Link href="/register">Создать аккаунт</Link><Link href="/forgot-password">Забыли пароль?</Link></> : <Link href="/login">Перейти ко входу</Link>}
      </div>
    </div>
  </main>;
}
