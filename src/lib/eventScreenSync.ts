import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "./firebase";
import { screenOf } from "./eventScreen";
import type { ChurchEvent, ExcoMember } from "@/types";
import { karaokeOverlayKeyOf } from "./karaoke";
import type { ChurchScreenDoc } from "@/types/games";

/**
 * The event's big screen (/events/[id]/present) needs no sign-in, so it can open on any device. It reads a
 * small copy of the event kept in /gameOverlays/{eventId}, so nothing but what the screen shows (no budget,
 * tasks or notes) is ever public. The event page keeps that copy up to date.
 */

function clean<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => clean(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = clean(v);
    return out as T;
  }
  return value;
}

/** The copy of the event the public screen shows. Pure, so the page can tell when it has changed. */
export function screenDocFor(event: ChurchEvent, excos: ExcoMember[], gamesOverlayKey?: string, karaokeOverlayKey?: string): ChurchScreenDoc {
  const named = new Set((event.agenda ?? []).map((a) => a.owner).filter(Boolean));
  return {
    kind: "churchScreen",
    event: {
      title: event.title,
      date: event.date,
      time: event.time,
      venue: event.venue,
      theme: event.theme,
      agenda: (event.agenda ?? []).map((a) => ({
        item: a.item,
        time: a.time,
        owner: a.owner,
        externalOwner: a.externalOwner,
        category: a.category,
        title: a.title,
        description: a.description,
      })),
      screen: screenOf(event),
    },
    excos: excos.filter((e) => named.has(e.id)).map((e) => ({ id: e.id, name: e.name, gender: e.gender })),
    gamesOverlayKey,
    karaokeOverlayKey,
  };
}

/** The overlay key of the linked games event, so the public screen can follow it. */
async function gamesOverlayKeyOf(gamesEventId?: string): Promise<string | undefined> {
  if (!gamesEventId) return undefined;
  try {
    const snap = await getDoc(doc(db, "gameEvents", gamesEventId));
    return snap.exists() ? (snap.data().overlayKey as string | undefined) || undefined : undefined;
  } catch {
    return undefined;
  }
}

/** Sends the event's current screen to its public copy (/gameOverlays/{eventId}), which /events/[id]/present reads. */
export async function syncEventScreen(event: ChurchEvent, excos: ExcoMember[]): Promise<void> {
  const [key, karaokeKey] = await Promise.all([gamesOverlayKeyOf(event.gamesEventId), karaokeOverlayKeyOf(event.karaokeSessionId)]);
  await setDoc(doc(db, "gameOverlays", event.id), clean(screenDocFor(event, excos, key, karaokeKey)));
}
