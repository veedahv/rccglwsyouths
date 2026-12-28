import { jsPDF } from "jspdf";
import {
  CONTENT_W,
  Ctx,
  DEFAULT_ORG_NAME,
  GREEN,
  INK,
  MARGIN,
  MUTED,
  NAVY,
  drawFooters,
  drawFullHeader,
  drawSectionTitle,
  drawRow,
  drawTableHeader,
  ensureSpace,
  PAGE_W,
  loadReportLogos,
  longDate,
  type Cell,
  type Col,
  type ReportLogos,
} from "./reportPdf";
import { pdfSafe } from "./eventDocumentPdf";
import { capitalizeName } from "./format";
import { KIND_LABEL, MONTH_NAMES, STATUS_LABEL, daysLabel, groupAttached, suggestedByOf, timesOf, togetherOf, whenOf, yearBudgetOf } from "./programmes";
import { naira } from "./format";
import type { Programme } from "@/types";

export interface PlannerExportOptions {
  year: number;
  /** Print who suggested each programme. Off by default: it is not always wanted on a shared copy. */
  includeSuggestedBy: boolean;
  /** Print the idea, outline and things to settle under each programme. */
  includeDetails: boolean;
  /** Include programmes that were declined. */
  includeDeclined: boolean;
}

const KIND_RANK = { major: 0, side: 1, fellowship: 2 } as const;

function chosen(programmes: Programme[], options: PlannerExportOptions): Programme[] {
  return programmes
    .filter((p) => options.includeDeclined || p.status !== "declined")
    // By month, then major programmes first, then in the order they were added.
    .sort((a, b) => (a.month ?? 99) - (b.month ?? 99) || (a.days?.[0] ?? 99) - (b.days?.[0] ?? 99) || KIND_RANK[a.kind ?? "side"] - KIND_RANK[b.kind ?? "side"] || a.createdAt.localeCompare(b.createdAt));
}

/** The titles a programme is linked to, among the ones being shown. */
function linksOf(p: Programme, list: Programme[]): { attachedTo?: string; together: string[] } {
  return {
    attachedTo: p.partOf ? list.find((o) => o.id === p.partOf)?.title : undefined,
    together: togetherOf(p, list).map((o) => o.title),
  };
}

/** Each programme followed by the ones attached to it. */
function withAttached(list: Programme[]): { p: Programme; attached: boolean }[] {
  return groupAttached(list).flatMap((g) => [{ p: g.programme, attached: false }, ...g.attached.map((c) => ({ p: c, attached: true }))]);
}

function money(n: number): string {
  return `N${Math.round(n).toLocaleString("en-NG")}`;
}

/* ------------------------------ proposal PDF ---------------------------- */

const TINT_ROW: [number, number, number] = [232, 229, 246];

export interface ProposalOptions extends PlannerExportOptions {
  /** A box on each programme for the pastors to tick: approved or not approved. */
  approvalBoxes: boolean;
  /** Who signs the greeting letter, e.g. { name: "Akande Favour", title: "Youth Minister" }. Empty = the Youth Executive Committee. */
  signedBy?: { name: string; title?: string }[];
}

function wrapLines(ctx: Ctx, text: string, opts: { size: number; bold?: boolean; color: [number, number, number]; indent?: number; gap?: number }) {
  const { doc } = ctx;
  doc.setFont("helvetica", opts.bold ? "bold" : "normal");
  doc.setFontSize(opts.size);
  const lineH = opts.size * 0.45;
  const lines = doc.splitTextToSize(pdfSafe(text), CONTENT_W - (opts.indent ?? 0)) as string[];
  for (const line of lines) {
    ensureSpace(ctx, lineH + 1);
    doc.setFont("helvetica", opts.bold ? "bold" : "normal");
    doc.setFontSize(opts.size);
    doc.setTextColor(...opts.color);
    doc.text(line, MARGIN + (opts.indent ?? 0), ctx.y + lineH * 0.8);
    ctx.y += lineH;
  }
  ctx.y += opts.gap ?? 0;
}

function whenText(p: Programme): string {
  const when = whenOf(p, true);
  const times = timesOf(p);
  return times > 1 ? `${when} · ${times}x a year` : when;
}

function drawProgramme(ctx: Ctx, p: Programme, options: ProposalOptions, list: Programme[], attached = false) {
  ensureSpace(ctx, 26);
  const times = timesOf(p);
  const links = linksOf(p, list);
  const facts = [
    attached && links.attachedTo ? `Attached to ${links.attachedTo}` : null,
    attached && !p.month && times === 1 ? null : whenText(p), // an attached programme with no month of its own simply comes with its parent
    p.timeNote,
    p.theme ? `Theme: ${p.theme}` : null,
    p.audience ? `For: ${p.audience}` : null,
  ].filter(Boolean) as string[];

  wrapLines(ctx, p.title, { size: 11, bold: true, color: NAVY });
  wrapLines(ctx, facts.join("  ·  "), { size: 8.5, color: MUTED });
  // Who will run it is for the team, so it is never printed for the pastors.
  if (options.includeSuggestedBy) wrapLines(ctx, `Suggested by: ${suggestedByOf(p)}`, { size: 9, color: INK });
  if (links.together.length) wrapLines(ctx, `Held together with: ${links.together.join(", ")}`, { size: 9, color: INK });
  if (p.estimatedBudget) {
    wrapLines(
      ctx,
      times > 1 ? `Rough budget: ${money(p.estimatedBudget)} each time, ${money(yearBudgetOf(p))} for the year` : `Rough budget: ${money(p.estimatedBudget)}`,
      { size: 9, color: INK }
    );
  }
  if (options.includeDetails) {
    if (p.idea) wrapLines(ctx, p.idea, { size: 9.5, color: INK, gap: 0.8 });
    if (p.parts?.length) {
      p.parts.forEach((part, i) =>
        wrapLines(ctx, `${i + 1}. ${part.title}${part.details ? `: ${part.details}` : ""}`, { size: 9, color: INK, indent: 4 })
      );
      ctx.y += 0.8;
    }
    if (p.notes) {
      wrapLines(ctx, "To settle:", { size: 8.5, bold: true, color: MUTED });
      wrapLines(ctx, p.notes, { size: 9, color: INK });
    }
  }
  ctx.y += 1.5;
  ctx.doc.setDrawColor(228, 225, 240);
  ctx.doc.setLineWidth(0.15);
  ctx.doc.line(MARGIN, ctx.y, MARGIN + CONTENT_W, ctx.y);
  ctx.y += 3.5;
}

const CHURCH_NAME = "Living Water Sanctuary, Area Headquarters";

// The department's standing mission, printed in the introduction.
const MISSION = [
  "Win and develop souls for Christ",
  "Increase church membership by 20%",
  "Train the youths and teens to become Christ-centered and spirit filled",
  "Promote productivity amongst youths and teens",
  "Reach out to the needy and helpless",
  "Increase church workforce and dedication.",
];

function bullets(ctx: Ctx, items: string[]) {
  items.forEach((t) => wrapLines(ctx, `-  ${t}`, { size: 10, color: INK, indent: 4, gap: 0.6 }));
  ctx.y += 2;
}

function heading(ctx: Ctx, text: string) {
  ensureSpace(ctx, 30);
  ctx.y += 2;
  wrapLines(ctx, text, { size: 13, bold: true, color: NAVY, gap: 2 });
}

/** The line that says what a programme is about, for the "Programme focus" column. */
function focusOf(p: Programme): string {
  return p.theme?.trim() || shortIdea(p.idea, 80);
}

function drawDecisionBox(ctx: Ctx) {
  const { doc } = ctx;
  const rows: [string, number][] = [
    ["Decision", 11],
    ["Pastorate's comments", 24],
    ["Name / signature", 14],
    ["Date", 11],
  ];
  const total = rows.reduce((n, r) => n + r[1], 0);
  ensureSpace(ctx, total + 4);
  const labelW = 46;
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.25);
  let y = ctx.y;
  rows.forEach(([label, h]) => {
    doc.rect(MARGIN, y, CONTENT_W, h);
    doc.line(MARGIN + labelW, y, MARGIN + labelW, y + h);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...NAVY);
    doc.text(label, MARGIN + 3, y + 6.5);
    if (label === "Decision") {
      const boxes = ["Approved", "Approved with amendments", "Not approved"];
      let x = MARGIN + labelW + 4;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...INK);
      boxes.forEach((t) => {
        doc.rect(x, y + 3.6, 3.4, 3.4);
        doc.text(t, x + 5, y + 6.4);
        x += 5 + doc.getTextWidth(t) + 6;
      });
    }
    y += h;
  });
  ctx.y = y + 4;
}

/**
 * The year's plan as a proposal for the Senior Pastor and the Youth Pastor to approve, laid out like the
 * department's own proposal: a cover block, a greeting, the introduction (major programmes and mission), the
 * schedule table, recurring programmes, the details of each programme, implementation notes and a decision box.
 * A programme with no month, or with a month but no day, is still listed, with "To be decided" / "To be fixed".
 */
export function buildProposalPdf(programmes: Programme[], options: ProposalOptions, logos: ReportLogos): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const ctx: Ctx = { doc, y: 0, logos, orgName: DEFAULT_ORG_NAME, runningTitle: "" };
  const list = chosen(programmes, options);
  const { year } = options;

  drawFullHeader(ctx, `Annual Programme Proposal ${year}`);
  wrapLines(ctx, "Submitted to the Pastorate for consideration and approval", { size: 10, color: MUTED, gap: 4 });

  const infoCols: Col[] = [
    { header: "", x: MARGIN, w: 52 },
    { header: "", x: MARGIN + 52, w: CONTENT_W - 52 },
  ];
  const info: [string, string][] = [
    ["Church", CHURCH_NAME],
    ["Fellowship / Department", "Youth Fellowship"],
    ["Planning year", `January - December ${year}`],
  ];
  info.forEach(([k, v], i) => drawRow(ctx, infoCols, [{ text: k, bold: true, color: NAVY }, { text: pdfSafe(v) }], { minHeight: 8, fontSize: 10, fill: i % 2 ? TINT_ROW : undefined }));
  ctx.y += 6;

  drawSectionTitle(ctx, "Greetings", GREEN, 40);
  const para = { size: 10, color: INK, gap: 3 } as const;
  wrapLines(
    ctx,
    `Calvary greetings to you Sir, in the name of our Lord Jesus Christ. The Youth Fellowship of Living Water Sanctuary, Area Headquarters, presents this annual outline for the year ${year}, ` +
      `and we hope for your approval even as we trust the Lord to help us achieve all these programmes which He has placed upon our hearts for the year ${year}.`,
    para
  );
  wrapLines(
    ctx,
    "We want to assure you Sir that we prayerfully sought the face of God and we see Him leading us to anchor these programmes in the fellowship. " +
      "We realized we have not been utilizing the youth manifestation week to the fullest, and so we have fixed these programmes to fit into the days of our youth manifestation week that were formerly idle. " +
      "We believe and know that we are at the stage of our lives (as youths) where we have the strength, grace and time to serve and do great exploits for God. " +
      "We look forward to your trust, prayers and approval of these programmes, Sir.",
    para
  );

  // The sign-off sits on the right: "Yours faithfully," then each signer with their role underneath the name.
  const right = (text: string, o: { bold?: boolean; size?: number; color?: [number, number, number] }) => {
    ensureSpace(ctx, 8);
    ctx.doc.setFont("helvetica", o.bold ? "bold" : "normal");
    ctx.doc.setFontSize(o.size ?? 10);
    ctx.doc.setTextColor(...(o.color ?? INK));
    ctx.doc.text(text, PAGE_W - MARGIN, ctx.y + 4, { align: "right" });
    ctx.y += 5;
  };
  right("Yours faithfully,", {});
  const signers = (options.signedBy ?? []).filter((s) => s.name.trim());
  if (signers.length === 0) right("The Youth Executive Committee", { bold: true });
  signers.forEach((s) => {
    ctx.y += 6; // room to sign above the name
    right(pdfSafe(capitalizeName(s.name)), { bold: true });
    if (s.title?.trim()) right(`(${pdfSafe(capitalizeName(s.title))})`, { size: 9.5, color: MUTED });
  });
  ctx.y += 5;

  if (list.length === 0) {
    wrapLines(ctx, "Nothing is planned yet.", { size: 10, color: INK });
    drawFooters(doc, DEFAULT_ORG_NAME);
    return doc;
  }

  const recurring = list.filter((p) => timesOf(p) > 1);
  const single = list.filter((p) => timesOf(p) === 1);
  const majors = [...new Set(list.filter((p) => p.kind === "major").map((p) => p.title))];
  const others = list.length - list.filter((p) => p.kind === "major").length;

  // 1. Introduction
  heading(ctx, "1. Introduction");
  wrapLines(
    ctx,
    `This document presents the proposed programme line-up of the Youth Fellowship for ${year}, for the consideration and approval of the pastorate. ` +
      (majors.length
        ? `We have ${majors.length} major programme${majors.length === 1 ? "" : "s"}${others ? ` and ${others} other programme${others === 1 ? "" : "s"}` : ""}.`
        : `We have ${list.length} proposed programme${list.length === 1 ? "" : "s"}.`),
    { size: 10, color: INK, gap: 2 }
  );
  if (majors.length) {
    wrapLines(ctx, "Major programmes:", { size: 10, bold: true, color: NAVY });
    bullets(ctx, majors);
  }
  wrapLines(ctx, "Our mission:", { size: 10, bold: true, color: NAVY });
  bullets(ctx, MISSION);

  // 2. Schedule: dated programmes in order, then the ones whose month or day is still open.
  heading(ctx, "2. Programme Schedule");
  wrapLines(ctx, "The programmes below are arranged chronologically. Where a month or date is not yet fixed, it says so.", { size: 10, color: INK, gap: 2 });
  const showBudget = single.some((p) => p.estimatedBudget);
  const cols: Col[] = [
    { header: "Month", x: MARGIN, w: 29 },
    { header: "Date", x: MARGIN + 29, w: 29 },
    { header: "Programme", x: MARGIN + 58, w: showBudget ? 48 : 58 },
    { header: "Programme focus", x: MARGIN + (showBudget ? 106 : 116), w: showBudget ? 48 : 66 },
    ...(showBudget ? [{ header: "Budget", x: MARGIN + 154, w: 28, align: "right" as const }] : []),
  ];
  ensureSpace(ctx, 30); // never leave the table header alone at the foot of a page
  drawTableHeader(ctx, cols);
  let lastMonth: number | null | undefined = undefined;
  for (const { p, attached } of withAttached(single)) {
    const month = p.month ?? null;
    const showMonth = month !== lastMonth && !attached;
    if (!attached) lastMonth = month;
    const date = p.month ? (p.days?.length ? daysLabel(p).replace(/ [A-Z][a-z]{2}$/, "") : "To be fixed") : "";
    const cells: Cell[] = [
      { text: showMonth ? (month ? MONTH_NAMES[month - 1] : "To be decided") : "", bold: true, color: NAVY },
      { text: pdfSafe(attached && !p.month ? "with it" : date) },
      { text: pdfSafe(attached ? `+ ${p.title}` : p.title), bold: p.kind === "major" && !attached },
      { text: pdfSafe(focusOf(p)) },
      ...(showBudget ? [p.estimatedBudget ? { amount: p.estimatedBudget } : { text: "" }] : []),
    ];
    drawRow(ctx, cols, cells);
  }
  ctx.y += 6;

  // 3. Recurring and holiday programmes
  if (recurring.length) {
    heading(ctx, "3. Recurring and Holiday Programmes");
    recurring.forEach((p, i) => {
      wrapLines(ctx, `${i + 1}. ${p.title}`, { size: 10.5, bold: true, color: NAVY });
      const timing = [`${timesOf(p)} times a year`, p.timeNote, p.month ? whenOf(p, true) : null].filter(Boolean).join(" · ");
      wrapLines(ctx, timing, { size: 9, color: MUTED });
      if (p.idea) wrapLines(ctx, p.idea, { size: 10, color: INK });
      if (p.estimatedBudget) wrapLines(ctx, `Rough budget: ${money(p.estimatedBudget)} each time, ${money(yearBudgetOf(p))} for the year`, { size: 9.5, color: INK });
      ctx.y += 2;
    });
  }

  // 4. Details of each programme (the idea, outline, things to settle), with a box to tick.
  // The details run long, so they are only printed when the pastors ask for them.
  if (options.includeDetails) {
    heading(ctx, `${recurring.length ? 4 : 3}. Programme Details`);
    const tops = groupAttached(single);
    tops.forEach((t) => {
      drawProgramme(ctx, t.programme, options, list);
      t.attached.forEach((c) => drawProgramme(ctx, c, options, list, true));
    });
  }

  const next = 3 + (recurring.length ? 1 : 0) + (options.includeDetails ? 1 : 0);
  heading(ctx, `${next}. Implementation Notes`);
  bullets(ctx, [
    "The dates and activities listed are proposed and remain subject to the pastorate's approval.",
    "Planning teams, facilitators, venues, detailed schedules and logistics would be assigned after approval.",
    "Any proposed budget and resource requirements would be prepared and submitted separately, or added as an appendix when available.",
    "Programmes marked \"To be fixed\" or \"To be decided\" will have their dates confirmed once the pastorate has given direction.",
  ]);

  if (options.approvalBoxes) {
    ensureSpace(ctx, 90); // keep the heading, the sentence and the whole decision box on one page
    heading(ctx, `${next + 1}. Submission for Approval`);
    wrapLines(ctx, `The Youth Fellowship respectfully submits this proposed ${year} programme schedule to the pastorate for review, guidance and approval.`, { size: 10, color: INK, gap: 4 });
    drawDecisionBox(ctx);
  }
  drawFooters(doc, DEFAULT_ORG_NAME);
  return doc;
}

export async function downloadProposalPdf(programmes: Programme[], options: ProposalOptions) {
  const pdf = buildProposalPdf(programmes, options, await loadReportLogos());
  pdf.save(`proposed-programmes-${options.year}.pdf`);
}

/* ----------------------- update for the exco group chat ----------------------- */

function shortIdea(text: string | undefined, max = 140): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 60)).trimEnd() + "…";
}

/**
 * A short message for the exco group chat, in the *bold* and _italic_ that WhatsApp understands. It lists the
 * year's programmes with when, who will handle each, and where the plan stands, so everyone can see it at a
 * glance and reply with changes.
 */
export function plannerUpdateText(programmes: Programme[], options: PlannerExportOptions): string {
  const list = chosen(programmes, options);
  const lines: string[] = [];
  const awaiting = list.filter((p) => p.status === "suggested").length;
  const approved = list.filter((p) => p.status === "approved").length;
  const total = list.reduce((sum, p) => sum + yearBudgetOf(p), 0);

  lines.push(`*Youth Exco: ${options.year} plan update*`);
  lines.push(
    `_${list.length} programme${list.length === 1 ? "" : "s"}` +
      (approved ? `, ${approved} approved` : "") +
      (awaiting ? `, ${awaiting} waiting for a decision` : "") +
      "_"
  );

  const line = (p: Programme, lead: string, attached: boolean) => {
      const times = timesOf(p);
      const links = linksOf(p, list);
      const when = p.month ? whenOf(p, true) : attached ? "with it" : "month not yet decided";
      lines.push(`${lead}*${p.title}*: ${when}${times > 1 ? `, ${times} times a year` : ""}`);
      if (links.together.length) lines.push(`   held together with ${links.together.join(", ")}`);
      const who = [
        p.handledBy ? `handled by ${p.handledBy}` : null,
        options.includeSuggestedBy ? `suggested by ${suggestedByOf(p)}` : null,
      ].filter(Boolean);
      if (who.length) lines.push(`   ${who.join(", ")}`);
      if (p.estimatedBudget) lines.push(`   Budget: ${naira(p.estimatedBudget)}${times > 1 ? " each time" : ""}`);
      if (options.includeDetails && p.idea) lines.push(`   ${shortIdea(p.idea)}`);
      if (options.includeDetails && p.notes) lines.push(`   _To settle: ${shortIdea(p.notes, 120)}_`);
  };
  // Programmes attached to another are listed straight under it with a "+", so the message reads the way the plan does.
  const section = (title: string, items: Programme[]) => {
    const tops = groupAttached(items);
    if (tops.length === 0) return;
    lines.push("", `*${title}*`);
    tops.forEach((t, i) => {
      line(t.programme, `${i + 1}. `, false);
      t.attached.forEach((c) => line(c, "   + ", true));
    });
  };
  const place = (kind?: Programme["kind"]) => {
    // A programme is listed with the kind of the one it is attached to.
    const rootOf = (p: Programme) => (p.partOf ? list.find((o) => o.id === p.partOf) ?? p : p);
    return list.filter((p) => rootOf(p).kind === kind);
  };
  section("Major programmes", place("major"));
  section("Side activities", place("side"));
  section("Weekly fellowship ideas", place("fellowship"));
  section("Other", place(undefined));

  if (total > 0) lines.push("", `Rough budget for the year: *${naira(total)}*`);
  lines.push("", "Please reply with any changes, or anything missing.");
  return lines.join("\n");
}

/* ---------------------------------- CSV --------------------------------- */

function csvCell(value: string | number | undefined | null): string {
  const text = value === undefined || value === null ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A spreadsheet of the plan that opens in Excel or Google Sheets. */
export function plannerCsv(programmes: Programme[], options: PlannerExportOptions): string {
  const header = [
    "Month",
    "Date(s)",
    "Programme",
    "Kind",
    "Status",
    "Times a year",
    "Theme",
    "For",
    "To be handled by",
    "Attached to",
    "Held together with",
    ...(options.includeSuggestedBy ? ["Suggested by"] : []),
    "Budget each time (N)",
    "Budget for the year (N)",
    ...(options.includeDetails ? ["Idea", "Outline", "Things to settle"] : []),
  ];
  const rows = chosen(programmes, options).map((p) => [
    p.month ? MONTH_NAMES[p.month - 1] : "Not decided",
    daysLabel(p),
    p.title,
    p.kind ? KIND_LABEL[p.kind] : "",
    STATUS_LABEL[p.status],
    timesOf(p),
    p.theme,
    p.audience,
    p.handledBy,
    linksOf(p, programmes).attachedTo ?? "",
    linksOf(p, programmes).together.join("; "),
    ...(options.includeSuggestedBy ? [suggestedByOf(p)] : []),
    p.estimatedBudget || "",
    p.estimatedBudget ? yearBudgetOf(p) : "",
    ...(options.includeDetails
      ? [p.idea, (p.parts ?? []).map((x, i) => `${i + 1}. ${x.title}${x.details ? `: ${x.details}` : ""}`).join("\n"), p.notes]
      : []),
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}

export function downloadPlannerCsv(programmes: Programme[], options: PlannerExportOptions) {
  // The byte order mark makes Excel read the file as UTF-8, so names and symbols come through.
  const blob = new Blob(["﻿" + plannerCsv(programmes, options)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `yearly-plan-${options.year}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
