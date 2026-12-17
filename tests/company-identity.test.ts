import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyDetail, GoalDetail } from "../shared/types.ts";
import { today } from "../server/goal.ts";
import { startApp } from "./support.ts";

const plus = (days: number) => new Date(Date.parse(`${today()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

// Intent: INR-60 requires whitespace and ASCII-case duplicate protection and transactional Goal ID reuse.
test("manual creates and Goal reuse saved IDs and reject ambiguous legacy matches", async (t) => {
  const app = await startApp(t);
  const original = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Finch Works", culture: "Write decisions down." });
  await assert.rejects(app.api("POST", "/api/companies", { name: "  FINCH   works  " }), (error: { status: number }) => error.status === 409);
  const goal = await app.api<{ goal: GoalDetail }>("PUT", "/api/goal", { offerBy: plus(70), startBy: plus(100), targets: [{ company: " finch  works ", role: "Backend Engineer" }] });
  assert.equal(goal.goal.targets[0]!.companyId, original.id);
  assert.equal((await app.api<CompanyDetail>("GET", `/api/companies/${original.id}`)).culture, "Write decisions down.");
  const other = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Alder Labs" });
  app.workspace.db.prepare("UPDATE companies SET name = ? WHERE id = ?").run(" Finch  Works ", original.id);
  await assert.rejects(app.api("PATCH", `/api/companies/${other.id}`, { name: "finch works" }), (error: { status: number }) => error.status === 409);
  assert.equal((await app.api<CompanyDetail>("GET", `/api/companies/${other.id}`)).name, "Alder Labs");
  await app.api("PATCH", `/api/companies/${original.id}`, { name: "Finch Works" });
  app.workspace.db.prepare("UPDATE companies SET name = ? WHERE id = ?").run(" Finch  Works ", other.id);
  const before = await app.api("GET", "/api/goal");
  await assert.rejects(app.api("PUT", "/api/goal", { offerBy: plus(70), startBy: plus(100), targets: [{ company: "FINCH works", role: "Data Engineer" }] }), (error: { status: number }) => error.status === 409);
  assert.deepEqual(await app.api("GET", "/api/goal"), before);
  const selected = await app.api<{ goal: GoalDetail }>("PUT", "/api/goal", { offerBy: plus(70), startBy: plus(100), targets: [{ companyId: other.id, company: " Finch  Works ", role: "Data Engineer" }] });
  assert.equal(selected.goal.targets[0]!.companyId, other.id);
});
