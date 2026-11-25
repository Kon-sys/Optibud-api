export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let csrf: Promise<string> | undefined;

export function clearCsrf() {
  csrf = undefined;
}

export async function api<T>(path: string, options: RequestInit = {}, protectedWrite = true): Promise<T> {
  const method = options.method ?? "GET";
  const headers = new Headers(options.headers);
  if (typeof options.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (method !== "GET" && protectedWrite) {
    csrf ??= api<{ csrf_token: string }>("/auth/csrf").then(data => data.csrf_token).catch(error => {
      clearCsrf();
      throw error;
    });
    headers.set("X-CSRF-Token", await csrf);
  }
  const response = await fetch("/api" + path, { ...options, headers, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (response.status === 401 || body?.code === "BAD_CSRF") clearCsrf();
    throw new ApiError(response.status, body?.message ?? body?.detail ?? "Сервис временно недоступен.");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function json(method: string, data: unknown, version?: number): RequestInit {
  return { method, body: JSON.stringify(data), headers: version ? { "If-Match": String(version) } : undefined };
}

export function today() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Minsk", year: "numeric", month: "2-digit", day: "2-digit" }).format();
}

export function monthPeriod(month: string) {
  const [year, number] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { from: month + "-01", to: month + "-" + String(last).padStart(2, "0") };
}

export function minor(value: FormDataEntryValue | null, signed = false) {
  const normalized = String(value ?? "").trim().replace(",", ".");
  if (!(signed ? /^-?\d{1,10}(\.\d{1,2})?$/ : /^\d{1,10}(\.\d{1,2})?$/).test(normalized)) {
    throw new Error("Введите сумму с точностью до копеек.");
  }
  const [whole, fraction = ""] = normalized.replace("-", "").split(".");
  return (Number(whole) * 100 + Number(fraction.padEnd(2, "0"))) * (normalized.startsWith("-") ? -1 : 1);
}

const formatter = new Intl.NumberFormat("ru-BY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (amount: number) => formatter.format(amount / 100) + " BYN";
export const amountText = (amount: number | null) => amount == null ? "" : (amount / 100).toFixed(2);
export const toForm = (form: HTMLFormElement) => new FormData(form);
