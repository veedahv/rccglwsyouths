import { addDoc, collection, deleteDoc, doc, getDocs, onSnapshot, updateDoc, type Unsubscribe } from "firebase/firestore";
import { db } from "./firebase";
import { shuffle } from "./games";
import type { ExternalGame, ExternalRound, ExternalScorer, GamePlayer, GameSide, TeamPick, TopScorer } from "@/types/games";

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

const externalCol = (eventId: string) => collection(db, "gameEvents", eventId, "externalGames");

function byCreated(a: ExternalGame, b: ExternalGame) {
  return a.createdAt.localeCompare(b.createdAt);
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

/** Every external game of a games event, oldest first, kept live. */
export function subscribeExternalGames(
  eventId: string,
  onChange: (games: ExternalGame[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    externalCol(eventId),
    (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExternalGame, "id">) })).sort(byCreated)),
    (err) => onError?.(err)
  );
}

export async function listExternalGames(eventId: string): Promise<ExternalGame[]> {
  const snap = await getDocs(externalCol(eventId));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExternalGame, "id">) })).sort(byCreated);
}

export async function addExternalGame(
  eventId: string,
  data: Pick<ExternalGame, "title" | "format" | "hosts">
): Promise<string> {
  const game: Omit<ExternalGame, "id"> = {
    title: data.title.trim(),
    format: data.format,
    hosts: data.hosts,
    status: "live",
    ...(data.format === "rounds" ? { rounds: [] } : {}),
    createdAt: new Date().toISOString(),
  };
  const ref = await addDoc(externalCol(eventId), clean(game));
  return ref.id;
}

export async function updateExternalGame(eventId: string, id: string, patch: Partial<Omit<ExternalGame, "id">>): Promise<void> {
  await updateDoc(doc(db, "gameEvents", eventId, "externalGames", id), clean(patch));
}

export async function deleteExternalGame(eventId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, "gameEvents", eventId, "externalGames", id));
}

/* ------------------------------------------------------------------ */
/* Ids                                                                 */
/* ------------------------------------------------------------------ */

export function newLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

/** Everyone who can play this game: the pool, minus this game's hosts. */
export function playersFor(pool: GamePlayer[], game: Pick<ExternalGame, "hosts">): GamePlayer[] {
  const hostIds = new Set(game.hosts.map((h) => h.id));
  return pool.filter((p) => !hostIds.has(p.id));
}

/** A host who is in the lists of people playing is taken out of them. Used when someone becomes a host. */
export function withoutHosts(game: ExternalGame, hosts: GamePlayer[]): Partial<ExternalGame> {
  const hostIds = new Set(hosts.map((h) => h.id));
  const patch: Partial<ExternalGame> = { hosts };
  if (game.sides) {
    patch.sides = game.sides.map((s) => ({ ...s, members: s.members.filter((m) => !hostIds.has(m.id)) }));
  }
  if (game.rounds) {
    patch.rounds = game.rounds.map((r) => ({
      ...r,
      players: r.players.filter((p) => !hostIds.has(p.id)),
      placings: r.placings.filter((id) => !hostIds.has(id)),
    }));
  }
  return patch;
}

/* ------------------------------------------------------------------ */
/* Teams                                                               */
/* ------------------------------------------------------------------ */

export const MAX_EXTERNAL_TEAMS = 6;

export function defaultTeamNames(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `Team ${String.fromCharCode(65 + i)}`);
}

/** Boys and Girls. People with no gender recorded (guests) are left for the host to place. */
export function genderTeams(players: GamePlayer[]): GameSide[] {
  return [
    { id: "boys", name: "Boys", members: players.filter((p) => p.gender === "male") },
    { id: "girls", name: "Girls", members: players.filter((p) => p.gender === "female") },
  ];
}

/** Empty teams for the host to fill by hand. */
export function emptyTeams(names: string[]): GameSide[] {
  return names.map((name, i) => ({ id: `team-${i + 1}`, name: name.trim() || `Team ${String.fromCharCode(65 + i)}`, members: [] }));
}

/**
 * Deals the players into teams at random, as evenly as possible. With `spreadGender`, boys and girls
 * are dealt separately so every team gets a similar mix.
 */
export function randomTeams(players: GamePlayer[], names: string[], spreadGender: boolean): GameSide[] {
  const sides = emptyTeams(names);
  const order = spreadGender
    ? [
        ...shuffle(players.filter((p) => p.gender === "male")),
        ...shuffle(players.filter((p) => p.gender === "female")),
        ...shuffle(players.filter((p) => !p.gender)),
      ]
    : shuffle(players);
  // Start dealing where the previous group stopped, so team sizes never differ by more than one.
  order.forEach((p, i) => sides[i % sides.length].members.push(p));
  return sides;
}

/** Makes the teams for a chosen way of picking. */
export function makeTeams(pick: TeamPick, players: GamePlayer[], names: string[], spreadGender: boolean): GameSide[] {
  if (pick === "gender") return genderTeams(players);
  if (pick === "random") return randomTeams(players, names, spreadGender);
  return emptyTeams(names);
}

/** People who can play but are not on any team yet. */
export function unplacedPlayers(players: GamePlayer[], sides: GameSide[]): GamePlayer[] {
  const placed = new Set(sides.flatMap((s) => s.members.map((m) => m.id)));
  return players.filter((p) => !placed.has(p.id));
}

/** Moves a person to another team, or off every team when `toSideId` is empty. */
export function moveToTeam(sides: GameSide[], person: GamePlayer, toSideId: string): GameSide[] {
  return sides.map((s) => {
    const rest = s.members.filter((m) => m.id !== person.id);
    return { ...s, members: s.id === toSideId ? [...rest, person] : rest };
  });
}

export interface RankedTeam {
  side: GameSide;
  score: number;
  rank: number; // ties share a rank
}

export function rankTeams(game: Pick<ExternalGame, "sides" | "scores">): RankedTeam[] {
  const rows = (game.sides ?? []).map((side) => ({ side, score: game.scores?.[side.id] ?? 0, rank: 0 }));
  rows.sort((a, b) => b.score - a.score);
  let rank = 0;
  rows.forEach((r, i) => {
    if (i === 0 || r.score !== rows[i - 1].score) rank = i + 1;
    r.rank = rank;
  });
  return rows;
}

/* ------------------------------------------------------------------ */
/* Who scored (optional, per game)                                     */
/* ------------------------------------------------------------------ */

export interface ScorerTally {
  key: string; // the player's id, or their name if they have none
  sideId: string;
  name: string;
  goals: number;
}

/** Goals per player for one game, most goals first. Pass a team's id to see only that team's. */
export function scorerTally(game: Pick<ExternalGame, "scorers">, sideId?: string): ScorerTally[] {
  const tally = new Map<string, ScorerTally>();
  for (const s of game.scorers ?? []) {
    if (sideId && s.sideId !== sideId) continue;
    const key = `${s.sideId}|${s.playerId ?? s.name}`;
    const row = tally.get(key) ?? { key: s.playerId ?? s.name, sideId: s.sideId, name: s.name, goals: 0 };
    row.goals += 1;
    tally.set(key, row);
  }
  return [...tally.values()].sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name));
}

/** "Ada 2 · Bayo 1", or an empty string when no one has been credited. */
export function scorerLine(game: Pick<ExternalGame, "scorers">): string {
  return scorerTally(game)
    .map((t) => `${t.name} ${t.goals}`)
    .join(" · ");
}

/** The changes that credit a goal to a player: the scorer is logged and the team's score goes up by one. */
export function addScorerPatch(game: ExternalGame, side: GameSide, player: GamePlayer): Pick<ExternalGame, "scorers" | "scores"> {
  const scorer: ExternalScorer = {
    id: `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    sideId: side.id,
    playerId: player.id,
    name: player.name,
    at: new Date().toISOString(),
  };
  return {
    scorers: [...(game.scorers ?? []), scorer],
    scores: { ...(game.scores ?? {}), [side.id]: (game.scores?.[side.id] ?? 0) + 1 },
  };
}

/** The changes that take back that player's latest goal for a team: it leaves the log and the score goes down by one. */
export function removeScorerPatch(game: ExternalGame, sideId: string, playerKey: string): Pick<ExternalGame, "scorers" | "scores"> | null {
  const list = game.scorers ?? [];
  let at = -1;
  list.forEach((s, i) => {
    if (s.sideId === sideId && (s.playerId ?? s.name) === playerKey) at = i;
  });
  if (at < 0) return null;
  return {
    scorers: list.filter((_, i) => i !== at),
    scores: { ...(game.scores ?? {}), [sideId]: Math.max(0, (game.scores?.[sideId] ?? 0) - 1) },
  };
}

/** The top scorers across the games of an event that tracked who scored. */
export function topScorersOf(games: ExternalGame[], limit = 5): TopScorer[] {
  const totals = new Map<string, TopScorer>();
  for (const g of games) {
    if (!g.trackScorers) continue;
    for (const t of scorerTally(g)) {
      const team = g.sides?.find((s) => s.id === t.sideId)?.name ?? "";
      const key = `${t.key}|${team}`;
      const row = totals.get(key) ?? { name: t.name, goals: 0, team };
      row.goals += t.goals;
      totals.set(key, row);
    }
  }
  return [...totals.values()].sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name)).slice(0, limit);
}

/**
 * An outdoor game counts in the overall result once it has something to show: teams with a score (or a
 * game marked finished), or a race with places. A game with no teams yet, or teams still at 0-0, doesn't.
 */
export function externalHasStarted(game: ExternalGame): boolean {
  if (game.format === "teams") {
    return (game.sides?.length ?? 0) >= 2 && (game.status === "finished" || Object.values(game.scores ?? {}).some((v) => v !== 0));
  }
  const rounds = game.rounds ?? [];
  return rounds.some((r) => r.placings.length > 0) || (game.status === "finished" && rounds.length > 0);
}

/** The teams in front. Empty until something has been scored, so 0-0 isn't a "win". */
export function leadingTeams(game: Pick<ExternalGame, "sides" | "scores">): GameSide[] {
  const ranked = rankTeams(game);
  if (!ranked.length || ranked[0].score <= 0) return [];
  return ranked.filter((r) => r.rank === 1).map((r) => r.side);
}

/* ------------------------------------------------------------------ */
/* Rounds                                                              */
/* ------------------------------------------------------------------ */

export function nextRoundName(rounds: ExternalRound[]): string {
  return `Round ${rounds.length + 1}`;
}

/** Everyone who has already been in a round of this game. */
export function playedInRounds(rounds: ExternalRound[]): Set<string> {
  return new Set(rounds.flatMap((r) => r.players.map((p) => p.id)));
}

/** Draws `count` people at random. */
export function drawPlayers(candidates: GamePlayer[], count: number): GamePlayer[] {
  return shuffle(candidates).slice(0, Math.max(0, count));
}

/** The first-placed person of every round that has a winner, for a final. */
export function roundWinners(rounds: ExternalRound[], players: GamePlayer[]): GamePlayer[] {
  const out: GamePlayer[] = [];
  for (const r of rounds) {
    const first = r.placings[0];
    const person = first ? r.players.find((p) => p.id === first) ?? players.find((p) => p.id === first) : undefined;
    if (person && !out.some((o) => o.id === person.id)) out.push(person);
  }
  return out;
}

/** Puts a person at the next free place, or takes them out of the places if they already have one. */
export function togglePlacing(round: ExternalRound, personId: string): ExternalRound {
  const placings = round.placings.includes(personId)
    ? round.placings.filter((id) => id !== personId)
    : [...round.placings, personId];
  return { ...round, placings };
}

export function ordinal(n: number): string {
  const rest = n % 100;
  if (rest >= 11 && rest <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

export interface RacePlace {
  place: number;
  player: GamePlayer;
}

/** Who finished where in a round (only people who were placed). */
export function placesOf(round: ExternalRound): RacePlace[] {
  return round.placings
    .map((id, idx) => {
      const player = round.players.find((p) => p.id === id);
      return player ? { place: idx + 1, player } : null;
    })
    .filter((x): x is RacePlace => !!x);
}

/** The deciding round: "Final" (also "Grand final", "The final"), but not a semi-final or quarter-final. */
export function isFinalRound(round: Pick<ExternalRound, "name">): boolean {
  return /\bfinal\b/i.test(round.name) && !/\b(semi|quarter)\b/i.test(round.name);
}

export type RaceOutcome =
  | { kind: "final"; round: ExternalRound; places: RacePlace[] } // there is a final with places: it alone decides
  | { kind: "rounds"; rounds: { round: ExternalRound; places: RacePlace[] }[] }; // no final yet: every round has its winners

/**
 * What a game with rounds shows as its result. If there is a final (a round called Final) that has places,
 * only the final's places count. Without one, every round that has places is shown, each with its own winners.
 * Null until some round has places.
 */
export function raceOutcome(game: Pick<ExternalGame, "rounds">): RaceOutcome | null {
  const placed = (game.rounds ?? []).map((round) => ({ round, places: placesOf(round) })).filter((x) => x.places.length > 0);
  if (placed.length === 0) return null;
  const finals = placed.filter((x) => isFinalRound(x.round));
  if (finals.length > 0) return { kind: "final", ...finals[finals.length - 1] };
  return { kind: "rounds", rounds: placed };
}

/** The first three places of a round, "1st Ada · 2nd Bayo · 3rd Chi". */
export function podiumText(places: RacePlace[], separator = " · "): string {
  return places
    .slice(0, 3)
    .map((p) => `${ordinal(p.place)} ${p.player.name}`)
    .join(separator);
}

/** The winners to name for a race: the final's winner, or the winner of each round when there is no final. */
export function raceWinners(outcome: RaceOutcome | null): string[] {
  if (!outcome) return [];
  if (outcome.kind === "final") return outcome.places[0] ? [outcome.places[0].player.name] : [];
  const names: string[] = [];
  for (const r of outcome.rounds) {
    const first = r.places[0]?.player.name;
    if (first && !names.includes(first)) names.push(first);
  }
  return names;
}

/** A line under a race's name: the podium of the final (or of the only round), or each round's winner. */
export function raceDetail(outcome: RaceOutcome | null): string | undefined {
  if (!outcome) return undefined;
  if (outcome.kind === "final") return outcome.places.length > 1 ? podiumText(outcome.places) : undefined;
  if (outcome.rounds.length === 1) return outcome.rounds[0].places.length > 1 ? podiumText(outcome.rounds[0].places) : undefined;
  return outcome.rounds.map((r) => `${r.round.name}: ${r.places[0].player.name}`).join(" · ");
}

/**
 * The podium to show for a race: the final's, or else the last round that has places. (For a race with no
 * final, raceOutcome lists every round instead.)
 */
export function podium(game: Pick<ExternalGame, "rounds">): { round: ExternalRound; places: RacePlace[] } | null {
  const outcome = raceOutcome(game);
  if (!outcome) return null;
  if (outcome.kind === "final") return { round: outcome.round, places: outcome.places };
  const last = outcome.rounds[outcome.rounds.length - 1];
  return { round: last.round, places: last.places };
}

/* ------------------------------------------------------------------ */
/* One-line result, for lists                                          */
/* ------------------------------------------------------------------ */

export function resultLine(game: ExternalGame): string {
  if (game.format === "teams") {
    const ranked = rankTeams(game);
    if (ranked.length === 0) return "Teams not made yet";
    const scoreLine = ranked.map((r) => `${r.side.name} ${r.score}`).join(" – ");
    const lead = leadingTeams(game);
    if (ranked.every((r) => r.score === 0)) return `${ranked.map((r) => r.side.name).join(" vs ")} · no score yet`;
    if (lead.length > 1) return `${scoreLine} · Draw`;
    return `${scoreLine} · ${lead[0]?.name ?? ""} ${game.status === "finished" ? "won" : "leading"}`.trim();
  }
  const rounds = game.rounds ?? [];
  if (rounds.length === 0) return "No rounds yet";
  const outcome = raceOutcome(game);
  if (!outcome) return `${rounds.length} round${rounds.length === 1 ? "" : "s"}, no places yet`;
  if (outcome.kind === "rounds" && outcome.rounds.length > 1) {
    // No final yet: the winner of every round.
    return outcome.rounds.map((r) => `${r.round.name}: ${r.places[0].player.name}`).join(" · ");
  }
  const only = outcome.kind === "final" ? { round: outcome.round, places: outcome.places } : outcome.rounds[0];
  return `${only.round.name}: ${podiumText(only.places, ", ")}`;
}
