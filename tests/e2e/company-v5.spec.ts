import { startApp, saveManual } from "../support.ts";
import { expect, test } from "./browser.ts";
import { setMeta } from "../../server/db.ts";

for (const width of [390, 1280])
  test(`company practice and tracker at ${width}px`, async ({ page, t }) => {
    const app = await startApp(t, {
      agent: {
        id: "codex",
        async detect() {
          return "logged-in";
        },
        startSignIn() {
          throw Error();
        },
        async test() {},
        async preview(input, research) {
          if (research) return "Source excerpt";
          if (!input.includes("my own draft")) throw Error();
          return JSON.stringify([{ index: 0, evidence: "Example", gaps: "Impact", suggestions: "Quantify impact" }]);
        },
      },
    });
    setMeta(app.workspace.db, "agent_provider", "codex");
    const { api } = app;
    const company = await api("POST", "/api/companies", { name: "South", culture: "Saved work" });
    const path = `/api/companies/${company.id}`;
    await api("POST", path + "/roles", { name: "Backend Engineer" });
    await saveManual(app, { company: "South", title: "Backend Engineer" });
    for (let i = 0; i < 18; i++) {
      const q = await api("POST", "/api/questions", {
        prompt: i === 8 ? "Example " + i + " very long scenario ".repeat(18) : "Example " + i,
        type: "behavioral",
        stages: ["behavioral"],
      });
      await api("PUT", path + "/questions/" + q.id);
      if (i !== 8) await api("PUT", path + "/questions/" + q.id + "/practiced", { practiced: true });
    }
    await page.setViewportSize({ width, height: 800 });
    await page.goto(app.base + "/#/companies/" + company.id);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Research culture").click();
    await page.getByLabel("Culture and core values").fill("Preserve this");
    await button("Append to runbook").click();
    await expect(page.getByLabel("Culture and core values")).toHaveValue("Preserve this\n\nSource excerpt");
    await page.getByLabel("Add a role").fill("Draft");
    await button("Browse questions").click();
    await page.getByLabel("Find questions").fill("Example");
    await page.getByLabel("Question type", { exact: true }).selectOption("behavioral");
    const target = button("Practice").nth(8);
    await target.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const top = () => target.evaluate((el) => el.getBoundingClientRect().top);
    const y = await top();
    for (const finish of [false, true]) {
      await target.click();
      await expect(button("Complete practice")).toBeVisible();
      if (finish) {
        await page.getByLabel("Your answer").fill("my own draft");
        await button("Evaluate").click();
        await expect(page.getByText("Quantify impact", { exact: false })).toBeVisible();
        await button("Complete practice").click();
      } else await page.goBack();
      await expect(target).toBeFocused();
      await expect.poll(async () => Math.abs((await top()) - y)).toBeLessThan(2);
      console.log(width, finish, y, await top());
      await expect(page.getByLabel("Add a role")).toHaveValue("Draft");
      await expect(page.getByLabel("Find questions")).toHaveValue("Example");
    }
    await expect(page.getByText("18 of 18 questions practiced")).toBeVisible();
    await page.locator(".fold > summary").filter({ hasText: "Openings" }).click();
    await button("Mark applied").click();
    await page.locator(".fold > summary").filter({ hasText: "Applications" }).click();
    await button("Edit next action").click();
    await page.getByLabel("Next action", { exact: true }).fill("Schedule interview");
    await button("Save action").click();
    await expect(page.getByText("Schedule interview", { exact: true })).toBeVisible();
    await button("Mark rejected").click();
    await expect(page.getByText("0 active · 1 closed")).toBeVisible();
    await page.locator("summary").filter({ hasText: "Change log" }).click();
    await expect(page.getByText(/Status · Rejected/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

test("company board discovery saves an opening and parallel stages persist", async ({ page, t }) => {
  const app = await startApp(t);
  const { id } = await app.api("POST", "/api/companies", { name: "Alder Labs" });
  await app.api("POST", "/api/sources", { url: "https://job-boards.greenhouse.io/alderlabs", name: "Alder Labs" });
  await page.goto(app.base + "/#/companies/" + id);
  await page.locator(".fold > summary").filter({ hasText: "Openings" }).click();
  await page.getByRole("button", { name: "Check employer boards" }).click();
  await page.getByRole("button", { name: "Save opening" }).first().click();
  await expect(page.getByRole("button", { name: "Mark applied" })).toBeVisible();
  await page.getByLabel("Add a role").fill("Backend Engineer");
  await page.getByRole("button", { name: "Add a role" }).click();
  await page.getByRole("button", { name: /Add parallel group/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Group name").fill("Loop");
  await dialog.getByLabel("Interview 1").fill("First");
  await dialog.getByLabel("Interview 2").fill("Second");
  await dialog.getByRole("button", { name: "Save group" }).click();
  await page.locator(".peers").getByRole("button", { name: "Mark done" }).last().click();
  await expect(page.getByText(/1 of 2 complete/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/1 of 2 complete/)).toBeVisible();
});

test("bank evaluation stays separate from editing and handles unavailable or incomplete agents", async ({ page, t }) => {
  const app = await startApp(t, {
    agent: {
      id: "codex",
      async detect() {
        return "logged-in";
      },
      startSignIn() {
        throw Error();
      },
      async test() {},
      async preview() {
        return "[]";
      },
    },
  });
  const q = await app.api("POST", "/api/questions", {
    prompt: "How did you handle conflict?",
    type: "behavioral",
    stages: ["behavioral"],
  });
  await page.goto(app.base + "/#/questions/" + q.id);
  const evaluate = page.getByRole("button", { name: "Evaluate", exact: true });
  await expect(evaluate).toBeDisabled();
  const answer = page.getByLabel("Your answer", { exact: true });
  await answer.fill("I wrote the first draft.");
  await evaluate.click();
  await expect(page.getByText(/Connect Codex in Workspace/)).toBeVisible();
  setMeta(app.workspace.db, "agent_provider", "codex");
  await evaluate.click();
  await expect(page.getByText(/incomplete evaluation/)).toBeVisible();
  await expect(answer).toHaveValue("I wrote the first draft.");
});

test("renaming a role invalidates its previous résumé preview", async ({ page, t }) => {
  const app = await startApp(t, {
    agent: {
      id: "codex",
      async detect() { return "logged-in"; },
      startSignIn() { throw Error(); },
      async test() {},
      async preview() { return "Check impact"; },
    },
  });
  setMeta(app.workspace.db, "agent_provider", "codex");
  const { id } = await app.api("POST", "/api/companies", { name: "Alder" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  await page.goto(app.base + "/#/companies/" + id);
  await page.getByText("Check résumé / Edit role", { exact: true }).click();
  await page.getByLabel("Résumé excerpt for this role").fill("Led the migration");
  await page.getByRole("button", { name: "Check résumé", exact: true }).click();
  const save = page.getByRole("button", { name: "Save feedback" });
  await expect(save).toBeEnabled();
  await page.getByLabel("Role name", { exact: true }).fill("Engineering Manager");
  await page.getByRole("button", { name: "Rename role" }).click();
  await expect(save).toBeDisabled();
});
