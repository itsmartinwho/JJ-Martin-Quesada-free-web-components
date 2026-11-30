"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createVeilMark, MARK_PAD, type VeilMark } from "./veilMark";
import styles from "./Relics.module.css";

/*
 * The page's music: the end of Mahler's Second, the "Resurrection". One mark
 * under the nav's coin, set in the titles' smoke type (veilMark.ts): a play
 * triangle; pressed, it plays and becomes two bars; pressed again, it stops.
 *
 * The recordings are other people's, so they are played from where their
 * owners publish them and never copied here, and nothing is asked of either
 * place until the mark is pressed:
 *
 * - YouTube, the last three minutes (Zubin Mehta's farewell with the Israel
 *   Philharmonic, on medici.tv's channel): its player is put on the page out
 *   of sight (heard, not seen) and driven by messages.
 * - Safari, and every browser on an iPhone (all WebKit), will not let a
 *   player it has only just been given start with sound: there the first
 *   press did nothing and the second played. So there the mark plays
 *   Spotify's own thirty-second preview of the same finale (Mehta again, with
 *   the Vienna Philharmonic) through a plain audio element, which WebKit
 *   starts on the press that asks for it. If that cannot be played either,
 *   the mark is taken away: better none than one that does nothing.
 */

const VIDEO = "ikhuN-LcJKc";
const HOST = "https://www.youtube-nocookie.com";
/** Spotify's public preview of track 6JY5NbARP0GaGvWOfrhmSy (what its own embed plays to someone not signed in). */
const PREVIEW = "https://p.scdn.co/mp3-preview/be91aba38ec344176ce435558f262fe86ca9872c";

type State = "idle" | "loading" | "playing" | "paused" | "shown" | "gone";

/** Safari, and any browser on iOS: WebKit, with its rule about sound. */
const isWebKit = () => navigator.vendor.startsWith("Apple");

type Vars = CSSProperties & Record<`--${string}`, string>;

export function Sound() {
  const frame = useRef<HTMLIFrameElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const mark = useRef<VeilMark | null>(null);
  const [state, setState] = useState<State>("idle");
  const [source, setSource] = useState<string | null>(null);
  const [veiled, setVeiled] = useState(false);
  const [place, setPlace] = useState<{ x: number; y: number; size: number } | null>(null);

  const sounding = state === "playing" || state === "loading";

  // Under the nav's coin, a little below the bar.
  useEffect(() => {
    const find = () => {
      const coin = document.querySelector(".glass-nav-mark")?.getBoundingClientRect();
      const bar = document.querySelector(".glass-nav")?.getBoundingClientRect();
      const size = window.innerWidth < 700 ? 30 : 34;
      // With no nav on the page (as in this demo), the top-right corner, a gutter in.
      const gutter = Math.min(36, Math.max(16, window.innerWidth * 0.04));
      const next = coin && bar
        ? { x: Math.round(coin.left + coin.width / 2), y: Math.round(bar.bottom), size }
        : { x: Math.round(window.innerWidth - gutter - size / 2), y: Math.round(gutter), size };
      setPlace((was) => (was && was.x === next.x && was.y === next.y && was.size === next.size ? was : next));
    };
    find();
    window.addEventListener("resize", find);
    return () => window.removeEventListener("resize", find);
  }, []);

  // The mark in the titles' type, once there is somewhere to set it.
  const size = place?.size;
  useEffect(() => {
    if (!size || !canvas.current) return;
    const made = createVeilMark(canvas.current, size, window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    mark.current = made;
    setVeiled(made !== null);
    return () => {
      made?.dispose();
      mark.current = null;
      setVeiled(false);
    };
  }, [size]);

  useEffect(() => {
    if (veiled) mark.current?.set(sounding ? "pause" : "play", state === "loading");
  }, [veiled, sounding, state]);

  const tell = (func: string) =>
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args: [] }), HOST);

  // What YouTube's player says of itself: 1 playing, 2 paused, 0 ended.
  useEffect(() => {
    if (!source) return;
    const hear = (e: MessageEvent) => {
      if (e.origin !== HOST || typeof e.data !== "string") return;
      let said: { info?: { playerState?: number } } | null = null;
      try {
        said = JSON.parse(e.data);
      } catch {
        return;
      }
      const now = said?.info?.playerState;
      if (now === 1) setState("playing");
      else if (now === 2) setState((was) => (was === "shown" ? was : "paused"));
      else if (now === 0) setState("idle");
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [source]);

  // Not playing a few seconds after it was asked to: the browser wants the reader's own hand on the player.
  useEffect(() => {
    if (state !== "loading" || !source) return;
    const waited = window.setTimeout(() => setState((was) => (was === "loading" ? "shown" : was)), 6000);
    return () => window.clearTimeout(waited);
  }, [state, source]);

  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [],
  );

  /** WebKit: the preview, on an audio element made and started inside the press itself. */
  const pressPreview = () => {
    let player = audio.current;
    if (!player) {
      player = new Audio();
      player.preload = "auto";
      player.addEventListener("playing", () => setState("playing"));
      player.addEventListener("pause", () => setState((was) => (was === "gone" ? was : player!.ended ? "idle" : "paused")));
      player.addEventListener("ended", () => setState("idle"));
      player.addEventListener("error", () => setState("gone"));
      player.src = PREVIEW;
      audio.current = player;
    }
    if (!player.paused) {
      player.pause();
      return;
    }
    if (player.ended) player.currentTime = 0;
    setState("loading");
    player.play().catch(() => setState("gone"));
  };

  const press = () => {
    if (audio.current || isWebKit()) {
      pressPreview();
    } else if (!source) {
      setSource(
        `${HOST}/embed/${VIDEO}?autoplay=1&enablejsapi=1&playsinline=1&controls=1&rel=0&origin=${encodeURIComponent(window.location.origin)}`,
      );
      setState("loading");
    } else if (sounding) {
      tell("pauseVideo");
      setState("paused");
    } else {
      if (state === "idle") tell("seekTo");
      tell("playVideo");
      setState((was) => (was === "shown" ? was : "loading"));
    }
  };

  if (state === "gone") return null;

  const glyph = place?.size ?? 34;
  const at: Vars = place
    ? { "--at-x": `${place.x}px`, "--at-y": `${place.y}px`, "--glyph": `${glyph}px`, "--pad-x": `${MARK_PAD.x}px`, "--pad-top": `${MARK_PAD.top}px`, "--pad-bottom": `${MARK_PAD.bottom}px` }
    : { visibility: "hidden" };
  return (
    <div className={styles.sound} data-state={state} data-veiled={veiled || undefined} style={at}>
      <button
        type="button"
        onClick={press}
        onPointerEnter={(e) => e.pointerType === "mouse" && mark.current?.engage(true)}
        onPointerLeave={() => mark.current?.engage(false)}
        onFocus={() => mark.current?.engage(true)}
        onBlur={() => mark.current?.engage(false)}
        aria-pressed={sounding}
        aria-label={sounding ? "Stop the music" : "Play music: the end of Mahler's Symphony No. 2"}
        title="Mahler · Resurrection"
      >
        <canvas ref={canvas} aria-hidden="true" />
        <svg aria-hidden="true" viewBox="0 0 12 12">
          {sounding ? <path d="M3.6 1.2v9.6M8.4 1.2v9.6" /> : <path d="M2.4 1 11 6 2.4 11Z" />}
        </svg>
      </button>
      {source && (
        <iframe
          ref={frame}
          className={styles.player}
          src={source}
          title="Mahler, Symphony No. 2: the last three minutes (medici.tv on YouTube)"
          allow="autoplay; encrypted-media"
          tabIndex={state === "shown" ? 0 : -1}
          aria-hidden={state !== "shown"}
          // The player tells of itself only once it has been told someone is listening.
          onLoad={(e) => e.currentTarget.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: "sound", channel: "widget" }), HOST)}
        />
      )}
    </div>
  );
}
