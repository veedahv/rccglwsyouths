"use client";

import { useEffect, useMemo, useState } from "react";
import { listYouths } from "./youths";
import { getAttendanceForGathering } from "./attendance";
import { guestsAsPlayers, listGuests } from "./guests";
import { formatPersonName } from "./formatName";
import type { GameEvent, GamePlayer } from "@/types/games";
import type { Youth } from "@/types";

/**
 * Who the host can pick from when giving points to someone in the audience. Inside a games event that has
 * attendance (its own, or the church event it is linked to), that is the people marked present and any guests;
 * otherwise it is every active youth. The hosts run the game, so they are never listed.
 * Nothing is loaded unless `enabled` is true, so only whole-audience games pay for it.
 */
export function useAudiencePool(enabled: boolean, event: GameEvent | null): GamePlayer[] {
  const [youths, setYouths] = useState<Youth[]>([]);
  const [linkedPresent, setLinkedPresent] = useState<string[]>([]);
  const [linkedGuests, setLinkedGuests] = useState<GamePlayer[]>([]);
  const churchEventId = event?.churchEventId || "";

  useEffect(() => {
    if (!enabled) return;
    listYouths({ activeOnly: true })
      .then(setYouths)
      .catch(() => {
        // The host can still type a name: the picker works without the list.
      });
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !churchEventId) {
      setLinkedPresent([]);
      setLinkedGuests([]);
      return;
    }
    Promise.all([
      getAttendanceForGathering("events", churchEventId),
      // If guests can't be read (the rules aren't deployed yet), the youths' attendance still loads.
      listGuests("events", churchEventId).catch(() => []),
    ])
      .then(([present, guests]) => {
        setLinkedPresent([...present]);
        setLinkedGuests(guestsAsPlayers(guests));
      })
      .catch(() => {});
  }, [enabled, churchEventId]);

  return useMemo(() => {
    const presentIds = churchEventId ? linkedPresent : event?.presentIds ?? [];
    const guests = churchEventId ? linkedGuests : event?.guests ?? [];
    const taken = presentIds.length + guests.length > 0;
    const hostIds = new Set((event?.hosts ?? []).map((h) => h.id));
    return [
      ...youths
        .filter((y) => !hostIds.has(y.id) && (!taken || presentIds.includes(y.id)))
        .map((y): GamePlayer => ({ id: y.id, name: formatPersonName(y.name, y.gender), gender: y.gender })),
      ...guests.filter((g) => !hostIds.has(g.id)),
    ];
  }, [youths, linkedPresent, linkedGuests, churchEventId, event]);
}
