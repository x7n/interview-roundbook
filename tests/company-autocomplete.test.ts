import { strict as assert } from "node:assert";
import { test } from "node:test";
import { companyName, companyNameKey } from "../shared/company-name.ts";
import employers from "../server/discovery/employers.json" with { type: "json" };
import { rankCompanies } from "../ui/src/companyRanking.ts";

const starterNames = [...employers.map((employer) => employer.name), "Google"];
const companySuggestions = (saved: { id: string; name: string }[], input: string, offerEmpty = false) => rankCompanies(saved, starterNames, input, offerEmpty);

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
