import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
  type DocumentChange,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase";
import { markPresent } from "./attendance";
import { todayISO } from "./format";
import type { CheckIn, CheckInMark, CheckInRosterEntry, ChurchEvent, Youth } from "@/types";

// The usher check-in link: a public page (/checkin/{key}) where ushers mark who has arrived at an event,
// without signing in. The key is a long random ID that works as the private link (same idea as the OBS
// overlay). Ushers write "marks" under /checkIns/{key}/marks; the event page, open on an exco's screen,
// turns each mark into real attendance (and guests) with applyMarkChanges. Ushers can't write attendance
// or the youth list themselves, so nothing public ever touches the real records.

const CHECKED_BY = "checkin"; // markedBy / addedBy on records created from the link

const markDoc = (key: string, id: string) => doc(db, "checkIns", key, "marks", id);

/** The names ushers search: youths only, no phone numbers or other details. */
export function rosterOf(youths: Pick<Youth, "id" | "name" | "gender">[]): CheckInRosterEntry[] {
  return youths
    .map((y) => ({ id: y.id, name: y.name, ...(y.gender ? { gender: y.gender } : {}) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function checkInUrl(key: string): string {
  return `${window.location.origin}/checkin/${key}`;
}

/** Turns the link on for an event (an unguessable ID, like the games overlay key). Returns the key. */
export async function createCheckIn(event: Pick<ChurchEvent, "id" | "title" | "date" | "venue">, roster: CheckInRosterEntry[]): Promise<string> {
  const key = doc(collection(db, "checkIns")).id; // 20 random characters
  const data: CheckIn = {
    eventId: event.id,
    title: event.title,
    date: event.date,
    ...(event.venue?.trim() ? { venue: event.venue.trim() } : {}),
    roster,
    createdAt: new Date().toISOString(),
  };
  await setDoc(doc(db, "checkIns", key), data);
  await updateDoc(doc(db, "events", event.id), { checkInKey: key });
  return key;
}

/** Keeps the link's copy of the event and the youth list current (a youth added since, a new title). */
export async function refreshCheckIn(key: string, event: Pick<ChurchEvent, "title" | "date" | "venue">, roster: CheckInRosterEntry[]): Promise<void> {
  await updateDoc(doc(db, "checkIns", key), {
    title: event.title,
    date: event.date,
    venue: event.venue?.trim() ? event.venue.trim() : deleteField(),
    roster,
  });
}

/** Turns the link off: it stops working at once. What was checked in stays in the event's attendance. */
export async function closeCheckIn(eventId: string, key: string): Promise<void> {
  await deleteDoc(doc(db, "checkIns", key));
  await updateDoc(doc(db, "events", eventId), { checkInKey: deleteField() });
}

export async function getCheckIn(key: string): Promise<CheckIn | null> {
  const snap = await getDoc(doc(db, "checkIns", key));
  return snap.exists() ? (snap.data() as CheckIn) : null;
}

export function subscribeCheckIn(key: string, onChange: (c: CheckIn | null) => void, onError?: (e: Error) => void): Unsubscribe {
  return onSnapshot(
    doc(db, "checkIns", key),
    (snap) => onChange(snap.exists() ? (snap.data() as CheckIn) : null),
    (err) => onError?.(err)
  );
}

/** Every mark under the link, live, with what changed in this update (the event page applies only that). */
export function subscribeMarks(
  key: string,
  onChange: (marks: CheckInMark[], changes: DocumentChange[]) => void,
  onError?: (e: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "checkIns", key, "marks"),
    (snap) => {
      const marks = snap.docs.map((d) => ({ ...(d.data() as Omit<CheckInMark, "id">), id: d.id }));
      onChange(marks, snap.docChanges());
    },
    (err) => onError?.(err)
  );
}

/* ---------------------------- what ushers do ---------------------------- */

export async function checkInYouth(key: string, youth: CheckInRosterEntry): Promise<void> {
  const mark: Omit<CheckInMark, "id"> = { kind: "youth", youthId: youth.id, name: youth.name, markedAt: new Date().toISOString() };
  await setDoc(markDoc(key, youth.id), mark);
}

export interface NewPerson {
  kind: "guest" | "youth";
  name: string;
  phone?: string;
  church?: string;
}

/** Someone not on the list: a guest, or a youth who should join the list. */
export async function checkInNewPerson(key: string, person: NewPerson): Promise<void> {
  const id = doc(collection(db, "checkIns", key, "marks")).id;
  const base = { name: person.name.trim(), markedAt: new Date().toISOString() };
  const mark: Omit<CheckInMark, "id"> =
    person.kind === "guest"
      ? {
          kind: "guest",
          ...base,
          ...(person.phone?.trim() ? { phone: person.phone.trim() } : {}),
          ...(person.church?.trim() ? { church: person.church.trim() } : {}),
        }
      : { kind: "newYouth", youthId: `ci-${id}`, ...base };
  await setDoc(markDoc(key, id), mark);
}

/** Undo a mistake. The mark stays, flagged, so the event page can take it back out of the attendance. */
export async function cancelMark(key: string, mark: CheckInMark): Promise<void> {
  const { id: _id, ...rest } = mark;
  void _id;
  await setDoc(markDoc(key, mark.id), { ...rest, cancelled: true });
}

/* --------------------- what the event page does ---------------------- */

/** An exco removed or changed someone by hand: drop their mark so the link doesn't bring them back. */
export async function deleteMark(key: string | undefined, markId: string): Promise<void> {
  if (!key) return;
  try {
    await deleteDoc(markDoc(key, markId));
  } catch {
    // Not worth failing the exco's action over.
  }
}

/**
 * Turns marks into real records for one event. Safe to run again and from several screens: ids come from
 * the marks, existing attendance is left alone, and only records the link itself made (markedBy/addedBy
 * "checkin") are ever taken back out when an usher cancels.
 */
export async function applyMarks(eventId: string, marks: CheckInMark[]): Promise<void> {
  for (const m of marks) {
    try {
      if (m.kind === "guest") {
        const ref = doc(db, "events", eventId, "guests", m.id);
        if (m.cancelled) {
          const snap = await getDoc(ref);
          if (snap.exists() && snap.data().addedBy === CHECKED_BY) await deleteDoc(ref);
        } else {
          await setDoc(ref, {
            name: m.name,
            ...(m.phone ? { phone: m.phone } : {}),
            ...(m.church ? { church: m.church } : {}),
            addedBy: CHECKED_BY,
            addedAt: m.markedAt,
          });
        }
        continue;
      }

      const youthId = m.kind === "newYouth" ? m.youthId : m.id;
      if (!youthId) continue;
      const attendance = doc(db, "events", eventId, "attendance", youthId);

      if (m.cancelled) {
        const snap = await getDoc(attendance);
        if (snap.exists() && snap.data().markedBy === CHECKED_BY) await deleteDoc(attendance);
        if (m.kind === "newYouth") await deleteDoc(doc(db, "youths", youthId)).catch(() => undefined); // only roles managers may; best effort
        continue;
      }

      if (m.kind === "newYouth") {
        const youth = doc(db, "youths", youthId);
        if (!(await getDoc(youth)).exists()) {
          await setDoc(youth, { name: m.name, active: true, joinedAt: todayISO() });
        }
      }
      if (!(await getDoc(attendance)).exists()) await markPresent("events", eventId, youthId, CHECKED_BY);
    } catch (err) {
      console.warn("Check-in: couldn't apply a mark", m.id, err);
    }
  }
}
