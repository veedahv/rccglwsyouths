"use client";

import { useRoundTimer } from "@/lib/useRoundTimer";
import PresentFrame from "@/components/PresentFrame";
import FullscreenButton from "@/components/FullscreenButton";
import { EventResult } from "@/components/ResultCard";
import { EventCover, OverallBoard, SessionBigScreen } from "@/components/EventScreens";
import TeaserScreen from "@/components/TeaserScreen";
import KaraokeScreen from "@/components/KaraokeScreen";
import { GAME_LABEL, isChurchScreenOverlay, isEventOverlay, isKaraokeDoc, isTeaserOverlay } from "@/types/games";
import type { OverlayDoc } from "@/types/games";

/** What a games overlay document shows on a big screen: the cover, a game, the standings or the final result. */
export default function OverlayScreen({ doc }: { doc: OverlayDoc }) {
  const session = isEventOverlay(doc) || isTeaserOverlay(doc) || isChurchScreenOverlay(doc) || isKaraokeDoc(doc) ? null : doc;
  const timer = useRoundTimer(session);

  if (isChurchScreenOverlay(doc)) return null; // handled by PublicEventScreen, never nested

  if (isKaraokeDoc(doc)) return <KaraokeScreen doc={doc} />;

  if (isTeaserOverlay(doc)) return <TeaserScreen run={doc} />;

  if (isEventOverlay(doc)) {
    if (doc.view === "cover") {
      return (
        <div className="fixed inset-0 z-50">
          <EventCover event={{ ...doc, hosts: doc.hosts?.map((name) => ({ name })) }} />
          <FullscreenButton tone="dark" className="absolute right-4 top-6 z-20" />
        </div>
      );
    }
    const final = doc.view === "final";
    return (
      <PresentFrame title={doc.title} subtitle={final ? "Final result" : "Standings so far"}>
        {final ? (
          <div className="mx-auto w-full max-w-5xl space-y-8">
            <EventResult summary={doc.summary} final large />
            {doc.summary.results.length > 0 && (
              <div className="rounded-3xl bg-white/80 p-6 shadow-sm">
                <OverallBoard summary={doc.summary} large final bare />
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <div className="w-full">
              <OverallBoard summary={doc.summary} large />
            </div>
          </div>
        )}
      </PresentFrame>
    );
  }

  return (
    <PresentFrame title={doc.title} subtitle={doc.eventTitle ?? GAME_LABEL[doc.game]}>
      <SessionBigScreen session={doc} timer={timer} />
    </PresentFrame>
  );
}
