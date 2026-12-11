"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { subscribeOverlay } from "@/lib/games";
import PublicEventScreen from "@/components/PublicEventScreen";
import { Loading, Notice } from "@/components/ui";
import { isChurchScreenOverlay } from "@/types/games";
import type { ChurchScreenDoc } from "@/types/games";

// The big screen for an event. It needs no sign-in, so it opens on any computer, TV or projector, and it
// only listens: the cover, the agenda, the games, the colours and icons are all chosen on the event page
// (and the games on the games pages). It reads the small copy of the event the event page keeps for it,
// which holds only what the screen shows. It sits on top of the app's sidebar.
export default function EventPresentPage() {
  const { id } = useParams<{ id: string }>();
  const [doc, setDoc] = useState<ChurchScreenDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    return subscribeOverlay(
      id,
      (d) => {
        setDoc(d && isChurchScreenOverlay(d) ? d : null);
        setLoading(false);
      },
      () => {
        setError(true);
        setLoading(false);
      }
    );
  }, [id]);

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-mist">
        <Loading />
      </div>
    );
  }
  if (error || !doc) {
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-mist p-8">
        <Notice tone="error">
          This screen isn&apos;t ready. Open the event once from the app (as someone who can edit events) and it will appear here.
        </Notice>
      </div>
    );
  }
  return <PublicEventScreen doc={doc} />;
}
