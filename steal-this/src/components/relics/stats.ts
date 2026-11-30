/*
 * /steal-this's instrument, for measuring it on a browser nothing can drive
 * (Safari, a phone's, a simulator's): `?relicstats` on a local host shows a
 * small readout and posts what it reads to the dev server (/lab/relicstats,
 * which appends it to a file), so the numbers can be compared across browsers.
 *
 *   ?relicstats            the readout, and a line posted every two seconds
 *   &relicwalk[=<px/s>]    scrolls the page top to bottom at a steady speed once
 *                          the relics are lit, then posts a summary (`walk`)
 *   &relicload=<n>         paints every frame n times: where the frame rate
 *                          falls off the display's says what one painting costs
 *   &relicpart=ground|relics   …only that layer n times, the other once
 *   &relicat=<i>           holds the page on the i-th relic (0 the first)
 *   &reliclevel=<n>        holds the page at that rung of the quality ladder
 *   &relicsuper=<k>        draws k times the pixels each way, both layers: a
 *                          stand-in for a GPU k² times slower at filling them
 *   &relictag=<name>       a name for the run in the posted lines
 *
 * Never on in production: jjmartin.co is not a local host.
 */

export interface RelicStats {
  /** How many times to paint each layer each frame. */
  readonly groundLoad: number;
  readonly relicLoad: number;
  /** The relic to hold the page on, if one was asked for. */
  readonly at: number | null;
  /** The quality level to hold the page at, if one was asked for. */
  readonly level: number | null;
  /** How many times the pixels, each way, to draw (1 unless a slower GPU is being stood in for). */
  readonly supersample: number;
  /** A frame was painted: when it began (rAF's time), and how long the page's own work on it took. */
  frame(now: number, cpuMs: number): void;
  /** A fact about the run (the renderer, the canvases' sizes). */
  set(key: string, value: string | number): void;
  /** Something that happened once (a relic loaded, the governor stepped). */
  event(name: string, data: Record<string, string | number>): void;
  /** The relics are lit: a walk may begin. */
  ready(): void;
  dispose(): void;
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.local|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)$/;

const percentile = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0);

export function makeRelicStats(): RelicStats | null {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("relicstats") || !LOCAL.test(window.location.hostname)) return null;

  const tag = params.get("relictag") ?? "";
  const load = Math.max(1, Math.min(64, Math.round(Number(params.get("relicload")) || 1)));
  const part = params.get("relicpart");
  const at = params.has("relicat") ? Math.max(0, Math.round(Number(params.get("relicat")) || 0)) : null;
  const walkSpeed = params.has("relicwalk") ? Number(params.get("relicwalk")) || 700 : 0;
  const facts: Record<string, string | number> = { tag, load, dpr: window.devicePixelRatio, screen: `${window.innerWidth}x${window.innerHeight}` };

  const hud = document.createElement("pre");
  hud.style.cssText =
    "position:fixed;left:8px;bottom:8px;z-index:9999;margin:0;padding:6px 8px;font:10px/1.35 ui-monospace,Menlo,monospace;color:#f1e8dd;background:rgba(0,0,0,.72);pointer-events:none;white-space:pre;max-width:92vw;overflow:hidden";
  document.body.appendChild(hud);

  const post = (kind: string, data: Record<string, unknown>) => {
    const body = JSON.stringify({ kind, at: Math.round(performance.now()), ...data });
    try {
      void fetch("/lab/relicstats", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
    } catch {
      // The numbers are still on screen.
    }
  };

  // The display's own beat, from rAF alone: what the frame rate is measured against.
  let rafCount = 0;
  let rafId = 0;
  const beat = () => {
    rafCount++;
    rafId = requestAnimationFrame(beat);
  };
  rafId = requestAnimationFrame(beat);

  let longTasks = 0;
  let longest = 0;
  let observer: PerformanceObserver | null = null;
  try {
    observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        longTasks++;
        longest = Math.max(longest, e.duration);
      }
    });
    observer.observe({ entryTypes: ["longtask"] });
  } catch {
    observer = null;
  }

  let windowAt = 0;
  let lastAt = 0;
  let gaps: number[] = [];
  let cpu: number[] = [];
  const all: { gaps: number[]; cpu: number[] } = { gaps: [], cpu: [] };
  let walking = false;
  let lastLine = "";

  const summary = (g: number[], c: number[], seconds: number) => {
    const sg = [...g].sort((a, b) => a - b);
    const sc = [...c].sort((a, b) => a - b);
    return {
      fps: +(g.length / seconds).toFixed(1),
      gap50: +percentile(sg, 0.5).toFixed(1),
      gap95: +percentile(sg, 0.95).toFixed(1),
      gapMax: +(sg[sg.length - 1] ?? 0).toFixed(1),
      over34: sg.filter((x) => x > 34).length,
      over50: sg.filter((x) => x > 50).length,
      cpu50: +percentile(sc, 0.5).toFixed(2),
      cpu95: +percentile(sc, 0.95).toFixed(2),
      cpuMax: +(sc[sc.length - 1] ?? 0).toFixed(1),
    };
  };

  const show = (line: string) => {
    lastLine = line;
    const lines = Object.entries(facts)
      .filter(([k]) => k !== "tag" && k !== "load")
      .map(([k, v]) => `${k} ${v}`);
    hud.textContent = `${tag ? `${tag} ` : ""}${load > 1 ? `x${load} ` : ""}${line}\n${lines.join("\n")}`;
  };
  show("waiting");

  let walkTimer = 0;
  let walkRaf = 0;
  const walk = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const startAt = performance.now();
    const seconds = max / walkSpeed;
    document.documentElement.style.scrollBehavior = "auto";
    window.scrollTo(0, 0);
    all.gaps = [];
    all.cpu = [];
    walking = true;
    const beforeLong = longTasks;
    post("walk-start", { ...facts, max, seconds: +seconds.toFixed(1) });
    const step = () => {
      const t = (performance.now() - startAt) / 1000;
      window.scrollTo(0, Math.min(max, t * walkSpeed));
      if (t < seconds + 0.5) {
        walkRaf = requestAnimationFrame(step);
        return;
      }
      walking = false;
      const s = summary(all.gaps, all.cpu, seconds + 0.5);
      post("walk", { ...facts, ...s, longTasks: longTasks - beforeLong });
      show(`walk done: ${s.fps} fps, gap p95 ${s.gap95} max ${s.gapMax}, >34ms ${s.over34}, cpu p95 ${s.cpu95}`);
      facts.walk = "done";
    };
    walkRaf = requestAnimationFrame(step);
  };

  return {
    groundLoad: part === "relics" ? 1 : load,
    relicLoad: part === "ground" ? 1 : load,
    at,
    supersample: Math.max(1, Math.min(4, Number(params.get("relicsuper")) || 1)),
    level: params.has("reliclevel") ? Math.max(0, Math.round(Number(params.get("reliclevel")) || 0)) : null,
    frame(now, cpuMs) {
      if (lastAt) {
        const gap = now - lastAt;
        if (gap < 1000) {
          gaps.push(gap);
          if (walking) all.gaps.push(gap);
        }
      }
      lastAt = now;
      cpu.push(cpuMs);
      if (walking) all.cpu.push(cpuMs);
      if (!windowAt) {
        windowAt = now;
        rafCount = 0;
        return;
      }
      if (now - windowAt < 2000) return;
      const seconds = (now - windowAt) / 1000;
      const s = summary(gaps, cpu, seconds);
      const display = +(rafCount / seconds).toFixed(0);
      post("window", { tag, load, display, y: Math.round(window.scrollY), ...s, longTasks, longest: Math.round(longest) });
      if (facts.walk !== "done") show(`${s.fps} fps of ${display}  gap p95 ${s.gap95} max ${s.gapMax}  cpu ${s.cpu50}/${s.cpu95}/${s.cpuMax}  long ${longTasks}`);
      else show(lastLine);
      windowAt = now;
      rafCount = 0;
      gaps = [];
      cpu = [];
    },
    set(key, value) {
      facts[key] = value;
    },
    event(name, data) {
      post(name, { tag, ...data });
    },
    ready() {
      post("ready", { ...facts });
      if (walkSpeed && !walkTimer) walkTimer = window.setTimeout(walk, 6000);
    },
    dispose() {
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(walkRaf);
      window.clearTimeout(walkTimer);
      observer?.disconnect();
      hud.remove();
    },
  };
}
