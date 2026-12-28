import { jsPDF } from "jspdf";
import type { AnnualReport } from "./annualReport";
import {
  CONTENT_W,
  DEFAULT_ORG_NAME,
  GREEN,
  INK,
  MARGIN,
  MUTED,
  NAVY,
  RED,
  TINT,
  TINT_STRONG,
  WHITE,
  drawAmount,
  drawFooters,
  drawFullHeader,
  drawRow,
  drawSectionTitle,
  drawTableHeader,
  ensureSpace,
  loadReportLogos,
  longDate,
  type Cell,
  type Col,
  type Ctx,
  type PdfOptions,
  type ReportLogos,
} from "./reportPdf";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function monthName(yearMonth: string): string {
  return MONTH_NAMES[Number(yearMonth.slice(5, 7)) - 1];
}

const n = (v: number) => `N${Math.round(v).toLocaleString("en-NG")}`;

function paragraph(ctx: Ctx, text: string, o: { size?: number; bold?: boolean; color?: [number, number, number]; gap?: number } = {}) {
  const { doc } = ctx;
  doc.setFont("helvetica", o.bold ? "bold" : "normal");
  doc.setFontSize(o.size ?? 9.5);
  doc.setTextColor(...(o.color ?? INK));
  const lines = doc.splitTextToSize(text, CONTENT_W) as string[];
  const lh = (o.size ?? 9.5) * 0.3528 * 1.45;
  for (const line of lines) {
    ensureSpace(ctx, lh);
    doc.text(line, MARGIN, ctx.y + lh * 0.8);
    ctx.y += lh;
  }
  ctx.y += o.gap ?? 2;
}

function totalRow(ctx: Ctx, cols: Col[], cells: Cell[]) {
  drawRow(ctx, cols, cells, { fill: TINT_STRONG, bold: true, borderColor: NAVY, minHeight: 7.2 });
}

function banner(ctx: Ctx, label: string, amount: number) {
  ensureSpace(ctx, 24);
  const { doc } = ctx;
  doc.setFillColor(...NAVY);
  doc.rect(MARGIN, ctx.y, CONTENT_W, 15, "F");
  doc.setFillColor(...GREEN);
  doc.rect(MARGIN, ctx.y, 2, 15, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...WHITE);
  doc.text(label, MARGIN + 7, ctx.y + 9.3);
  doc.setFontSize(15);
  drawAmount(doc, amount, MARGIN + CONTENT_W - 6, ctx.y + 10, WHITE);
  ctx.y += 25;
}

const TWO: Col[] = [
  { header: "Item", x: MARGIN, w: 130 },
  { header: "Amount", x: MARGIN + 130, w: 52, align: "right" },
];

const MONTH_COLS: Col[] = [
  { header: "Month", x: MARGIN, w: 32 },
  { header: "Opening", x: MARGIN + 32, w: 38, align: "right" },
  { header: "Incoming", x: MARGIN + 70, w: 38, align: "right" },
  { header: "Outgoing", x: MARGIN + 108, w: 38, align: "right" },
  { header: "Closing", x: MARGIN + 146, w: 36, align: "right" },
];

const DUES_COLS: Col[] = [
  { header: "Month paid", x: MARGIN, w: 56 },
  { header: "Payments", x: MARGIN + 56, w: 40 },
  { header: "Total dues", x: MARGIN + 96, w: 86, align: "right" },
];

const LINE_COLS: Col[] = [
  { header: "Date", x: MARGIN, w: 28 },
  { header: "Description", x: MARGIN + 28, w: 78 },
  { header: "Amount", x: MARGIN + 106, w: 34, align: "right" },
  { header: "Notes", x: MARGIN + 140, w: 42 },
];

const EVENT_COLS: Col[] = [
  { header: "Event", x: MARGIN, w: 48 },
  { header: "Budget", x: MARGIN + 48, w: 27, align: "right" },
  { header: "Contributed", x: MARGIN + 75, w: 28, align: "right" },
  { header: "Spent", x: MARGIN + 103, w: 27, align: "right" },
  { header: "From purse", x: MARGIN + 130, w: 26, align: "right" },
  { header: "To purse", x: MARGIN + 156, w: 26, align: "right" },
];

const EXPENSE_COLS: Col[] = [
  { header: "Date", x: MARGIN, w: 28 },
  { header: "Expense", x: MARGIN + 28, w: 104 },
  { header: "Amount", x: MARGIN + 132, w: 50, align: "right" },
];

const DRIVE_COLS: Col[] = [
  { header: "Contribution", x: MARGIN, w: 56 },
  { header: "Pledged", x: MARGIN + 56, w: 32, align: "right" },
  { header: "Received", x: MARGIN + 88, w: 32, align: "right" },
  { header: "From others", x: MARGIN + 120, w: 32, align: "right" },
  { header: "Outstanding", x: MARGIN + 152, w: 30, align: "right" },
];

/** Builds the document without saving it, so the layout can be tested without a browser. */
export function buildAnnualReportPdf(report: AnnualReport, logos: ReportLogos, options: PdfOptions = {}): jsPDF {
  const orgName = options.orgName ?? DEFAULT_ORG_NAME;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const ctx: Ctx = { doc, y: 0, logos, orgName, runningTitle: "" };
  const { summary: s, year } = report;

  drawFullHeader(ctx, `End of Year Financial Report \u2013 ${year}`);

  // 1. The year at a glance
  drawSectionTitle(ctx, "1. The Year at a Glance", NAVY, 90);
  drawTableHeader(ctx, TWO);
  drawRow(ctx, TWO, [{ text: `Opening balance (1 January ${year})` }, { amount: s.openingBalance }]);
  drawRow(ctx, TWO, [{ text: "Monthly dues" }, { amount: report.dues.total, amountColor: GREEN }]);
  drawRow(ctx, TWO, [{ text: "Other income" }, { amount: report.otherIncomeTotal, amountColor: GREEN }]);
  drawRow(ctx, TWO, [{ text: "Left over from event contributions" }, { amount: report.eventsToPurse, amountColor: GREEN }]);
  totalRow(ctx, TWO, [{ text: "Total incoming", bold: true }, { amount: s.totalIncoming, bold: true, amountColor: GREEN }]);
  drawRow(ctx, TWO, [{ text: "Other expenses" }, { amount: report.otherExpensesTotal, amountColor: RED }]);
  drawRow(ctx, TWO, [{ text: "Event costs covered by the purse" }, { amount: report.eventsFromPurse, amountColor: RED }]);
  totalRow(ctx, TWO, [{ text: "Total outgoing", bold: true }, { amount: s.totalOutgoing, bold: true, amountColor: RED }]);
  drawRow(ctx, TWO, [{ text: `Closing balance (31 December ${year})`, bold: true }, { amount: s.closingBalance, bold: true }], {
    fill: NAVY,
    textColor: WHITE,
    bold: true,
    minHeight: 9,
    fontSize: 10.5,
    borderColor: NAVY,
  });
  ctx.y += 4;
  paragraph(ctx, "Events and contribution drives are tracked on their own. The purse only feels the difference between what an event's contributions brought in and what the event cost, once the event day has come (see section 5).", {
    size: 8.5,
    color: MUTED,
    gap: 5,
  });

  // 2. Month by month
  drawSectionTitle(ctx, "2. Month by Month", NAVY, 50);
  drawTableHeader(ctx, MONTH_COLS);
  for (const m of report.months) {
    drawRow(ctx, MONTH_COLS, [
      { text: monthName(m.yearMonth) },
      { amount: m.openingBalance },
      { amount: m.totalIncoming, amountColor: GREEN },
      { amount: m.totalOutgoing, amountColor: RED },
      { amount: m.closingBalance, bold: true },
    ]);
  }
  totalRow(ctx, MONTH_COLS, [
    { text: `${year}`, bold: true },
    { amount: s.openingBalance, bold: true },
    { amount: s.totalIncoming, bold: true, amountColor: GREEN },
    { amount: s.totalOutgoing, bold: true, amountColor: RED },
    { amount: s.closingBalance, bold: true },
  ]);
  ctx.y += 7;

  // 3. Dues
  drawSectionTitle(ctx, "3. Monthly Dues", NAVY, 40);
  if (report.dues.payments === 0) {
    paragraph(ctx, "No dues were paid this year.", { color: MUTED });
  } else {
    paragraph(ctx, `${report.dues.payments} payment${report.dues.payments === 1 ? "" : "s"} from ${report.dues.payers} youth${report.dues.payers === 1 ? "" : "s"}, shown by the month the money was paid.`, { size: 9, color: MUTED, gap: 1.5 });
    drawTableHeader(ctx, DUES_COLS);
    for (const d of report.dues.byMonth) {
      drawRow(ctx, DUES_COLS, [{ text: monthName(d.yearMonth) }, { text: String(d.payments) }, { amount: d.total }]);
    }
    totalRow(ctx, DUES_COLS, [{ text: "Total", bold: true }, { text: String(report.dues.payments), bold: true }, { amount: report.dues.total, bold: true, amountColor: GREEN }]);
  }
  ctx.y += 7;

  // 4. Other income and expenses
  drawSectionTitle(ctx, "4. Other Income", NAVY, 36);
  lineTable(ctx, report.otherIncome, report.otherIncomeTotal, GREEN, "No other income was recorded this year.");
  drawSectionTitle(ctx, "Other Expenses", NAVY, 36);
  lineTable(ctx, report.otherExpenses, report.otherExpensesTotal, RED, "No other expenses were recorded this year.");

  // 5. Events
  drawSectionTitle(ctx, "5. Events", NAVY, 50);
  if (report.events.length === 0) {
    paragraph(ctx, `No events are planned for ${year}.`, { color: MUTED });
  } else {
    paragraph(ctx, "What each event was budgeted, what its contribution drive brought in, what was spent, and what that did to the purse. An event that has not happened yet has not touched the purse.", { size: 9, color: MUTED, gap: 1.5 });
    drawTableHeader(ctx, EVENT_COLS);
    let budget = 0, contributed = 0, spent = 0, from = 0, to = 0;
    for (const e of report.events) {
      budget += e.budget; contributed += e.contributed; spent += e.spent; from += e.fromPurse; to += e.toPurse;
      const status = !e.held ? "\nNot yet held" : e.onHold ? "\nOn hold" : "";
      drawRow(ctx, EVENT_COLS, [
        { text: `${e.title}\n${longDate(e.date)}${status}` },
        { amount: e.budget },
        { amount: e.contributed, amountColor: GREEN },
        { amount: e.spent, amountColor: RED },
        e.fromPurse ? { amount: e.fromPurse, amountColor: RED } : { text: "" },
        e.toPurse ? { amount: e.toPurse, amountColor: GREEN } : { text: "" },
      ]);
    }
    totalRow(ctx, EVENT_COLS, [
      { text: "Total", bold: true },
      { amount: budget, bold: true },
      { amount: contributed, bold: true, amountColor: GREEN },
      { amount: spent, bold: true, amountColor: RED },
      { amount: from, bold: true, amountColor: RED },
      { amount: to, bold: true, amountColor: GREEN },
    ]);
    ctx.y += 7;

    // The spending behind each event.
    for (const e of report.events.filter((x) => x.expenses.length > 0)) {
      drawSectionTitle(ctx, `${e.title} \u2013 spending`, GREEN, 36);
      drawTableHeader(ctx, EXPENSE_COLS);
      for (const x of e.expenses) {
        drawRow(ctx, EXPENSE_COLS, [
          { text: longDate(x.date), color: MUTED },
          { text: x.note ? `${x.description}\n${x.note}` : x.description },
          { amount: x.amount },
        ]);
      }
      totalRow(ctx, EXPENSE_COLS, [{ text: "Total spent", bold: true }, { text: "" }, { amount: e.spent, bold: true, amountColor: RED }]);
      ctx.y += 6;
    }
  }

  // 6. Contributions
  drawSectionTitle(ctx, "6. Contributions", NAVY, 50);
  if (report.drives.length === 0) {
    paragraph(ctx, `No contribution drives were run for ${year}.`, { color: MUTED });
  } else {
    paragraph(ctx, "Every contribution drive for the year: what was pledged, what has come in, and what youths still owe. Money received from others was given by supporters who are not on the youth roster.", { size: 9, color: MUTED, gap: 1.5 });
    drawTableHeader(ctx, DRIVE_COLS);
    let pledged = 0, received = 0, others = 0, outstanding = 0;
    for (const d of report.drives) {
      pledged += d.pledged; received += d.received; others += d.externalReceived; outstanding += d.outstanding;
      const items = d.itemsPledged || d.itemsReceived ? `\nItems: ${d.itemsReceived} received${d.itemsPledged ? ` of ${d.itemsPledged} pledged` : ""}` : "";
      drawRow(ctx, DRIVE_COLS, [
        { text: `${d.title}${d.forEvent ? `\nFor ${d.forEvent}` : ""}${items}` },
        { amount: d.pledged },
        { amount: d.received, amountColor: GREEN },
        { amount: d.externalReceived },
        { amount: d.outstanding, amountColor: d.outstanding > 0 ? RED : INK },
      ]);
    }
    totalRow(ctx, DRIVE_COLS, [
      { text: "Total", bold: true },
      { amount: pledged, bold: true },
      { amount: received, bold: true, amountColor: GREEN },
      { amount: others, bold: true },
      { amount: outstanding, bold: true, amountColor: outstanding > 0 ? RED : INK },
    ]);
    ctx.y += 7;
  }

  banner(ctx, `Closing balance, 31 December ${year}`, s.closingBalance);
  const notes = options.notes?.trim();
  if (notes) {
    drawSectionTitle(ctx, "Notes", NAVY, 24);
    paragraph(ctx, notes);
  }
  void TINT;
  drawFooters(doc, orgName);
  return doc;
}

function lineTable(ctx: Ctx, items: AnnualReport["otherIncome"], total: number, color: [number, number, number], empty: string) {
  if (items.length === 0) {
    paragraph(ctx, empty, { color: MUTED, gap: 5 });
    return;
  }
  drawTableHeader(ctx, LINE_COLS);
  for (const i of items) {
    drawRow(ctx, LINE_COLS, [
      { text: longDate(i.date), color: MUTED },
      { text: i.description },
      { amount: i.amount, amountColor: color },
      { text: i.note ?? "", color: MUTED },
    ]);
  }
  totalRow(ctx, LINE_COLS, [{ text: "Total", bold: true }, { text: "" }, { amount: total, bold: true, amountColor: color }, { text: "" }]);
  ctx.y += 7;
}

export async function downloadAnnualReportPdf(report: AnnualReport, options: PdfOptions = {}) {
  const pdf = buildAnnualReportPdf(report, await loadReportLogos(), options);
  pdf.save(`financial-report-${report.year}-year-end.pdf`);
}
