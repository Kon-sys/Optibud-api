import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

async function demo(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Электронная почта").fill("demo@optibud.local");
  await page.getByLabel("Пароль", { exact: true }).fill(
    process.env.OPTIBUD_DEMO_PASSWORD ?? readFileSync("../.runtime/demo-password", "utf8").trim(),
  );
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByText("Баланс за период", { exact: true })).toBeVisible();
}

test("Орбита и месячные графики используют суммы домохозяйства и меняют камеру", async ({ page }) => {
  await demo(page);
  const orbit = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Куда уходят деньги" }) });
  const category = orbit.getByRole("list", { name: "Категории расходов" }).getByRole("button").first();
  await category.focus();
  await page.keyboard.press("Enter");
  await expect(category).toHaveAttribute("aria-pressed", "true");
  await expect(orbit.getByRole("link", { name: /Операции категории/ })).toHaveAttribute("href", /category_id=/);
  await orbit.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = orbit.locator("canvas");
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(550);
  const before = await canvas.screenshot();
  let box = await canvas.boundingBox();
  if (!box) throw new Error("Орбита за пределами кадра");
  await page.mouse.move(box.x + box.width * .6, box.y + box.height * .5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .35, box.y + box.height * .35, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false);
  const rotated = await canvas.screenshot();
  await orbit.getByRole("button", { name: "Приблизить" }).click();
  await expect.poll(async () => (await canvas.screenshot()).equals(rotated)).toBe(false);
  await orbit.getByRole("button", { name: "Сбросить камеру" }).click();
  await orbit.getByRole("button", { name: "Развернуть график" }).click();
  await expect(orbit.locator(".plot")).toHaveAttribute("data-expanded", "true");
  await orbit.getByRole("button", { name: "Выйти из полноэкранного режима" }).click();
  await expect(orbit.locator(".plot")).toHaveAttribute("data-expanded", "false");
  await orbit.getByRole("button", { name: "2D", exact: true }).click();
  await expect(canvas).toHaveCount(0);

  const family = await (await page.request.get("/api/households/current")).json();
  const chosen = await page.getByLabel("Период").first().inputValue();
  const period = chosen + "-01";
  const end = new Date(Date.UTC(Number(chosen.slice(0, 4)), Number(chosen.slice(5)), 0)).toISOString().slice(0, 10);
  const prefix = "/api/households/" + family.id;
  const [monthlyResponse, summaryResponse] = await Promise.all([
    page.request.get(prefix + "/analytics/monthly?end=" + chosen + "&months=6"),
    page.request.get(prefix + "/analytics/summary?from=" + period + "&to=" + end),
  ]);
  expect(monthlyResponse.ok()).toBe(true);
  const month = (await monthlyResponse.json()).at(-1);
  const summary = await summaryResponse.json();
  expect(month.income_minor).toBe(summary.income_minor);
  expect(month.net_expense_minor).toBe(summary.net_expense_minor);
  expect(month.categories.reduce((sum: number, row: { net_expense_minor: number }) => sum + row.net_expense_minor, 0)).toBe(summary.net_expense_minor);

  await page.goto("/app/analytics/expenses");
  const landscape = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Расходы по категориям и месяцам" }) });
  await landscape.getByRole("button", { name: "3D", exact: true }).click();
  box = await landscape.locator("canvas").boundingBox();
  expect(box?.height).toBeGreaterThan(100);
  await landscape.getByLabel("Период").selectOption("12");
  await expect(landscape.getByRole("button", { name: "3D", exact: true })).toHaveAttribute("aria-pressed", "true");
  await landscape.getByRole("button", { name: "2D", exact: true }).click();
  await expect(landscape.getByRole("columnheader")).toHaveCount(13);
  await landscape.getByRole("row").nth(2).getByRole("button").nth(1).click();
  await expect(landscape.getByText(/Операций \d+ · к прошлому месяцу/)).toBeVisible();
});

test("Без WebGL остаётся 2D, демонстрационный импульс можно отключить", async ({ page }) => {
  await page.addInitScript(() => {
    const context = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (this: HTMLCanvasElement, name: string, opts?: object) {
        return name.startsWith("webgl") ? null : Reflect.apply(context, this, [name, opts]);
      },
    });
  });
  await demo(page);
  await page.getByRole("button", { name: "3D", exact: true }).first().click();
  await expect(page.getByText("WebGL недоступен. Открыт двумерный график.")).toBeVisible();
  await expect(page.getByRole("button", { name: "2D", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await page.goto("/app/settings");
  const toggle = page.getByRole("switch", { name: "Демонстрационный режим" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Тёмная тема" }).click();
  await expect(page.locator(".presentation-pulse")).toBeVisible();
  await expect(page.locator(".workspace")).toHaveAttribute("data-theme", "dark");
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".workspace")).toHaveAttribute("data-theme", "dark");
  expect(pageErrors).toEqual([]);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Светлая тема" }).click();
  await expect(page.locator(".presentation-pulse,.ripple-clip")).toHaveCount(0);
});

test("Панель конвейера раскрывает узлы, а прогноз разделяет доходы и расходы", async ({ page }) => {
  await demo(page);
  await page.goto("/app/admin");
  const pipeline = page.getByRole("list", { name: "Компоненты аналитического конвейера" });
  await expect(pipeline.getByRole("button")).toHaveCount(8);
  await pipeline.getByRole("button", { name: "Gold", exact: true }).click();
  await expect(page.getByText(/Месячные агрегаты по семье/)).toBeVisible();
  await expect(page.getByText(/Импульсы иллюстрируют маршрут/)).toBeVisible();
  await page.goto("/app/analytics/forecast");
  const series = page.getByRole("group", { name: "Ряд прогноза" });
  await expect(series.getByRole("button", { name: "Расходы" })).toHaveAttribute("aria-pressed", "true");
  await series.getByRole("button", { name: "Доходы" }).click();
  await expect(series.getByRole("button", { name: "Доходы" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".horizon-projection")).toBeVisible();
  await page.getByRole("button", { name: "Развернуть аналитику" }).click();
  await expect(page.locator(".analytic-stage")).toHaveAttribute("data-expanded", "true");
  await page.getByRole("button", { name: "Выйти из полноэкранной аналитики" }).click();
  await expect(page.locator(".analytic-stage")).toHaveAttribute("data-expanded", "false");
});

test("На телефоне 3D сохраняет прокрутку до явного включения жестов", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: process.env.OPTIBUD_WEB ?? "http://127.0.0.1:3300",
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
  });
  try {
    const page = await context.newPage();
    await demo(page);
    const orbit = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Куда уходят деньги" }) });
    await orbit.getByRole("button", { name: "3D", exact: true }).click();
    const canvas = orbit.locator("canvas");
    await expect(canvas).toBeVisible();
    await expect(canvas).toHaveCSS("touch-action", "pan-y");
    const gesture = orbit.getByRole("button", { name: "Вращение", exact: true });
    await gesture.tap();
    await expect(gesture).toHaveAttribute("aria-pressed", "true");
    await expect(canvas).toHaveCSS("touch-action", "none");
    await gesture.tap();
    await expect(canvas).toHaveCSS("touch-action", "pan-y");
    for (const width of [360, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "ширина " + width).toBe(true);
    }
  } finally {
    await context.close();
  }
});

test("Интервал на графике совпадает с прогнозом и привязан к будущему месяцу", async ({ page }) => {
  await demo(page);
  await page.goto("/app/analytics/forecast");
  const family = await (await page.request.get("/api/households/current")).json();
  const now = new Date();
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
  const response = await page.request.get("/api/households/" + family.id + "/forecasts?month=" + target);
  expect(response.ok()).toBe(true);
  const prediction = await response.json();
  const interval = page.locator(".horizon-interval");
  await expect(interval).toHaveAttribute("data-lower", String(prediction.lower_minor));
  await expect(interval).toHaveAttribute("data-upper", String(prediction.upper_minor));
  const first = interval.locator("line").first();
  expect(await first.getAttribute("x1")).toBe(await first.getAttribute("x2"));
  await page.getByRole("group", { name: "Ряд прогноза" }).getByRole("button", { name: "Доходы" }).click();
  await expect(interval).toHaveAttribute("data-lower", String(prediction.income_lower_minor));
  await expect(interval).toHaveAttribute("data-upper", String(prediction.income_upper_minor));
});

test("Серия быстрых кликов ограничивает число импульсов и очищает их", async ({ page }) => {
  await demo(page);
  await page.goto("/app/settings");
  await page.getByRole("switch", { name: "Демонстрационный режим" }).click();
  const result = await page.evaluate(() => {
    const target = document.createElement("button");
    target.style.cssText = "position:fixed;top:150px;left:150px;width:110px;height:44px";
    document.body.append(target);
    try {
      for (let i = 0; i < 80; i += 1) {
        target.dispatchEvent(new MouseEvent("click", {
          bubbles: true, detail: 1, clientX: 190, clientY: 170,
        }));
      }
      const pulses = [...document.querySelectorAll<HTMLElement>(".presentation-pulse")];
      const latest = pulses.at(-1);
      return { coordinate: [latest?.style.left, latest?.style.top] };
    } finally { target.remove(); }
  });
  expect(result.coordinate).toEqual(["190px", "170px"]);
  await expect.poll(() => page.locator(".presentation-pulse").count()).toBeLessThanOrEqual(16);
  await expect(page.locator(".ripple-clip,.presentation-pulse")).toHaveCount(0, { timeout: 2000 });
});
