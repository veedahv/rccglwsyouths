import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  query,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase";
import { newEventData } from "./events";
import { naira } from "./format";
import type { BudgetItem, Programme, ProgrammeKind, ProgrammePart, ProgrammeStatus } from "@/types";

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const STATUS_LABEL: Record<ProgrammeStatus, string> = {
  suggested: "Suggested",
  approved: "Approved",
  declined: "Declined",
};

export const KIND_LABEL: Record<ProgrammeKind, string> = {
  major: "Major programme",
  side: "Side activity",
  fellowship: "Fellowship idea",
};

export const KIND_HELP: Record<ProgrammeKind, string> = {
  major: "A big one of the year: a concert, conference, outreach…",
  side: "Smaller. Can sit inside a major programme or a regular fellowship.",
  fellowship: "An idea for the weekly fellowship, like a monthly theme.",
};

/** Who proposed it: the name typed in, or whoever entered it for older ideas. */
export function suggestedByOf(p: Pick<Programme, "suggestedBy" | "createdByName">): string {
  return p.suggestedBy?.trim() || p.createdByName;
}

/**
 * Reads days typed as "30", "17 & 18" or "17, 18" for a month of a year. Returns the sorted days, or an error
 * message when something is not a real date (e.g. 30 February).
 */
export function parseDays(text: string, year: number, month: number): { days: number[] } | { error: string } {
  const parts = text.split(/[,&/]|\band\b/i).map((s) => s.trim()).filter(Boolean);
  const inMonth = new Date(year, month, 0).getDate();
  const days: number[] = [];
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 1 || n > inMonth) return { error: `"${part}" is not a day in ${MONTH_NAMES[month - 1]} ${year} (1 to ${inMonth}).` };
    if (!days.includes(n)) days.push(n);
  }
  return { days: days.sort((a, b) => a - b) };
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Sat 30 Jan", or "Sat 17 & Sun 18 Jul" for a two-day programme. Empty when no day is fixed. */
export function daysLabel(p: Pick<Programme, "year" | "month" | "days">, long = false): string {
  if (!p.month || !p.days?.length) return "";
  const month = long ? MONTH_NAMES[p.month - 1] : MONTH_NAMES[p.month - 1].slice(0, 3);
  const days = p.days.map((d) => `${WEEKDAY_SHORT[new Date(p.year, p.month! - 1, d).getDay()]} ${d}`);
  return `${days.join(" & ")} ${month}`;
}

/** The first fixed day as YYYY-MM-DD, or null. */
export function firstDateOf(p: Pick<Programme, "year" | "month" | "days">): string | null {
  if (!p.month || !p.days?.length) return null;
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.days[0]).padStart(2, "0")}`;
}

/** Where it falls in the year: the date when fixed, else the month, else "To be decided". */
export function whenOf(p: Pick<Programme, "year" | "month" | "days">, long = false): string {
  return daysLabel(p, long) || (p.month ? MONTH_NAMES[p.month - 1] : "To be decided");
}

/** How many times a year it would hold (at least once). */
export function timesOf(p: Pick<Programme, "timesPerYear">): number {
  return p.timesPerYear && p.timesPerYear > 1 ? Math.floor(p.timesPerYear) : 1;
}

/** The rough cost for the whole year: one time's budget times how often it holds. */
export function yearBudgetOf(p: Pick<Programme, "estimatedBudget" | "timesPerYear">): number {
  return (p.estimatedBudget ?? 0) * timesOf(p);
}

export interface ProgrammeInput {
  title: string;
  suggestedBy: string;
  kind: ProgrammeKind;
  theme: string;
  audience: string;
  handledBy: string;
  partOf: string; // "" when it stands alone
  togetherWith: string[];
  timesPerYear: number;
  parts: ProgrammePart[];
  notes: string;
  idea: string;
  year: number;
  month: number | null; // null = not decided yet
  days: number[]; // day(s) of the month, empty = date not fixed (needs a month)
  timeNote: string;
  estimatedBudget: number | null;
}

/** Firestore rejects `undefined`; empty optional text/numbers are simply not stored. */
function cleanParts(parts: ProgrammePart[]): ProgrammePart[] {
  return parts
    .filter((p) => p.title.trim())
    .map((p) => ({ id: p.id, title: p.title.trim(), ...(p.details?.trim() ? { details: p.details.trim() } : {}) }));
}

function cleanInput(input: ProgrammeInput) {
  return {
    title: input.title.trim(),
    kind: input.kind,
    year: input.year,
    month: input.month,
    ...(input.month && input.days.length ? { days: input.days } : {}),
    ...(input.suggestedBy.trim() ? { suggestedBy: input.suggestedBy.trim() } : {}),
    ...(input.theme.trim() ? { theme: input.theme.trim() } : {}),
    ...(input.audience.trim() ? { audience: input.audience.trim() } : {}),
    ...(input.handledBy.trim() ? { handledBy: input.handledBy.trim() } : {}),
    ...(input.partOf ? { partOf: input.partOf } : {}),
    ...(input.togetherWith.length ? { togetherWith: input.togetherWith } : {}),
    ...(input.timesPerYear > 1 ? { timesPerYear: Math.floor(input.timesPerYear) } : {}),
    ...(cleanParts(input.parts).length ? { parts: cleanParts(input.parts) } : {}),
    ...(input.notes.trim() ? { notes: input.notes.trim() } : {}),
    ...(input.idea.trim() ? { idea: input.idea.trim() } : {}),
    ...(input.timeNote.trim() ? { timeNote: input.timeNote.trim() } : {}),
    ...(input.estimatedBudget && input.estimatedBudget > 0 ? { estimatedBudget: input.estimatedBudget } : {}),
  };
}

// Filtered on a single field and sorted in the client, so this needs no
// composite Firestore index.
export async function listProgrammes(year: number): Promise<Programme[]> {
  const snap = await getDocs(query(collection(db, "programmes"), where("year", "==", year)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Programme, "id">) }))
    .sort((a, b) => (a.month ?? 99) - (b.month ?? 99) || (a.days?.[0] ?? 99) - (b.days?.[0] ?? 99) || a.createdAt.localeCompare(b.createdAt));
}

export async function createProgramme(
  input: ProgrammeInput,
  author: { uid: string; name: string }
): Promise<void> {
  await addDoc(collection(db, "programmes"), {
    ...cleanInput(input),
    status: "suggested" as ProgrammeStatus,
    createdBy: author.uid,
    createdByName: author.name,
    createdAt: new Date().toISOString(),
  });
}

/**
 * Edits a programme's content. Optional fields are written explicitly
 * (empty string / null) rather than omitted, because updateDoc leaves
 * omitted keys untouched — omitting would make "clear the budget"
 * silently do nothing.
 */
export async function updateProgramme(id: string, input: ProgrammeInput): Promise<void> {
  await updateDoc(doc(db, "programmes", id), {
    title: input.title.trim(),
    kind: input.kind,
    suggestedBy: input.suggestedBy.trim(),
    theme: input.theme.trim(),
    audience: input.audience.trim(),
    handledBy: input.handledBy.trim(),
    partOf: input.partOf || "",
    togetherWith: input.togetherWith,
    timesPerYear: input.timesPerYear > 1 ? Math.floor(input.timesPerYear) : 1,
    parts: cleanParts(input.parts),
    notes: input.notes.trim(),
    year: input.year,
    month: input.month,
    days: input.month ? input.days : [],
    idea: input.idea.trim(),
    timeNote: input.timeNote.trim(),
    estimatedBudget: input.estimatedBudget && input.estimatedBudget > 0 ? input.estimatedBudget : null,
  });
}

/** Approve / decline / put back to "suggested". Records who decided and when. */
export async function setProgrammeStatus(
  id: string,
  status: ProgrammeStatus,
  decidedByName: string
): Promise<void> {
  await updateDoc(doc(db, "programmes", id), {
    status,
    ...(status === "suggested"
      ? { decidedByName: null, decidedAt: null }
      : { decidedByName, decidedAt: new Date().toISOString() }),
  });
}

export async function deleteProgramme(id: string): Promise<void> {
  await deleteDoc(doc(db, "programmes", id));
}

/** Deletes every programme planned for `year`, in batches. Events already made from programmes are left alone. */
export async function deleteAllProgrammes(year: number): Promise<number> {
  const snap = await getDocs(query(collection(db, "programmes"), where("year", "==", year)));
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  return snap.size;
}

/**
 * Creates a real event from an approved programme and links the two, in
 * one atomic batch — so you can never end up with an event but a
 * programme that still says "no event yet" (and a second click creating
 * a duplicate). The programme's idea becomes the event's planning notes,
 * and its rough budget (if any) becomes a single budget line the team
 * can break down later.
 */
export async function createEventFromProgramme(
  programme: Programme,
  details: { title: string; date: string; theme: string },
  createdBy: string
): Promise<string> {
  const budget: BudgetItem[] = programme.estimatedBudget
    ? [{ id: crypto.randomUUID(), item: "Estimated budget (from yearly planner)", price: programme.estimatedBudget }]
    : [];

  const outline = (programme.parts ?? [])
    .map((p, i) => `${i + 1}. ${p.title}${p.details ? `: ${p.details}` : ""}`)
    .join("\n");
  const notes = [
    programme.idea,
    programme.audience ? `For: ${programme.audience}` : "",
    programme.handledBy ? `To be handled by: ${programme.handledBy}` : "",
    outline ? `Outline:\n${outline}` : "",
    programme.notes ? `Things to settle:\n${programme.notes}` : "",
    programme.timeNote ? `Planned timeline: ${programme.timeNote}` : "",
    suggestedByOf(programme) ? `Suggested by ${suggestedByOf(programme)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const eventRef = doc(collection(db, "events"));
  const batch = writeBatch(db);
  batch.set(
    eventRef,
    newEventData({
      title: details.title.trim(),
      date: details.date,
      theme: details.theme,
      createdBy,
      planningNotes: notes,
      budget,
      programmeId: programme.id,
    })
  );
  batch.update(doc(db, "programmes", programme.id), { eventId: eventRef.id });
  await batch.commit();
  return eventRef.id;
}

export function budgetLabel(p: Pick<Programme, "estimatedBudget">): string | null {
  return p.estimatedBudget ? naira(p.estimatedBudget) : null;
}

/* ------------------------------------------------------------------ */
/* Bulk add                                                            */
/* ------------------------------------------------------------------ */

export const BULK_FORMAT =
  "title | kind | month | times a year | suggested by | to be handled by | budget each time | idea | outline | things to settle | attached to | held together with | day(s) | programme focus";

export const BULK_EXAMPLE =
  "Prayer Conference | major | | 3 | Bro Favour | Sis Bunmi | | Extended time of prayer over three days | Day 1: Worship and intercession; Day 2: Teaching on prayer | Venue and funds";

export interface BulkItem extends ProgrammeInput {
  /** Titles, as typed, that become links once everything is saved. */
  attachTitle: string;
  togetherTitles: string[];
}

export interface BulkProgrammeResult {
  items: BulkItem[];
  /** Lines that could not be read, with the line number and why. */
  problems: { line: number; text: string; reason: string }[];
}

function kindFrom(text: string): ProgrammeKind | null {
  const t = text.trim().toLowerCase();
  if (!t) return "major";
  if (t.startsWith("maj")) return "major";
  if (t.startsWith("side") || t.startsWith("small") || t.startsWith("minor")) return "side";
  if (t.startsWith("fell") || t.startsWith("weekly")) return "fellowship";
  return null;
}

function monthFrom(text: string): number | null | undefined {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const n = Number(t);
  if (Number.isInteger(n)) return n >= 1 && n <= 12 ? n : undefined;
  const i = MONTH_NAMES.findIndex((m) => m.toLowerCase() === t || m.toLowerCase().slice(0, 3) === t.slice(0, 3));
  return i >= 0 ? i + 1 : undefined;
}

/**
 * Reads pasted lines, one programme per line, with the fields separated by "|" in the order of BULK_FORMAT (the day(s), like "17 & 18", and the programme focus come last; the idea field is the description).
 * Only the title is needed. Blank lines, lines starting with "#" and a header line starting "title" are
 * skipped. The outline is its parts separated by ";", each optionally "Title: what it covers".
 */
export function parseProgrammeBulk(text: string, year: number, existingTitles: string[] = []): BulkProgrammeResult {
  const items: BulkItem[] = [];
  const problems: BulkProgrammeResult["problems"] = [];
  text.split("\n").forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#") || /^title\s*\|/i.test(line)) return;
    const f = line.split("|").map((p) => p.trim());
    if (!f[0]) return problems.push({ line: index + 1, text: line, reason: "No title." });
    const kind = kindFrom(f[1] ?? "");
    if (!kind) return problems.push({ line: index + 1, text: line, reason: `"${f[1]}" is not a kind. Use major, side or fellowship.` });
    const month = monthFrom(f[2] ?? "");
    if (month === undefined) return problems.push({ line: index + 1, text: line, reason: `"${f[2]}" is not a month.` });
    const times = f[3] ? Number(f[3]) : 1;
    if (!Number.isInteger(times) || times < 1 || times > 52) return problems.push({ line: index + 1, text: line, reason: `"${f[3]}" is not a number of times a year.` });
    const budget = f[6] ? Number(f[6].replace(/[₦,\s]/g, "")) : null;
    if (budget !== null && (!Number.isFinite(budget) || budget < 0)) return problems.push({ line: index + 1, text: line, reason: `"${f[6]}" is not an amount.` });
    let days: number[] = [];
    if (f[12]) {
      if (!month) return problems.push({ line: index + 1, text: line, reason: "A day needs a month too." });
      const read = parseDays(f[12], year, month);
      if ("error" in read) return problems.push({ line: index + 1, text: line, reason: read.error });
      days = read.days;
    }
    const parts: ProgrammePart[] = (f[8] ?? "")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const at = s.indexOf(":");
        return at > 0
          ? { id: crypto.randomUUID(), title: s.slice(0, at).trim(), details: s.slice(at + 1).trim() }
          : { id: crypto.randomUUID(), title: s };
      });
    items.push({
      title: f[0],
      kind,
      year,
      month,
      days,
      timesPerYear: times,
      suggestedBy: f[4] ?? "",
      handledBy: f[5] ?? "",
      estimatedBudget: budget && budget > 0 ? budget : null,
      idea: f[7] ?? "",
      parts,
      notes: f[9] ?? "",
      theme: f[13] ?? "",
      audience: "",
      timeNote: "",
      partOf: "",
      togetherWith: [],
      attachTitle: f[10] ?? "",
      togetherTitles: (f[11] ?? "").split(";").map((t) => t.trim()).filter(Boolean),
    });
  });

  // Links are by title: each must be another line here or a programme already in the planner.
  const known = new Set([...existingTitles, ...items.map((i) => i.title)].map((t) => t.toLowerCase()));
  items.forEach((it) => {
    const missing = [it.attachTitle, ...it.togetherTitles].filter((t) => t && !known.has(t.toLowerCase()));
    if (missing.length) {
      problems.push({ line: 0, text: it.title, reason: `“${it.title}” links to ${missing.map((m) => `“${m}”`).join(", ")}, which is not in this list or the planner. It will be added without that link.` });
    }
  });
  return { items, problems };
}

/** Adds many ideas at once, all as "suggested", in batches. */
export async function createProgrammes(
  inputs: BulkItem[],
  author: { uid: string; name: string },
  existing: Pick<Programme, "id" | "title">[] = []
): Promise<void> {
  const now = new Date().toISOString();
  // Make every ID first, so the links between the new ones can point at each other.
  const refs = inputs.map(() => doc(collection(db, "programmes")));
  const byTitle = new Map<string, string>();
  existing.forEach((e) => byTitle.set(e.title.toLowerCase(), e.id));
  inputs.forEach((input, i) => byTitle.set(input.title.toLowerCase(), refs[i].id));

  for (let i = 0; i < inputs.length; i += 400) {
    const batch = writeBatch(db);
    inputs.slice(i, i + 400).forEach((input, j) => {
      const ref = refs[i + j];
      const partOf = byTitle.get(input.attachTitle.toLowerCase());
      const togetherWith = input.togetherTitles.map((t) => byTitle.get(t.toLowerCase())).filter((x): x is string => !!x && x !== ref.id);
      batch.set(ref, {
        ...cleanInput({ ...input, partOf: partOf && partOf !== ref.id ? partOf : "", togetherWith }),
        status: "suggested" as ProgrammeStatus,
        createdBy: author.uid,
        createdByName: author.name,
        createdAt: now,
      });
    });
    await batch.commit();
  }
}

/* ------------------------------------------------------------------ */
/* Programmes that go together                                         */
/* ------------------------------------------------------------------ */

export interface ProgrammeGroup {
  programme: Programme;
  /** Programmes attached to this one: they come with it (Professional Sunday with the career programme). */
  attached: Programme[];
}

/**
 * Puts each attached programme under the one it is attached to. An attached programme whose parent is not in
 * `list` (filtered out, in another group, or deleted) stands on its own.
 */
export function groupAttached(list: Programme[]): ProgrammeGroup[] {
  const ids = new Set(list.map((p) => p.id));
  const kids = new Map<string, Programme[]>();
  const tops: Programme[] = [];
  for (const p of list) {
    if (p.partOf && p.partOf !== p.id && ids.has(p.partOf)) kids.set(p.partOf, [...(kids.get(p.partOf) ?? []), p]);
    else tops.push(p);
  }
  return tops.map((programme) => ({ programme, attached: kids.get(programme.id) ?? [] }));
}

/** The programmes this one is meant to be held together with, whichever of the two recorded it. */
export function togetherOf(p: Programme, all: Programme[]): Programme[] {
  return all.filter((o) => o.id !== p.id && ((p.togetherWith ?? []).includes(o.id) || (o.togetherWith ?? []).includes(p.id)));
}

/** The month a programme is shown in: its own, or its parent's when it has none. */
export function monthOf(p: Programme, all: Programme[]): number | null {
  if (p.month) return p.month;
  const parent = p.partOf ? all.find((o) => o.id === p.partOf) : undefined;
  return parent?.month ?? null;
}
