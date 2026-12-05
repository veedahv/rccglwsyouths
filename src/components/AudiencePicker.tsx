"use client";

import { useMemo, useState } from "react";
import { newGuestId } from "@/lib/games";
import type { GamePlayer, GameSide } from "@/types/games";

const MAX_SHOWN = 8;

interface Props {
  /** Everyone who can be picked (the people present, or all active youths). */
  people: GamePlayer[];
  /** People who have already scored in this game, so they are marked in the list. */
  scorers: GameSide[];
  disabled?: boolean;
  /** What the points are worth right now, for the button text. */
  worth: number | string;
  onAward: (player: GamePlayer) => void;
}

/**
 * Whole audience: find the person who answered and give them the points. Search the list, or type the
 * name of someone who isn't on it and add them as a guest. Someone who has already scored is the same
 * person again (their points add up), so picking them twice never creates a second entry.
 */
export default function AudiencePicker({ people, scorers, disabled, worth, onAward }: Props) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const scoredIds = useMemo(() => new Set(scorers.map((s) => s.id)), [scorers]);

  const matches = useMemo(() => {
    const found = term ? people.filter((p) => p.name.toLowerCase().includes(term)) : people;
    // People who have already scored come first when nothing is typed, so repeat winners are one tap away.
    return [...found].sort((a, b) => Number(scoredIds.has(b.id)) - Number(scoredIds.has(a.id)) || a.name.localeCompare(b.name));
  }, [people, term, scoredIds]);

  const shown = matches.slice(0, MAX_SHOWN);
  const exact = people.some((p) => p.name.trim().toLowerCase() === term);

  function award(player: GamePlayer) {
    onAward(player);
    setSearch("");
  }

  function addGuest() {
    const name = search.trim();
    if (!name) return;
    award({ id: newGuestId(), name: `${name} (guest)`, guest: true });
  }

  return (
    <div className="rounded-lg border border-line bg-white p-3">
      <p className="mb-2 text-sm font-medium text-ink">Who got it? Give them {worth} point{worth === 1 ? "" : "s"}.</p>
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          // Enter picks the only match, or adds a guest when nobody matches.
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (disabled) return;
          if (matches.length === 1) award(matches[0]);
          else if (matches.length === 0) addGuest();
        }}
        placeholder="Search for a name…"
        aria-label="Search for the person who answered"
        className="input mb-2 py-1.5"
        disabled={disabled}
      />
      <ul className="flex flex-wrap gap-2">
        {shown.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => award(p)}
              className={[
                "rounded-full border px-3 py-1 text-sm transition-colors disabled:opacity-50",
                scoredIds.has(p.id)
                  ? "border-rccg-green-500 bg-rccg-green-50 text-rccg-green-700"
                  : "border-line hover:border-rccg-green-500 hover:bg-rccg-green-50",
              ].join(" ")}
            >
              {p.name}
            </button>
          </li>
        ))}
        {term && !exact && (
          <li>
            <button
              type="button"
              disabled={disabled}
              onClick={addGuest}
              className="rounded-full border border-dashed border-rccg-purple-300 px-3 py-1 text-sm text-rccg-purple-700 hover:bg-rccg-purple-50 disabled:opacity-50"
            >
              + Add &ldquo;{search.trim()}&rdquo; as a guest
            </button>
          </li>
        )}
      </ul>
      {matches.length > shown.length && (
        <p className="mt-2 text-xs text-muted">
          {matches.length - shown.length} more. Type a few letters of the name to narrow it down.
        </p>
      )}
      {people.length === 0 && !term && (
        <p className="text-xs text-muted">No names to pick from. Type the name of whoever answered to add them as a guest.</p>
      )}
    </div>
  );
}
