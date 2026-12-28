import { listEvents, budgetTotal } from "./events";
import { listEventExpenses } from "./eventExpenses";
import { listContributionsWithStats } from "./contributions";
import { generateYearWithMonths, type MonthlyReport, type ReportLineItem, type YearlyReport } from "./reports";
import { isSettled } from "./eventSettlement";
import type { EventExpense } from "@/types";

/* ---------------------------------------------------------------------------
 * The end-of-year financial report: the purse's year (what the monthly and
 * quarterly reports add up to), plus the money behind it — every event's
 * budget, contributions and spending, and every contribution drive.
 * Worked out from live data each time; nothing here is stored.
 * ------------------------------------------------------------------------ */

export interface EventFinance {
  id: string;
  title: string;
  date: string;
  /** False while the event day is still ahead: nothing has moved in or out of the purse yet. */
  held: boolean;
  onHold: boolean;
  budget: number;
  pledged: number;
  contributed: number; // money received through its contribution drive
  spent: number;
  /** Paid out of the purse (spent more than came in). Zero until the event is held. */
  fromPurse: number;
  /** Returned to the purse (money left over). Zero until the event is held. */
  toPurse: number;
  expenses: EventExpense[];
}

export interface DriveFinance {
  id: string;
  title: string;
  forEvent?: string; // the event it was started for
  startDate: string;
  pledged: number;
  received: number;
  youthReceived: number;
  externalReceived: number;
  outstanding: number;
  pledgerCount: number;
  itemsPledged: number;
  itemsReceived: number;
}

export interface DuesMonth {
  yearMonth: string;
  payments: number;
  total: number;
}

export interface AnnualReport {
  year: number;
  summary: YearlyReport;
  months: MonthlyReport[];
  dues: { total: number; payments: number; payers: number; byMonth: DuesMonth[] };
  otherIncome: ReportLineItem[]; // transactions, not dues and not event settlements
  otherIncomeTotal: number;
  otherExpenses: ReportLineItem[];
  otherExpensesTotal: number;
  eventsToPurse: number; // event surpluses that came back into the purse this year
  eventsFromPurse: number; // event shortfalls the purse covered this year
  events: EventFinance[];
  drives: DriveFinance[];
}

const sum = (items: { amount: number }[]) => items.reduce((n, i) => n + i.amount, 0);

export async function generateAnnualReport(year: number): Promise<AnnualReport> {
  const prefix = String(year);
  const [{ summary, months }, events, drivesWithStats] = await Promise.all([
    generateYearWithMonths(year),
    listEvents(),
    listContributionsWithStats(),
  ]);

  // Dues, other income and other spending, read from the twelve months.
  const incoming = months.flatMap((m) => m.incomingBreakdown);
  const outgoing = months.flatMap((m) => m.outgoingBreakdown);
  const duesItems = incoming.filter((i) => i.kind === "dues");
  const otherIncome = incoming.filter((i) => i.kind !== "dues" && i.source !== "event");
  const otherExpenses = outgoing.filter((i) => i.source !== "event");
  const eventsToPurse = sum(incoming.filter((i) => i.source === "event"));
  const eventsFromPurse = sum(outgoing.filter((i) => i.source === "event"));

  const duesByMonth = new Map<string, DuesMonth>();
  for (const d of duesItems) {
    const key = d.date.slice(0, 7);
    const row = duesByMonth.get(key) ?? { yearMonth: key, payments: 0, total: 0 };
    row.payments += 1;
    row.total += d.amount;
    duesByMonth.set(key, row);
  }

  const driveById = new Map(drivesWithStats.map((d) => [d.id, d]));
  const eventTitleByDrive = new Map(events.filter((e) => e.contributionId).map((e) => [e.contributionId!, e.title]));

  // Events held (or planned) in this year, with their spending.
  const yearEvents = events.filter((e) => e.date.startsWith(prefix)).sort((a, b) => a.date.localeCompare(b.date));
  const eventFinances: EventFinance[] = await Promise.all(
    yearEvents.map(async (e) => {
      const expenses = (await listEventExpenses(e.id)).slice().sort((a, b) => a.date.localeCompare(b.date));
      const stats = e.contributionId ? driveById.get(e.contributionId)?.stats : undefined;
      const spent = sum(expenses);
      const contributed = stats?.totalReceived ?? 0;
      const held = isSettled(e);
      const net = contributed - spent;
      return {
        id: e.id,
        title: e.title,
        date: e.date,
        held,
        onHold: !!e.onHold,
        budget: budgetTotal(e.budget),
        pledged: stats?.totalPledged ?? 0,
        contributed,
        spent,
        fromPurse: held && net < 0 ? -net : 0,
        toPurse: held && net > 0 ? net : 0,
        expenses,
      };
    })
  );

  // Contribution drives: those started this year, plus any made for one of this year's events.
  const yearEventDrives = new Set(yearEvents.map((e) => e.contributionId).filter(Boolean) as string[]);
  const drives: DriveFinance[] = drivesWithStats
    .filter((d) => yearEventDrives.has(d.id) || (!eventTitleByDrive.has(d.id) && (d.startDate ?? d.createdAt).startsWith(prefix)))
    .map((d) => ({
      id: d.id,
      title: d.title,
      forEvent: eventTitleByDrive.get(d.id),
      startDate: (d.startDate ?? d.createdAt).slice(0, 10),
      pledged: d.stats.totalPledged,
      received: d.stats.totalReceived,
      youthReceived: d.stats.youthReceived,
      externalReceived: d.stats.externalReceived,
      outstanding: d.stats.outstanding,
      pledgerCount: d.stats.pledgerCount,
      itemsPledged: d.stats.itemsPledged,
      itemsReceived: d.stats.itemsReceived,
    }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  return {
    year,
    summary,
    months,
    dues: {
      total: sum(duesItems),
      payments: duesItems.length,
      payers: new Set(duesItems.map((d) => d.payer)).size,
      byMonth: [...duesByMonth.values()].sort((a, b) => a.yearMonth.localeCompare(b.yearMonth)),
    },
    otherIncome,
    otherIncomeTotal: sum(otherIncome),
    otherExpenses,
    otherExpensesTotal: sum(otherExpenses),
    eventsToPurse,
    eventsFromPurse,
    events: eventFinances,
    drives,
  };
}
