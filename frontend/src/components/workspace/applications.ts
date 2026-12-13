// Pure logic for the application tracker. No React, no browser APIs.
import {
  dateValue,
  newId,
  type Application,
  type ApplicationStatus,
  type ApplicationType,
  type KitItem,
  type VaultDocument,
} from "./models.ts";

export const pipeline: { status: ApplicationStatus; label: string }[] = [
  { status: "saved", label: "Saved" },
  { status: "applying", label: "Applying" },
  { status: "applied", label: "Applied" },
  { status: "assessment", label: "Assessment" },
  { status: "interview", label: "Interview" },
  { status: "offer", label: "Offer" },
  { status: "closed", label: "Closed" },
];
export const statusLabel = (status: ApplicationStatus) =>
  pipeline.find((item) => item.status === status)?.label ?? status;

export const typeLabels: Record<ApplicationType, string> = {
  job: "Job",
  internship: "Internship",
  graduate: "Graduate programme",
  learnership: "Learnership",
  bursary: "Bursary",
};

/** Statuses where the application has not been sent yet. */
const unsent = (status: ApplicationStatus) => status === "saved" || status === "applying";

// ---------------------------------------------------------------- dates

const months: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
  june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const monthWord = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?";

function validDate(year: number, month: number, day: number) {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1) return "";
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** First date written in a recognised way, as YYYY-MM-DD, with where it ended. */
function firstDate(text: string): { date: string; end: number } | null {
  const forms: { pattern: RegExp; read: (match: RegExpExecArray) => string }[] = [
    {
      pattern: /\b(\d{4})-(\d{2})-(\d{2})\b/,
      read: (m) => validDate(+m[1], +m[2], +m[3]),
    },
    {
      pattern: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${monthWord}\\s*,?\\s+(\\d{4})\\b`, "i"),
      read: (m) => validDate(+m[3], months[m[2].toLowerCase()], +m[1]),
    },
    {
      pattern: new RegExp(`\\b${monthWord}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s+(\\d{4})\\b`, "i"),
      read: (m) => validDate(+m[3], months[m[1].toLowerCase()], +m[2]),
    },
    {
      pattern: /\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/,
      read: (m) => validDate(+m[3], +m[2], +m[1]),
    },
  ];
  let best: { date: string; end: number; start: number } | null = null;
  for (const form of forms) {
    const match = form.pattern.exec(text);
    if (!match) continue;
    const date = form.read(match);
    if (date && (!best || match.index < best.start)) best = { date, end: match.index + match[0].length, start: match.index };
  }
  return best && { date: best.date, end: best.end };
}

const closingWords =
  /\b(clos(?:ing|es|e|ed)(?:\s+date)?|deadline|apply\s+(?:by|before|no\s+later\s+than)|applications?\s+(?:must\s+be\s+)?(?:received|submitted|close|closes|due)|submit(?:ted)?\s+(?:by|before)|no\s+later\s+than|due\s+(?:date|by|on))\b/i;

function closingDate(text: string): string {
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const match = closingWords.exec(lines[index]);
    if (!match) continue;
    const after = lines[index].slice(match.index + match[0].length);
    const same = firstDate(after.slice(0, 80));
    if (same) return same.date;
    // "Closing date:" on one line and the date on the next.
    if (!after.replace(/[\s:.\-–]/g, "")) {
      const next = firstDate((lines[index + 1] ?? "").slice(0, 60));
      if (next) return next.date;
    }
  }
  return "";
}

// ---------------------------------------------------------------- documents

type KitKind =
  | "cv" | "cover" | "id" | "record" | "registration" | "income" | "matric" | "residence" | "reference";

const documentPatterns: { kind: KitKind; label: string; pattern: RegExp }[] = [
  { kind: "cv", label: "CV", pattern: /\b(cv|curriculum vitae|resume|résumé)\b/i },
  {
    kind: "cover",
    label: "Cover letter",
    pattern: /\b(motivation(?:al)?\s+letter|letter\s+of\s+motivation|cover(?:ing)?\s+letter|motivation)\b/i,
  },
  {
    kind: "id",
    label: "Certified ID copy",
    pattern: /\b(certified\s+id|(?:certified\s+)?(?:copy|copies)\s+of\s+(?:your\s+|the\s+)?(?:sa\s+)?(?:id|identity)|id\s+(?:copy|document)|identity\s+document|smart\s+id)/i,
  },
  {
    kind: "record",
    label: "Academic record",
    pattern: /\b(academic\s+(?:transcript|record|results)|(?:university|latest|official|certified)\s+(?:transcript|results)|transcript)/i,
  },
  { kind: "matric", label: "Matric certificate", pattern: /\b(matric|grade\s*12|senior\s+certificate|nsc)\b/i },
  { kind: "registration", label: "Proof of registration", pattern: /\bproof\s+of\s+(?:registration|enrol(?:l)?ment)/i },
  { kind: "residence", label: "Proof of residence", pattern: /\bproof\s+of\s+(?:residence|address)/i },
  {
    kind: "income",
    label: "Proof of household income",
    pattern: /\b(proof\s+of\s+(?:household\s+|family\s+|parents'?\s+)?income|payslips?|affidavit\s+of\s+income|sassa)/i,
  },
  {
    kind: "reference",
    label: "Reference letters",
    pattern: /\b(reference\s+letters?|letters?\s+of\s+reference|referees?)\b/i,
  },
];

/** Which kind of document a kit label or a required-document phrase is. */
function kitKind(label: string): KitKind | null {
  // "Motivation letter" must not be read as a CV, and so on: first match in a fixed order.
  for (const item of documentPatterns) if (item.pattern.test(label)) return item.kind;
  return null;
}

export function kitFromLabels(labels: string[]): KitItem[] {
  const seen = new Set<string>();
  const items: KitItem[] = [];
  for (const raw of labels) {
    const label = raw.trim();
    if (!label) continue;
    const key = (kitKind(label) ?? label).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ id: newId(), label });
  }
  return items;
}

export function defaultKit(type: ApplicationType): KitItem[] {
  const labels: Record<ApplicationType, string[]> = {
    bursary: [
      "Certified ID copy",
      "Academic record",
      "Proof of registration",
      "Proof of household income",
      "Motivation letter",
    ],
    job: ["CV", "Cover letter", "Academic record", "Certified ID copy"],
    internship: ["CV", "Cover letter", "Academic record", "Certified ID copy"],
    graduate: ["CV", "Cover letter", "Academic record", "Certified ID copy"],
    learnership: ["CV", "Certified ID copy", "Matric certificate", "Cover letter"],
  };
  return labels[type].map((label) => ({ id: newId(), label }));
}

// ---------------------------------------------------------------- reading an advert

const bullet = /^\s*(?:[-*•·▪●◦–]|\d{1,2}[.)])\s+/;
const requirementHeading =
  /^\s*(?:the\s+)?(?:minimum\s+|key\s+|essential\s+|desired\s+)?(?:requirements?|qualifications?|skills(?:\s+and\s+\w+)?|competenc(?:y|ies)|what\s+you(?:'ll|\s+will)?\s+need|eligibility(?:\s+criteria)?)\s*:?\s*$/i;
const otherHeading =
  /^\s*(?:duties|responsibilities|key\s+responsibilities|about\s+(?:us|the\s+\w+)|how\s+to\s+apply|benefits|closing\s+date|remuneration|salary|location|description|purpose|enquiries|note|notes)\s*:?\s*$/i;

function requirementLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const found: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (!requirementHeading.test(lines[index].replace(/^#+\s*/, ""))) continue;
    let taken = 0;
    for (let next = index + 1; next < lines.length; next++) {
      const line = lines[next];
      if (!line.trim()) {
        if (taken) break;
        if (next - index > 2) break;
        continue;
      }
      const isBullet = bullet.test(line);
      if (!isBullet && (requirementHeading.test(line) || otherHeading.test(line) || /:\s*$/.test(line.trim()))) break;
      const clean = line.replace(bullet, "").trim();
      if (!clean || clean.length > 200) {
        if (!isBullet) break;
        if (!clean) continue;
      }
      found.push(clean.length > 200 ? `${clean.slice(0, 197)}...` : clean);
      taken++;
    }
  }
  return [...new Set(found)];
}

function labelled(text: string, labels: string[]): string {
  const pattern = new RegExp(`^\\s*(?:${labels.join("|")})\\s*:\\s*(.+)$`, "im");
  return (pattern.exec(text)?.[1] ?? "").trim().replace(/[.;]$/, "");
}

function detectType(text: string): ApplicationType | undefined {
  if (/\b(bursary|bursaries|scholarship)\b/i.test(text)) return "bursary";
  if (/\blearnership\b/i.test(text)) return "learnership";
  if (/\bgraduate\s+(?:programme|program|trainee|development|internship)/i.test(text)) return "graduate";
  if (/\binterns?(?:hip)?\b/i.test(text)) return "internship";
  return undefined;
}

/** Reads what it can from a pasted advert without AI. Leaves out anything it is not sure of. */
export function parseAdvert(text: string): Partial<Application> {
  const result: Partial<Application> = {};
  const closing = closingDate(text);
  if (closing) result.closing = closing;
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(text)?.[0];
  if (email) result.contact = email;
  const url = /https?:\/\/[^\s<>"')]+/i.exec(text)?.[0]?.replace(/[.,;:]+$/, "");
  if (url) result.url = url;
  const location = labelled(text, ["location", "place\\s+of\\s+work", "based\\s+in", "duty\\s+station", "city"]);
  if (location) result.location = location;
  const pay = labelled(text, ["salary", "remuneration", "stipend", "package", "bursary\\s+value", "value"]);
  if (pay) result.pay = pay;
  const organisation = labelled(text, ["company", "organi[sz]ation", "employer", "department", "bursary\\s+provider"]);
  if (organisation) result.organisation = organisation;
  const role = labelled(text, ["position", "job\\s+title", "role", "vacancy", "post"]);
  if (role) result.role = role;
  const type = detectType(text);
  if (type) result.type = type;
  const requirements = requirementLines(text);
  if (requirements.length) result.requirements = requirements;
  const labels = documentPatterns.filter((item) => item.pattern.test(text)).map((item) => {
    // Keep the wording the advert used for letters.
    if (item.kind === "cover") return /motivation/i.test(text) && !/cover(?:ing)?\s+letter/i.test(text) ? "Motivation letter" : "Cover letter";
    return item.label;
  });
  if (labels.length) result.kit = kitFromLabels(labels);
  return result;
}

// ---------------------------------------------------------------- kit and documents

const cvTitle = /\b(cv|curriculum|resume|résumé)\b/i;
const titlePatterns: Record<KitKind, RegExp> = {
  cv: cvTitle,
  cover: /\b(cover\s+letter|motivation)/i,
  id: /\b(id|identity|passport)\b/i,
  record: /\b(transcript|academic\s+record|results|statement\s+of\s+results)\b/i,
  registration: /\b(proof\s+of\s+registration|registration|enrol)/i,
  income: /\b(payslip|income|affidavit)\b/i,
  matric: /\b(matric|senior\s+certificate|nsc)\b/i,
  residence: /\b(residence|utility|municipal|proof\s+of\s+address)\b/i,
  reference: /\b(reference|referee)/i,
};
const typePatterns: Partial<Record<KitKind, RegExp>> = {
  cv: /^cv\b|cv\s*&\s*cover/i,
  cover: /cv\s*&\s*cover|cover\s+letter/i,
  id: /identity|personal\s+record/i,
  record: /academic\s+record|academic/i,
  income: /^tax|income/i,
};

/** Links kit items to library documents that clearly match. Never overwrites a link the user made. */
export function suggestKitDocuments(kit: KitItem[], documents: VaultDocument[]): KitItem[] {
  return kit.map((item) => {
    if (item.documentId) return item;
    const kind = kitKind(item.label);
    if (!kind) return item;
    const byTitle = documents.find((doc) => titlePatterns[kind].test(doc.title));
    let match = byTitle;
    if (!match && typePatterns[kind]) {
      match = documents.find((doc) => {
        if (!typePatterns[kind]!.test(doc.type)) return false;
        // A combined CV and letter file should not be offered as a cover letter when it is titled as a CV only.
        return kind !== "cover" || !cvTitle.test(doc.title) || /cover|motivation/i.test(doc.title);
      });
    }
    return match ? { ...item, documentId: match.id } : item;
  });
}

export function kitKindOf(label: string) {
  return kitKind(label);
}

// ---------------------------------------------------------------- pipeline

export function moveApplication(
  application: Application,
  status: ApplicationStatus,
  now: Date = new Date(),
): Application {
  if (application.status === status) return application;
  const at = now.toISOString();
  return { ...application, status, history: [...application.history, { status, at }], updatedAt: at };
}

export type ApplicationDate = {
  id: string;
  applicationId: string;
  title: string;
  date: string;
  kind: "closing" | "interview";
};

const nameOf = (application: Application) =>
  [application.organisation, application.role].map((part) => part.trim()).filter(Boolean).join(", ") || "Application";

export function applicationDates(applications: Application[]): ApplicationDate[] {
  const out: ApplicationDate[] = [];
  for (const application of applications) {
    if (application.status === "closed") continue;
    if (application.closing && unsent(application.status))
      out.push({
        id: `${application.id}:closing`,
        applicationId: application.id,
        title: `Applications close: ${nameOf(application)}`,
        date: application.closing,
        kind: "closing",
      });
    const interview = application.interviewAt?.slice(0, 10);
    if (interview && /^\d{4}-\d{2}-\d{2}$/.test(interview))
      out.push({
        id: `${application.id}:interview`,
        applicationId: application.id,
        title: `Interview: ${nameOf(application)}`,
        date: interview,
        kind: "interview",
      });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export type ApplicationNudge = {
  applicationId: string;
  kind: "closing" | "follow-up" | "interview" | "kit";
  text: string;
  date?: string;
};

const dayNumber = (date: string) => Math.round(new Date(`${date.slice(0, 10)}T12:00:00Z`).getTime() / 86400000);
export const daysUntil = (date: string, now: Date = new Date()) => dayNumber(date) - dayNumber(dateValue(now));
const inDays = (days: number) => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);
export const missingKit = (application: Application) =>
  application.kit.filter((item) => !item.documentId && !item.done);

export function applicationNudges(applications: Application[], now: Date = new Date()): ApplicationNudge[] {
  const ranked: { rank: number; nudge: ApplicationNudge }[] = [];
  const order = { interview: 0, closing: 1, kit: 2, "follow-up": 3 } as const;
  for (const application of applications) {
    if (application.status === "closed") continue;
    const name = nameOf(application);
    if (application.closing && unsent(application.status)) {
      const days = daysUntil(application.closing, now);
      if (days >= 0 && days <= 7) {
        // One reminder per closing date: the one about missing documents says more.
        const missing = missingKit(application).length;
        ranked.push({
          rank: days * 10 + order.closing,
          nudge: missing
            ? {
                applicationId: application.id,
                kind: "kit",
                text: `${name} closes ${inDays(days)} and ${missing} ${missing === 1 ? "document is" : "documents are"} not linked yet.`,
                date: application.closing,
              }
            : {
                applicationId: application.id,
                kind: "closing",
                text: `${name} closes ${inDays(days)}.`,
                date: application.closing,
              },
        });
      }
    }
    if (application.status === "applied") {
      // Counted from when it was marked applied, so editing notes does not reset it.
      const appliedAt =
        [...application.history].reverse().find((entry) => entry.status === "applied")?.at || application.updatedAt;
      const since = -daysUntil(appliedAt, now);
      if (since > 14)
        ranked.push({
          rank: 80 + order["follow-up"],
          nudge: {
            applicationId: application.id,
            kind: "follow-up",
            text: `You applied to ${name} and nothing has changed for ${since} days. Consider following up.`,
            date: appliedAt.slice(0, 10),
          },
        });
    }
    const interview = application.interviewAt?.slice(0, 10);
    if (interview && /^\d{4}-\d{2}-\d{2}$/.test(interview)) {
      const days = daysUntil(interview, now);
      if (days >= 0 && days <= 3)
        ranked.push({
          rank: days * 10 + order.interview,
          nudge: {
            applicationId: application.id,
            kind: "interview",
            text: `Interview for ${name} ${days === 0 ? "is today" : days === 1 ? "is tomorrow" : `is in ${days} days`}.`,
            date: interview,
          },
        });
    }
  }
  return ranked.sort((a, b) => a.rank - b.rank).map((item) => item.nudge);
}

// ---------------------------------------------------------------- patterns across adverts

const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/['\u2019]/g, "")
    .replace(bullet, "")
    .replace(/^(?:a|an|the|must\s+have|minimum\s+of|at\s+least)\s+/, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

export function requirementCounts(applications: Application[]): { text: string; count: number }[] {
  const counts = new Map<string, { text: string; count: number }>();
  for (const application of applications) {
    const seen = new Set<string>();
    for (const requirement of application.requirements) {
      const key = normalise(requirement);
      if (key.length < 3 || seen.has(key)) continue;
      seen.add(key);
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { text: requirement.replace(bullet, "").trim(), count: 1 });
    }
  }
  return [...counts.values()]
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
}
