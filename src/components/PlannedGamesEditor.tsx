"use client";

import { useState } from "react";
import { ALL_GAMES } from "@/components/EventSetupForm";
import { GAME_LABEL } from "@/types/games";
import type { GameKind } from "@/types/games";

/** Tick the games that will be played at this event. They are listed on the cover screen. */
export default function PlannedGamesEditor({
  planned,
  saving,
  onSave,
  onCancel,
}: {
  planned: GameKind[];
  saving: boolean;
  onSave: (games: GameKind[]) => void;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<GameKind[]>(planned);
  const toggle = (g: GameKind) => setPicked((p) => (p.includes(g) ? p.filter((x) => x !== g) : [...p, g]));
  return (
    <div className="mb-5 rounded-xl border border-line bg-mist p-4">
      <p className="mb-3 text-sm text-muted">Tick the games you&apos;ll play that day. They show on the cover screen. You can change this any time.</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {ALL_GAMES.map((g) => (
          <label
            key={g}
            className={[
              "flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm font-medium transition-colors",
              picked.includes(g) ? "border-rccg-green-500 bg-rccg-green-50" : "border-line bg-white hover:border-rccg-purple-300",
            ].join(" ")}
          >
            <input type="checkbox" checked={picked.includes(g)} onChange={() => toggle(g)} className="h-4 w-4 accent-rccg-green-600" />
            {GAME_LABEL[g]}
          </label>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        {/* Keep the same order as the list, so the cover reads 01, 02, 03… */}
        <button disabled={saving} onClick={() => onSave(ALL_GAMES.filter((g) => picked.includes(g)))} className="btn-primary btn-sm">
          {saving ? "Saving…" : "Save games"}
        </button>
        <button onClick={onCancel} className="btn-secondary btn-sm">
          Cancel
        </button>
      </div>
    </div>
  );
}
