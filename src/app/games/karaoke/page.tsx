"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addSong, createSession, deleteSong, listSessions, listSongs, lookupYouTube, parseYouTube, updateSong, deleteSession } from "@/lib/karaoke";
import { listEvents as listChurchEvents } from "@/lib/events";
import { useAuth } from "@/lib/useAuth";
import RequireAuth from "@/components/RequireAuth";
import GamesTabs from "@/components/GamesTabs";
import { Page, PageHeader, Card, Field, Badge, Loading, EmptyState, Notice } from "@/components/ui";
import type { ChurchEvent } from "@/types";
import type { KaraokeSession, KaraokeSong } from "@/types/karaoke";

interface SongForm {
  id: string | null;
  link: string;
  title: string;
  artist: string;
}
const EMPTY_SONG: SongForm = { id: null, link: "", title: "", artist: "" };

function KaraokeInner() {
  const router = useRouter();
  const { user, exco, hasPermission } = useAuth();
  const canEdit = hasPermission("canEditEvents");

  const [songs, setSongs] = useState<KaraokeSong[]>([]);
  const [sessions, setSessions] = useState<KaraokeSession[]>([]);
  const [events, setEvents] = useState<ChurchEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<SongForm | null>(null);
  const [looked, setLooked] = useState<string | null>(null); // a note after pasting a link
  const [starting, setStarting] = useState(false);
  const [title, setTitle] = useState("");
  const [eventId, setEventId] = useState("");
  const [search, setSearch] = useState("");

  async function load() {
    try {
      const [s, k] = await Promise.all([listSongs(), listSessions()]);
      setSongs(s);
      setSessions(k);
    } catch {
      setError("Couldn't load the karaoke. Check your connection and refresh.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    listChurchEvents()
      .then(setEvents)
      .catch(() => setEvents([]));
  }, []);

  const parsed = form ? parseYouTube(form.link) : null;

  // Pasting a link fills in the title and musician from YouTube when it can. Anything typed is kept.
  async function onLink(link: string) {
    if (!form) return;
    setForm({ ...form, link });
    setLooked(null);
    const p = parseYouTube(link);
    if (!p) return;
    const info = await lookupYouTube(p.videoId);
    if (!info) {
      setLooked("Couldn't read the details from YouTube. Type the title and musician in.");
      return;
    }
    setForm((cur) => (cur && cur.link === link ? { ...cur, title: cur.title || info.title, artist: cur.artist || info.author } : cur));
    setLooked("Filled in from YouTube. Fix the title or musician if it's not right.");
  }

  async function saveSong() {
    if (!form || !parsed || !form.title.trim() || !form.artist.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const input = { title: form.title.trim(), artist: form.artist.trim(), videoId: parsed.videoId, startSeconds: parsed.startSeconds };
      if (form.id) await updateSong(form.id, input);
      else await addSong(input, user?.uid ?? "");
      setForm(null);
      setLooked(null);
      await load();
    } catch {
      setError("Couldn't save that song. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function removeSong(s: KaraokeSong) {
    if (!window.confirm(`Remove "${s.title}" from the library? Sessions that already have it keep it.`)) return;
    try {
      await deleteSong(s.id);
      setSongs((cur) => cur.filter((x) => x.id !== s.id));
    } catch {
      setError("Couldn't remove that song.");
    }
  }

  async function start() {
    if (!title.trim() && !eventId) return;
    setBusy(true);
    setError(null);
    try {
      const church = events.find((e) => e.id === eventId);
      const id = await createSession({
        title: title.trim() || `${church?.title ?? "Event"} karaoke`,
        churchEventId: church?.id,
        createdBy: user?.uid ?? "",
        createdByName: exco?.name ?? user?.email ?? "Unknown",
      });
      router.push(`/games/karaoke/${id}`);
    } catch {
      setError("Couldn't start the session. Try again.");
      setBusy(false);
    }
  }

  async function removeSession(s: KaraokeSession) {
    if (!window.confirm(`Delete "${s.title}"? Its screen link stops working.`)) return;
    try {
      await deleteSession(s);
      setSessions((cur) => cur.filter((x) => x.id !== s.id));
    } catch {
      setError("Couldn't delete that session.");
    }
  }

  const eventTitle = (id?: string) => events.find((e) => e.id === id)?.title;
  const shown = songs.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(search.trim().toLowerCase()));
  // Events that don't have a karaoke yet.
  const free = events.filter((e) => !e.karaokeSessionId);

  return (
    <Page size="md">
      <PageHeader
        title="Games"
        description="Karaoke: keep the YouTube songs here, then start a session for an event, line the songs up and play them on the big screen."
        actions={
          canEdit && (
            <button onClick={() => setStarting(!starting)} className={starting ? "btn-secondary" : "btn-primary"}>
              {starting ? "Cancel" : "Start a karaoke session"}
            </button>
          )
        }
      />
      <GamesTabs />

      {error && (
        <Notice tone="error" className="mb-4">
          {error}
        </Notice>
      )}

      {starting && canEdit && (
        <Card title="New karaoke session" className="mb-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Add it to an event (optional)">
              <select value={eventId} onChange={(e) => setEventId(e.target.value)} className="input">
                <option value="">Not for an event</option>
                {free.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title} · {e.date}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Name" hint={eventId ? "Leave it blank to use the event's name." : undefined}>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Love Feast karaoke" className="input" />
            </Field>
          </div>
          <button disabled={busy || (!title.trim() && !eventId)} onClick={start} className="btn-primary mt-4">
            {busy ? "Starting…" : "Start"}
          </button>
        </Card>
      )}

      {loading ? (
        <Loading />
      ) : (
        <div className="space-y-6">
          <Card title="Sessions" description="Each session has its own lineup and screen link.">
            {sessions.length === 0 ? (
              <EmptyState title="No karaoke sessions yet" description="Start one for an event, or on its own." />
            ) : (
              <ul className="divide-y divide-line">
                {sessions.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <Link href={`/games/karaoke/${s.id}`} className="font-medium text-ink hover:text-rccg-purple-700">
                        {s.title}
                      </Link>
                      <p className="text-xs text-muted">
                        {s.lineup.length} {s.lineup.length === 1 ? "song" : "songs"}
                        {eventTitle(s.churchEventId) ? ` · ${eventTitle(s.churchEventId)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={s.status === "finished" ? "gray" : "green"} dot={s.status !== "finished"}>
                        {s.status === "finished" ? "Finished" : "Live"}
                      </Badge>
                      {canEdit && (
                        <button onClick={() => removeSession(s)} className="btn-ghost btn-sm !text-muted">
                          Delete
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            title="Song library"
            description="Paste a YouTube link and the title and musician fill in. You can change them."
            action={
              canEdit && !form ? (
                <button onClick={() => setForm(EMPTY_SONG)} className="btn-secondary btn-sm">
                  Add a song
                </button>
              ) : undefined
            }
          >
            {form && canEdit && (
              <div className="mb-5 space-y-3 rounded-xl bg-mist p-4">
                <Field label="YouTube link" hint="Any YouTube link works, such as youtube.com/watch?v=… or youtu.be/…">
                  <input value={form.link} onChange={(e) => void onLink(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" className="input" />
                </Field>
                {form.link.trim() && !parsed && <p className="text-sm text-red-600">That doesn&apos;t look like a YouTube link.</p>}
                {parsed && (
                  <div className="aspect-video w-full max-w-sm overflow-hidden rounded-lg bg-black">
                    <iframe
                      title="Preview"
                      src={`https://www.youtube-nocookie.com/embed/${parsed.videoId}${parsed.startSeconds ? `?start=${parsed.startSeconds}` : ""}`}
                      allow="encrypted-media; picture-in-picture"
                      className="h-full w-full"
                    />
                  </div>
                )}
                {parsed && <p className="hint">If the preview says the video can&apos;t be played here, the owner doesn&apos;t allow it on other sites. Use another upload of the song.</p>}
                {looked && <p className="hint">{looked}</p>}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Song title">
                    <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="input" />
                  </Field>
                  <Field label="Musician">
                    <input value={form.artist} onChange={(e) => setForm({ ...form, artist: e.target.value })} className="input" />
                  </Field>
                </div>
                <div className="flex gap-2">
                  <button disabled={busy || !parsed || !form.title.trim() || !form.artist.trim()} onClick={saveSong} className="btn-primary">
                    {busy ? "Saving…" : form.id ? "Save changes" : "Add song"}
                  </button>
                  <button
                    onClick={() => {
                      setForm(null);
                      setLooked(null);
                    }}
                    className="btn-secondary"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {songs.length > 6 && (
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search songs or musicians" className="input mb-3" />
            )}
            {songs.length === 0 ? (
              <EmptyState title="No songs yet" description="Add the YouTube videos you'll use." />
            ) : (
              <ul className="divide-y divide-line">
                {shown.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 py-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`https://i.ytimg.com/vi/${s.videoId}/default.jpg`} alt="" className="h-12 w-16 shrink-0 rounded object-cover" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{s.title}</p>
                      <p className="truncate text-sm text-muted">{s.artist}</p>
                    </div>
                    {canEdit && (
                      <div className="flex shrink-0 gap-1">
                        <button
                          onClick={() =>
                            setForm({ id: s.id, link: `https://youtu.be/${s.videoId}${s.startSeconds ? `?t=${s.startSeconds}` : ""}`, title: s.title, artist: s.artist })
                          }
                          className="btn-ghost btn-sm"
                        >
                          Edit
                        </button>
                        <button onClick={() => removeSong(s)} className="btn-ghost btn-sm !text-muted">
                          Remove
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}

export default function KaraokePage() {
  return (
    <RequireAuth>
      <KaraokeInner />
    </RequireAuth>
  );
}
