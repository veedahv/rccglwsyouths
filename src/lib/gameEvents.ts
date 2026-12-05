import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./firebase";
import { parseISODate } from "./format";
import { linkEventGames } from "./events";
import { deleteExternalGame, externalHasStarted, leadingTeams, listExternalGames, raceDetail, raceOutcome, raceWinners, rankTeams, scorerLine, topScorersOf } from "./externalGames";
import { deleteSession, newOverlayKey, sideTotal, updateSession, winners, writeOverlay } from "./games";
import { MODE_LABEL, hasStarted } from "@/types/games";
import type {
  EventOverlay,
  EventSummary,
  EventView,
  ExternalGame,
  FitnessSession,
  GameEvent,
  GameKind,
  GameResult,
  GameSession,
  GameSide,
  Lineup,
  LineupRow,
} from "@/types/games";

/** Firestore rejects `undefined` anywhere in a document, so strip it out. */
function clean<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => clean(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = clean(v);
    }
    return out as T;
  }
  return value;
}

/* ------------------------------------------------------------------ */
/* Overall standings                                                   */
/* ------------------------------------------------------------------ */

/**
 * Which "lineup" a game belongs to, and how to recognise the same side in
 * another game. Boys vs Girls always match each other; teams match by name
 * (so "Team A" in game 2 is the same side as "Team A" in game 1); individual
 * players match by their ID. Games with different lineups are not added
 * together, because points for "Girls" mean nothing next to points for "Team A".
 */
function lineupOf(session: GameSession): { key: string; label: string; identity: (side: GameSide) => string } {
  if (session.mode === "gender") {
    return { key: "gender", label: MODE_LABEL.gender, identity: (side) => side.id };
  }
  // The whole audience is one lineup, however many people scored. People are matched by their ID, so
  // anyone who scored in two audience games has their points added up.
  if (session.mode === "audience") {
    return { key: "audience", label: MODE_LABEL.audience, identity: (side) => side.id };
  }
  if (session.mode === "teams") {
    const names = session.sides.map((s) => s.name.trim().toLowerCase()).sort();
    return {
      key: `teams:${names.join("|")}`,
      label: session.sides.map((s) => s.name).join(" vs "),
      identity: (side) => side.name.trim().toLowerCase(),
    };
  }
  const ids = session.sides.map((s) => s.id).sort();
  const names = session.sides.map((s) => s.name);
  return {
    key: `${session.mode}:${ids.join("|")}`,
    label: names.length <= 3 ? names.join(" vs ") : `${names.length} players`,
    identity: (side) => side.id,
  };
}

function rankRows(rows: Omit<LineupRow, "rank">[]): LineupRow[] {
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  let rank = 0;
  return sorted.map((r, i) => {
    if (i === 0 || r.total !== sorted[i - 1].total) rank = i + 1;
    return { ...r, rank };
  });
}

/**
 * Which lineup an outdoor game with teams belongs to. Boys vs Girls (made with "by gender") join the
 * Boys vs Girls games; other teams join the games played by teams with the same names, just like quiz games.
 */
function externalLineupOf(game: ExternalGame): { key: string; label: string; identity: (side: GameSide) => string } {
  const sides = game.sides ?? [];
  const ids = sides.map((s) => s.id).sort().join("|");
  if (ids === "boys|girls") return { key: "gender", label: MODE_LABEL.gender, identity: (side) => side.id };
  const names = sides.map((s) => s.name.trim().toLowerCase()).sort();
  return {
    key: `teams:${names.join("|")}`,
    label: sides.map((s) => s.name).join(" vs "),
    identity: (side) => side.name.trim().toLowerCase(),
  };
}

/**
 * Adds up every game that has been started, grouped by who played. Pass the event's games in the order they
 * were created. Outdoor games count too: a game with teams (football) adds each team's score to that team's
 * total, next to any quiz games the same teams played; a race (rounds with places) is listed in the game by game
 * results with its podium.
 */
export function summarizeEvent(sessions: GameSession[], externalGames: ExternalGame[] = []): EventSummary {
  type Item = { at: string; session: GameSession; external?: undefined } | { at: string; external: ExternalGame; session?: undefined };
  const items: Item[] = [
    ...sessions.filter(hasStarted).map((session): Item => ({ at: session.createdAt, session })),
    ...externalGames.filter(externalHasStarted).map((external): Item => ({ at: external.createdAt, external })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const lineups = new Map<string, Lineup>();
  const results: GameResult[] = [];

  function lineupFor(key: string, label: string): Lineup {
    let lineup = lineups.get(key);
    if (!lineup) {
      lineup = { key, label, games: [], rows: [], winners: [] };
      lineups.set(key, lineup);
    }
    return lineup;
  }

  function addRow(lineup: Lineup, id: string, side: GameSide, gameId: string, points: number) {
    let row = lineup.rows.find((r) => r.id === id);
    if (!row) {
      row = {
        id,
        name: side.name,
        ...(side.members.length > 1 ? { members: side.members.map((m) => m.name).join(", ") } : {}),
        total: 0,
        perGame: {},
        rank: 0,
      };
      lineup.rows.push(row);
    }
    row.perGame[gameId] = points;
    row.total += points;
  }

  for (const item of items) {
    if (item.session) {
      const session = item.session;
      const { key, label, identity } = lineupOf(session);
      const lineup = lineupFor(key, label);
      lineup.games.push({ id: session.id, title: session.title, game: session.game });
      for (const side of session.sides) addRow(lineup, identity(side), side, session.id, sideTotal(session, side.id));

      const won = winners(session);
      results.push({
        id: session.id,
        game: session.game,
        lineup: label,
        status: session.status,
        winners: won.map((w) => w.name),
        topPoints: won.length ? sideTotal(session, won[0].id) : 0,
      });
      continue;
    }

    const game = item.external;
    if (game.format === "teams") {
      const { key, label, identity } = externalLineupOf(game);
      const lineup = lineupFor(key, label);
      lineup.games.push({ id: game.id, title: game.title, game: "external" });
      for (const side of game.sides ?? []) addRow(lineup, identity(side), side, game.id, game.scores?.[side.id] ?? 0);
      const ranked = rankTeams(game);
      results.push({
        id: game.id,
        game: "external",
        title: game.title,
        lineup: label,
        status: game.status,
        winners: leadingTeams(game).map((s) => s.name),
        topPoints: ranked[0]?.score ?? 0,
        // Only when someone turned on "track who scored" for this game and named at least one scorer.
        ...(game.trackScorers && scorerLine(game) ? { detail: `⚽ ${scorerLine(game)}` } : {}),
      });
    } else {
      // A final (a round called Final) decides the race; without one, every round's winner is shown.
      const outcome = raceOutcome(game);
      const rounds = game.rounds?.length ?? 0;
      const detail = raceDetail(outcome);
      results.push({
        id: game.id,
        game: "external",
        title: game.title,
        lineup: rounds === 1 ? "1 round" : `${rounds} rounds`,
        status: game.status,
        winners: raceWinners(outcome),
        topPoints: 0,
        ...(detail ? { detail } : {}),
      });
    }
  }

  const out = [...lineups.values()].map((lineup) => {
    const rows = rankRows(lineup.rows);
    const best = rows[0]?.total ?? 0;
    return { ...lineup, rows, winners: best > 0 ? rows.filter((r) => r.rank === 1).map((r) => r.name) : [] };
  });
  const topScorers = topScorersOf(items.flatMap((i) => (i.external ? [i.external] : [])));
  return { lineups: out, results, ...(topScorers.length ? { topScorers } : {}) };
}

/** The same sides as an earlier game, so the next game can reuse them without picking players again. */
export function previousLineups(sessions: GameSession[]): { label: string; session: GameSession }[] {
  const seen = new Set<string>();
  const out: { label: string; session: GameSession }[] = [];
  for (const s of [...sessions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const { key, label } = lineupOf(s);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, session: s });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

export async function listEvents(): Promise<GameEvent[]> {
  const snap = await getDocs(query(collection(db, "gameEvents"), orderBy("createdAt", "desc")));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GameEvent, "id">) }));
}

export function subscribeEvent(
  id: string,
  onChange: (event: GameEvent | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, "gameEvents", id),
    (snap) => onChange(snap.exists() ? { id: snap.id, ...(snap.data() as Omit<GameEvent, "id">) } : null),
    (err) => onError?.(err)
  );
}

/** Every game in an event, oldest first, kept live. */
export function subscribeEventSessions(
  eventId: string,
  onChange: (sessions: GameSession[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "gameSessions"), where("eventId", "==", eventId)),
    (snap) =>
      onChange(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<GameSession, "id">) }))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      ),
    (err) => onError?.(err)
  );
}

async function fetchEventSessions(eventId: string): Promise<GameSession[]> {
  const snap = await getDocs(query(collection(db, "gameSessions"), where("eventId", "==", eventId)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<GameSession, "id">) }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function overlayFor(
  event: GameEvent,
  view: "cover" | "standings" | "final",
  sessions: GameSession[],
  externalGames: ExternalGame[] = []
): EventOverlay {
  return {
    kind: "event",
    view,
    title: event.title,
    subtitle: event.subtitle,
    venue: event.venue,
    plannedGames: event.plannedGames,
    hosts: event.hosts?.map((h) => h.name),
    summary: summarizeEvent(sessions, externalGames),
  };
}

export async function createEvent(data: {
  title: string;
  subtitle?: string;
  venue?: string;
  plannedGames: GameKind[];
  churchEventId?: string;
  createdBy: string;
  createdByName: string;
}): Promise<string> {
  const overlayKey = newOverlayKey();
  const event: Omit<GameEvent, "id"> = {
    ...data,
    view: "cover",
    overlayKey,
    status: "live",
    createdAt: new Date().toISOString(),
  };
  const ref = await addDoc(collection(db, "gameEvents"), clean(event));
  try {
    await setDoc(doc(db, "gameOverlays", overlayKey), clean(overlayFor({ id: ref.id, ...event }, "cover", [])));
  } catch {
    // The event page has a "Resync overlay" button if this didn't go through.
  }
  return ref.id;
}

/**
 * Starts a games event for a church event (Fitness Day, Love Feast…) and links the two both ways.
 * The title, when and where are taken from the church event.
 */
export async function createGamesEventFor(
  church: { id: string; title: string; date: string; time?: string; venue?: string },
  by: { createdBy: string; createdByName: string }
): Promise<string> {
  const d = parseISODate(church.date);
  const parts = [
    d.toLocaleDateString("en-GB", { weekday: "long" }),
    d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
  ];
  if (church.time) {
    const [h, m] = church.time.split(":").map(Number);
    parts.push(`${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`);
  }
  const id = await createEvent({
    title: church.title,
    subtitle: parts.join(" · "),
    venue: church.venue?.trim() || undefined,
    plannedGames: [],
    churchEventId: church.id,
    ...by,
  });
  await linkEventGames(church.id, id);
  return id;
}

/** Links an existing games event to a church event, both ways. */
export async function linkGamesEvent(gamesEventId: string, churchEventId: string): Promise<void> {
  await updateDoc(doc(db, "gameEvents", gamesEventId), { churchEventId });
  await linkEventGames(churchEventId, gamesEventId);
}

/** Cuts the link both ways. The games, scores and attendance are all kept. */
export async function unlinkGamesEvent(gamesEventId: string, churchEventId: string): Promise<void> {
  await updateDoc(doc(db, "gameEvents", gamesEventId), { churchEventId: "" });
  await linkEventGames(churchEventId, "");
}

export async function updateEvent(id: string, data: Partial<Omit<GameEvent, "id">>): Promise<void> {
  await updateDoc(doc(db, "gameEvents", id), clean(data));
}

/** Saves a games event's fitness warm-up sessions (the whole list, in order). */
export async function saveFitnessSessions(id: string, sessions: FitnessSession[]): Promise<void> {
  await updateDoc(doc(db, "gameEvents", id), {
    fitnessSessions: sessions.map((s) => ({ id: s.id, title: s.title.trim(), moveIds: s.moveIds })),
  });
}

/**
 * Changes what the big screen and the overlay show. Only the game on screen
 * holds the event's overlay link (see GameSession.eventId), so every other
 * game's link is cleared here and the chosen game's is set.
 * The event itself always saves; the overlay is written separately so a
 * problem with it (e.g. undeployed Firestore rules) never blocks the game.
 */
export async function setEventView(
  event: GameEvent,
  view: EventView,
  activeSessionId?: string
): Promise<{ overlayOk: boolean }> {
  const sessions = await fetchEventSessions(event.id);
  const active = view === "game" ? sessions.find((s) => s.id === activeSessionId) : undefined;
  const next: GameEvent = {
    ...event,
    view: view === "game" && !active ? "cover" : view,
    activeSessionId: active?.id,
    status: view === "final" ? "finished" : "live",
  };
  await updateEvent(event.id, { view: next.view, activeSessionId: next.activeSessionId ?? "", status: next.status });

  for (const s of sessions) {
    const want = active && s.id === active.id ? event.overlayKey : "";
    if ((s.overlayKey ?? "") !== want) await updateSession(s.id, { overlayKey: want });
  }
  return writeEventOverlay(next, sessions);
}

/** Re-sends whatever is on screen to the overlay (also used by "Resync overlay"). */
export async function writeEventOverlay(event: GameEvent, sessions?: GameSession[]): Promise<{ overlayOk: boolean }> {
  try {
    const all = sessions ?? (await fetchEventSessions(event.id));
    const active = event.view === "game" ? all.find((s) => s.id === event.activeSessionId) : undefined;
    if (active) {
      await writeOverlay(event.overlayKey, { ...active, overlayKey: event.overlayKey, eventTitle: event.title });
    } else {
      const view = event.view === "standings" || event.view === "final" ? event.view : "cover";
      // The outdoor games count in the overall result too.
      const external = await listExternalGames(event.id).catch(() => [] as ExternalGame[]);
      await setDoc(doc(db, "gameOverlays", event.overlayKey), clean(overlayFor(event, view, all, external)));
    }
    return { overlayOk: true };
  } catch {
    return { overlayOk: false };
  }
}

/** Deletes the event, all its games, and turns its overlay link off. */
export async function deleteEvent(event: GameEvent): Promise<void> {
  const sessions = await fetchEventSessions(event.id);
  for (const s of sessions) await deleteSession({ id: s.id, overlayKey: undefined });
  // Subcollections aren't deleted with their parent.
  for (const g of await listExternalGames(event.id)) await deleteExternalGame(event.id, g.id);
  await deleteDoc(doc(db, "gameEvents", event.id));
  if (event.churchEventId) {
    try {
      await linkEventGames(event.churchEventId, "");
    } catch {
      // The church event just keeps a stale link, which its page ignores.
    }
  }
  try {
    await deleteDoc(doc(db, "gameOverlays", event.overlayKey));
  } catch {
    // Not worth failing the delete over.
  }
}
