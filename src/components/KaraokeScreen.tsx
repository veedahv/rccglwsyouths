"use client";

import { useEffect, useRef, useState } from "react";
import FullscreenButton from "@/components/FullscreenButton";
import type { KaraokeOverlay } from "@/types/karaoke";

/* A small slice of the YouTube IFrame API, which is all this screen uses. */
interface YTPlayer {
  cueVideoById(o: { videoId: string; startSeconds?: number }): void;
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  destroy(): void;
}
interface YTApi {
  Player: new (
    el: HTMLElement,
    opts: {
      width: string;
      height: string;
      playerVars: Record<string, number>;
      events: { onReady: () => void; onError: (e: { data: number }) => void };
    }
  ) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTApi> | null = null;
function loadYouTubeApi(): Promise<YTApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve) => {
      const before = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        before?.();
        resolve(window.YT as YTApi);
      };
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(s);
    });
  }
  return apiPromise;
}

const EMBED_ERRORS: Record<number, string> = {
  2: "That YouTube link isn't valid.",
  5: "This video can't be played here.",
  100: "This video was removed or is private.",
  101: "The owner doesn't allow this video to play on other sites. Pick another upload of the song.",
  150: "The owner doesn't allow this video to play on other sites. Pick another upload of the song.",
};

/**
 * The karaoke big screen: the YouTube video with the song title and musician under it, the cover and
 * the lineup. It plays whatever the host's controls say. Browsers only allow sound after someone has
 * touched the page, so the screen asks for one tap first (do it once, then go fullscreen).
 */
export default function KaraokeScreen({ doc }: { doc: KaraokeOverlay }) {
  const song = doc.currentIndex >= 0 ? doc.lineup[doc.currentIndex] : undefined;
  const showSong = doc.view === "song" && !!song;

  const holder = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const loaded = useRef(""); // the video + start currently in the player
  const lastSeq = useRef(-1);
  const [ready, setReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [error, setError] = useState<number | null>(null);

  // Create the player once.
  useEffect(() => {
    let dead = false;
    loadYouTubeApi().then((YT) => {
      if (dead || !holder.current) return;
      const inner = document.createElement("div");
      holder.current.appendChild(inner);
      player.current = new YT.Player(inner, {
        width: "100%",
        height: "100%",
        playerVars: { controls: 0, rel: 0, modestbranding: 1, playsinline: 1, disablekb: 1, iv_load_policy: 3 },
        events: { onReady: () => !dead && setReady(true), onError: (e) => !dead && setError(e.data) },
      });
    });
    return () => {
      dead = true;
      try {
        player.current?.destroy();
      } catch {
        /* already gone */
      }
      player.current = null;
    };
  }, []);

  // Follow the host.
  const videoId = song?.videoId ?? "";
  const start = song?.startSeconds ?? 0;
  useEffect(() => {
    const p = player.current;
    if (!ready || !p) return;
    if (!showSong || !unlocked) {
      p.pauseVideo();
      return;
    }
    const want = `${videoId}@${start}`;
    if (loaded.current !== want) {
      loaded.current = want;
      lastSeq.current = doc.play.seq;
      setError(null);
      if (doc.play.state === "playing") p.loadVideoById({ videoId, startSeconds: start });
      else p.cueVideoById({ videoId, startSeconds: start });
      return;
    }
    if (lastSeq.current !== doc.play.seq) {
      lastSeq.current = doc.play.seq;
      if (doc.play.state === "playing") p.playVideo();
      else if (doc.play.state === "paused") p.pauseVideo();
      else {
        p.seekTo(start, true);
        p.pauseVideo();
      }
    }
  }, [ready, unlocked, showSong, videoId, start, doc.play.seq, doc.play.state]);

  const gate = !unlocked && (
    <button
      onClick={() => setUnlocked(true)}
      className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-black/80 text-white"
    >
      <span className="text-5xl">🎤</span>
      <span className="text-2xl font-semibold">Tap once to turn the sound on</span>
      <span className="text-sm text-white/60">Browsers only play sound after a tap. Then press F for fullscreen.</span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-[#0b1020] text-white">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.35),transparent_60%),radial-gradient(ellipse_at_bottom,rgba(22,163,74,0.25),transparent_55%)]" />
      <FullscreenButton tone="dark" className="absolute right-4 top-6 z-30" />
      {gate}

      {/* The player stays mounted (so it keeps its place); it is only visible on a song. */}
      <div className={["absolute inset-0 flex flex-col items-center justify-center px-[4vw]", showSong ? "" : "pointer-events-none opacity-0"].join(" ")}>
        {/* <div className="relative aspect-video w-full max-w-[min(92vw,calc((100vh-14rem)*16/9))] overflow-hidden rounded-2xl bg-black shadow-2xl [&_iframe]:h-full [&_iframe]:w-full"> */}
        <div className="relative aspect-video w-full max-w-[min(92vw,calc((100vh-2rem)*16/9))] overflow-hidden rounded-2xl bg-black shadow-2xl [&_iframe]:h-full [&_iframe]:w-full">
          <div ref={holder} className="h-full w-full" />
          {error !== null && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/85 p-8 text-center text-xl">
              {EMBED_ERRORS[error] ?? "This video can't be played."}
            </div>
          )}
        </div>
        {/* {song && (
          <div className="mt-6 w-full max-w-[min(92vw,calc((100vh-14rem)*16/9))]">
            <p className="text-[clamp(1.5rem,3.6vw,3.5rem)] font-bold leading-tight">{song.title}</p>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-6 text-[clamp(1rem,2vw,2rem)] text-white/75">
              <span>{[song.artist, song.singer && `sung by ${song.singer}`].filter(Boolean).join(" · ")}</span>
            </div>
          </div>
        )} */}
      </div>

      {doc.view === "cover" || (doc.view === "song" && !song) ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
          <p className="text-[clamp(3rem,9vw,8rem)]">🎤</p>
          <h1 className="mt-4 text-[clamp(2.5rem,7vw,6rem)] font-extrabold leading-tight">{doc.title}</h1>
          <p className="mt-4 text-[clamp(1.2rem,2.5vw,2.2rem)] text-white/70">
            {doc.lineup.length > 0 ? `${doc.lineup.length} ${doc.lineup.length === 1 ? "song" : "songs"} lined up` : "Karaoke"}
          </p>
        </div>
      ) : null}

      {doc.view === "lineup" && (
        <div className="absolute inset-0 flex flex-col items-center overflow-y-auto px-8 py-16">
          <h2 className="text-[clamp(2rem,4.5vw,4rem)] font-bold">{doc.title}</h2>
          <ol className="mt-8 w-full max-w-4xl space-y-3">
            {doc.lineup.map((s, i) => (
              <li
                key={s.key}
                className={[
                  "flex items-baseline gap-5 rounded-2xl px-6 py-4 text-[clamp(1.1rem,2.2vw,2rem)]",
                  i === doc.currentIndex ? "bg-white text-[#0b1020]" : i < doc.currentIndex ? "bg-white/5 text-white/40" : "bg-white/10",
                ].join(" ")}
              >
                <span className="w-10 shrink-0 font-bold opacity-60">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{s.title}</span>
                  <span className="opacity-70"> · {s.artist}</span>
                </span>
                {s.singer && <span className="shrink-0 text-[0.8em] opacity-70">{s.singer}</span>}
              </li>
            ))}
            {doc.lineup.length === 0 && <li className="text-center text-white/60">No songs yet.</li>}
          </ol>
        </div>
      )}
    </div>
  );
}
