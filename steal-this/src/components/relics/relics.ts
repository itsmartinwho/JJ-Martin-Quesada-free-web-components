/*
 * The relics of /steal-this: one object for each repo, floating in the
 * landscape. Pure, so the page (its CSS glows, the fallback) and the scene
 * (artifacts.ts) share one list.
 *
 * Each is a god for what the repo is, never a pun on its name, each made
 * its own way: the Listener crowning a healer's staff, Janus split on two
 * blades, an eye the size of a world that you dive into, an island, two
 * kings at the screen's edges saying stop, a many-faced god, Proteus. They burn
 * in one colour, the home page's vermilion, in the same blacks (kit.ts);
 * the eye alone is engraved in gold.
 */

/** The one colour every relic burns in: the hero's vermilion. */
export const VERMILION = "#ff5124";

export interface RelicKind {
  /** What it is, for the record (the scene draws it; the page never says it). */
  is: string;
  /** Its glow, as CSS and three.js both read it (all of them vermilion, for now). */
  glow: string;
}

export const RELICS = {
  listener: { is: "a ring of burning ink crowning a Rod of Asclepius, its serpent of the same fire", glow: VERMILION },
  janus: { is: "Janus split in two, each half on a neck drawn out to a blade's point, light pouring between", glow: VERMILION },
  eye: { is: "an eye the size of a world, engraved in gold, that you dive into through its pupil", glow: VERMILION },
  isle: { is: "a floating island with a walk-up, its windows burning, a broad waterfall off its edge", glow: VERMILION },
  kings: { is: "two colossal cloaked kings at the screen's edges, winged, each raising a hand: stop", glow: VERMILION },
  masks: { is: "a great mask, and a ring of speaking masks round it, the false ones going dark", glow: VERMILION },
  proteus: { is: "a bust of black plates that unwinds into a helix of cards, rains down as pixels and gathers again", glow: VERMILION },
  shell: { is: "a black shell hovering over the mist", glow: VERMILION },
} satisfies Record<string, RelicKind>;

export type RelicId = keyof typeof RELICS;

export const relicOf = (id: string | null | undefined): RelicId =>
  id && id in RELICS ? (id as RelicId) : "shell";
