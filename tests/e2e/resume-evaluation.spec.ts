import { startApp, generalResume } from "../support.ts";
import { test, expect } from "./browser.ts";
import { setMeta } from "../../server/db.ts";
const book =
  "# Synthetic guide v1\nW1 and W2\nWriting table\nNo posting, no score.\n";

const body =
  "# Synthetic Person\nprivate@example.org\n## Summary\nSUMMARY_ONLY\n## Experience\n### Engineer, Acorn | Team: Payments | Seattle | 2024–Present\n- FIRST_ONLY\n### Engineer, Acorn | Team: Storage | Remote | 2021–2023\n- SECOND_ONLY\n## Education\n### BS, Private School | 2010–2014";
for (const width of [390, 1280])
  test(
    "scope, live rules, setup and selected provider " + width,
    async ({ page, t }) => {
      const calls: { id: string; prompt: string }[] = [];
      let fail = false;
      const fake = (id: "codex") => ({
        id,
        async detect() {
          return "logged-in" as const;
        },
        async test() {},
        startSignIn(): never {
          throw Error();
        },
        async preview(prompt: string, research: boolean) {
          if (research) throw Error("Unexpected research");
          calls.push({ id, prompt });
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (fail) return "";
          return "# Review\n| Rule | Evidence |\n| --- | --- |\n| W1 | Evidence only |\nVerify units.";
        },
      });
      const app = await startApp(t, {
        agent: fake("codex"),
      });
      const { rules } = await app.api("GET", "/api/resume-roundbook");
      await app.api("PUT", "/api/resume-roundbook", {
        previous: rules,
        rules: [book],
      });
      const version = await generalResume(app, body);
      const { id } = await app.api("POST", "/api/companies", {
        name: "Target",
        culture: "Shared signal",
      });
      await app.api("POST", "/api/companies/" + id + "/roles", {
        name: "Engineer",
      });

      await page.setViewportSize({ width, height: 850 });
      await page.goto(app.base + "/#/resume");
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await button("Evaluate resume").click();
      await expect(page.getByRole("dialog")).toContainText("Connect an agent");
      expect(calls).toHaveLength(0);
      await button("Dismiss").click();
      setMeta(app.workspace.db, "agent_provider", "codex");
      await page
        .getByLabel("Review target")
        .selectOption({ label: "Target · Engineer" });
      const row = page.locator(".assignment").nth(1);
      const details = row.getByLabel("Achievements and responsibilities");
      await details.fill("• UNSAVED_SECOND");
      await row.getByText("Evaluate this experience").click();
      await expect(row.getByRole("status")).toBeVisible();
      await expect(row.getByRole("table")).toContainText("Evidence only");
      const first = calls[0]!;
      expect(first.id).toBe("codex");
      for (const word of [
        book,
        "UNSAVED_SECOND",
        "Storage",
        "Acorn",
        "Shared signal",
        "one experience",
      ])
        expect(first.prompt).toContain(word);
      expect(first.prompt).not.toMatch(
        /FIRST_ONLY|SUMMARY_ONLY|Payments|Alpha-private|Alpha-posting|Synthetic Person|private@example/,
      );
      expect(await details.inputValue()).toContain("UNSAVED_SECOND");
      expect((await app.api("GET", "/api/versions/" + version)).body).toBe(
        body,
      );
      await button("Resume Roundbook").click();
      const field = page.getByLabel("Review runbook (Markdown)");
      await expect(field).toHaveValue(book);
      await field.fill(book + "\nCUSTOM-V2");
      await button("Save rules").click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.getByLabel("Summary", { exact: true }).fill("REVISED_SUMMARY");
      fail = true;
      await button("Evaluate resume").click();
      await expect(page.getByText(/No feedback returned/)).toBeVisible();
      fail = false;
      await button("Retry evaluation").click();
      await expect(page.locator(".review-controls table")).toBeVisible();
      expect(calls).toHaveLength(3);
      const last = calls.at(-1)!;
      expect(last.id).toBe("codex");
      for (const word of [
        book,
        "CUSTOM-V2",
        "REVISED_SUMMARY",
        "UNSAVED_SECOND",
        "FIRST_ONLY",
        "whole résumé",
      ])
        expect(last.prompt).toContain(word);
      expect(last.prompt).not.toMatch(
        /Private School|2010|Synthetic Person|private@example|Alpha-private/,
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBe(0);
      await page.reload();
      await button("Resume Roundbook").click();
      await expect(field).toHaveValue(book + "\nCUSTOM-V2");
    },
  );
