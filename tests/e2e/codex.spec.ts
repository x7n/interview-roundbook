// Intent: issue #29, a person connects Codex from the Workspace page, with guidance for each state, and disconnects.
import { fakeCodex, SIGN_IN } from "../fake-codex.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("Codex is connected and disconnected from the Workspace page", async ({ page, t }) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none });
  const app = await startApp(t, { agent: codex.agent });
  await page.goto(`${app.base}/#/workspace`);
  const panel = page.getByRole("region", { name: "Connect agent" });
  await expect(panel.getByText("Not logged in", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Connect Codex" })).toHaveCount(0);

  codex.set({ signIn: SIGN_IN.chatgpt });
  await panel.getByRole("button", { name: "Check again" }).click();
  await panel.getByRole("button", { name: "Connect Codex" }).click();
  await expect(panel.getByText("Connected", { exact: true })).toBeVisible();

  await panel.getByRole("button", { name: "Disconnect" }).click();
  await expect(panel.getByText("Not connected", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Connect Codex" })).toBeVisible();
});
