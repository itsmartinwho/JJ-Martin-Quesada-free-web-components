/*
 * /steal-this's governor: walks the page down a ladder of quality levels
 * (quality.ts) when frames are genuinely slow and fewer pixels measurably
 * help, and back up when there is room.
 *
 * It judges a second of frames at a time by their mean gap with the longest
 * tenth dropped (a hitch — a relic compiling, a garbage collection — is not
 * a slow GPU), against the pace the page asked for. Three slow seconds in a
 * row step it down: one rung, or two when the page is at under half its
 * pace. Every step down is a trial: unless the mean gap falls by a twelfth,
 * the step is taken back and the governor turns off for the page — which is
 * what happens when the display itself is throttled (Low Power Mode, a
 * ProMotion screen stepping to 30 Hz on battery): those frames are slow, and
 * fewer pixels buy nothing. (A trial that came out a little better or worse,
 * rather than the same, may have been spoiled by something else on the
 * machine: that one is tried once more, twenty seconds later.) A step that helped is kept, and if the page is
 * still slow the next one follows at once, so a weak GPU comes down the
 * whole ladder in a few seconds a rung rather than staying at a slideshow.
 *
 * After twelve smooth seconds below full quality it tries one rung up; a
 * rise that turns slow is taken back, and after two of those it stops
 * rising.
 */

const SETTLE_MS = 2500;
const WINDOW_MS = 1000;
/** A second is slow when its mean gap is over this many target frames. */
const SLOW = 1.3;
/** …and the page is far gone, worth two rungs at once, over this many. */
const FAR = 2.2;
const SLOW_WINDOWS = 3;
const TRIAL_WINDOWS = 2;
/** A step down must bring the mean gap under this share of what it was. */
const GAIN = 0.92;
const SMOOTH = 1.1;
const SMOOTH_WINDOWS = 12;
const MAX_FALLBACKS = 2;
/** A step that bought nothing is tried once more, this long after, before the governor gives up. */
const RETRY_MS = 20000;
const MAX_FAILED = 2;
/** A gap this long is the tab away or the page idle, not a slow frame. */
const AWAY_MS = 400;

export interface Governor {
  /** A frame was drawn at `now`. */
  tick(now: number): void;
  readonly level: number;
}

export function makeGovernor(o: {
  /** The target frame time, ms. */
  frameMs: number;
  /** How many rungs there are below full quality. */
  rungs: number;
  /** The level to begin at (a guess from the hardware; the page has already been set to it). */
  start: number;
  log: boolean;
  /** Set the level (0 is full); the caller changes its pixels. */
  onLevel(level: number, why: string): void;
}): Governor {
  let level = Math.max(0, Math.min(o.rungs, o.start));
  let settleUntil = 0;
  let windowAt = 0;
  let lastAt = 0;
  let gaps: number[] = [];
  let slow: number[] = [];
  let smooth = 0;
  let trial: { from: number; back: number; means: number[] } | null = null;
  let rose = false;
  let fallbacks = 0;
  let failed = 0;
  let restAt = 0;
  let stopped = false;

  const log = (line: string) => {
    if (o.log) console.info(`[relicstats] ${line}`);
  };

  const change = (next: number, why: string) => {
    level = next;
    settleUntil = 0;
    slow = [];
    smooth = 0;
    log(`level ${level} (${why})`);
    o.onLevel(level, why);
  };

  const judge = (mean: number) => {
    const over = mean / o.frameMs;
    if (trial) {
      trial.means.push(mean);
      if (trial.means.length < TRIAL_WINDOWS) return;
      const after = trial.means.reduce((a, b) => a + b, 0) / trial.means.length;
      const { from, back } = trial;
      trial = null;
      if (after > from * GAIN) {
        failed++;
        // The same to within a few percent is a throttled display, not a spoiled trial: no second try.
        stopped = failed >= MAX_FAILED || Math.abs(after - from) < from * 0.03;
        change(back, `the step bought nothing: ${after.toFixed(1)} ms after, ${from.toFixed(1)} before; ${stopped ? "governor off" : "one more try later"}`);
        restAt = RETRY_MS;
      } else {
        log(`step kept: ${after.toFixed(1)} ms after, ${from.toFixed(1)} before`);
        // Still slow, and the last step helped: take the next at once.
        if (after / o.frameMs > SLOW && level < o.rungs) {
          const here = level;
          change(Math.min(o.rungs, level + (after / o.frameMs > FAR ? 2 : 1)), `${after.toFixed(1)} ms a frame: step down again, on trial`);
          trial = { from: after, back: here, means: [] };
        }
      }
      return;
    }
    if (over > SLOW) slow.push(mean);
    else slow = [];
    smooth = over <= SMOOTH ? smooth + 1 : 0;
    if (slow.length >= SLOW_WINDOWS) {
      const from = slow.reduce((a, b) => a + b, 0) / slow.length;
      if (rose) {
        rose = false;
        fallbacks++;
        change(Math.min(o.rungs, level + 1), `rise taken back (${fallbacks})`);
      } else if (level < o.rungs) {
        const back = level;
        change(Math.min(o.rungs, level + (from / o.frameMs > FAR ? 2 : 1)), `${from.toFixed(1)} ms a frame: step down, on trial`);
        trial = { from, back, means: [] };
      } else {
        slow = [];
      }
    } else if (smooth >= SMOOTH_WINDOWS) {
      smooth = 0;
      rose = false;
      if (level > 0 && fallbacks < MAX_FALLBACKS) {
        rose = true;
        change(level - 1, "step up");
      }
    }
  };

  return {
    get level() {
      return level;
    },
    tick(now) {
      if (stopped) return;
      if (!settleUntil) {
        settleUntil = now + SETTLE_MS + restAt;
        restAt = 0;
        lastAt = 0;
        windowAt = 0;
        gaps = [];
        return;
      }
      if (now < settleUntil) return;
      const gap = lastAt ? now - lastAt : 0;
      lastAt = now;
      if (!windowAt) {
        windowAt = now;
        gaps = [];
        return;
      }
      if (!gap) return;
      if (gap > AWAY_MS) {
        // The tab was away, or the page stood still: begin the second again.
        windowAt = now;
        gaps = [];
        return;
      }
      gaps.push(gap);
      if (now - windowAt < WINDOW_MS) return;
      gaps.sort((a, b) => a - b);
      const kept = Math.max(1, Math.ceil(gaps.length * 0.9));
      let sum = 0;
      for (let i = 0; i < kept; i++) sum += gaps[i];
      const mean = sum / kept;
      log(`${mean.toFixed(1)} ms a frame over ${gaps.length}${trial ? " [trial]" : ""}`);
      windowAt = now;
      gaps = [];
      judge(mean);
    },
  };
}
