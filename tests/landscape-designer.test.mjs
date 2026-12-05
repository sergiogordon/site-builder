// Run with Node 24+. The public demo's quote flow sends the note to the owner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { designRequestNote, landscapeIdea } from "../lib/landscape-ideas.ts";

test("the designer request carries the selected inspiration and preserves the homeowner's notes", () => {
  assert.equal(designRequestNote("native-planting", " Morning sun. Keep the oak. "),
    "Designer follow-up requested. Landscape inspiration: Low-water planting.\n\nMorning sun. Keep the oak.");
});

test("an ordinary quote or unknown gallery choice does not request designer follow-up", () => {
  assert.equal(landscapeIdea("unexpected"), undefined);
  assert.equal(designRequestNote(null, "Keep the oak."), "Keep the oak.");
  assert.equal(designRequestNote("unexpected", "Keep the oak."), "Keep the oak.");
});
