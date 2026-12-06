"use client";

import { useParams } from "next/navigation";
import RequireAuth from "@/components/RequireAuth";
import GamesEventScreen from "@/components/GamesEventScreen";

// The big screen for a whole games event. It only listens: the admin runs
// everything from /games/events/[id] and /games/[id], and this screen follows.
export default function GameEventPresentPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <RequireAuth>
      <GamesEventScreen gamesEventId={id} exitHref={`/games/events/${id}`} />
    </RequireAuth>
  );
}
