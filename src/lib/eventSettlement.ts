import { listEvents } from "./events";
import { listEventExpenses } from "./eventExpenses";
import { getPledges, listExternalSupport, computeStats } from "./contributions";
import { todayISO } from "./format";
import type { ChurchEvent, EventExpense } from "@/types";

/* ---------------------------------------------------------------------------
 * How an event settles up with the youth purse (the financial report).
 *
 * Contributions and event spending are tracked with the event, not in the
 * financial report. The purse only feels the DIFFERENCE, once the event day
 * has come:
 *
 *   contributed (money only) - spent
 *
 *   below zero  -> spent more than came in (or nothing came in): the shortfall
 *                  was paid from the purse, so it goes out of the report.
 *   above zero  -> money left over from the contributions: it goes back into
 *                  the purse, so it comes into the report.
 *   zero        -> nothing moves.
 *
 * This is worked out from the live event data every time, never stored, so
 * editing an expense or a late payment corrects the report by itself.
 * ------------------------------------------------------------------------ */

/** Contributed minus spent. Negative = the purse covers it; positive = it returns to the purse. */
export function settlementAmount(contributed: number, spent: number): number {
  return contributed - spent;
}

export interface EventSettlement {
  eventId: string;
  title: string;
  date: string; // the event's date: when the purse is settled
  contributed: number; // money that came in through the contribution drive
  spent: number;
  /** contributed - spent. Negative = taken from the purse, positive = returned to it. */
  net: number;
}

/** True once the event day has come, which is when its settlement counts in the report. */
export function isSettled(event: Pick<ChurchEvent, "date">, today: string = todayISO()): boolean {
  return event.date <= today;
}

async function settleEvent(event: ChurchEvent): Promise<EventSettlement | null> {
  const [expenses, contributed] = await Promise.all([
    listEventExpenses(event.id) as Promise<EventExpense[]>,
    event.contributionId
      ? Promise.all([getPledges(event.contributionId), listExternalSupport(event.contributionId)]).then(
          ([pledges, external]) => computeStats(pledges, external).totalReceived
        )
      : Promise.resolve(0),
  ]);
  const spent = expenses.reduce((sum, e) => sum + e.amount, 0);
  const net = settlementAmount(contributed, spent);
  if (net === 0) return null;
  return { eventId: event.id, title: event.title, date: event.date, contributed, spent, net };
}

/** Every event that has happened and whose spending and contributions don't cancel out. */
export async function listEventSettlements(): Promise<EventSettlement[]> {
  const today = todayISO();
  const events = (await listEvents()).filter((e) => isSettled(e, today));
  const settled = await Promise.all(events.map(settleEvent));
  return settled.filter((s): s is EventSettlement => s !== null);
}
