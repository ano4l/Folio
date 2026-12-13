import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's native test runner needs the .ts extension.
import { boardNote, fitWithin, photoTitle } from "./board.ts";

test("a photo is scaled by its longer edge and never enlarged", () => {
  assert.deepEqual(fitWithin(4000, 3000, 2000), { width: 2000, height: 1500 });
  assert.deepEqual(fitWithin(3000, 4000, 2000), { width: 1500, height: 2000 });
  assert.deepEqual(fitWithin(1200, 900, 2000), { width: 1200, height: 900 });
  assert.deepEqual(fitWithin(9000, 3, 2000), { width: 2000, height: 1 });
});

test("photos in one batch are numbered", () => {
  assert.equal(photoTitle("13 Dec, 14:05", 0, 1), "Board photo, 13 Dec, 14:05");
  assert.equal(photoTitle("13 Dec, 14:05", 1, 3), "Board photo, 13 Dec, 14:05 (2 of 3)");
});

const part = (changes = {}) => ({
  documentId: "d1", documentTitle: "Third normal form (board photo)", title: "Third normal form",
  note: "## Third normal form\n\n- No transitive dependency", unclear: 0, ...changes,
});

test("a note from one photo says where it came from and keeps the reading as written", () => {
  const note = boardNote([part()], "13 Dec 2026");
  assert.equal(note.title, "Third normal form");
  assert.equal(
    note.text,
    "> Drafted by Folio from a board photo added on 13 Dec 2026. Handwriting can be misread. Check it against the photo.\n\n## Third normal form\n\n- No transitive dependency",
  );
});

test("several photos become sections of one note, with their headings moved down a level", () => {
  const note = boardNote(
    [part({ unclear: 1 }), part({ documentId: "d2", title: "", note: "- CourseCode -> [unclear]", unclear: 2 })],
    "13 Dec 2026",
  );
  assert.equal(note.title, "Third normal form");
  assert.match(note.text, /^> Drafted by Folio from 2 board photos added on 13 Dec 2026\. 3 places it could not read are marked \[unclear\]\. Check it against the photos\./);
  assert.ok(note.text.includes("## Photo 1: Third normal form\n\n### Third normal form\n\n- No transitive dependency"));
  assert.ok(note.text.endsWith("## Photo 2\n\n- CourseCode -> [unclear]"));
});

test("a note with no title from the board is named for the day", () => {
  assert.equal(boardNote([part({ title: "" })], "13 Dec 2026").title, "Board notes, 13 Dec 2026");
});
