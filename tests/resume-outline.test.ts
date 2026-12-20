// Intent: the approved blank résumé starts with summary, experience, education and skills, without Projects.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BLANK_RESUME, parseResume } from "../shared/resume.ts";

test("the blank outline has the approved sections in order", () => {
  assert.deepEqual(parseResume(BLANK_RESUME).filter((block) => block.kind === "section").map((block) => block.text), ["Summary", "Experience", "Education", "Skills"]);
});
