"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { subscribeOverlay } from "@/lib/games";
import OverlayScreen from "@/components/OverlayScreen";
import { Loading, Notice } from "@/components/ui";
import type { OverlayDoc } from "@/types/games";

// The big screen for a projector or TV. It needs no sign-in: like the OBS overlay, the long
// random key in the address is the private link, and the data behind it only ever holds what
// is on screen right now (upcoming questions and face-down cards are never in it). It follows
// the admin live, so it can be opened on any device, signed in or not.
//
// One link covers a whole games event: the cover, each game as it is put on screen, then the
// standings and the final result. Press F, or use the button, for fullscreen.
export default function PublicScreenPage() {
  const { key } = useParams<{ key: string }>();
  const [doc, setDoc] = useState<OverlayDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    return subscribeOverlay(
      key,
      (d) => {
        setDoc(d);
        setLoading(false);
      },
      () => {
        setError(true);
        setLoading(false);
      }
    );
  }, [key]);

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
        <Notice tone="error">This screen link isn&apos;t working. It may have been deleted, or the address is wrong.</Notice>
      </div>
    );
  }
  return <OverlayScreen doc={doc} />;
}
