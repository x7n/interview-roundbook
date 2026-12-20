// Intent: the approved desktop plan verifies saved records through the existing upgrade chain.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { assertPreserved } from "../desktop/preserved.ts";
import { Workspace } from "../server/workspace.ts";
import { tempHome } from "./support.ts";

test("version 1 records and moved roles survive migration, and an altered answer is refused", (t) => {
  const root = tempHome(t);
  const oldPath = join(root, "old.db");
  const old = new DatabaseSync(oldPath);
  old.exec(readFileSync(fileURLToPath(new URL("./fixtures/workspace-v1.sql", import.meta.url)), "utf8"));
  old.close();
  const dir = join(root, "stage", "profiles", "default");
  mkdirSync(dir, { recursive: true });
  copyFileSync(oldPath, join(dir, "roundbook.db"));
  const source = new DatabaseSync(oldPath, { readOnly: true });
  const staged = new Workspace(join(root, "stage"), "default");
  t.after(() => { source.close(); staged.close(); });
  assert.doesNotThrow(() => assertPreserved(source, staged.db));
  staged.db.exec("UPDATE answers SET body = 'changed after migration'");
  assert.throws(() => assertPreserved(source, staged.db), /answers/);
});

// Intent: INR-11's approved spec has the upgrade write a saved goal's suggested step dates down so none move;
// the desktop app must accept exactly that and still refuse any other change to the goal.
test("a version 6 goal passes with its suggested dates written down, and a moved or lost date is refused", (t) => {
  const root = tempHome(t);
  const oldPath = join(root, "old.db");
  const old = new DatabaseSync(oldPath);
  old.exec(readFileSync(fileURLToPath(new URL("./fixtures/workspace-v6.sql", import.meta.url)), "utf8"));
  old.close();
  const dir = join(root, "stage", "profiles", "default");
  mkdirSync(dir, { recursive: true });
  copyFileSync(oldPath, join(dir, "roundbook.db"));
  const source = new DatabaseSync(oldPath, { readOnly: true });
  const staged = new Workspace(join(root, "stage"), "default");
  t.after(() => { source.close(); staged.close(); });
  assert.doesNotThrow(() => assertPreserved(source, staged.db));
  // A suggested date (apply), a date the person set (research), the offer date and the timing the upgrade adds.
  for (const [column, moved, saved] of [["apply_by", "2027-01-25", "2027-01-24"], ["research_by", "2027-01-13", "2027-01-12"], ["offer_by", null, "2027-03-19"], ["timing", "anytime", "start"]] as const) {
    const set = staged.db.prepare(`UPDATE goal SET ${column} = ?`);
    set.run(moved);
    assert.throws(() => assertPreserved(source, staged.db), /goal/, column);
    set.run(saved);
  }
  assert.doesNotThrow(() => assertPreserved(source, staged.db));
});
