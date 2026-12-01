/* Glass nav: jjmartin.co's floating glass navigation bar.
   One ES module, no dependencies. Pair it with nav.css.

     import { mountNav } from "./nav.js";
     const nav = mountNav(document.querySelector("[data-glass-nav]"), { ... });
     nav.destroy();

   Or add `data-glass-nav` to an element and load the module: it mounts itself,
   reading options from the attribute as JSON (`data-glass-nav='{"name":"ada"}'`).

   What it does, as on the site:
   - Ink follows whatever is behind the bar. Dark surfaces declare
     `--nav-ink: light` in their CSS; the property inherits, so reading it off
     the topmost element under a point gives the nearest declaration, and a
     surface that declares nothing keeps dark ink. Each group (wordmark, links,
     actions, and each row of the open menu) reads its own point.
   - The glass takes a tone from the same reads: smoked (data-tone="dark") when
     most of the bar's groups, or most of the menu's rows, read light ink.
   - The bar gets smaller once the page has scrolled (data-compact).
   - Under 821px the links fold into a burger and a glass menu. It closes on
     Escape, on a tap outside the nav, on scrolling on, and on a link.
   - An optional commit chip: the latest commits of a public GitHub repo,
     rotating, with a static fallback. */

const DEFAULTS = {
  /** The wordmark, set in lowercase Cormorant Garamond. */
  name: "your name",
  /** Where the wordmark and the mark go. */
  home: "#top",
  /** The round mark beside the name: an HTML/SVG string, drawn in currentColor.
      Pass "" for none. */
  mark: `<svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="11.5" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="13" cy="13" r="7.2" fill="none" stroke="currentColor" stroke-width=".7" opacity=".55"/><path d="M13 7.6v7.1a3 3 0 0 1-3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  links: [
    { href: "#work", label: "Work" },
    { href: "#writing", label: "Writing" },
    { href: "#press", label: "Press" },
    { href: "#about", label: "About" },
  ],
  /** The button. Pass null for none. */
  cta: { href: "#contact", label: "Get in touch" },
  /** Rows under the menu's links (the menu only). */
  socials: [],
  /** The commit chip. Pass null for none. `repo` is "owner/name" of a public
      repo; `fallback` is shown when GitHub does not answer. */
  github: null,
  /** Scroll distance in px after which the bar is compact. */
  compactAfter: 36,
  /** Label for the nav element. */
  label: "Primary navigation",
  /** The ink to guess before the first read: "dark" text (light surface) or "light". */
  firstInk: "dark",
};

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const LAYERS = `<span class="glass-layer glass-effect" aria-hidden="true"></span><span class="glass-layer glass-outline" aria-hidden="true"></span><span class="glass-layer glass-tint" aria-hidden="true"></span><span class="glass-layer glass-shine" aria-hidden="true"></span>`;
const BEAM = `<span class="beam-ring" aria-hidden="true"><span class="beam-bloom"></span></span>`;

function relative(dateString) {
  const s = Math.floor((Date.now() - new Date(dateString).getTime()) / 1000);
  const m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (s < 60) return "now";
  if (m < 60) return `${m}m`;
  if (h < 24) return `${h}h`;
  if (d < 7) return `${d}d`;
  return `${Math.floor(d / 7)}w`;
}

/* GitHub allows 60 anonymous requests an hour per IP. The last good result is
   kept in localStorage: reused while fresh, shown stale rather than nothing. */
async function loadCommits(repo, branch, fallback) {
  if (!repo) return fallback || [];
  const key = `glass-nav-commits:${repo}`;
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(key)); } catch {}
  if (cached && Date.now() - cached.at < 15 * 60 * 1000) return cached.commits;
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/commits?per_page=5`, {
      headers: { Accept: "application/vnd.github.v3+json" },
    });
    if (res.ok) {
      const commits = (await res.json()).map((c) => ({
        sha: c.sha.slice(0, 7),
        date: c.commit.author.date,
        url: c.html_url,
        branch,
      }));
      if (commits.length) {
        try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), commits })); } catch {}
        return commits;
      }
    }
  } catch {}
  return cached ? cached.commits : fallback || [];
}

export function mountNav(host, userOptions = {}) {
  const o = { ...DEFAULTS, ...userOptions };
  const links = o.links || [];
  const first = o.firstInk === "light" ? "light" : "dark";
  const firstTone = first === "light" ? "dark" : "light";

  host.dataset.glassNavMounted = "true";
  host.classList.add("glass-nav-shell");
  host.innerHTML = `
<nav class="glass-nav" aria-label="${esc(o.label)}" data-compact="false" data-tone="${firstTone}" data-open="false">
  ${LAYERS}
  <a class="glass-nav-brand" href="${esc(o.home)}" data-ink="${first}" aria-label="${esc(o.name)} home">
    ${o.mark ? `<span class="glass-nav-mark" aria-hidden="true">${o.mark}</span>` : ""}
    <span>${esc(o.name)}</span>
  </a>
  <div class="glass-nav-links" data-ink="${first}">
    ${links.map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join("")}
  </div>
  <div class="glass-nav-actions" data-ink="${first}">
    ${o.github ? `<div class="glass-nav-github"></div>` : ""}
    ${o.cta ? `<a class="glass-nav-cta beam-hover" href="${esc(o.cta.href)}">${LAYERS}${BEAM}<span>${esc(o.cta.label)}</span><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M5 15 15 5M8 5h7v7"/></svg></a>` : ""}
    <button type="button" class="glass-nav-toggle" aria-label="Open navigation menu" aria-expanded="false" aria-controls="glass-nav-menu"><span aria-hidden="true"></span><span aria-hidden="true"></span></button>
  </div>
  <div class="glass-nav-mobile" id="glass-nav-menu" data-tone="${firstTone}" aria-hidden="true">
    ${LAYERS}
    <div class="glass-nav-mobile-content">
      ${links.map((l) => `<a href="${esc(l.href)}" data-ink="dark">${esc(l.label)}</a>`).join("")}
      ${o.socials && o.socials.length ? `<div class="glass-nav-socials" data-ink="dark">${o.socials.map((l) => `<a href="${esc(l.href)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join("")}</div>` : ""}
    </div>
  </div>
</nav>`;

  const nav = host.querySelector(".glass-nav");
  const menu = host.querySelector(".glass-nav-mobile");
  const toggle = host.querySelector(".glass-nav-toggle");
  const groups = [...nav.querySelectorAll("[data-ink]")];
  const cleanups = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  /* Ink and tone: the read described at the top of the file. */
  let frame = 0;
  const update = () => {
    frame = 0;
    nav.dataset.compact = window.scrollY > o.compactAfter ? "true" : "false";
    const seen = { bar: 0, barLight: 0, menu: 0, menuLight: 0 };
    for (const group of groups) {
      const box = group.getBoundingClientRect();
      if (!box.width) continue;
      const under = document
        .elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        .find((el) => !host.contains(el));
      const ink = under && getComputedStyle(under).getPropertyValue("--nav-ink").trim();
      const light = ink === "light";
      group.dataset.ink = light ? "light" : "dark";
      if (menu.contains(group)) {
        seen.menu++;
        if (light) seen.menuLight++;
      } else {
        seen.bar++;
        if (light) seen.barLight++;
      }
    }
    nav.dataset.tone = seen.barLight * 2 > seen.bar ? "dark" : "light";
    menu.dataset.tone = seen.menuLight * 2 > seen.menu ? "dark" : "light";
    // The button is the one group with its own ink (data-ink on its parent).
    const cta = nav.querySelector(".glass-nav-cta");
    if (cta) cta.dataset.beam = cta.closest("[data-ink]").dataset.ink === "light" ? "dark" : "light";
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };

  // Content can also move under a still nav: an image loading, a plate settling.
  const resized = new ResizeObserver(schedule);
  resized.observe(document.body);
  cleanups.push(() => resized.disconnect());
  const settled = setTimeout(schedule, 400);
  cleanups.push(() => clearTimeout(settled));
  on(window, "scroll", schedule, { passive: true });
  on(window, "resize", schedule);
  on(window, "load", schedule);

  /* The menu. */
  let open = false;
  let openedAt = 0;
  const setOpen = (next) => {
    if (next === open) return;
    open = next;
    openedAt = window.scrollY;
    nav.dataset.open = open ? "true" : "false";
    menu.setAttribute("aria-hidden", open ? "false" : "true");
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    schedule();
  };
  on(toggle, "click", () => setOpen(!open));
  on(menu, "click", (e) => { if (e.target.closest("a")) setOpen(false); });
  on(nav.querySelector(".glass-nav-cta") || nav, "click", () => setOpen(false));
  on(window, "keydown", (e) => { if (open && e.key === "Escape") setOpen(false); });
  on(document, "pointerdown", (e) => { if (open && !nav.contains(e.target)) setOpen(false); });
  on(window, "scroll", () => { if (open && Math.abs(window.scrollY - openedAt) > 12) setOpen(false); }, { passive: true });
  const desktop = matchMedia("(min-width: 821px)");
  on(desktop, "change", (e) => { if (e.matches) setOpen(false); });

  /* The commit chip. */
  const slot = host.querySelector(".glass-nav-github");
  let rotate = 0;
  if (slot && o.github) {
    const repo = o.github.repo;
    const fallback = o.github.fallback || [];
    // Until GitHub answers, an invisible stand-in of the same shape holds the place.
    slot.innerHTML = `<span class="glass-nav-commit" data-loading="true" aria-hidden="true"><code>0000000</code><span>main 0d</span></span>`;
    loadCommits(repo, o.github.branch || "main", fallback).then((commits) => {
      if (!commits.length) { slot.innerHTML = ""; return; }
      let i = 0;
      const show = () => {
        const c = commits[i];
        const branch = c.branch || "main";
        slot.innerHTML = `<a class="glass-nav-commit" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" aria-label="Latest commit${repo ? ` to ${esc(repo)}` : ""}, ${esc(branch)}"><code>${esc(c.sha)}</code><span>${esc(branch)} ${relative(c.date)}</span></a>`;
      };
      show();
      if (commits.length > 1) rotate = setInterval(() => { i = (i + 1) % commits.length; show(); }, 5000);
    });
  }

  update();

  return {
    update,
    close: () => setOpen(false),
    destroy() {
      cleanups.forEach((fn) => fn());
      clearInterval(rotate);
      if (frame) cancelAnimationFrame(frame);
      host.innerHTML = "";
      host.classList.remove("glass-nav-shell");
      delete host.dataset.glassNavMounted;
    },
  };
}

// Auto-init: <header data-glass-nav> or <header data-glass-nav='{"name":"ada"}'>
function auto() {
  document.querySelectorAll("[data-glass-nav]").forEach((el) => {
    if (el.dataset.glassNavMounted) return;
    let options = {};
    try { options = JSON.parse(el.getAttribute("data-glass-nav") || "{}") || {}; } catch {}
    mountNav(el, options);
  });
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", auto);
  else auto();
}
