"use client";

import { isDirectAudio } from "@/lib/games";
import type { GameRound } from "@/types/games";

/**
 * Guess the Song and Complete the Lyrics: what only the host sees for a round. That is the host note
 * (e.g. "play from 0:45, the chorus") and the clip. A link to an audio file plays right here; a link to a
 * streaming page (YouTube, Spotify…) can't be played inside the app, so it opens in its own tab.
 *
 * The clip plays on the device the host is running the game from, so connect that device to the speakers
 * (or play the song from another device). It is never sent to the big screen or the overlay.
 */
export default function HostMusic({
  round,
  onPlay,
}: {
  round: Pick<GameRound, "audioUrl" | "cue">;
  /** Called when the clip starts playing, so the host's countdown can start with it. */
  onPlay?: () => void;
}) {
  const url = round.audioUrl?.trim();
  const cue = round.cue?.trim();
  if (!url && !cue) return null;

  return (
    <div className="mx-auto w-full max-w-xl space-y-2 rounded-lg border border-rccg-purple-200 bg-rccg-purple-50 px-4 py-3 text-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-rccg-purple-700">Host only</p>
      {cue && <p className="text-ink">{cue}</p>}
      {url &&
        (isDirectAudio(url) ? (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <audio controls preload="none" src={url} onPlay={onPlay} className="w-full" />
        ) : (
          <a href={url} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm inline-flex">
            Open the clip in a new tab ↗
          </a>
        ))}
    </div>
  );
}
