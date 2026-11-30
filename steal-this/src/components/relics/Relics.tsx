"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { RELICS, type RelicId } from "./relics";
import type { RelicsHandle } from "./scene";
import { Sound } from "./Sound";
import styles from "./Relics.module.css";

export interface RelicItem {
  name: string;
  title: string;
  line: string;
  url: string;
  homepage: string | null;
  relic: RelicId;
}

type Vars = CSSProperties & Record<`--${string}`, string>;

const Arrow = () => (
  <svg aria-hidden="true" viewBox="0 0 10 10">
    <path d="M2.5 7.5 7.5 2.5M3.5 2.5h4v4" />
  </svg>
);

// Kick off downloading & parsing the WebGL scene chunk in parallel with React
// hydration on the client, keeping three.js completely out of the SSR bundle.
const sceneModulePromise = typeof window !== "undefined" ? import("./scene") : null;

/* /steal-this: textured mountains under a living solar eclipse, and in front
   of them a relic for each repo with Veil-animated titles (scene.ts draws
   them; relics.ts says what each is). The ground renders immediately on mount
   while the topmost relic loads first and remaining relics stream in, so
   visitors never see the CSS fallback unless hardware WebGL is unavailable. */
export function Relics({ items }: { items: RelicItem[] }) {
  const groundRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const handle = useRef<RelicsHandle | null>(null);
  const [lit, setLit] = useState(false);
  const [fallback, setFallback] = useState(false);
  const kinds = items.map((item) => item.relic).join(",");
  const titles = items.map((item) => item.title).join("\n");

  useEffect(() => {
    const ground = groundRef.current;
    const layer = layerRef.current;
    const list = listRef.current;
    if (!ground || !layer || !list) return;
    const groundCanvas = document.createElement("canvas");
    groundCanvas.className = styles.groundCanvas;
    ground.appendChild(groundCanvas);
    const relicCanvas = document.createElement("canvas");
    relicCanvas.className = styles.relicCanvas;
    layer.appendChild(relicCanvas);
    const canvases = { ground: groundCanvas, layer, relics: relicCanvas };
    const spots = Array.from(list.querySelectorAll<HTMLElement>("[data-spot]"));
    const titleEls = Array.from(list.querySelectorAll<HTMLElement>("[data-veil-title]"));
    const frozen = new URLSearchParams(window.location.search).get("rlt");
    const opts = {
      reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      coarse: window.matchMedia("(pointer: coarse)").matches,
      freeze: frozen !== null && Number.isFinite(Number(frozen)) ? Number(frozen) : null,
      words: titles.split("\n"),
      titles: titleEls,
    };

    // Start importing and mounting immediately on client mount so the live
    // background paints within milliseconds — no artificial idle delay or
    // fallback flash. Only show the CSS fallback if WebGL is truly unavailable.
    let cancelled = false;
    void (sceneModulePromise ?? import("./scene")).then(({ mountRelics }) => {
      if (cancelled) return;
      const mounted = mountRelics(canvases, spots, kinds.split(",") as RelicId[], opts, () => setLit(true));
      handle.current = mounted;
      if (!mounted) setFallback(true);
    });

    return () => {
      cancelled = true;
      handle.current?.destroy();
      handle.current = null;
      groundCanvas.remove();
      relicCanvas.remove();
    };
  }, [kinds, titles]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const rows = Array.from(list.children) as HTMLElement[];
    const page = list.parentElement;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) (entry.target as HTMLElement).dataset.seen = "";
        if (page && !page.dataset.watch) page.dataset.watch = "";
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    rows.forEach((row) => observer.observe(row));
    return () => observer.disconnect();
  }, [kinds]);

  const engage = (index: number | null) => handle.current?.engage(index);

  return (
    <div
      className={styles.page}
      data-lit={lit || undefined}
      data-fallback={fallback || undefined}
    >
      <div ref={groundRef} className={styles.ground} aria-hidden="true" />
      <div ref={layerRef} className={styles.relicLayer} aria-hidden="true" />

      <h1 className="sr-only">Steal this</h1>

      <Sound />

      <ol ref={listRef} className={styles.path} aria-label="Public repositories">
        {items.map((item, index) => {
          const primary = item.homepage ?? item.url;
          return (
            <li
              key={item.name}
              className={styles.relic}
              style={{ "--glow": RELICS[item.relic].glow } as Vars}
              onPointerEnter={(e) => e.pointerType === "mouse" && engage(index)}
              onPointerLeave={(e) => e.pointerType === "mouse" && engage(null)}
              onFocus={() => engage(index)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) engage(null);
              }}
            >
              <a
                className={styles.spot}
                data-spot=""
                href={primary}
                target="_blank"
                rel="noopener noreferrer"
                tabIndex={-1}
                aria-hidden="true"
              >
                <span className={styles.ember} />
              </a>
              <div className={styles.label}>
                <h2 className={styles.name} data-veil-title="">
                  <a href={primary} target="_blank" rel="noopener noreferrer">
                    {item.title}
                  </a>
                </h2>
                <p className={styles.links}>
                  {item.homepage && (
                    <a href={item.homepage} target="_blank" rel="noopener noreferrer" aria-label={`See ${item.title} live`}>
                      See it live
                      <Arrow />
                    </a>
                  )}
                  <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`The code for ${item.title}, on GitHub`}>
                    Code
                    <Arrow />
                  </a>
                </p>
              </div>
            </li>
          );
        })}
      </ol>

    </div>
  );
}
