import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import {
  applicationDates,
  applicationNudges,
  defaultKit,
  moveApplication,
  parseAdvert,
  pipeline,
  requirementCounts,
  suggestKitDocuments,
} from "./applications.ts";
// @ts-ignore Node's native test runner uses explicit TypeScript extensions.
import type { Application, VaultDocument } from "./models.ts";

const app = (partial: Partial<Application> = {}): Application => ({
  id: "a1",
  organisation: "Acme",
  role: "Analyst",
  type: "job",
  status: "saved",
  requirements: [],
  kit: [],
  history: [{ status: "saved", at: "2027-01-01T08:00:00.000Z" }],
  createdAt: "2027-01-01T08:00:00.000Z",
  updatedAt: "2027-01-01T08:00:00.000Z",
  ...partial,
});
const doc = (id: string, title: string, type: string): VaultDocument => ({
  id,
  title,
  type,
  date: "",
  pages: 1,
  status: "Ready",
  confidence: 1,
  summary: "",
  entities: [],
});

test("pipeline has seven statuses in order", () => {
  assert.deepEqual(
    pipeline.map((item) => item.label),
    ["Saved", "Applying", "Applied", "Assessment", "Interview", "Offer", "Closed"],
  );
});

test("parseAdvert reads closing dates in South African forms", () => {
  assert.equal(parseAdvert("Closing date: 31 January 2027").closing, "2027-01-31");
  assert.equal(parseAdvert("Applications close 15 Feb 2027 at noon").closing, "2027-02-15");
  assert.equal(parseAdvert("Please apply by 2027-02-15.").closing, "2027-02-15");
  assert.equal(parseAdvert("Closing date: 15/02/2027").closing, "2027-02-15");
  assert.equal(parseAdvert("Deadline: March 3rd, 2027").closing, "2027-03-03");
  assert.equal(parseAdvert("Closing date:\n12 April 2027").closing, "2027-04-12");
});

test("parseAdvert does not pick dates that are not closing dates", () => {
  assert.equal(parseAdvert("Established 12 March 1998. We are hiring.").closing, undefined);
  assert.equal(parseAdvert("Founded in 1998 and growing since 2003.").closing, undefined);
  assert.equal(parseAdvert("Established 1998. Applications close 20 March 2027.").closing, "2027-03-20");
  assert.equal(parseAdvert("Closing date: 31/02/2027").closing, undefined);
});

test("parseAdvert reads contact, link, location and does not guess names", () => {
  const found = parseAdvert(
    "Apply at https://careers.example.co.za/jobs/42. or email hr@example.co.za\nLocation: Johannesburg",
  );
  assert.equal(found.contact, "hr@example.co.za");
  assert.equal(found.url, "https://careers.example.co.za/jobs/42");
  assert.equal(found.location, "Johannesburg");
  assert.equal(found.organisation, undefined);
  assert.equal(found.role, undefined);
});

test("parseAdvert collects requirements and required documents", () => {
  const found = parseAdvert(
    [
      "Engineering Bursary 2027",
      "",
      "Minimum requirements:",
      "- Matric with 65% average",
      "- South African citizen",
      "2. Proof of financial need",
      "",
      "How to apply:",
      "Send a certified copy of your ID, your academic transcript, proof of registration,",
      "a motivation letter and proof of household income.",
    ].join("\n"),
  );
  assert.equal(found.type, "bursary");
  assert.deepEqual(found.requirements, [
    "Matric with 65% average",
    "South African citizen",
    "Proof of financial need",
  ]);
  const labels = found.kit?.map((item) => item.label) ?? [];
  for (const label of [
    "Certified ID copy",
    "Academic record",
    "Proof of registration",
    "Motivation letter",
    "Proof of household income",
  ])
    assert.ok(labels.includes(label), label);
  assert.ok(!labels.includes("CV"));
});

test("defaultKit follows the type", () => {
  assert.deepEqual(
    defaultKit("bursary").map((item) => item.label),
    ["Certified ID copy", "Academic record", "Proof of registration", "Proof of household income", "Motivation letter"],
  );
  assert.ok(defaultKit("internship").some((item) => item.label === "CV"));
});

test("suggestKitDocuments links clear matches and keeps the user's links", () => {
  const kit = [
    { id: "1", label: "CV" },
    { id: "2", label: "Academic record" },
    { id: "3", label: "Certified ID copy", documentId: "mine" },
    { id: "4", label: "Proof of residence" },
  ];
  const result = suggestKitDocuments(kit, [
    doc("d1", "Thandi CV 2027", "CV & Cover Letter"),
    doc("d2", "Results 2026", "Academic Record"),
    doc("d3", "Identity", "Identity & Personal Record"),
    doc("d4", "Lecture 1", "Lecture Notes"),
  ]);
  assert.equal(result[0].documentId, "d1");
  assert.equal(result[1].documentId, "d2");
  assert.equal(result[2].documentId, "mine");
  assert.equal(result[3].documentId, undefined);
});

test("moveApplication records history", () => {
  const moved = moveApplication(app(), "applied", new Date("2027-01-05T10:00:00.000Z"));
  assert.equal(moved.status, "applied");
  assert.equal(moved.history.length, 2);
  assert.equal(moved.updatedAt, "2027-01-05T10:00:00.000Z");
  const same = app();
  assert.equal(moveApplication(same, "saved"), same);
});

test("applicationDates skips closed and applied closings", () => {
  const dates = applicationDates([
    app({ id: "a", closing: "2027-02-01" }),
    app({ id: "b", closing: "2027-02-02", status: "applied" }),
    app({ id: "c", closing: "2027-02-03", status: "closed" }),
    app({ id: "d", status: "interview", interviewAt: "2027-02-04T09:00" }),
  ]);
  assert.deepEqual(
    dates.map((item) => [item.applicationId, item.kind, item.date]),
    [
      ["a", "closing", "2027-02-01"],
      ["d", "interview", "2027-02-04"],
    ],
  );
});

test("applicationNudges orders by urgency", () => {
  const now = new Date("2027-02-01T09:00:00");
  const nudges = applicationNudges(
    [
      app({ id: "a", closing: "2027-02-05", kit: [{ id: "k", label: "CV" }] }),
      app({ id: "b", closing: "2027-02-20" }),
      app({ id: "c", status: "applied", updatedAt: "2027-01-10T08:00:00.000Z" }),
      app({ id: "d", status: "interview", interviewAt: "2027-02-02" }),
      app({ id: "e", status: "applied", updatedAt: "2027-01-30T08:00:00.000Z" }),
    ],
    now,
  );
  assert.deepEqual(
    nudges.map((item) => `${item.applicationId}:${item.kind}`),
    ["d:interview", "a:kit", "c:follow-up"],
  );
});

test("requirementCounts keeps requirements that recur", () => {
  const counts = requirementCounts([
    app({ id: "1", requirements: ["Valid driver's licence", "Excel skills", "Team player"] }),
    app({ id: "2", requirements: ["valid drivers licence.", "Excel skills"] }),
    app({ id: "3", requirements: ["Excel skills", "Excel skills"] }),
  ]);
  assert.deepEqual(
    counts.map((item) => [item.text, item.count]),
    [
      ["Excel skills", 3],
      ["Valid driver's licence", 2],
    ],
  );
});
