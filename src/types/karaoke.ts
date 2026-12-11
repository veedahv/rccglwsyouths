/** A song in the karaoke library: a YouTube video with its title and musician. */
export interface KaraokeSong {
  id: string;
  title: string;
  artist: string;
  videoId: string; // the 11-character YouTube ID
  startSeconds?: number; // skip an intro
  createdBy: string;
  createdAt: string;
}

/** One song in a session's lineup. Copied from the library so the session survives library edits. */
export interface LineupSong {
  key: string; // unique within the lineup, so the same song can be added twice
  title: string;
  artist: string;
  videoId: string;
  startSeconds?: number;
  singer?: string; // who is singing it, optional
}

export type KaraokeView = "cover" | "song" | "lineup";

/**
 * A play command for the screen. The screen runs it whenever `seq` changes, so the host can press
 * "Play" twice and it still counts. `at` is only used by "restart".
 */
export interface KaraokePlay {
  state: "playing" | "paused" | "stopped";
  seq: number;
}

export interface KaraokeSession {
  id: string;
  title: string;
  churchEventId?: string; // the church event it is added to
  overlayKey: string; // the public screen's key
  lineup: LineupSong[];
  currentIndex: number; // -1 means none picked yet
  view: KaraokeView;
  play: KaraokePlay;
  status: "live" | "finished";
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

/** What /gameOverlays/{overlayKey} holds for a karaoke session: only what the screen shows. */
export interface KaraokeOverlay {
  kind: "karaoke";
  title: string;
  lineup: LineupSong[];
  currentIndex: number;
  view: KaraokeView;
  play: KaraokePlay;
}

export function isKaraokeOverlay(doc: { kind?: string }): doc is KaraokeOverlay {
  return doc.kind === "karaoke";
}
