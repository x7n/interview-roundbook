import { position } from "../support.ts";
import { test, expect } from "./browser.ts";
import { startApp, generalResume } from "../support.ts";
import { setMeta } from "../../server/db.ts";
const source =
  "# Test Person\nprivate@example.org\n## Summary\nBuild systems.\n## Experience\n### Engineer, Acorn | Team: Payments | 2023–Present\n- Worked on tools.\n- Private detail.\n### Engineer, Acorn | Team: Storage | 2021–2023\n- Worked on tools.\n- Ran tests twice twice.";
for (const width of [390, 1280])
  for (const one of [false, true]) {
    test(
      "review findings and save " + width + " " + one,
      async ({ page, t }) => {
        const calls: string[] = [];
        const id = one ? "E1" : "E2";
        const app = await startApp(t, {
          agent: {
            id: "codex",
            async detect() {
              return "logged-in" as const;
            },
            async test() {},
            startSignIn(): never {
              throw Error();
            },
            async preview(prompt: string) {
              calls.push(prompt);
              const base = {
                id: id + ".B1",
                quote: "Worked on",
                title: "Clarify contribution",
                rule: "W2",
                reason: "Ownership unclear.",
                question: "Which step did you take?",
                suggestion: "Increased quality by 50%.",
              };
              return JSON.stringify({
                report: "Check the facts.",
                findings: [
                  base,
                  {
                    ...base,
                    id: id + ".B2",
                    quote: "twice",
                    title: "Ambiguous",
                  },
                  {
                    ...base,
                    id: id + ".B2",
                    quote: "not present",
                    title: "Missing",
                  },
                ],
                matches: [{ posting: "Imaginary" }],
              });
            },
          },
        });
        setMeta(app.workspace.db, "agent_provider", "codex");
        const original = await generalResume(app, source);
        await page.setViewportSize({ width, height: 820 });
        await page.goto(app.base + "/#/resume");
        const button = (name: string) =>
          page.getByRole("button", { name, exact: true });
        const run = async () => {
          await (
            one
              ? button("Evaluate this experience").nth(1)
              : button("Evaluate resume")
          ).click();
        };
        await run();
        const dialog = page.getByRole("dialog");
        const click = (name: string) =>
          dialog.getByRole("button", { name, exact: true }).click();
        await expect(dialog).toContainText("Ownership unclear.");
        expect(calls[0]).not.toMatch(/Test Person|private@example/);
        if (one)
          expect(calls[0]).not.toMatch(/Payments|Private detail|Build systems/);
        const mode = width === 390 ? "Guided" : "Annotated";
        await expect(button(mode)).toHaveAttribute("aria-pressed", "true");
        const field = dialog.getByLabel(/After ·/);
        await expect(field).toHaveValue("Worked on tools.");
        await field.fill("Developed storage tools.");
        await click(mode === "Annotated" ? "Guided" : "Annotated");
        await expect(field).toHaveValue("Developed storage tools.");
        await click("“Worked on” ↗");
        await expect(dialog.locator("mark")).toHaveText("Worked on");
        await expect(dialog.locator("mark")).toBeInViewport();
        await expect(
          dialog.locator("mark").locator("../..").locator(".."),
        ).toContainText("Storage");
        expect(
          await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBe(0);
        await click("Apply to draft");
        await expect(dialog).toContainText("1 of 3 reviewed");
        await expect(dialog).toContainText("Quote unavailable");
        await expect(
          dialog.getByRole("button", { name: "Apply to draft" }),
        ).toBeDisabled();
        await click("Skip");
        await expect(dialog).toContainText("Quote unavailable");
        await click("Undo last");
        await click("Undo last");
        await expect(field).toHaveValue("Developed storage tools.");
        await click("Apply to draft");
        await click("Skip");
        await click("Skip");
        await click(mode);
        await expect(dialog).toContainText("3 of 3 reviewed");
        await click("Review draft");
        await expect(dialog.locator("ins")).toHaveText(
          "Developed storage tools.",
        );
        expect((await app.api("GET", "/api/versions/" + original)).body).toBe(
          source,
        );
        await click("Save as new version");
        await expect(
          page.getByRole("heading", { name: "General v2" }),
        ).toBeVisible();
        await page.reload();
        const boxes = page.getByLabel("Achievements and responsibilities");
        await expect(boxes.first()).toHaveValue(/Worked on tools/);
        await expect(boxes.nth(1)).toHaveValue(/Developed storage tools/);
        expect((await app.api("GET", "/api/versions/" + original)).body).toBe(
          source,
        );
        await run();
        await click("Close");
        await page
          .getByLabel("Summary", { exact: true })
          .fill("Changed after review.");
        await button("Resume review").click();
        await expect(dialog).toContainText("Draft or target changed");
        await expect(
          dialog.getByRole("button", { name: "Apply to draft" }),
        ).toBeDisabled();
      },
    );
  }

test("Codex retries a malformed response, verifies posting evidence and preserves draft edits", async ({
  page,
  t,
}) => {
  let count = 0;
  const app = await startApp(t, {
    agent: {
      id: "codex",
      async detect() {
        return "logged-in" as const;
      },
      async test() {},
      startSignIn(): never {
        throw Error();
      },
      async preview(prompt: string) {
        expect(prompt).toContain("Build tools");
        if (++count === 1) return "{broken";
        return JSON.stringify({
          report: "Check ownership.",
          findings: [
            {
              id: "E2.B2",
              quote: "Ran tests",
              title: "Review testing",
              rule: "W2",
              question: "What method?",
              reason: "Shows action.",
              suggestion: "Ran tests twice.",
            },
          ],
          matches: [
            {
              posting: "Build tools",
              priority: "must",
              id: "E2.B1",
              quote: "Worked on tools",
              status: "partial",
              reason: "Missing ownership.",
            },
          ],
        });
      },
    },
  });
  setMeta(app.workspace.db, "agent_provider", "codex");
  await generalResume(app, source);
  const job = await position(app, {
    company: "Target",
    title: "Engineer",
    description: "Build tools",
  });
  await page.goto(app.base + "/#/resume");
  await page.getByLabel("Review target").selectOption("position:" + job.id);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Evaluate resume");
  await expect(page.getByText(/incomplete review/)).toBeVisible();
  await click("Retry evaluation");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel(/After ·/)).toHaveValue("Ran tests twice.");
  await dialog.getByText("Evidence and verification").click();
  await expect(dialog).toContainText("Must-haves · 2 / 4");
  await click("Worked on tools ↗");
  await expect(dialog.locator("mark")).toHaveText("Worked on tools");
  await click("Close");
  await page.getByLabel("Review target").selectOption("");
  await click("Resume review");
  await expect(dialog).toContainText("Draft or target changed");
  await expect(
    dialog.getByRole("button", { name: "Apply to draft" }),
  ).toBeDisabled();
});
