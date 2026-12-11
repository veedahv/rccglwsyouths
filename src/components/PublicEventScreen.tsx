"use client";

import { useEffect, useState } from "react";
import EventScreenView from "@/components/EventScreenView";
import FullscreenButton from "@/components/FullscreenButton";
import OverlayScreen from "@/components/OverlayScreen";
import { subscribeOverlay } from "@/lib/games";
import { screenLook } from "@/lib/agendaCategories";
import type { ChurchEvent, ExcoMember } from "@/types";
import { isChurchScreenOverlay } from "@/types/games";
import type { ChurchScreenDoc, OverlayDoc } from "@/types/games";

/**
 * A church event's big screen at its public link. No sign-in: it shows the copy of the event kept for
 * the screen. When the exco picks "Games", it follows the linked games event's own overlay, which is
 * public in the same way, so the game on screen, the standings and the final result all carry over.
 */
export default function PublicEventScreen({ doc }: { doc: ChurchScreenDoc }) {
  const view = doc.event.screen.view;
  const games = view === "games" ? doc.gamesOverlayKey : view === "karaoke" ? doc.karaokeOverlayKey : undefined;
  const [gamesDoc, setGamesDoc] = useState<OverlayDoc | null>(null);

  useEffect(() => {
    setGamesDoc(null);
    if (!games) return;
    return subscribeOverlay(games, setGamesDoc, () => setGamesDoc(null));
  }, [games]);

  if (games && gamesDoc && !isChurchScreenOverlay(gamesDoc)) return <OverlayScreen doc={gamesDoc} />;

  // The screen only reads these few fields; the rest of a ChurchEvent is not needed to draw it.
  const event = { id: "", ...doc.event, tasks: [], createdBy: "", createdAt: "" } as ChurchEvent;
  const excos = doc.excos.map((e) => ({ ...e, role: "exco", active: true, joinedAt: "" })) as unknown as ExcoMember[];
  const dark = screenLook(event).dark;
  return (
    <div className="fixed inset-0 z-50">
      <EventScreenView event={event} excos={excos} />
      <div className="absolute right-4 top-6 z-30">
        <FullscreenButton tone="dark" className={dark ? "" : "!text-black/40 hover:!text-black"} />
      </div>
    </div>
  );
}
