"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createKaraokeFor, linkKaraoke, listSessions, unlinkKaraoke } from "@/lib/karaoke";
import { Badge, Card, Notice } from "@/components/ui";
import type { KaraokeSession } from "@/types/karaoke";
import type { ChurchEvent } from "@/types";

interface Props {
  event: ChurchEvent;
  canEdit: boolean;
  createdBy: string;
  createdByName: string;
  /** Called with the games event's ID once linked, or "" once unlinked, so the page can update itself. */
  onChange: (karaokeSessionId: string) => void;
}

/** The karaoke at this event: start a karaoke session from here, or add one that was already made on the Games page. */
export default function EventKaraokePanel({ event, canEdit, createdBy, createdByName, onChange }: Props) {
  const [sessions, setSessions] = useState<KaraokeSession[] | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listSessions()
      .then(setSessions)
      .catch(() => {
        setSessions([]);
        setError("Couldn't load the games events.");
      });
  }, [event.karaokeSessionId]);

  // A stale link (the games event was deleted) counts as not linked.
  const linked = sessions?.find((g) => g.id === event.karaokeSessionId || g.churchEventId === event.id) ?? null;
  const unlinked = (sessions ?? []).filter((g) => !g.churchEventId);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await work());
    } catch {
      setError("That didn't save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sessions === null) {
    return (
      <Card title="Karaoke" description="Songs sung at this event.">
        <p className="text-sm text-muted">Loading…</p>
      </Card>
    );
  }

  if (linked) {
    return (
      <Card
        title="Karaoke"
        description="The songs lined up for this event. The big screen plays them from the Karaoke button."
        action={
          <Link href={`/games/karaoke/${linked.id}`} className="btn-secondary btn-sm">
            Open karaoke
          </Link>
        }
      >
        {error && (
          <Notice tone="error" className="mb-3">
            {error}
          </Notice>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium text-ink">{linked.title}</p>
          <Badge tone={linked.status === "finished" ? "gray" : "green"} dot={linked.status !== "finished"}>
            {linked.status === "finished" ? "Finished" : "Live"}
          </Badge>
        </div>
        {canEdit && (
          <button
            disabled={busy}
            onClick={() => {
              if (!window.confirm("Remove the karaoke from this event? The session and its songs are kept.")) return;
              void run(async () => {
                await unlinkKaraoke(linked.id, event.id);
                return "";
              });
            }}
            className="btn-ghost btn-sm mt-2 !text-muted"
          >
            Unlink
          </button>
        )}
      </Card>
    );
  }

  return (
    <Card title="Karaoke" description="A karaoke session for this event, with the YouTube songs lined up for the big screen.">
      {error && (
        <Notice tone="error" className="mb-3">
          {error}
        </Notice>
      )}
      <p className="mb-3 text-sm text-muted">No karaoke added to this event yet.</p>
      {canEdit && (
        <div className="space-y-3">
          <button
            disabled={busy}
            onClick={() => run(() => createKaraokeFor(event, { createdBy, createdByName }))}
            className="btn-secondary btn-sm"
          >
            {busy ? "Starting…" : "Start a karaoke session"}
          </button>
          {unlinked.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select value={choice} onChange={(e) => setChoice(e.target.value)} className="input w-auto max-w-full py-1.5 text-sm" aria-label="A karaoke session that's already made">
                <option value="">Or add one that already exists…</option>
                {unlinked.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
              <button
                disabled={busy || !choice}
                onClick={() =>
                  run(async () => {
                    await linkKaraoke(choice, event.id);
                    return choice;
                  })
                }
                className="btn-secondary btn-sm"
              >
                Link
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
