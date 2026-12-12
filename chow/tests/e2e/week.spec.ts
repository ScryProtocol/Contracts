import { expect, test, type Page } from "@playwright/test";
import type { Bootstrap } from "../../app/lib/types";
import { endPlus, givePlusBy } from "../plus-http.mjs";

const phones = [{ width: 360, height: 640 }, { width: 375, height: 667 }, { width: 390, height: 844 }];
const origin = () => new URL(test.info().project.use.baseURL!).origin;
const boot = async (p: Page): Promise<Bootstrap> => (await p.request.get("api/chow")).json();
async function send(p: Page, action: string, fields: Record<string, unknown>) {
  const response = await p.request.post(action === "signup" ? "api/auth" : "api/chow", {
    data: { action, ...fields }, headers: { Origin: origin() },
  });
  expect(response.ok(), await response.text()).toBe(true);
}
async function account(p: Page, ...names: string[]) {
  const password = crypto.randomUUID();
  await send(p, "signup", { email: `week-${password}@example.test`, password });
  await send(p, "profile.save", {
    name: names.join(" and "), color: "yolk",
    diners: names.map((name) => ({ name, diet: name === "Sam" ? "No nuts" : "" })),
  });
  return (await boot(p)).user!.id;
}
test.afterAll(() => endPlus());

test("tonight clears the dock for four households and answers reflect confirmed bookings", async ({ browser, page: host, baseURL }) => {
  const eve = await browser.newPage({ baseURL });
  const pair = await browser.newPage({ baseURL });
  const spots = await browser.newPage({ baseURL });
  try {
    await account(host, "Ada");
    await givePlusBy(async (data: Record<string, unknown>) => {
      const res = await host.request.post("api/plus", { data, headers: { Origin: origin() } });
      return { status: res.status(), data: await res.json() };
    });
    await send(host, "group.create", {
      name: "Elm Street Suppers", description: "Big pots, small kitchen.", area: "Peckham", color: "matcha",
      eligibility: "mixed", contributionRule: "household", listed: false, accepting: true, maxDiners: 8,
      weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6], timeZone: "UTC",
      venue: { name: "Ada’s kitchen", address: "42 Elm Street", area: "Peckham", lat: 51.47, lng: -0.07 },
    });
    const group = (await boot(host)).groups[0]!;
    const groupId = group.id;
    for (const [p, names, joiningRole] of [[eve, ["Eve"], "cook"], [pair, ["Jo", "Sam"], "cook"], [spots, ["Bo", "Di"], "paid"]] as const) {
      const userId = await account(p, ...names);
      await send(p, "group.request", {
        groupId, joiningRole, inviteCode: group.inviteCode,
        ...(joiningRole === "paid" ? { spot: { diners: 2, cents: 2500, currency: "GBP" } } : {}),
      });
      await send(host, "request.approve", { groupId, userId });
    }
    const today = new Date().toISOString().slice(0, 10);
    for (const [i, menu] of ["Red lentil dal, rice and cucumber salad", "Lemon pasta", "Bean stew"].entries()) {
      const date = new Date(Date.parse(today) + i * 86400000).toISOString().slice(0, 10);
      await send(host, "meal.save", {
        groupId, date, menu, ingredients: "Lentils, basmati rice, yoghurt", allergens: "Dairy", note: "",
        venueId: group.venues[0]!.id, time: "19:00", pickupTime: "18:00", allowTable: true, allowPickup: true, seats: 2,
      });
    }
    const diners = (await boot(pair)).profile!.diners;
    const mealId = (await boot(host)).groups[0]!.dinners.find((d) => d.date === today)!.id;
    await send(pair, "rsvp.set", { groupId, mealId, mode: "pickup", dinerIds: diners.map((d) => d.id) });
    const next = (p: Page) => p.getByRole("region", { name: "Up next" });

    for (const [p, controls] of [[eve, ".rsvp"], [pair, ".rsvp"], [spots, ".needcover"], [host, ".dinner-actions"]] as const) {
      await p.emulateMedia({ reducedMotion: "reduce" });
      await p.goto("./");
      const card = next(p);
      await expect(card.getByText("Contains dairy")).toBeVisible();
      await p.evaluate(() => document.fonts.ready);
      for (const size of phones) {
        await p.setViewportSize(size);
        const row = card.locator(controls);
        await expect(row).toBeInViewport({ ratio: 1 });
        const dock = await p.getByRole("navigation", { name: "Group sections" }).boundingBox();
        const bounds = await row.boundingBox();
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(dock!.y);
        for (const b of await row.getByRole("button").all()) {
          expect(await b.evaluate((el) => el.getBoundingClientRect().height >= 44 && el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
        }
        if (process.env.CHOW_SHOTS) {
          const role = p === eve ? "diner" : p === pair ? "couple" : p === spots ? "spots" : "cook";
          await p.screenshot({ path: `${process.env.CHOW_SHOTS}/${role}-${size.width}.png` });
        }
      }
    }
    await expect(next(spots)).toContainText("Your spots start Monday");
    await expect(next(host)).toContainText("Cook for 3 · 1 at the table · 2 to pack");
    await next(host).getByText(/Who’s coming/).click();
    await expect(next(host)).toContainText("No nuts");
    await next(pair).getByRole("button", { name: "Sam" }).click();
    await expect(next(pair).getByRole("status")).toContainText("1 plate · Sam");
    const booked = (await boot(host)).groups[0]!.dinners.find((d) => d.id === mealId)!;
    expect(Object.values(booked.rsvps).map((r) => r.dinerIds)).toEqual([[diners[1]!.id]]);

    // Interrupted save, then retry. No success until the request reaches the Worker.
    const plan = next(eve);
    await eve.route("**/api/chow", async (route) => {
      if (route.request().method() === "POST") await route.abort();
      else await route.continue();
    });
    await plan.getByRole("button", { name: "Eat together" }).click();
    await expect(plan.getByRole("alert")).toBeVisible();
    await expect(plan.getByRole("button", { pressed: true })).toHaveCount(0);
    await eve.unroute("**/api/chow");
    await plan.getByRole("button", { name: "Try again" }).click();
    await expect(plan.getByRole("status")).toContainText("At the table");
    await host.reload();
    await expect(next(host)).toContainText("Cook for 3 · 2 at the table · 1 to pack");
    await pair.reload();
    await expect(next(pair).getByRole("button", { name: "Table full" })).toBeDisabled();

    const tabs = eve.getByRole("navigation", { name: "Group sections" });
    const scrolled = await eve.locator("main").evaluate((el) => { el.scrollTop = 500; return el.scrollTop; });
    expect(scrolled).toBeGreaterThan(0);
    await tabs.getByRole("button", { name: /^Money/ }).click();
    await tabs.getByRole("button", { name: "Week" }).click();
    await expect.poll(() => eve.locator("main").evaluate((el) => el.scrollTop)).toBe(scrolled);

    await eve.getByRole("button", { name: /to do/ }).click();
    await eve.getByRole("button", { name: /^Answer for/ }).first().click();
    const pasta = eve.getByRole("article").filter({ hasText: "Lemon pasta" });
    await expect(pasta.getByRole("button", { name: "Eat together" })).toBeFocused();
    await expect(eve.getByRole("dialog")).toHaveCount(0);
    await eve.setViewportSize({ width: 1366, height: 850 });
    await eve.emulateMedia({ colorScheme: "dark" });
    await eve.locator("main").evaluate((el) => { el.scrollTop = 0; });
    if (process.env.CHOW_SHOTS) await eve.screenshot({ path: `${process.env.CHOW_SHOTS}/week.png` });
    const dinner = await plan.boundingBox();
    expect((await eve.getByRole("region", { name: "Week", exact: true }).boundingBox())!.x).toBeGreaterThan(dinner!.x + dinner!.width);

    // Two households try for the same last seat. Only the successful diner should reach the cook's list.
    const last = (await boot(host)).groups[0]!.dinners.find((d) => d.menu === "Bean stew")!;
    const claims = [[eve, (await boot(eve)).profile!.diners[0]!.id], [pair, diners[0]!.id]] as const;
    const responses = await Promise.all(claims.map(([p, id]) => p.request.post("api/chow", {
      headers: { Origin: origin() }, data: { action: "rsvp.set", groupId, mealId: last.id, mode: "table", dinerIds: [id] },
    })));
    expect(responses.filter((r) => r.ok())).toHaveLength(1);
    const final = (await boot(host)).groups[0]!.dinners.find((d) => d.id === last.id)!;
    expect(Object.values(final.rsvps).flatMap((r) => r.dinerIds)).toEqual([claims[responses.findIndex((r) => r.ok())]![1]]);

    await pair.setViewportSize(phones[0]!);
    await pair.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    for (const b of await next(pair).locator(".rsvp button").all()) {
      expect(await b.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    }
  } finally {
    await Promise.all([eve.close(), pair.close(), spots.close()]);
  }
});
