"use client";

import type { GameRound } from "@/types/games";

/**
 * Charades: what only the host sees for a round. It is who or what is to be acted out, and a tip for the
 * actor. Show it to the person acting (turn the screen to them, or whisper it) and keep it away from their
 * side. It is never sent to the big screen or the overlay.
 */
export default function HostActing({
  round,
  onStartTimer,
}: {
  round: Pick<GameRound, "answer" | "cue" | "reference">;
  /** Starts the countdown once the actor has seen it. Missing when there is no timer or it is already running. */
  onStartTimer?: () => void;
}) {
  return (
    <div className="mx-auto w-full max-w-xl space-y-2 rounded-lg border border-rccg-purple-200 bg-rccg-purple-50 px-4 py-3 text-center">
      <p className="text-xs font-semibold uppercase tracking-wide text-rccg-purple-700">Host only · show this to the person acting</p>
      <p className="font-display text-3xl font-bold text-rccg-purple-800">{round.answer}</p>
      {round.cue?.trim() && <p className="text-sm text-ink">Tip: {round.cue.trim()}</p>}
      {round.reference && <p className="text-xs text-muted">{round.reference}</p>}
      {onStartTimer && (
        <button type="button" onClick={onStartTimer} className="btn-primary btn-sm">
          They&rsquo;ve seen it: start the clock
        </button>
      )}
    </div>
  );
}
