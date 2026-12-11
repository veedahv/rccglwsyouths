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
  loadReportLogos,
  longDate,
  type Cell,
  type Col,
  type ReportLogos,
} from "./reportPdf";
import { pdfSafe } from "./eventDocumentPdf";
import { KIND_LABEL, MONTH_NAMES, STATUS_LABEL, groupAttached, suggestedByOf, timesOf, togetherOf, yearBudgetOf } from "./programmes";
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
    .sort((a, b) => (a.month ?? 99) - (b.month ?? 99) || KIND_RANK[a.kind ?? "side"] - KIND_RANK[b.kind ?? "side"] || a.createdAt.localeCompare(b.createdAt));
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
  const month = p.month ? MONTH_NAMES[p.month - 1] : "To be decided";
  const times = timesOf(p);
  return times > 1 ? `${month} · ${times}x a year` : month;
}

function drawApproval(ctx: Ctx) {
  ensureSpace(ctx, 9);
  const { doc } = ctx;
  const y = ctx.y + 1;
  doc.setDrawColor(...MUTED);
  doc.setLineWidth(0.25);
  doc.rect(MARGIN + 4, y, 3.4, 3.4);
  doc.rect(MARGIN + 34, y, 3.4, 3.4);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text("Approved", MARGIN + 9, y + 2.8);
  doc.text("Not approved", MARGIN + 39.5, y + 2.8);
  doc.text("Comment:", MARGIN + 70, y + 2.8);
  doc.setDrawColor(...MUTED);
  doc.line(MARGIN + 86, y + 3.2, MARGIN + CONTENT_W, y + 3.2);
  ctx.y += 8;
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
  const people = [
    p.handledBy ? `To be handled by: ${p.handledBy}` : null,
    options.includeSuggestedBy ? `Suggested by: ${suggestedByOf(p)}` : null,
  ].filter(Boolean) as string[];
  if (people.length) wrapLines(ctx, people.join("  ·  "), { size: 9, color: INK });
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
  if (options.approvalBoxes) drawApproval(ctx);
  ctx.y += 1.5;
  ctx.doc.setDrawColor(228, 225, 240);
  ctx.doc.setLineWidth(0.15);
  ctx.doc.line(MARGIN, ctx.y, MARGIN + CONTENT_W, ctx.y);
  ctx.y += 3.5;
}

function drawSignOff(ctx: Ctx) {
  ensureSpace(ctx, 46);
  drawSectionTitle(ctx, "Approval", GREEN, 46);
  wrapLines(ctx, "Approved as marked above, with any comments written against each programme.", { size: 9.5, color: MUTED, gap: 8 });
  const { doc } = ctx;
  const w = (CONTENT_W - 12) / 2;
  const y = ctx.y + 10;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.25);
  [
    ["Senior Pastor", MARGIN],
    ["Youth Pastor", MARGIN + w + 12],
  ].forEach(([label, x]) => {
    doc.line(x as number, y, (x as number) + w, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...NAVY);
    doc.text(label as string, x as number, y + 5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text("Signature and date", x as number, y + 9.5);
  });
  ctx.y = y + 14;
}

/**
 * The year's plan as a proposal for the Senior Pastor and the Youth Pastor to approve: a calendar table with
 * the rough budget, then each programme with its details and a box to tick, then a place for both to sign.
 */
export function buildProposalPdf(programmes: Programme[], options: ProposalOptions, logos: ReportLogos): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const ctx: Ctx = { doc, y: 0, logos, orgName: DEFAULT_ORG_NAME, runningTitle: "" };
  const list = chosen(programmes, options);

  drawFullHeader(ctx, `Proposed programmes for ${options.year}`);

  wrapLines(ctx, "To: The Senior Pastor and the Youth Pastor", { size: 10, bold: true, color: INK });
  wrapLines(ctx, "From: The Youth Executive Committee", { size: 10, bold: true, color: INK });
  wrapLines(ctx, `Date: ${longDate(new Date().toISOString().slice(0, 10))}`, { size: 10, color: MUTED, gap: 4 });
  wrapLines(
    ctx,
    `The Youth Department presents the programmes it proposes for ${options.year}, for your review and approval. ` +
      `A calendar with the rough budget comes first, followed by each programme in detail. Please mark each one approved or not approved, ` +
      `and add any comment, and sign at the end.`,
    { size: 10, color: INK, gap: 4 }
  );

  if (list.length === 0) {
    wrapLines(ctx, "Nothing is planned yet.", { size: 10, color: INK });
    drawFooters(doc, DEFAULT_ORG_NAME);
    return doc;
  }

  // The calendar.
  drawSectionTitle(ctx, "The year at a glance", GREEN, 36);
  const withSuggester = options.includeSuggestedBy;
  const cols: Col[] = withSuggester
    ? [
        { header: "Programme", x: MARGIN, w: 50 },
        { header: "When", x: MARGIN + 50, w: 38 },
        { header: "To be handled by", x: MARGIN + 88, w: 30 },
        { header: "Suggested by", x: MARGIN + 118, w: 30 },
        { header: "Budget / year", x: MARGIN + 148, w: 34, align: "right" },
      ]
    : [
        { header: "Programme", x: MARGIN, w: 62 },
        { header: "When", x: MARGIN + 62, w: 46 },
        { header: "To be handled by", x: MARGIN + 108, w: 38 },
        { header: "Budget / year", x: MARGIN + 146, w: 36, align: "right" },
      ];
  drawTableHeader(ctx, cols);
  for (const { p, attached } of withAttached(list)) {
    const budget = yearBudgetOf(p);
    const cells: Cell[] = [
      { text: pdfSafe(attached ? `+ ${p.title}` : p.title), bold: p.kind === "major" && !attached, indent: attached ? 3 : 0 },
      { text: pdfSafe(whenText(p)) },
      { text: pdfSafe(p.handledBy ?? "") },
      ...(withSuggester ? [{ text: pdfSafe(suggestedByOf(p)) }] : []),
      budget ? { amount: budget } : { text: "" },
    ];
    drawRow(ctx, cols, cells);
  }
  const total = list.reduce((sum, p) => sum + yearBudgetOf(p), 0);
  if (total > 0) {
    const cells: Cell[] = cols.map((_, i) => (i === 0 ? { text: "Rough total" } : i === cols.length - 1 ? { amount: total } : { text: "" }));
    drawRow(ctx, cols, cells, { fill: TINT_ROW, bold: true, minHeight: 7 });
  }
  ctx.y += 6;

  // Each programme, grouped by how big it is.
  // An attached programme is printed straight after the one it is attached to, so they are read together.
  const tops = groupAttached(list);
  const groups: { title: string; items: typeof tops }[] = [
    { title: "Major programmes", items: tops.filter((g) => g.programme.kind === "major") },
    { title: "Side activities", items: tops.filter((g) => g.programme.kind === "side") },
    { title: "Weekly fellowship ideas", items: tops.filter((g) => g.programme.kind === "fellowship") },
    { title: "Other programmes", items: tops.filter((g) => !g.programme.kind) },
  ];
  for (const g of groups) {
    if (g.items.length === 0) continue;
    drawSectionTitle(ctx, g.title, GREEN, 40);
    ctx.y += 1;
    g.items.forEach((t) => {
      drawProgramme(ctx, t.programme, options, list);
      t.attached.forEach((c) => drawProgramme(ctx, c, options, list, true));
    });
    ctx.y += 2;
  }

  if (options.approvalBoxes) drawSignOff(ctx);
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
      const when = p.month ? MONTH_NAMES[p.month - 1] : attached ? "with it" : "month not yet decided";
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
