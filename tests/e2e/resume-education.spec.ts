import {orderedText} from "../../shared/resumeSchema.ts";
// Intent: the approved résumé editor exposes education as degree and school without rewriting other text.
import { generalResume, RESUME, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";
import type { Resume } from "../../shared/types.ts";

test("edit the school of an education entry and save the remaining text unchanged", async ({
  page,
  t,
}) => {
  const app = await startApp(t);
  const original = `${RESUME}\n## Education\n### BSc Computer Science, Oregon State University | 2014–2018\nGraduated with honors.\n`;
  await generalResume(app, original);
  await page.goto(`${app.base}/#/resume`);
  await expect(page.getByLabel("Degree")).toHaveValue("BSc Computer Science");
  await expect(page.getByLabel("School")).toHaveValue(
    "Oregon State University",
  );
  await expect(page.getByLabel("Details")).toHaveCount(0);
  await page.getByLabel("School").fill("Portland State University");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes: Resume[] = await (
    await page.request.get(`${app.base}/api/resumes`)
  ).json();
  const id = resumes[0]!.versions[1]!.id;
  const saved: string = (
    await (await page.request.get(`${app.base}/api/versions/${id}`)).json()
  ).body;
  expect(saved).toBe(
    orderedText(original.trimEnd()).text
      .trimEnd()
      .replace("Oregon State University", "Portland State University"),
  );
});

for (const width of [390, 1280])
  test(
    "flat skills and private education notes in historical and new versions " +
      width,
    async ({ page, t }) => {
      const app = await startApp(t);
      const original =
        "# Taylor\n## Summary\nEngineer\n## Education\n### BSc, Cedar University | 2010–2014\nPrivate note\n## Technical Skills\n### Database\n- SQL, Redis\nCloud: AWS, Azure";
      const id = await generalResume(app, original);
      await page.setViewportSize({ width, height: 830 });
      await page.goto(app.base + "/#/resume");
      const values = () =>
        page
          .locator(".resume-flat li textarea")
          .evaluateAll((els) =>
            els.map((el) => (el as HTMLTextAreaElement).value),
          );
      await expect(page.getByLabel("School")).toHaveValue("Cedar University");
      expect(await values()).toEqual([
        "Database",
        "SQL, Redis",
        "Cloud: AWS, Azure",
      ]);
      await page.getByLabel("Skill 3", { exact: true }).fill("Cloud: AWS, GCP");
      await page.getByText("+ Add skill", { exact: true }).click();
      await page.getByLabel("Skill 4", { exact: true }).fill("Python");
      await page.getByRole("button", { name: "Save as version 2" }).click();
      await expect(
        page.getByRole("heading", { name: "General v2" }),
      ).toBeVisible();
      await page.reload();
      await expect(page.getByLabel("Skill 4", { exact: true })).toHaveValue(
        "Python",
      );
      expect(await values()).toEqual([
        "Database",
        "SQL, Redis",
        "Cloud: AWS, GCP",
        "Python",
      ]);
      await page.locator(".resume-version-menu > summary").click();
      await page.getByRole("link", { name: /^v1/ }).click();
      await expect(
        page.getByRole("heading", { name: "General v1" }),
      ).toBeVisible();
      expect(await values()).toEqual([
        "Database",
        "SQL, Redis",
        "Cloud: AWS, Azure",
      ]);
      await page.getByRole("button", { name: "Preview", exact: true }).click();
      await expect(page.locator(".sheet")).not.toHaveText(
        /2010|2014|Private note/,
      );
      await expect(page.locator(".sheet .sheet-bullet")).toHaveCount(3);
      expect((await app.api("GET", "/api/versions/" + id)).body).toBe(original);
    },
  );
