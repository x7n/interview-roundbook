// Intent: INR-17's approved Goal specification counts a shared question once and shows the furthest matching job.
import type { CompanyDetail, GoalDetail, PositionDetail } from "../../shared/types.ts";
import { generalResume, position, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const plus = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("sv-SE");

test("one shared question counts once across two target roles at the same company", async ({ page, t }) => {
  const app = await startApp(t);
  const { goal } = await app.api<{ goal: GoalDetail }>("PUT", "/api/goal", { offerBy: plus(90), startBy: plus(120), targets: [{ company: "Northwind", role: "Backend Engineer" }, { company: "Northwind", role: "Platform Engineer" }] });
  const company = await app.api<CompanyDetail>("GET", `/api/companies/${goal.targets[0]!.companyId}`);
  for (const target of goal.targets) {
    const process = company.processes.find((p) => p.roleIds.includes(target.roleId))!;
    await app.api("PUT", `/api/process-rounds/${process.rounds[0]!.id}/questions/design-webhook-delivery`);
  }
  await page.goto(`${app.base}/#/goal`);
  await expect(page.locator(".goal-timeline").getByRole("button", { name: /Practice/ })).toContainText("0 of 1");
  await app.api("PUT", `/api/companies/${company.id}/questions/design-webhook-delivery/practiced`, { practiced: true });
  await page.reload();
  await expect(page.locator(".goal-timeline").getByRole("button", { name: /Practice/ })).toContainText("1 of 1");
  await expect(page.locator(".goal-targets li")).toHaveCount(2);
});

test("the target shows the job that progressed furthest, not the newest matching job", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("PUT", "/api/goal", { offerBy: plus(90), startBy: plus(120), targets: [{ company: "Northwind", role: "Backend Engineer" }] });
  const first = await position(app, { company: "Northwind", title: "Backend Engineer" });
  const version = await generalResume(app);
  await app.api("POST", `/api/positions/${first.id}/submissions`, { resumeVersionId: version, submittedOn: plus(0), note: "" });
  let job = await app.api<PositionDetail>("GET", `/api/positions/${first.id}`);
  job = await app.api<PositionDetail>("POST", `/api/positions/${job.id}/heard-back`, { expected: job.updatedAt });
  await app.api("PUT", `/api/rounds/${job.rounds[0]!.id}/result`, { result: "passed", expected: job.updatedAt });
  const newer = await position(app, { company: "northwind", title: "Senior Backend Engineer" });
  await app.api("POST", `/api/positions/${newer.id}/submissions`, { resumeVersionId: version, submittedOn: plus(0), note: "" });
  await page.goto(`${app.base}/#/goal`);
  await expect(page.locator(".goal-targets li").getByRole("link", { name: "System design" })).toHaveAttribute("href", `#/position/${first.id}`);
  await expect(page.locator(".goal-timeline").getByRole("button", { name: /Interview/ })).toContainText("1 past first round");
  await expect(page.locator(".goal-timeline").getByRole("button", { name: /Apply/ })).toContainText("1 of 1");
  let second = await app.api<PositionDetail>("GET", `/api/positions/${newer.id}`);
  second = await app.api<PositionDetail>("POST", `/api/positions/${second.id}/heard-back`, { expected: second.updatedAt });
  await app.api("PUT", `/api/rounds/${second.rounds[0]!.id}/result`, { result: "passed", expected: second.updatedAt });
  await page.reload();
  await expect(page.locator(".goal-timeline").getByRole("button", { name: /Interview/ })).toContainText("1 past first round");
  job = await app.api<PositionDetail>("GET", `/api/positions/${first.id}`);
  job = await app.api<PositionDetail>("PUT", `/api/rounds/${job.rounds[1]!.id}/result`, { result: "passed", expected: job.updatedAt });
  await app.api("PUT", `/api/rounds/${job.rounds[2]!.id}/result`, { result: "ended", expected: job.updatedAt });
  second = await app.api<PositionDetail>("GET", `/api/positions/${newer.id}`);
  await app.api("PUT", `/api/rounds/${second.rounds[1]!.id}/questions/design-webhook-delivery`);
  await page.reload();
  await expect(page.locator(".company-list").first().locator("li").first()).toContainText("Practice System design for Northwind");
});
