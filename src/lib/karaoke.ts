import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase";
import { linkEventKaraoke } from "./events";
import { newOverlayKey } from "./games";
import type { KaraokeOverlay, KaraokeSession, KaraokeSong, LineupSong } from "@/types/karaoke";

function clean<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => clean(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = clean(v);
    return out as T;
  }
  return value;
}

/* ---------- YouTube links ---------- */

const ID = /^[A-Za-z0-9_-]{11}$/;

/** Pulls the video ID out of any YouTube link (watch, youtu.be, embed, shorts, live) or a bare ID. Null if none. */
export function parseYouTube(input: string): { videoId: string; startSeconds?: number } | null {
  const text = input.trim();
  if (!text) return null;
  if (ID.test(text)) return { videoId: text };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const m = url.pathname.match(/^\/(embed|shorts|live|v)\/([^/?]+)/);
      id = m ? m[2] : null;
    }
  }
  if (!id || !ID.test(id)) return null;
  const t = url.searchParams.get("t") ?? url.searchParams.get("start");
  const secs = t ? parseTime(t) : undefined;
  return { videoId: id, ...(secs ? { startSeconds: secs } : {}) };
}

/** "90", "90s", "1m30s" and "1h2m3s" to seconds. */
function parseTime(t: string): number | undefined {
  if (/^\d+$/.test(t)) return Number(t);
  const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m || (!m[1] && !m[2] && !m[3])) return undefined;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/**
 * Asks YouTube for a video's title and channel, to fill the form in. Best effort: a video that can't
 * be embedded (or no connection) comes back as `embeddable: false` / null and the person types it in.
 */
export async function lookupYouTube(videoId: string): Promise<{ title: string; author: string } | null> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`);
    if (!res.ok) return null;
    const j = (await res.json()) as { title?: string; author_name?: string };
    return { title: j.title ?? "", author: (j.author_name ?? "").replace(/ - Topic$/, "") };
  } catch {
    return null;
  }
}

/* ---------- Library ---------- */

export async function listSongs(): Promise<KaraokeSong[]> {
  const snap = await getDocs(query(collection(db, "karaokeSongs"), orderBy("title")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as KaraokeSong);
}

export type SongInput = Pick<KaraokeSong, "title" | "artist" | "videoId" | "startSeconds">;

export async function addSong(input: SongInput, createdBy: string): Promise<string> {
  const ref = await addDoc(collection(db, "karaokeSongs"), clean({ ...input, createdBy, createdAt: new Date().toISOString() }));
  return ref.id;
}

export async function updateSong(id: string, input: SongInput): Promise<void> {
  await setDocMerge(id, input);
}

async function setDocMerge(id: string, input: SongInput) {
  // startSeconds may be cleared, so write it explicitly rather than dropping the key.
  await updateDoc(doc(db, "karaokeSongs", id), { title: input.title, artist: input.artist, videoId: input.videoId, startSeconds: input.startSeconds ?? 0 });
}

export async function deleteSong(id: string): Promise<void> {
  await deleteDoc(doc(db, "karaokeSongs", id));
}

/* ---------- Sessions ---------- */

export function overlayOf(s: KaraokeSession): KaraokeOverlay {
  return { kind: "karaoke", title: s.title, lineup: s.lineup, currentIndex: s.currentIndex, view: s.view, play: s.play };
}

/** Writes the public copy. Kept apart from the session write so a failure here never blocks the host. */
export async function writeOverlay(s: KaraokeSession): Promise<void> {
  await setDoc(doc(db, "gameOverlays", s.overlayKey), clean(overlayOf(s)));
}

export async function createSession(input: { title: string; churchEventId?: string; createdBy: string; createdByName: string }): Promise<string> {
  const overlayKey = newOverlayKey();
  const data = {
    title: input.title,
    ...(input.churchEventId ? { churchEventId: input.churchEventId } : {}),
    overlayKey,
    lineup: [] as LineupSong[],
    currentIndex: -1,
    view: "cover" as const,
    play: { state: "stopped" as const, seq: 0 },
    status: "live" as const,
    createdBy: input.createdBy,
    createdByName: input.createdByName,
    createdAt: new Date().toISOString(),
  };
  const ref = await addDoc(collection(db, "karaokeSessions"), data);
  await writeOverlay({ id: ref.id, ...data });
  if (input.churchEventId) await linkEventKaraoke(input.churchEventId, ref.id);
  return ref.id;
}

/** Saves a change to a session and refreshes its public copy. */
export async function patchSession(s: KaraokeSession, patch: Partial<Omit<KaraokeSession, "id">>): Promise<KaraokeSession> {
  const next = { ...s, ...patch };
  await updateDoc(doc(db, "karaokeSessions", s.id), clean(patch) as Record<string, unknown>);
  try {
    await writeOverlay(next);
  } catch {
    /* the host keeps going; the screen catches up on the next change */
  }
  return next;
}

export async function deleteSession(s: KaraokeSession): Promise<void> {
  if (s.churchEventId) await linkEventKaraoke(s.churchEventId, "").catch(() => undefined);
  await deleteDoc(doc(db, "karaokeSessions", s.id));
  await deleteDoc(doc(db, "gameOverlays", s.overlayKey)).catch(() => undefined);
}

export async function listSessions(): Promise<KaraokeSession[]> {
  const snap = await getDocs(query(collection(db, "karaokeSessions"), orderBy("createdAt", "desc")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as KaraokeSession);
}

export function subscribeSession(id: string, onChange: (s: KaraokeSession | null) => void, onError?: (e: Error) => void): Unsubscribe {
  return onSnapshot(
    doc(db, "karaokeSessions", id),
    (snap) => onChange(snap.exists() ? ({ id: snap.id, ...snap.data() } as KaraokeSession) : null),
    onError
  );
}

/* ---------- Church event link ---------- */

/** Starts a karaoke session for a church event and links it, both ways. */
export async function createKaraokeFor(
  church: { id: string; title: string },
  by: { createdBy: string; createdByName: string }
): Promise<string> {
  return createSession({ title: `${church.title} karaoke`, churchEventId: church.id, ...by });
}

export async function linkKaraoke(sessionId: string, churchEventId: string): Promise<void> {
  await updateDoc(doc(db, "karaokeSessions", sessionId), { churchEventId });
  await linkEventKaraoke(churchEventId, sessionId);
}

export async function unlinkKaraoke(sessionId: string, churchEventId: string): Promise<void> {
  await updateDoc(doc(db, "karaokeSessions", sessionId), { churchEventId: "" });
  await linkEventKaraoke(churchEventId, "");
}

/** The overlay key of a session, so a church event's screen can follow it. */
export async function karaokeOverlayKeyOf(sessionId?: string): Promise<string | undefined> {
  if (!sessionId) return undefined;
  try {
    const snap = await getDoc(doc(db, "karaokeSessions", sessionId));
    return snap.exists() ? (snap.data().overlayKey as string | undefined) || undefined : undefined;
  } catch {
    return undefined;
  }
}
