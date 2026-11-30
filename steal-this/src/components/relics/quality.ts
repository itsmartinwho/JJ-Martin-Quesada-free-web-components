/*
 * /steal-this's quality ladder: what the page gives up, rung by rung, on a
 * GPU that cannot hold its pace at full quality (governor.ts walks it).
 *
 * Almost all of a frame's cost is pixels — the ground's shaders and the relic
 * layer's full-canvas passes — so each rung takes about a quarter of them
 * from both layers. The first rung also drops the relic layer's 2x MSAA
 * (worth more than its pixels on an integrated GPU, where a multisampled
 * half-float target is mostly memory traffic). Every frame draws both
 * layers at every rung: drawing the ground every other frame was tried for
 * the lowest two, and made heavy and light frames alternate, which a slow GPU
 * shows as judder.
 *
 * Level 0 is what a strong machine has always had; nothing changes there.
 */

export interface Quality {
  /** The relic canvas's pixel ratio, as a share of full. */
  relics: number;
  /** The ground's density, as a share of its own. */
  ground: number;
  /** The relic layer's MSAA (where the page has it at all: not on touch). */
  msaa: boolean;
}

export const LADDER: Quality[] = [
  { relics: 1, ground: 1, msaa: true },
  { relics: 0.86, ground: 0.86, msaa: false },
  { relics: 0.74, ground: 0.74, msaa: false },
  { relics: 0.62, ground: 0.62, msaa: false },
  { relics: 0.5, ground: 0.5, msaa: false },
];

/*
 * A first guess at the rung, from the GPU's name where the browser gives it
 * (Chrome, Edge and Firefox on Windows, Linux and Android do; Safari says
 * only "Apple GPU"), so a weak machine does not spend its first ten seconds
 * as a slideshow while the governor finds its way down. Only a guess: the
 * governor steps up from it when there turns out to be room, and down from
 * it when there is not.
 *
 * Weakest (two rungs): integrated Intel before Xe (HD and UHD Graphics), the
 * small Mali cores, Adreno up to the 61x, PowerVR, a Raspberry Pi's
 * VideoCore.
 * Middling (one rung): Intel Iris and Xe, AMD's integrated Radeon, the
 * Mali-G7x and Adreno 62x–64x phones.
 */
const WEAKEST = /intel.{0,24}(hd graphics|uhd graphics)|mali-(t|4|g3\d(?!\d)|g5[0-2](?!\d))|adreno \(tm\) ([2-5]\d\d|6[01]\d)|powervr|videocore/i;
const MIDDLING = /intel.{0,24}(iris|xe)|radeon(\(tm\))? (vega \d+ )?graphics|radeon(\(tm\))? r[3-7] |mali-g(5[7-9]|6\d|7[1-6])(?!\d)|adreno \(tm\) 6[2-4]\d/i;

export function guessLevel(gpu: string): number {
  if (WEAKEST.test(gpu)) return 2;
  if (MIDDLING.test(gpu)) return 1;
  return 0;
}
