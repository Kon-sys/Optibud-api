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
  expect((await page.request.get("/api/admin/system")).status()).toBe(403);
  await page.goto("/app/analytics/forecast");
  await expect(page.getByText("Нужно не менее трёх подтверждённых месяцев подряд.")).toBeVisible();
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
    await expect(page.locator("main .skeleton")).toHaveCount(0);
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
  const merchant = "Офлайн-проверка " + Date.now();
  await page.getByLabel("Получатель").fill(merchant);
  await page.getByRole("button", { name: "Добавить в очередь" }).click();
  await expect(page.getByRole("heading", { name: "Ожидают отправки: 1" })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Синхронизировать" }).click();
  await expect(page.getByRole("heading", { name: "Ожидают отправки: 0" })).toBeVisible();
  await expect(page.getByText(merchant)).toBeVisible();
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

test("ML-категория и потоковая аналитика после изменения и удаления", async ({ page }, info) => {
  test.setTimeout(510_000);
  const password = process.env.OPTIBUD_DEMO_PASSWORD ?? readFileSync("../.runtime/demo-password", "utf8").trim();
  await login(page, "demo@optibud.local", password);
  const family = await (await page.request.get("/api/households/current")).json();
  const base = "/api/households/" + family.id;
  const month = "2023-02";
  const processed = () => page.request.get(base + "/analytics/processed?month=" + month, { maxRetries: 2 });
  async function checkTotal(operations: number, total: number) {
    await expect.poll(async () => {
      const response = await processed();
      return { status: response.status(), ...await response.json() };
    }, { timeout: 145_000, intervals: [1000, 2500] }).toMatchObject({
      status: 200, available: true, operations, net_expense_minor: total,
    });
    await expect(async () => {
      const summary = await page.request.get(base + "/analytics/summary?from=2023-02-01&to=2023-02-28", { maxRetries: 2 });
      expect(summary.status(), await summary.text()).toBe(200);
      expect(await summary.json()).toMatchObject({ net_expense_minor: total });
    }).toPass({ timeout: 15_000, intervals: [1000, 2500] });
  }
  await page.goto("/app/transactions/new");
  await page.getByLabel("Сумма, BYN").fill("17,36");
  await page.getByLabel("Дата", { exact: true }).fill(month + "-15");
  await page.getByLabel("Получатель").fill("прокат коньков");
  await page.getByRole("button", { name: "Добавить операцию" }).click();
  await expect(page.getByRole("heading", { name: "Детали операции" })).toBeVisible();
  const transactionId = new URL(page.url()).pathname.split("/").at(-1);
  await info.attach("transaction-id", { body: transactionId, contentType: "text/plain" });
  let deleted = false;
  try {
    await expect(page.getByText(/ML-модель · \d+%/)).toBeVisible();
    const operation = await (await page.request.get(base + "/transactions/" + transactionId)).json();
    await checkTotal(1, 1736);
    await page.route("**/api/households/*/categories", async route => {
      const response = await route.fetch();
      await new Promise(resolve => setTimeout(resolve, 500));
      await route.fulfill({ response });
    }, { times: 1 });
    await page.getByRole("link", { name: "Изменить", exact: true }).click();
    await expect(page.getByLabel("Категория")).toHaveValue(operation.category_id);
    await page.getByLabel("Сумма, BYN").fill("19,82");
    await page.getByRole("button", { name: "Сохранить изменения" }).click();
    await expect(page.getByRole("heading", { name: "Детали операции" })).toBeVisible();
    await expect(page.getByText(/ML-модель · \d+%/)).toBeVisible();
    await checkTotal(1, 1982);
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Удалить", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Журнал операций" })).toBeVisible();
    deleted = true;
    await checkTotal(0, 0);
  } finally {
    if (!deleted) {
      const url = base + "/transactions/" + transactionId;
      const current = await page.request.get(url);
      if (current.ok()) {
        const row = await current.json();
        const csrf = await (await page.request.get("/api/auth/csrf")).json();
        await page.request.delete(url, { headers: {
          Origin: new URL(page.url()).origin, "If-Match": String(row.version), "X-CSRF-Token": csrf.csrf_token,
        } });
      }
    }
  }
});

test("Основные страницы демо в светлой и тёмной теме, интервалы и CSV", async ({ page }, info) => {
  const password = process.env.OPTIBUD_DEMO_PASSWORD ?? readFileSync("../.runtime/demo-password", "utf8").trim();
  await login(page, "demo@optibud.local", password);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Тёмная тема" }).click();
  const screens = [
    ["/app/overview", "Динамика по дням"],
    ["/app/transactions", "Журнал операций"],
    ["/app/analytics/expenses", "Структура расходов"],
    ["/app/analytics/forecast", "Прогноз на следующий месяц"],
    ["/app/analytics/anomalies", "Необычные операции"],
    ["/app/analytics/recommendations", "Рекомендации"],
    ["/app/analytics/comparison", "Сравнение с похожими семьями"],
    ["/app/family", "Категории"],
    ["/app/family/budget", "Месячный бюджет"],
    ["/app/goals", "Планы и накопления"],
    ["/app/assistant", "Финансовый помощник"],
    ["/app/notifications", "Центр уведомлений"],
    ["/app/settings", "Активные сеансы"],
    ["/app/admin", "Последние обработки"],
  ];
  for (const [path, heading] of screens) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true }).last()).toBeVisible();
    await expect(page.locator(".workspace")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("main .skeleton")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path).toBe(true);
    if (["/app/overview", "/app/analytics/forecast", "/app/goals", "/app/assistant", "/app/admin"].includes(path)) {
      await page.screenshot({ path: info.outputPath(path.split("/").at(-1) + "-dark.png"), fullPage: true });
    }
    if (path.endsWith("forecast")) {
      await expect(page.getByText(/Интервал 80/)).toHaveCount(2);
      await page.getByText("Качество прогноза на прошлых месяцах").click();
      await expect(page.getByRole("columnheader", { name: "WAPE" })).toBeVisible();
    }
    if (path.endsWith("anomalies")) await expect(page.getByText(/Статистическое отклонение|Обнаружено ML-моделью/).first()).toBeVisible();
    if (["/app/family/budget", "/app/goals"].includes(path)) {
      const link = page.getByRole("link", { name: /^Экспорт .* CSV$/ });
      const href = await link.getAttribute("href");
      const response = await page.request.get(href!);
      expect(response.ok()).toBe(true);
      expect(response.headers()["content-type"]).toContain("text/csv");
      expect((await response.text()).split("\n").length).toBeGreaterThan(2);
    }
  }
  await page.getByRole("button", { name: "Светлая тема" }).click();
  await expect(page.locator(".workspace")).toHaveAttribute("data-theme", "light");
});
