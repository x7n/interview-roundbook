import { expect, test as base, type Locator, type Page } from "@playwright/test";
import type { Cleanup } from "../support.ts";

/**
 * A page that fails its test when it breaks, or asks for anything outside this
 * computer, and a list of what to stop afterwards.
 */
export const test = base.extend<{ t: Cleanup }>({
  t: async ({}, use) => {
    const work: (() => unknown)[] = [];
    await use({ after: (stop) => work.unshift(stop) });
    for (const stop of work) await stop();
  },
  page: async ({ page }, use) => {
    const faults: string[] = [];
    page.on("pageerror", (error) => faults.push(error.message));
    page.on("request", (request) => {
      if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(request.url())) faults.push(`asked for ${request.url()}`);
    });
    page.on("console", (message) => {
      if (message.text().includes("Content Security Policy")) faults.push(message.text());
    });
    await use(page);
    expect(faults).toEqual([]);
  },
});

export { expect };

export const row = (page: Page, company: string) => page.locator(".board-row", { hasText: company });

/** Draws two labeled boxes joined by an arrow, with the editor's own keys. */
export async function drawQueue(page: Page, within: Locator = page.locator("body")): Promise<void> {
  const canvas = within.locator(".excalidraw canvas").last();
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  const drag = async (key: string, from: [number, number], to: [number, number]) => {
    await page.keyboard.press(key);
    await page.mouse.move(box.x + from[0], box.y + from[1]);
    await page.mouse.down();
    await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 5 });
    await page.mouse.up();
  };
  await page.mouse.click(box.x + 500, box.y + 420);
  for (const [name, x] of [["API", 260], ["Queue", 520]] as const) {
    await drag("r", [x, 170], [x + 150, 250]);
    await page.keyboard.press("Enter");
    await page.keyboard.type(name);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  }
  await drag("a", [416, 210], [512, 210]);
  await page.keyboard.press("Escape");
}
