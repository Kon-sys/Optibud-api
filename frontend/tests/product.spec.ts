import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

async function inbox(request: APIRequestContext, address: string, subject: string) {
  const base = process.env.MAILPIT_URL ?? "http://127.0.0.1:8825";
  let found: string | undefined;
  await expect.poll(async () => {
    const response = await request.get(base + "/api/v1/messages");
    const data = await response.json() as { messages: { ID: string; Subject: string; To: { Address: string }[] }[] };
    found = data.messages.find(m => m.Subject.includes(subject) && m.To.some(to => to.Address === address))?.ID;
    return !!found;
  }, { timeout: 20_000 }).toBe(true);
  const response = await request.get(base + "/api/v1/message/" + found);
  const data = await response.json() as { Text: string };
  const link = data.Text.match(/https?:\/\/[^\s]+\?token=[^\s]+/)?.[0];
  if (!link) throw new Error("Письмо не содержит ссылку");
  return link;
}

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Обзор", exact: true })).toBeVisible();
}

test("Регистрация, почта, семья, бюджет, операции, импорт и цель", async ({ page, request }) => {
  const email = "qa-" + Date.now() + "@optibud.local";
  const password = "Каталог-Безопасный-2026";
  await page.goto("/register");
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Зарегистрироваться" }).click();
  await expect(page.getByText("Проверьте входящие письма", { exact: false })).toBeVisible();
  await page.goto(await inbox(request, email, "Подтверждение почты"));
  await page.getByRole("button", { name: "Подтвердить адрес" }).click();
  await expect(page.getByText("Теперь можно войти", { exact: false })).toBeVisible();
  await login(page, email, password);
  await page.getByLabel("Название семьи").fill("Семья для проверки");
  await page.getByRole("button", { name: "Создать семью" }).click();
  await expect(page.getByText("Баланс за период")).toBeVisible();
  await page.goto("/app/family/budget");
  await page.getByLabel("Общий лимит, BYN").fill("1600,00");
  await page.getByRole("button", { name: "Сохранить бюджет" }).click();
  await expect(page.getByText("Бюджет сохранён.")).toBeVisible();
  for (const [type, amount, merchant] of [["income", "1800", "Заработная плата"], ["expense", "22,35", "Евроопт"]]) {
    await page.goto("/app/transactions/new");
    await page.getByLabel("Тип операции").selectOption(type);
    await page.getByLabel("Сумма, BYN").fill(amount);
    await page.getByLabel("Получатель").fill(merchant);
    await page.getByRole("button", { name: "Добавить операцию" }).click();
    await expect(page.getByRole("heading", { name: "Детали операции" })).toBeVisible();
    await expect(page.getByText(merchant, { exact: true }).first()).toBeVisible();
  }
  await page.goto("/app/transactions/import");
  await page.getByLabel("CSV-файл").setInputFiles({
    name: "bank.csv", mimeType: "text/csv", buffer: Buffer.from("external_id,date,type,amount,currency,merchant\nq1,2025-10-20,expense,20.00,BYN,Метро\nq1,2025-10-20,expense,20.00,BYN,Метро\nq2,2025-10-20,expense,10.00,EUR,Магазин\n"),
  });
  await page.getByLabel("Название источника").fill("Проверка CSV");
  await page.getByRole("button", { name: "Проверить файл" }).click();
  await expect(page.getByText("Корректных 1 · дубликатов 1 · ошибок 1")).toBeVisible();
  await page.getByRole("button", { name: "Импортировать корректные строки" }).click();
  await expect(page.getByText("Импортировано 1 операций.")).toBeVisible({ timeout: 25_000 });
  await page.goto("/app/goals/new");
  await page.getByLabel("Название", { exact: true }).fill("Поездка");
  await page.getByLabel("Нужно накопить, BYN").fill("3000");
  await page.getByLabel("Срок", { exact: true }).fill("2027-10-31");
  await page.getByRole("button", { name: "Создать цель" }).click();
  await expect(page.getByRole("heading", { name: "Поездка" })).toBeVisible();
  await page.goto("/app/overview");
  await expect(page.getByText("Баланс за период")).toBeVisible();
  await expect(page.getByText("Евроопт", { exact: false }).first()).toBeVisible();
});

test("Обзор демо-аккаунта на пяти ширинах и административный доступ", async ({ page }, info) => {
  const password = process.env.OPTIBUD_DEMO_PASSWORD ?? readFileSync("../.runtime/demo-password", "utf8").trim();
  await login(page, "demo@optibud.local", password);
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByText("Баланс за период")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (width === 390 || width === 1440) await page.screenshot({ path: info.outputPath("overview-" + width + ".png"), fullPage: true });
  }
  await page.getByRole("link", { name: "Система", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Состояние сервисов" })).toBeVisible({ timeout: 15_000 });
});

test("Зашифрованная очередь отправляется после восстановления сети", async ({ page, context }) => {
  const password = process.env.OPTIBUD_DEMO_PASSWORD ?? readFileSync("../.runtime/demo-password", "utf8").trim();
  await login(page, "demo@optibud.local", password);
  await page.goto("/offline");
  await page.getByLabel("Локальная фраза").fill("Фраза для офлайн-теста");
  await page.getByRole("button", { name: "Открыть локальное хранилище" }).click();
  await expect(page.getByRole("heading", { name: "Ожидают отправки: 0" })).toBeVisible();
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByLabel("Локальная фраза").fill("Фраза для офлайн-теста");
  await page.getByRole("button", { name: "Открыть локальное хранилище" }).click();
  await expect(page.getByLabel("Сумма, BYN")).toBeVisible();
  await page.getByLabel("Сумма, BYN").fill("1,23");
  await page.getByLabel("Получатель").fill("Офлайн-проверка");
  await page.getByRole("button", { name: "Добавить в очередь" }).click();
  await expect(page.getByRole("heading", { name: "Ожидают отправки: 1" })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Синхронизировать" }).click();
  await expect(page.getByRole("heading", { name: "Ожидают отправки: 0" })).toBeVisible();
  await expect(page.getByText("Офлайн-проверка")).toBeVisible();
});

test("Восстановление пароля через Mailpit", async ({ page, request }) => {
  const email = "reset-" + Date.now() + "@optibud.local";
  await page.goto("/register");
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill("Первый-Пароль-2026");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Зарегистрироваться" }).click();
  await expect(page.getByText("Проверьте входящие письма", { exact: false })).toBeVisible();
  await page.goto(await inbox(request, email, "Подтверждение почты"));
  await page.getByRole("button", { name: "Подтвердить адрес" }).click();
  await expect(page.getByText("Теперь можно войти", { exact: false })).toBeVisible();
  await page.goto("/forgot-password");
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByRole("button", { name: "Отправить письмо" }).click();
  await page.goto(await inbox(request, email, "Восстановление пароля"));
  await page.getByLabel("Новый пароль").fill("Сменённый-Пароль-2026");
  await page.getByRole("button", { name: "Сохранить пароль" }).click();
  await expect(page.getByText("Теперь можно войти", { exact: false })).toBeVisible();
  await login(page, email, "Сменённый-Пароль-2026");
});
