"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { listSongs, patchSession, subscribeSession } from "@/lib/karaoke";
import { getEvent } from "@/lib/events";
import { useAuth } from "@/lib/useAuth";
import RequireAuth from "@/components/RequireAuth";
import { Page, PageHeader, Card, Badge, Loading, EmptyState, Notice } from "@/components/ui";
import type { KaraokeSession, KaraokeSong, KaraokeView, LineupSong } from "@/types/karaoke";

const VIEWS: { id: KaraokeView; label: string }[] = [
  { id: "cover", label: "Cover" },
  { id: "song", label: "Song" },
  { id: "lineup", label: "Lineup" },
];

function newKey() {
  return Math.random().toString(36).slice(2, 10);
}

function KaraokeRunInner() {
  const { id } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const canControl = hasPermission("canEditEvents");

  const [session, setSession] = useState<KaraokeSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [library, setLibrary] = useState<KaraokeSong[]>([]);
  const [search, setSearch] = useState("");
  const [eventTitle, setEventTitle] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    return subscribeSession(
      id,
      (s) => {
        setSession(s);
        setLoading(false);
      },
      () => {
        setError("Couldn't load this session.");
        setLoading(false);
      }
    );
  }, [id]);

  useEffect(() => {
    listSongs()
      .then(setLibrary)
      .catch(() => setError("Couldn't load the song library."));
  }, []);

  const churchId = session?.churchEventId;
  useEffect(() => {
    setEventTitle(null);
    if (churchId) getEvent(churchId).then((e) => setEventTitle(e?.title ?? null)).catch(() => undefined);
  }, [churchId]);

  if (loading) return <Loading />;
  if (!session) {
    return (
      <Page size="md">
        <EmptyState title="This karaoke session isn't here" description="It may have been deleted." />
        <Link href="/games/karaoke" className="btn-secondary mt-4 inline-flex">
          Back to karaoke
        </Link>
      </Page>
    );
  }
  const s = session;
  const song = s.currentIndex >= 0 ? s.lineup[s.currentIndex] : undefined;
  const playing = s.play.state === "playing" && s.view === "song";
  const screenPath = `/screen/${s.overlayKey}`;

  async function save(patch: Partial<Omit<KaraokeSession, "id">>) {
    setError(null);
    try {
      await patchSession(s, patch);
    } catch {
      setError("That didn't save. Check your connection and try again.");
    }
  }

  const cmd = (state: "playing" | "paused" | "stopped") => ({ state, seq: s.play.seq + 1 });

  // Going to a song starts it stopped on its first frame; the host presses Play when the singer is ready.
  const goTo = (index: number, autoplay = false) =>
    save({ currentIndex: index, view: "song", play: cmd(autoplay ? "playing" : "stopped") });

  function play() {
    if (!song) return;
    void save({ view: "song", play: cmd("playing") });
  }

  function setLineup(lineup: LineupSong[], currentIndex = s.currentIndex) {
    void save({ lineup, currentIndex: Math.min(currentIndex, lineup.length - 1) });
  }

  function addSong(k: KaraokeSong) {
    setLineup([...s.lineup, { key: newKey(), title: k.title, artist: k.artist, videoId: k.videoId, ...(k.startSeconds ? { startSeconds: k.startSeconds } : {}) }]);
  }

  function move(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= s.lineup.length) return;
    const next = [...s.lineup];
    [next[i], next[j]] = [next[j], next[i]];
    const cur = s.currentIndex === i ? j : s.currentIndex === j ? i : s.currentIndex;
    setLineup(next, cur);
  }

  function remove(i: number) {
    const next = s.lineup.filter((_, x) => x !== i);
    // Removing the song on screen stops it and shows the lineup.
    if (i === s.currentIndex) void save({ lineup: next, currentIndex: -1, view: "lineup", play: cmd("stopped") });
    else setLineup(next, i < s.currentIndex ? s.currentIndex - 1 : s.currentIndex);
  }

  function setSinger(i: number, singer: string) {
    const next = s.lineup.map((x, n) => (n === i ? { ...x, singer: singer.trim() || undefined } : x));
    void save({ lineup: next });
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${screenPath}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* no clipboard access; the Open screen button still works */
    }
  }

  const q = search.trim().toLowerCase();
  const pickable = library.filter((k) => !q || `${k.title} ${k.artist}`.toLowerCase().includes(q));

  return (
    <Page size="md">
      <PageHeader
        title={s.title}
        backHref="/games/karaoke"
        backLabel="Karaoke"
        description={eventTitle ? `Added to ${eventTitle}.` : undefined}
        actions={
          <>
            <Link href={screenPath} target="_blank" className="btn-primary">
              Open screen
            </Link>
            <button onClick={copyLink} className="btn-secondary">
              {copied ? "Copied" : "Copy screen link"}
            </button>
          </>
        }
      >
        <div className="mt-2 flex items-center gap-2">
          <Badge tone={s.status === "finished" ? "gray" : "green"} dot={s.status !== "finished"}>
            {s.status === "finished" ? "Finished" : "Live"}
          </Badge>
          {churchId && (
            <Link href={`/events/${churchId}`} className="text-sm text-rccg-purple-700 hover:underline">
              Open the event
            </Link>
          )}
        </div>
      </PageHeader>

      {error && (
        <Notice tone="error" className="mb-4">
          {error}
        </Notice>
      )}
      <Notice tone="info" className="mb-4">
        The sound plays on the screen, not here. Open the screen on the projector or TV computer, tap it once to allow sound, then run everything from this page.
      </Notice>

      <div className="space-y-6">
        <Card title="On the screen">
          <div className="flex flex-wrap gap-2">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                disabled={!canControl || (v.id === "song" && !song)}
                onClick={() => void save({ view: v.id, play: cmd("stopped") })}
                className={s.view === v.id ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
              >
                {v.label}
              </button>
            ))}
          </div>

          <div className="mt-4 rounded-xl bg-mist p-4">
            {song ? (
              <>
                <p className="text-xs font-medium uppercase tracking-wide text-muted">
                  Song {s.currentIndex + 1} of {s.lineup.length}
                </p>
                <p className="mt-1 text-lg font-semibold text-ink">{song.title}</p>
                <p className="text-sm text-muted">{[song.artist, song.singer && `sung by ${song.singer}`].filter(Boolean).join(" · ")}</p>
              </>
            ) : (
              <p className="text-sm text-muted">No song picked yet. Press Play on one in the lineup below.</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={!canControl || s.currentIndex <= 0} onClick={() => void goTo(s.currentIndex - 1)} className="btn-secondary btn-sm">
                Previous
              </button>
              {playing ? (
                <button disabled={!canControl} onClick={() => void save({ play: cmd("paused") })} className="btn-primary btn-sm">
                  Pause
                </button>
              ) : (
                <button disabled={!canControl || !song} onClick={play} className="btn-primary btn-sm">
                  {s.play.state === "paused" && s.view === "song" ? "Resume" : "Play"}
                </button>
              )}
              <button disabled={!canControl || !song} onClick={() => void save({ view: "song", play: cmd("stopped") })} className="btn-secondary btn-sm">
                Restart
              </button>
              <button
                disabled={!canControl || s.currentIndex + 1 >= s.lineup.length}
                onClick={() => void goTo(s.currentIndex + 1)}
                className="btn-secondary btn-sm"
              >
                Next song
              </button>
            </div>
          </div>
        </Card>

        <Card title={`Lineup (${s.lineup.length})`} description="The order the songs are sung in. Add a singer's name if you want it shown on screen.">
          {s.lineup.length === 0 ? (
            <p className="text-sm text-muted">Nothing lined up yet. Add songs from the library below.</p>
          ) : (
            <ol className="space-y-2">
              {s.lineup.map((l, i) => (
                <li
                  key={l.key}
                  className={["rounded-xl border p-3", i === s.currentIndex ? "border-rccg-green-600 bg-rccg-green-50" : "border-line bg-white"].join(" ")}
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 w-6 shrink-0 text-sm font-bold text-muted">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{l.title}</p>
                      <p className="truncate text-sm text-muted">{l.artist}</p>
                      {canControl && (
                        <input
                          key={`${l.key}-${l.singer ?? ""}`}
                          defaultValue={l.singer ?? ""}
                          onBlur={(e) => e.target.value.trim() !== (l.singer ?? "") && setSinger(i, e.target.value)}
                          placeholder="Singer (optional)"
                          aria-label={`Singer for ${l.title}`}
                          className="input mt-2 max-w-xs py-1 text-sm"
                        />
                      )}
                    </div>
                    {canControl && (
                      <div className="flex shrink-0 flex-wrap justify-end gap-1">
                        <button onClick={() => void goTo(i, true)} className="btn-primary btn-sm">
                          Play
                        </button>
                        <button disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up" className="btn-ghost btn-sm">
                          ↑
                        </button>
                        <button disabled={i === s.lineup.length - 1} onClick={() => move(i, 1)} aria-label="Move down" className="btn-ghost btn-sm">
                          ↓
                        </button>
                        <button onClick={() => remove(i)} className="btn-ghost btn-sm !text-muted">
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>

        {canControl && (
          <Card
            title="Add from the library"
            description="Tap a song to add it to the end of the lineup. The same song can go in twice."
            action={
              <Link href="/games/karaoke" className="btn-secondary btn-sm">
                Add new songs
              </Link>
            }
          >
            {library.length === 0 ? (
              <p className="text-sm text-muted">The library is empty. Add the YouTube songs first.</p>
            ) : (
              <>
                {library.length > 6 && <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search songs or musicians" className="input mb-3" />}
                <ul className="divide-y divide-line">
                  {pickable.map((k) => (
                    <li key={k.id} className="flex items-center gap-3 py-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`https://i.ytimg.com/vi/${k.videoId}/default.jpg`} alt="" className="h-10 w-14 shrink-0 rounded object-cover" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">{k.title}</p>
                        <p className="truncate text-xs text-muted">{k.artist}</p>
                      </div>
                      <button onClick={() => addSong(k)} className="btn-secondary btn-sm">
                        Add
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        )}

        {canControl && (
          <div className="flex justify-end">
            <button
              onClick={() => void save({ status: s.status === "finished" ? "live" : "finished" })}
              className="btn-ghost btn-sm !text-muted"
            >
              {s.status === "finished" ? "Reopen the session" : "Mark as finished"}
            </button>
          </div>
        )}
      </div>
    </Page>
  );
}

export default function KaraokeRunPage() {
  return (
    <RequireAuth>
      <KaraokeRunInner />
    </RequireAuth>
  );
}
