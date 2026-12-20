import { strict as assert } from "node:assert";
import { test } from "node:test";
import { companyName, companyNameKey } from "../shared/company-name.ts";
import employers from "../server/discovery/employers.json" with { type: "json" };
import { companyDirectory } from "../ui/src/companyRanking.ts";
import ranked from "../ui/src/us-tech.json" with { type: "json" };

const { companySuggestions, availableNames } = companyDirectory(ranked, employers.map(({ name }) => name));

test("the ranked directory contains 1,000 distinct searchable sponsors plus legacy boards", () => {
  assert.equal(ranked.length, 1000);
  assert.equal(new Set(ranked.map(({ ein }) => ein)).size, 1000);
  const keys = ranked.flatMap(({ name, aliases }) => [name, ...aliases].map(companyNameKey));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(availableNames([]).length, 1006);
  ranked.forEach(({ name, active, aliases }, index) => {
    assert.ok(active > 0 && (!index || ranked[index - 1]!.active >= active));
    for (const term of [name, ...aliases]) assert.equal(companySuggestions([], term)[0]?.name, name);
  });
});

test("aliases resolve to saved IDs without collapsing distinct user records", () => {
  const saved = [{ id: "old", name: " Facebook " }, { id: "new", name: "Meta" }];
  assert.deepEqual(companySuggestions(saved, "meta").slice(0, 2).map(({ id }) => id), ["new", "old"]);
  assert.equal(companySuggestions(saved.slice(0, 1), "meta")[0]?.id, "old");
  assert.ok(!availableNames([" Facebook "]).includes("Meta"));
});

// Intent: INR-60's approved offline picker ranks exact, saved and starter matches without duplicate starters.
test("company suggestions rank saved names and cap local results", () => {
  const saved = [{ id: "saved-anthropic", name: "Anthropic" }, { id: "saved-palantir", name: "Palantir" }, { id: "saved-asana", name: "Asana" }];
  assert.deepEqual(companySuggestions(saved, "an").slice(0, 3).map(({ name, source }) => [name, source]), [["Anthropic", "saved"], ["Asana", "saved"], ["Palantir", "saved"]]);
  assert.deepEqual(companySuggestions(saved, "asana").map(({ name, source }) => [name, source]), [["Asana", "saved"]]);
  assert.equal(companySuggestions(saved, "a").length, 8);
  assert.deepEqual(companySuggestions(saved, "", true).map((item) => item.name), ["Anthropic", "Palantir", "Asana"]);
  assert.deepEqual(companySuggestions(saved, ""), []);
  assert.deepEqual(companySuggestions([], "google").map((item) => item.name), ["Google"]);
});

// Intent: INR-60 preserves whitespace and ASCII-case identity without merging non-ASCII spellings.
test("company identity collapses whitespace and folds ASCII only", () => {
  assert.equal(companyName("  Finch   Works  "), "Finch Works");
  assert.equal(companyNameKey("  FINCH  Works "), "finch works");
  assert.notEqual(companyNameKey("Élan"), companyNameKey("élan"));
});
