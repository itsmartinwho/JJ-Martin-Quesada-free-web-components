// Corner coin: a coin that sits in the corner of a page, turns while the
// pointer is on it (or it is pressed, or focused by keyboard), springs onto a
// face-on angle when it lets go, and keeps spinning while something loads.
// One ES module, no dependencies. Pair it with coin.css.
//
//   import { createCoin } from "./coin.js";
//   const coin = createCoin({ href: "/next" });
//   // or: createCoin({ onPress: () => coin.spinWhile(fetch("/api")) })

/** The physics. These are the numbers the site ships. */
export const COIN = {
  /** Degrees per second while engaged. */
  spin: 240,
  /** Seconds: the time constant of the spin coming up to speed. */
  spinUp: 0.05,
  /** Natural frequency (rad/s) of the critically damped spring that settles
      the coin onto a face on leave: within a couple of degrees in ~0.5s. */
  settle: 11,
  /** The softer spring an arrival coasts down on: about 1.5s. */
  coast: 4.5,
};

// Stand-in faces, drawn in code. Pass your own with `mono` and `colour`.
function engraving(letter, o) {
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const a = (i * Math.PI) / 30, long = i % 5 === 0;
    const r1 = 46, r2 = long ? 41.5 : 43.5;
    return `<line x1="${50 + r1 * Math.sin(a)}" y1="${50 - r1 * Math.cos(a)}" x2="${50 + r2 * Math.sin(a)}" y2="${50 - r2 * Math.cos(a)}"/>`;
  }).join("");
  const hatch = Array.from({ length: 13 }, (_, i) => {
    const y = 22 + i * 4.8;
    const half = Math.sqrt(Math.max(0, 30 * 30 - (y - 50) * (y - 50)));
    return `<line x1="${50 - half}" y1="${y}" x2="${50 + half}" y2="${y}"/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs><radialGradient id="g" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="${o.hi}"/><stop offset="1" stop-color="${o.lo}"/></radialGradient>
<clipPath id="c"><circle cx="50" cy="50" r="30"/></clipPath></defs>
<circle cx="50" cy="50" r="50" fill="url(#g)"/>
<circle cx="50" cy="50" r="48.5" fill="none" stroke="${o.ink}" stroke-width="1.2"/>
<g stroke="${o.ink}" stroke-width=".7" stroke-linecap="round" opacity=".85">${ticks}</g>
<circle cx="50" cy="50" r="36.5" fill="none" stroke="${o.ink}" stroke-width=".6" opacity=".7"/>
<circle cx="50" cy="50" r="30" fill="${o.field}"/>
<g clip-path="url(#c)" stroke="${o.ink}" stroke-width=".45" opacity=".35">${hatch}</g>
<circle cx="50" cy="50" r="30" fill="none" stroke="${o.ink}" stroke-width="1"/>
<text x="50" y="50" text-anchor="middle" dominant-baseline="central" font-family="Georgia, 'Times New Roman', serif" font-size="40" font-weight="600" fill="${o.letter}" stroke="${o.ink}" stroke-width=".6">${letter}</text>
</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

export const faces = (letter = "M") => ({
  mono: engraving(letter, { hi: "#f4f4f4", lo: "#bdbdbd", field: "#e6e6e6", ink: "#3a3a3a", letter: "#d9d9d9" }),
  colour: engraving(letter, { hi: "#f2c77d", lo: "#a8672f", field: "#c98b4a", ink: "#4a2810", letter: "#f6dca6" }),
});

/**
 * options
 *   parent        where to put it (document.body)
 *   href          a link: pressing it spins the coin until the page goes
 *   onPress       (event, coin) => void | Promise. A returned promise is
 *                 passed to spinWhile, so the coin spins until it settles
 *   mono, colour  image URLs for the two faces (defaults are drawn in code)
 *   letter        the stand-in monogram ("M")
 *   label         the accessible name ("Coin")
 *   fixed         true: in the corner (default). false: in the flow
 *   size, depth   CSS lengths, set as --coin-size / --coin-depth
 *   reducedMotion "respect" (default): under prefers-reduced-motion the coin
 *                 colours in but does not turn. "ignore": always turns
 *   physics       overrides for COIN: { spin, spinUp, settle, coast }
 */
export function createCoin(options = {}) {
  const o = { parent: document.body, letter: "M", label: "Coin", fixed: true, reducedMotion: "respect", ...options };
  const P = { ...COIN, ...o.physics };
  const art = { ...faces(o.letter), ...(o.mono && { mono: o.mono }), ...(o.colour && { colour: o.colour }) };

  const el = document.createElement(o.href ? "a" : "button");
  if (o.href) el.href = o.href; else el.type = "button";
  el.className = "coin" + (o.fixed ? "" : " coin--inline");
  el.dataset.engaged = "false";
  el.setAttribute("aria-label", o.label);
  if (o.size) el.style.setProperty("--coin-size", o.size);
  if (o.depth) el.style.setProperty("--coin-depth", o.depth);

  const face = (extra = "") => `<span class="coin__face${extra}">
    <img class="coin__art" src="${art.mono}" alt="" draggable="false">
    <img class="coin__art coin__art--colour" src="${art.colour}" alt="" draggable="false"></span>`;
  el.innerHTML = `<span class="coin__body" aria-hidden="true">${'<span class="coin__rim"></span>'.repeat(5)}${face()}${face(" coin__face--back")}</span>`;
  o.parent.appendChild(el);

  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  const still = () => o.reducedMotion === "respect" && mq.matches;

  let angle = 0, velocity = 0, engaged = false;
  let rest = 0;            // the face-on angle a released coin is springing to
  let spring = P.settle;
  let last = 0, rafId = 0, travelling = false;

  const paint = () => {
    el.style.setProperty("--angle", angle + "deg");
    el.style.setProperty("--shade", (0.5 * (1 - Math.abs(Math.cos((angle * Math.PI) / 180)))).toFixed(3));
  };

  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (engaged) {
      velocity += (P.spin - velocity) * (1 - Math.exp(-dt / P.spinUp));
      angle += velocity * dt;
    } else {
      // x'' = w^2 (rest - x) - 2w x': critically damped, so it never rings.
      velocity += (spring * spring * (rest - angle) - 2 * spring * velocity) * dt;
      angle += velocity * dt;
      if (Math.abs(rest - angle) < 0.05 && Math.abs(velocity) < 2) {
        angle = ((rest % 360) + 360) % 360;
        velocity = 0;
        paint();
        rafId = 0;
        return;
      }
    }
    paint();
    rafId = requestAnimationFrame(frame);
  };

  // on: spin up. off: spring onto a face. off + coast: a softer, longer
  // settle, for when the thing the coin was waiting for has arrived.
  function engage(on, coast = false) {
    if (on === engaged && !coast) return;
    engaged = on;
    el.dataset.engaged = on ? "true" : "false";
    if (still()) { angle = 0; velocity = 0; paint(); return; }
    if (!on && coast) {
      // Onto a face far enough ahead that the soft spring slows into it.
      spring = P.coast;
      rest = Math.ceil((angle + 60) / 180) * 180;
    } else if (!on) {
      // Forward onto the next face, unless it has only just passed one:
      // then back onto it, the shorter way.
      spring = P.settle;
      rest = Math.ceil((angle - 45) / 180) * 180;
    }
    if (!rafId && (on || velocity !== 0 || angle % 180 !== 0)) {
      last = performance.now();
      rafId = requestAnimationFrame(frame);
    }
  }

  const release = () => { if (!travelling) engage(false); };
  const onMotion = () => { if (still()) { angle = velocity = 0; paint(); } };

  const api = {
    el,
    /** Spin up now, as on a press. */
    press: () => engage(true),
    /** Let go (a no-op while travelling). */
    release,
    /** Spin and keep spinning until arrive(). */
    travel() { travelling = true; engage(true); },
    /** The wait is over: coast down onto a face. */
    arrive() { travelling = false; engage(false, true); },
    /** Spin for as long as a promise is pending. Resolves with its value. */
    spinWhile(promise) {
      api.travel();
      return Promise.resolve(promise).then(
        (v) => { api.arrive(); return v; },
        (e) => { api.arrive(); throw e; });
    },
    destroy() {
      cancelAnimationFrame(rafId);
      mq.removeEventListener?.("change", onMotion);
      el.remove();
    },
  };

  mq.addEventListener?.("change", onMotion);

  // On the press, not the click: it is turning before the finger lifts.
  el.addEventListener("pointerdown", () => engage(true));
  el.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") engage(true); });
  el.addEventListener("pointerleave", release);
  el.addEventListener("pointercancel", release); // a touch that became a scroll
  // Only keyboard focus spins it: a tap focuses it too, and that focus would
  // otherwise hold it spinning.
  el.addEventListener("focus", () => { if (el.matches(":focus-visible")) engage(true); });
  el.addEventListener("blur", release);
  el.addEventListener("click", (e) => {
    const result = o.onPress?.(e, api);
    if (result && typeof result.then === "function") api.spinWhile(result);
    else if (o.href) api.travel(); // the page is leaving: keep turning
  });

  paint();
  return api;
}
