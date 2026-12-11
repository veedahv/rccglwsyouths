import type { TeaserRun } from "@/types/teasers";
import type { KaraokeOverlay } from "@/types/karaoke";
import type { AgendaItem, EventScreen } from "@/types";
// Game sessions: an admin runs a game night, picks who is playing and how
// they are grouped, and awards points round by round (version 1 is
// admin-scored; youths answering on their own phones is a later feature).

export type GameKind =
  | "scramble"
  | "bibleOrCap"
  | "emoji"
  | "fillBlank"
  | "whoAmI"
  | "board"
  | "bookGuess"
  | "songGuess"
  | "lyricsFill"
  | "charades"
  | "spouses"
  | "spouseQuiz"
  | "relay";

export const GAME_LABEL: Record<GameKind, string> = {
  scramble: "Scrambled words",
  bibleOrCap: "Scripture or Cap",
  emoji: "Emoji Bible Trivia",
  fillBlank: "Fill in the missing word",
  whoAmI: "Who Am I?",
  board: "Quiz board",
  bookGuess: "Guess the Book",
  songGuess: "Guess the Song",
  lyricsFill: "Complete the Lyrics",
  charades: "Charades",
  spouses: "Bible Couples",
  spouseQuiz: "Name the Spouse",
  relay: "Bible Relay",
};

/** What a game is called in a list: a quiz game by its kind, an outdoor game by its own name. */
export function gameName(g: { game: GameKind | "external"; title?: string }): string {
  return g.game === "external" ? g.title || "Outdoor game" : GAME_LABEL[g.game];
}

/** Has the game been started? Older sessions have no flag and count as started. */
export function hasStarted(session: { started?: boolean }): boolean {
  return session.started === true;
}

/** Games where a question can carry a hint the admin can hide. */
export function gameHasHints(game: GameKind): boolean {
  return game === "scramble" || game === "emoji" || game === "fillBlank" || game === "songGuess";
}

/** Games where the host plays a song or a tune (from the question's clip, or from their own device). */
export function gameHasMusic(game: GameKind): boolean {
  return game === "songGuess" || game === "lyricsFill";
}

/**
 * Can the whole audience play this game? Anyone in the room answers and the host gives the points to
 * whoever got it. The quiz board and Bible Couples are turn by turn, and the Bible Relay is a race
 * between teams, so they need set sides.
 */
export function gameSupportsAudience(game: GameKind): boolean {
  return game !== "board" && game !== "spouses" && game !== "relay";
}

/**
 * How a game's questions are answered.
 * - "free": whoever answers first gets the points, and the admin taps that side.
 * - "turns": one side at a time. If it misses, the admin can pass the question to the
 *   next side for half points, or give it to no one. Sessions made before this
 *   existed have no setting and play as "free" (a quiz board there only tracks who picks).
 */
export type PlayMode = "turns" | "free";

/** Who Am I? and the quiz board are always turn by turn. */
export function gameAlwaysTurns(game: GameKind): boolean {
  // Charades: one side acts and guesses at a time. A miss can be passed to the next side to steal for half points.
  return game === "whoAmI" || game === "board" || game === "spouses" || game === "charades";
}

/** The quick-answer games, where the admin chooses between turn by turn and first to answer. */
export function gameCanChoosePlayMode(game: GameKind): boolean {
  // The relay is a race between teams, so it is never turn by turn.
  return !gameAlwaysTurns(game) && game !== "relay";
}

/** Charades: the host sees who or what to act (and a tip) and shows it to the person acting. Nothing of it is on a screen. */
export function gameHasActing(game: GameKind): boolean {
  return game === "charades";
}

/** In a fill-in-the-missing-word verse, each missing word is marked with this. */
export const BLANK = "___";

// /gameQuestions/{id} — the editable question bank.
// - scramble: `answer` is the word (or words) to unscramble, `hint` is optional.
// - bibleOrCap ("Scripture or Cap"): `statement` is a quote that is shown.
//   `isTrue` true means it really is Scripture (`reference` is the book,
//   chapter and verse shown on reveal); false means Cap, a saying that is
//   not in the Bible (`explanation` says where it really comes from).
// - emoji: `emojis` is the clue (e.g. "🐋🚢"), `answer` is the story or
//   character, `hint` and `reference` are optional.
// - fillBlank: `statement` is a verse with each missing word replaced by
//   "___", `answer` lists the missing words in order, separated by commas,
//   and `reference` is the verse.
// - whoAmI: `answer` is the person, `clues` are read one at a time, hardest
//   first and easiest last, and `reference` is optional.
// - bookGuess ("Guess the Book"): `emojis` is a picture clue for a book of the Bible, `answer`
//   is the book, `category` is the difficulty (Easy, Medium or Hard) and `reference` says which
//   scene the clue shows (e.g. "Noah and the ark (Genesis 6-9)"), shown on reveal. A book can
//   have several clues: a game picks one of them at random and never uses a book twice.
//   Every clue should show one scene that belongs to one book only.
// - spouses ("Bible Couples", a memory-card game): `statement` is one person, `answer` is their
//   spouse, `category` is the Testament and `reference` is the verse. Each couple becomes two
//   face-down cards. Keep to couples with one clear answer (not Jacob's wives or Solomon's).
// - spouseQuiz ("Name the Spouse", the plain quiz version of Bible Couples): `statement` is a
//   person, `answer` is their spouse, and several correct answers can be listed, separated by
//   commas (Jacob: "Rachel, Leah"). `category` is the Testament, `reference` is optional.
// - songGuess ("Guess the Song"): the host plays a song or a tune and players name it. `answer` is the
//   title, `reference` is the artist or writer (shown on reveal), `hint` is optional (e.g. "A hymn from
//   1779"), `audioUrl` is an optional link to the clip so the host can play it from the run screen, and
//   `cue` is a note only the host sees (e.g. "play from 0:45, the chorus"). `category` could be "Hymns".
// - lyricsFill ("Complete the Lyrics"): `statement` is the opening of the song (a line or two) that is shown,
//   `answer` is the lyric that comes next, which players have to continue with, and `reference` is the
//   song and artist. `audioUrl` and `cue` work as above (e.g. play the intro, or the track up to that line).
// - charades: `answer` is who or what is acted out (e.g. "King Nebuchadnezzar"), `category` is the kind (Bible
//   characters, Bible stories, Animals…), `cue` is an acting tip only the host and the actor see (e.g. "crawl and
//   chew grass"), and `reference` is the scripture, shown on reveal. The screen shows only that someone is acting
//   and the category, until the host reveals the answer.
// - relay ("Bible Relay", an in-person race): `statement` is a Bible reference that is called
//   out (e.g. "John 3:16"), `category` is the difficulty (Easy, Medium or Hard) and `value` is
//   the points for the team that finds it first.
// - board ("Quiz board", a Jeopardy-style grid): `category` is a column,
//   `value` is the points and row, `statement` is the clue, `answer` is the
//   response and `reference` is optional.
export interface GameQuestion {
  id: string;
  game: GameKind;
  category: string; // e.g. "Bible characters"
  answer?: string; // scramble, emoji and fillBlank
  hint?: string; // scramble, emoji and fillBlank (optional)
  emojis?: string; // emoji only
  clues?: string[]; // whoAmI only, hardest first
  value?: number; // board only (e.g. 100 to 500)
  statement?: string; // bibleOrCap and fillBlank
  isTrue?: boolean; // bibleOrCap only
  reference?: string; // bibleOrCap (Scripture only), emoji and fillBlank (e.g. "Philippians 4:13")
  explanation?: string; // bibleOrCap, Cap only (where the saying really comes from)
  audioUrl?: string; // songGuess and lyricsFill: link to the clip, played from the host's run screen only
  cue?: string; // songGuess, lyricsFill and charades: a note for the host, never shown on a screen
  createdAt: string;
}

// How the players are grouped for a session.
export type GameMode =
  | "gender" // Boys vs Girls
  | "teams" // Team A vs Team B (2 to 4 teams)
  | "duel" // one youth vs another (either can be a guest)
  | "selected" // picked youths (plus guests), each playing for themselves
  | "random" // youths drawn at random, each playing for themselves
  | "audience"; // the whole room plays. There are no set sides: whoever answers is added and given the points.

export const MODE_LABEL: Record<GameMode, string> = {
  gender: "Boys vs Girls",
  teams: "Team vs Team",
  duel: "1 vs 1",
  selected: "Selected youths",
  random: "Random draw",
  audience: "Whole audience",
};

export interface GamePlayer {
  id: string; // youth ID, or a generated ID for a guest
  name: string;
  gender?: "male" | "female";
  guest?: boolean;
}

// A "side" is whoever the points go to: a team, or a single player.
export interface GameSide {
  id: string;
  name: string;
  members: GamePlayer[];
}

// A frozen copy of the question as it was when the session was created, so
// editing the bank later never changes a game night that already happened.
export interface GameRound {
  questionId: string;
  prompt: string; // scramble: the scrambled letters. bibleOrCap: the quote. emoji: the emojis. fillBlank: the verse with blanks.
  answer: string; // scramble: the word. bibleOrCap: "Scripture" or "Cap" (older sessions may say "Bible"). emoji: the answer. fillBlank: the missing words.
  completed?: string; // fillBlank: the verse with the missing words filled in
  clues?: string[]; // whoAmI: every clue, hardest first
  value?: number; // board: what the tile is worth
  played?: boolean; // board: the tile has been used
  hint?: string;
  reference?: string;
  explanation?: string;
  audioUrl?: string; // songGuess and lyricsFill: host only, never sent to the overlay
  cue?: string; // songGuess, lyricsFill and charades: host only, never sent to the overlay
  category: string;
  awards: Record<string, number>; // sideId -> points won this round
}

export type GameStatus = "live" | "finished";

export type TimerState = "idle" | "running" | "paused";

export interface GameSession {
  id: string;
  title: string;
  game: GameKind;
  mode: GameMode;
  // Whole audience: starts empty. Someone is added here the first time they are given points.
  sides: GameSide[];
  rounds: GameRound[];
  currentRound: number; // index into rounds. On a quiz board, -1 means "showing the board".
  // False until the admin presses "Start game". Until then the big screen and
  // the OBS overlay show only a tag with the game's name, and no question.
  // Missing on sessions made before this existed, which count as started.
  started?: boolean;
  revealed: boolean; // has the answer been shown for the current round?
  cluesShown?: number; // whoAmI: how many clues of the current round are on screen
  boardCategories?: string[]; // board: column order
  boardValues?: number[]; // board: row order (smallest first)
  // Bible Couples: the face-down cards. Each is one half of a couple (`r` is the round holding
  // the couple, `s` is 0 for the person and 1 for their spouse), in shuffled order.
  cards?: { r: number; s: 0 | 1 }[];
  flipped?: number[]; // Bible Couples: indexes of the cards face up right now (at most two)
  called?: boolean; // Bible Relay: has the host called this round's verse yet? Hidden from the big screen and overlay until then.
  playMode?: PlayMode; // see PlayMode. Missing means "free".
  // Turn by turn: index of the side answering right now. On a quiz board it is also the side
  // that picks the next tile. (Older boards without a playMode use it for the picker only.)
  turnIndex?: number;
  turnStart?: number; // turn by turn: the side the current round or tile started with, so the next one moves on from it
  passes?: number; // turn by turn: how many sides have missed the current round. Once above 0, points are halved.
  // The games event this game belongs to (see GameEvent). Missing on a stand-alone session.
  eventId?: string;
  /** Saved with the copy on the public screen so it can show the event's name without reading the event. */
  eventTitle?: string;
  // Private ID of this session's OBS overlay (see /overlay/[key]). A game inside an
  // event has none of its own: only the game on screen holds the event's overlay key.
  overlayKey?: string;
  showHints?: boolean; // show each round's hint on screen where a game has hints (default true)
  // Round timer. timerSeconds is the limit set when the session was started
  // (0 or missing means no timer). The rest is the live state: the seconds
  // left as of the last change, and a counter so every screen restarts its
  // own countdown only when the admin actually touches the timer.
  timerSeconds?: number;
  // Turn by turn: seconds the next side gets when a question is passed on to it (the half-points chance).
  // Missing or 0 means the same time as the round. See useRoundTimer.
  passSeconds?: number;
  timerState?: TimerState;
  timerRemaining?: number;
  timerSeq?: number;
  status: GameStatus;
  createdBy: string; // uid of the exco who started the session
  // Their name at the time, saved with the session so the list can show who
  // started it. Information only: anyone with permission can still run any
  // session. Missing on sessions made before this existed.
  createdByName?: string;
  createdAt: string;
  finishedAt?: string;
}

/* ------------------------------------------------------------------ */
/* Games events: one occasion (e.g. "Games Day") with one or more games */
/* ------------------------------------------------------------------ */

// An event owns one big-screen page and one OBS overlay for the whole day.
// Each game inside it is an ordinary GameSession with `eventId` set, and each
// game picks its own sides, so Boys vs Girls can play the first game and
// Team A vs Team B the second. Games played by the same sides are added up
// into an overall result (see summarizeEvent in lib/gameEvents.ts).

/** What the event's screen and overlay are showing. */
export type EventView =
  | "cover" // the title screen, with the games to be played
  | "game" // the game in `activeSessionId`
  | "standings" // the overall board so far
  | "final"; // the overall board, with the overall winner

/**
 * A fitness session in a games event: a warm-up made from the routine under Games, Fitness warm-ups.
 * It lists the moves chosen for it (by id, see lib/warmups.ts), and a games event can have several
 * (a warm-up before the games, another before the football…).
 */
export interface FitnessSession {
  id: string;
  title: string; // e.g. "Warm-up" or "Before the football"
  moveIds: string[];
}

export interface GameEvent {
  id: string;
  title: string; // e.g. "Games Day"
  subtitle?: string; // e.g. "Wednesday · 21 October 2026 · 5:00 PM"
  venue?: string;
  plannedGames: GameKind[]; // the games listed on the cover, in order
  // Who came, taken on the event page. `presentIds` are youth IDs; guests have no youth record.
  // Missing means attendance hasn't been taken, and every active youth can be picked.
  presentIds?: string[];
  guests?: GamePlayer[];
  // The host or hosts. They run the games, so they are never picked to play.
  hosts?: GamePlayer[];
  // People who joined a team partway through and were only marked present: person ID -> team name.
  lateTeams?: Record<string, string>;
  // The church event (/events/{id}) this games event belongs to, e.g. Fitness Day or Love Feast.
  // When set, attendance is taken on that event's page and this page reads it from there.
  churchEventId?: string;
  fitnessSessions?: FitnessSession[]; // the fitness warm-up sessions planned for this games event, in order
  view: EventView;
  activeSessionId?: string; // the game on screen while view is "game" ("" or missing otherwise)
  overlayKey: string; // private ID of the event's OBS overlay (see /overlay/[key])
  status: GameStatus; // "finished" once the final result has been shown
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/* External games: played away from the screen, only recorded here       */
/* ------------------------------------------------------------------ */

// A game that is played for real (football, egg race, sack race…) and only recorded in the app.
// It lives at /gameEvents/{eventId}/externalGames/{id}, so it belongs to a games event, which may
// itself be linked to a church event. Every external game has its own hosts.
//  - "teams": two or more teams with a score each (football, tug of war). Teams can be made by the
//    system (boys vs girls, or a random draw) or by hand, and edited afterwards.
//  - "rounds": rounds of individual players, each with the places they finished in
//    (egg race: round 1 has 6 people, then we note who came 1st, 2nd, 3rd…).

/** How the teams of an external game were made. */
export type TeamPick = "gender" | "random" | "manual";

export type ExternalFormat = "teams" | "rounds";

export const EXTERNAL_FORMAT_LABEL: Record<ExternalFormat, string> = {
  teams: "Teams with a score",
  rounds: "Rounds with places",
};

export interface ExternalRound {
  id: string;
  name: string; // "Round 1", "Semi-final", "Final"
  players: GamePlayer[]; // who ran in this round
  placings: string[]; // player IDs, first place first. Not everyone has to be placed.
}

/** One goal (or point) credited to a player, in a team game that tracks who scored. */
export interface ExternalScorer {
  id: string;
  sideId: string; // the team the goal counts for
  playerId?: string;
  name: string; // kept so the goal still has a name if the player is later moved or removed
  at: string; // ISO time, for the order
}

/** A player's goals across the games of an event that tracked scorers. */
export interface TopScorer {
  name: string;
  goals: number;
  team: string;
}

export interface ExternalGame {
  id: string;
  title: string; // "Football", "Egg race"
  format: ExternalFormat;
  hosts: GamePlayer[]; // whoever runs this game. They never play it.
  status: GameStatus; // "finished" once the result is final
  notes?: string;
  // format "teams"
  sides?: GameSide[];
  scores?: Record<string, number>; // sideId -> goals/points
  // Optional: for games where it matters who scored (football). Off unless someone turns it on for this game.
  trackScorers?: boolean;
  scorers?: ExternalScorer[]; // in the order the goals were scored
  // format "rounds"
  rounds?: ExternalRound[];
  createdAt: string;
}

/** One row of an overall table: a side (or player) and what it scored in each game of its lineup. */
export interface LineupRow {
  id: string;
  name: string;
  members?: string;
  total: number;
  perGame: Record<string, number>; // sessionId -> points
  rank: number; // ties share a rank
}

/** Games played by the same sides, added up. */
export interface Lineup {
  key: string;
  label: string; // e.g. "Boys vs Girls"
  // "external" is an outdoor game (football, the egg race…); its name is in `title`.
  games: { id: string; title: string; game: GameKind | "external" }[];
  rows: LineupRow[];
  winners: string[]; // everyone tied for first, or none if nobody scored
}

/** How one game ended, for the "game by game" list. */
export interface GameResult {
  id: string;
  game: GameKind | "external";
  /** An outdoor game's own name ("Football"). Quiz games are named by their kind. */
  title?: string;
  /** A line under the result, e.g. the podium of a race: "1st Ada · 2nd Bayo". */
  detail?: string;
  lineup: string;
  status: GameStatus;
  winners: string[];
  topPoints: number;
}

export interface EventSummary {
  lineups: Lineup[];
  results: GameResult[];
  /** Who scored the most, from outdoor games that tracked scorers. Missing when none did. */
  topScorers?: TopScorer[];
}

/** What /gameOverlays/{key} holds while the event is not showing a game. */
export interface EventOverlay {
  kind: "event";
  view: "cover" | "standings" | "final";
  title: string;
  subtitle?: string;
  venue?: string;
  plannedGames: GameKind[];
  hosts?: string[];
  summary: EventSummary;
}

/**
 * What /gameOverlays/{screenKey} holds for a church event's public big screen: only what the screen
 * shows (title, date, venue, theme, agenda, look), never budgets, tasks or notes. When the screen is
 * on "Games", `gamesOverlayKey` points at the linked games event's own overlay, which it then follows.
 */
export interface ChurchScreenDoc {
  kind: "churchScreen";
  event: {
    title: string;
    date: string;
    time?: string;
    venue?: string;
    theme?: string;
    agenda: AgendaItem[];
    screen: EventScreen;
  };
  excos: { id: string; name: string; gender?: "male" | "female" }[]; // only the people named on the agenda
  gamesOverlayKey?: string;
  karaokeOverlayKey?: string; // the linked karaoke session's overlay, followed when the screen is on "Karaoke"
}

/** An overlay document is a game (redacted), a games event's screen, a teaser, or a church event's screen. */
export type OverlayDoc = GameSession | EventOverlay | TeaserRun | ChurchScreenDoc | KaraokeOverlay;

export function isKaraokeDoc(doc: OverlayDoc): doc is KaraokeOverlay {
  return (doc as KaraokeOverlay).kind === "karaoke";
}

export function isChurchScreenOverlay(doc: OverlayDoc): doc is ChurchScreenDoc {
  return (doc as ChurchScreenDoc).kind === "churchScreen";
}

export function isTeaserOverlay(doc: OverlayDoc): doc is TeaserRun {
  return (doc as TeaserRun).kind === "teaser";
}

export function isEventOverlay(doc: OverlayDoc): doc is EventOverlay {
  return (doc as EventOverlay).kind === "event";
}
