"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { buildBoard, buildRounds, createSession, deleteSession, listQuestions, winners } from "@/lib/games";
import {
  deleteEvent,
  previousLineups,
  setEventView,
  updateEvent,
  subscribeEvent,
  subscribeEventSessions,
  summarizeEvent,
  writeEventOverlay,
} from "@/lib/gameEvents";
import { listYouths } from "@/lib/youths";
import { getEvent as getChurchEvent } from "@/lib/events";
import { getAttendanceForGathering } from "@/lib/attendance";
import { guestsAsPlayers, listGuests } from "@/lib/guests";
import { subscribeExternalGames } from "@/lib/externalGames";
import { formatPersonName } from "@/lib/formatName";
import { useAuth } from "@/lib/useAuth";
import RequireAuth from "@/components/RequireAuth";
import ObsCard from "@/components/ObsCard";
import GameAttendance, { type AttendancePatch } from "@/components/GameAttendance";
import HostPicker from "@/components/HostPicker";
import PlannedGamesEditor from "@/components/PlannedGamesEditor";
import ExternalGames from "@/components/ExternalGames";
import FitnessSessions from "@/components/FitnessSessions";
import GameSetupForm, { type GameDraft } from "@/components/GameSetupForm";
import { OverallBoard } from "@/components/EventScreens";
import FinalStandings from "@/components/FinalStandings";
import { Page, PageHeader, Card, Badge, Loading, EmptyState, Notice } from "@/components/ui";
import { GAME_LABEL, MODE_LABEL, hasStarted } from "@/types/games";
import type { EventView, ExternalGame, GameEvent, GamePlayer, GameQuestion, GameSession } from "@/types/games";
import type { ChurchEvent, Youth } from "@/types";

const VIEW_LABEL: Record<EventView, string> = {
  cover: "Cover",
  game: "A game",
  standings: "Standings",
  final: "Final result",
};

function EventInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, exco, hasPermission } = useAuth();
  const canRun = hasPermission("canEditEvents");

  const [event, setEvent] = useState<GameEvent | null>(null);
  const [sessions, setSessions] = useState<GameSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [youths, setYouths] = useState<Youth[]>([]);
  const [questions, setQuestions] = useState<GameQuestion[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overlayProblem, setOverlayProblem] = useState(false);
  const [externalGames, setExternalGames] = useState<ExternalGame[]>([]);
  // When this games event is linked to a church event, that event's attendance is the attendance here.
  const [churchEvent, setChurchEvent] = useState<ChurchEvent | null>(null);
  const [linkedPresent, setLinkedPresent] = useState<string[]>([]);
  // The guests marked on that event's attendance (people who came but aren't youths).
  const [linkedGuests, setLinkedGuests] = useState<GamePlayer[]>([]);

  useEffect(() => {
    const off = [
      subscribeEvent(
        id,
        (e) => {
          setEvent(e);
          setLoading(false);
        },
        () => {
          setError("Couldn't load this event.");
          setLoading(false);
        }
      ),
      subscribeEventSessions(id, setSessions, () => setError("Couldn't load this event's games.")),
      subscribeExternalGames(id, setExternalGames, () => setError("Couldn't load this event's external games.")),
    ];
    return () => off.forEach((f) => f());
  }, [id]);

  const churchEventId = event?.churchEventId || "";
  useEffect(() => {
    if (!churchEventId) {
      setChurchEvent(null);
      setLinkedPresent([]);
      setLinkedGuests([]);
      return;
    }
    Promise.all([
      getChurchEvent(churchEventId),
      getAttendanceForGathering("events", churchEventId),
      // If guests can't be read (the new rules not deployed yet), the youths' attendance still loads.
      listGuests("events", churchEventId).catch(() => []),
    ])
      .then(([ce, present, guests]) => {
        setChurchEvent(ce);
        setLinkedPresent([...present]);
        setLinkedGuests(guestsAsPlayers(guests));
      })
      .catch(() => setError("Couldn't load the linked event's attendance."));
  }, [churchEventId]);

  // The player list and question bank are only needed when adding a game.
  useEffect(() => {
    if (!canRun) return;
    Promise.all([listYouths({ activeOnly: true }), listQuestions()])
      .then(([y, q]) => {
        setYouths(y);
        setQuestions(q);
      })
      .catch(() => setError("Couldn't load the youths and questions needed to add a game."));
  }, [canRun]);

  const summary = useMemo(() => summarizeEvent(sessions, externalGames), [sessions, externalGames]);
  const lineups = useMemo(
    // The whole audience has no fixed sides to reuse: anyone who scores is added, and their points add up by themselves.
    () =>
      previousLineups(sessions)
        .filter(({ session }) => session.mode !== "audience")
        .map(({ label, session }) => ({ label, mode: session.mode, sides: session.sides })),
    [sessions]
  );

  // The next planned game that hasn't been added yet, so the form opens on it.
  const nextPlanned = useMemo(() => {
    if (!event) return undefined;
    const used = [...sessions];
    for (const g of event.plannedGames) {
      const at = used.findIndex((s) => s.game === g);
      if (at < 0) return g;
      used.splice(at, 1);
    }
    return undefined;
  }, [event, sessions]);

  async function show(view: EventView, sessionId?: string) {
    if (!event) return;
    setBusy(true);
    setError(null);
    try {
      const { overlayOk } = await setEventView(event, view, sessionId);
      setOverlayProblem(!overlayOk);
    } catch {
      setError("Couldn't change the screen. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveAttendance(patch: AttendancePatch) {
    if (!event) return;
    try {
      await updateEvent(event.id, patch);
    } catch {
      setError("Couldn't save attendance. Check your connection and try again.");
    }
  }

  async function handleSync() {
    if (!event) return;
    setBusy(true);
    try {
      const { overlayOk } = await writeEventOverlay(event);
      setOverlayProblem(!overlayOk);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddGame(draft: GameDraft) {
    if (!user || !event) return;
    const pool = questions.filter((q) => q.game === draft.game && draft.categories.includes(q.category));
    const board = draft.game === "board" ? buildBoard(pool, draft.categories) : null;
    const rounds = board ? board.rounds : buildRounds(pool, draft.roundCount);
    if (rounds.length === 0) return setError("None of those categories have questions yet.");
    if (board && board.categories.length < 2) return setError("The board needs at least two categories that have clues with point values.");
    if (draft.game === "spouses" && rounds.length < 2) return setError("Bible Couples needs at least two couples with different names. Add more to the question bank.");
    setError(null);
    setBusy(true);
    try {
      const sessionId = await createSession({
        title: draft.title,
        game: draft.game,
        mode: draft.mode,
        sides: draft.sides,
        rounds,
        createdBy: user.uid,
        createdByName: exco?.name ?? user.email ?? "Unknown",
        timerSeconds: draft.timerSeconds,
        passSeconds: draft.passSeconds,
        showHints: draft.showHints,
        playMode: draft.playMode,
        firstTurn: draft.firstTurn,
        board: board ? { categories: board.categories, values: board.values } : undefined,
        eventId: event.id,
      });
      router.push(`/games/${sessionId}`);
    } catch {
      setError("Couldn't add this game. Try again.");
      setBusy(false);
    }
  }

  async function handleDeleteGame(s: GameSession) {
    if (!event || !window.confirm(`Delete “${s.title}”? Its scores will be gone from the overall result too.`)) return;
    setBusy(true);
    try {
      await deleteSession({ id: s.id, overlayKey: undefined });
      if (event.view === "game" && event.activeSessionId === s.id) await show("cover");
    } catch {
      setError("Couldn't delete that game.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteEvent() {
    if (!event) return;
    if (!window.confirm(`Delete “${event.title}” and all ${sessions.length} of its games? Their scores will be gone.`)) return;
    setBusy(true);
    try {
      await deleteEvent(event);
      router.push("/games");
    } catch {
      setError("Couldn't delete this event.");
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }
  if (!event) {
    return (
      <Page size="sm">
        <EmptyState
          title="Event not found"
          description={error ?? "It may have been deleted."}
          action={
            <Link href="/games" className="btn-secondary">
              Back to games
            </Link>
          }
        />
      </Page>
    );
  }

  // Linked to a church event: who is present comes from that event's attendance (taken on its page).
  // Everything below reads attendance from `shared`, so a linked and an unlinked event behave the same.
  const linked = !!churchEventId && !!churchEvent;
  const shared: GameEvent = linked ? { ...event, presentIds: linkedPresent, guests: linkedGuests } : event;

  // Once anyone is marked present, games pick only from the people present.
  const attendanceTaken = (shared.presentIds?.length ?? 0) + (shared.guests?.length ?? 0) > 0;

  // Everyone who can play an external game: the people present (or every active youth when no one is marked), plus guests.
  const pool: GamePlayer[] = [
    ...youths
      .filter((y) => !attendanceTaken || (shared.presentIds ?? []).includes(y.id))
      .map((y) => ({ id: y.id, name: formatPersonName(y.name, y.gender), gender: y.gender })),
    ...(shared.guests ?? []),
  ];

  const active = event.view === "game" ? sessions.find((s) => s.id === event.activeSessionId) : undefined;
  const screenNow = active ? active.title : VIEW_LABEL[event.view];
  // Outdoor games count too: an event where every game was outdoors still has a result to show.
  const playedAny = sessions.some(hasStarted) || summary.results.length > 0;

  return (
    <Page size="lg">
      <PageHeader
        backHref="/games"
        backLabel="All games"
        title={event.title}
        description={[event.subtitle, event.venue].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {linked && (
              <Link href={`/events/${churchEventId}`} className="btn-ghost">
                Event: {churchEvent?.title}
              </Link>
            )}
            <Badge tone={event.status === "finished" ? "gray" : "green"} dot={event.status !== "finished"}>
              {event.status === "finished" ? "Finished" : "Live"}
            </Badge>
            <Link href={event.overlayKey ? `/screen/${event.overlayKey}` : `/games/events/${event.id}/present`} target="_blank" className="btn-secondary">
              Open big-screen view
            </Link>
          </>
        }
      />

      {error && (
        <Notice tone="error" className="mb-4">
          {error}
        </Notice>
      )}
      {overlayProblem && canRun && (
        <Notice tone="warning" className="mb-4">
          The event is fine, but the OBS overlay didn&rsquo;t update. Check that the new Firestore rules (gameEvents and
          gameOverlays) are deployed, then use &ldquo;Resync overlay&rdquo; at the bottom of this page.
        </Notice>
      )}
      {!canRun && (
        <Notice tone="info" className="mb-4">
          You can watch this event, but only excos who manage events can run it.
        </Notice>
      )}

      <div className="space-y-5">
        <Card
          title="On the big screen"
          description={`Showing now: ${screenNow}. The video overlay follows whatever you pick here.`}
        >
          <div className="flex flex-wrap gap-2">
            <button disabled={!canRun || busy} onClick={() => show("cover")} className={event.view === "cover" ? "btn-primary" : "btn-secondary"}>
              Cover
            </button>
            <button
              disabled={!canRun || busy || !playedAny}
              onClick={() => show("standings")}
              className={event.view === "standings" ? "btn-primary" : "btn-secondary"}
            >
              Standings
            </button>
            <button
              disabled={!canRun || busy || !playedAny}
              onClick={() => show("final")}
              className={event.view === "final" ? "btn-primary" : "btn-secondary"}
            >
              Final result
            </button>
          </div>
          <p className="mt-2 text-xs text-muted">
            To put a game on screen, use &ldquo;Show on screen&rdquo; next to it below. Show the standings between games and the final result at the end.
          </p>
        </Card>

        {linked ? (
          <Card
            title="Attendance and hosts"
            description="Attendance for these games is taken on the event's page, so it is only taken once."
            action={
              <Link href={`/events/${churchEventId}`} className="btn-secondary btn-sm">
                Take attendance
              </Link>
            }
          >
            <p className="mb-3 text-sm text-muted">
              <span className="num font-semibold text-ink">{linkedPresent.length}</span> marked present
              {linkedGuests.length > 0 && (
                <>
                  {" "}
                  and <span className="num font-semibold text-ink">{linkedGuests.length}</span> {linkedGuests.length === 1 ? "guest" : "guests"}
                </>
              )}{" "}
              on <span className="font-medium text-ink">{churchEvent?.title}</span>
              {!attendanceTaken && ". No one is marked yet, so games can pick from every active youth. (The event's attendance list opens once its date arrives.)"}
            </p>
            {linkedGuests.length > 0 && (
              <p className="mb-3 text-sm text-muted">
                <span className="font-medium text-ink">Guests:</span> {linkedGuests.map((g) => g.name.replace(/ \(guest\)$/, "")).join(", ")}. They can be put into
                games like anyone else.
              </p>
            )}
            <span className="label">Hosts of the games on screen</span>
            <HostPicker
              hosts={event.hosts ?? []}
              youths={youths}
              presentIds={attendanceTaken ? linkedPresent : null}
              guests={linkedGuests}
              canEdit={canRun}
              onChange={(hosts) =>
                updateEvent(event.id, { hosts }).catch(() => setError("Couldn't save the hosts. Check your connection and try again."))
              }
              emptyText="No host chosen yet. Games played away from the screen have their own hosts, set on each game."
            />
          </Card>
        ) : (
          <GameAttendance event={event} youths={youths} canEdit={canRun} onChange={saveAttendance} />
        )}

        <Card
          title="Games"
          description={
            event.plannedGames.length > 0
              ? `Planned: ${event.plannedGames.map((g) => GAME_LABEL[g]).join(", ")}.`
              : "Add the games as you get to them."
          }
          action={
            canRun && (
              <div className="flex gap-2">
                <button onClick={() => setEditingPlan((v) => !v)} className="btn-secondary">
                  {event.plannedGames.length > 0 ? "Edit the list" : "List the games"}
                </button>
                <button onClick={() => setShowForm((v) => !v)} className={showForm ? "btn-secondary" : "btn-primary"}>
                  {showForm ? "Cancel" : "Add a game"}
                </button>
              </div>
            )
          }
        >
          {editingPlan && canRun && (
            <PlannedGamesEditor
              planned={event.plannedGames}
              saving={busy}
              onCancel={() => setEditingPlan(false)}
              onSave={async (plannedGames) => {
                setBusy(true);
                setError(null);
                try {
                  await updateEvent(event.id, { plannedGames });
                  // Refresh the cover on the public screen too (a failure there never blocks the host).
                  await writeEventOverlay({ ...event, plannedGames }, sessions);
                  setEditingPlan(false);
                } catch {
                  setError("Couldn't save the games list. Check your connection and try again.");
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
          {showForm && canRun && (
            <div className="mb-5 rounded-xl border border-line bg-mist p-4">
              <GameSetupForm
                youths={youths}
                questions={questions}
                saving={busy}
                onSubmit={handleAddGame}
                defaultGame={nextPlanned ?? event.plannedGames[0] ?? "scramble"}
                reuse={lineups}
                hosts={event.hosts ?? []}
                attendance={attendanceTaken ? { presentIds: shared.presentIds ?? [], guests: shared.guests ?? [] } : null}
                submitLabel="Add game"
              />
            </div>
          )}

          {sessions.length === 0 ? (
            <p className="py-3 text-sm text-muted">No games added yet.</p>
          ) : (
            <ul className="space-y-2">
              {sessions.map((s, i) => {
                const won = s.status === "finished" ? winners(s) : [];
                const onScreen = event.view === "game" && event.activeSessionId === s.id;
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-3">
                    <span className="num font-display text-lg font-bold text-rccg-purple-500">{String(i + 1).padStart(2, "0")}</span>
                    <Link href={`/games/${s.id}`} className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-rccg-purple-800">{s.title}</p>
                      <p className="text-xs text-muted">
                        {GAME_LABEL[s.game]} · {MODE_LABEL[s.mode]}
                        {s.status === "finished" && ` · ${won.length === 0 ? "No winner" : `Won by ${won.map((w) => w.name).join(" and ")}`}`}
                      </p>
                    </Link>
                    {onScreen && <Badge tone="purple">On screen</Badge>}
                    <Badge tone={s.status === "live" ? (hasStarted(s) ? "green" : "amber") : "gray"} dot={s.status === "live"}>
                      {s.status === "live" ? (hasStarted(s) ? "Live" : "Not started") : "Finished"}
                    </Badge>
                    {canRun && (
                      <div className="flex items-center gap-1">
                        {!onScreen && (
                          <button disabled={busy} onClick={() => show("game", s.id)} className="btn-secondary btn-sm">
                            Show on screen
                          </button>
                        )}
                        <Link href={`/games/${s.id}`} className="btn-primary btn-sm">
                          Run
                        </Link>
                        <button disabled={busy} onClick={() => handleDeleteGame(s)} className="btn-ghost-danger btn-sm" aria-label={`Delete ${s.title}`}>
                          Delete
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <ExternalGames
          eventId={event.id}
          games={externalGames}
          pool={pool}
          youths={youths}
          presentIds={attendanceTaken ? shared.presentIds ?? [] : null}
          canEdit={canRun}
        />

        <FitnessSessions event={event} canEdit={canRun} />

        <Card title="Overall result" description="Games played by the same sides are added up, outdoor games included (a team's score in a game counts as its points). Games with different sides are listed on their own.">
          <OverallBoard summary={summary} final={event.status === "finished"} />
        </Card>

        <FinalStandings
          event={shared}
          sessions={sessions}
          externalGames={externalGames}
          summary={summary}
          youths={youths}
          canEdit={canRun}
          onSaveLate={(lateTeams) => updateEvent(event.id, { lateTeams }).catch(() => setError("That didn't save. Check your connection and try again."))}
        />

        {canRun && (
          <>
            <ObsCard
              overlayKey={event.overlayKey}
              busy={busy}
              onSync={handleSync}
              subject={event.title}
              deleteNote="One set of links covers the whole event, so they stay the same all day. Deleting the event turns them off."
            />
            <div className="flex justify-end">
              <button disabled={busy} onClick={handleDeleteEvent} className="btn-ghost-danger">
                Delete this event
              </button>
            </div>
          </>
        )}
      </div>
    </Page>
  );
}

export default function GameEventPage() {
  return (
    <RequireAuth>
      <EventInner />
    </RequireAuth>
  );
}
