/**
 * Bakes your mark into one PNG for each paper, so the page need not run the
 * lighting filter itself.
 *
 * The live emboss (contact.js) is an SVG lighting filter, which a browser draws
 * on the CPU: a blur, a lighting pass and two colour passes over the mark's
 * pixels. That is a few milliseconds on a laptop and much more on a phone, and
 * it lands in the frame the card first shows. The picture never changes, so
 * draw it once: this script renders the filter's output alone (the shade and
 * the light, with alpha, over nothing) at 2x the size the mark is shown at.
 * The paper shows through it, as it does through the filter.
 *
 *   node bake-coin.mjs my-mark.svg            # coin-oxblood.png, coin-rust.png, coin-white.png
 *   node bake-coin.mjs my-mark.svg --size 512 --out dist
 *
 * Then, in place of the inline <svg> in .pc__emblem:
 *   <img class="pc__engraving" src="coin-oxblood.png" alt="">
 * (.pc__engraving is the mark's box and a sixteenth past every side, where the
 * rim is lit and shaded.) A baked coin is one per paper: rebake when the mark
 * or a paper's tokens (contact.css) change.
 *
 * Needs Playwright and Chrome or Chromium (`npm i -D playwright`). The SVG must
 * have a viewBox and be monochrome: only its alpha is used.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const src = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!src) {
  console.error("usage: node bake-coin.mjs my-mark.svg [--size 512] [--out dir]");
  process.exit(1);
}
const SIZE = Number(flag("size", 512)); // the largest the mark is shown at, CSS px
const DPR = 2;
const out = path.resolve(flag("out", "."));
fs.mkdirSync(out, { recursive: true });

const svg = fs.readFileSync(src, "utf8").replace(/<\?xml[^>]*\?>/, "");
if (!/viewBox=/.test(svg)) {
  console.error("bake-coin: the SVG needs a viewBox");
  process.exit(1);
}
const css = fs.readFileSync(path.join(here, "contact.css"), "utf8");
const js = fs.readFileSync(path.join(here, "contact.js"), "utf8");
const papers = [...css.matchAll(/\.pc\[data-paper="(\w+)"\]/g)].map((m) => m[1]);

let chromium;
try {
  chromium = (await import("playwright")).chromium;
} catch {
  try {
    chromium = (await import("playwright-core")).chromium;
  } catch {
    console.error("bake-coin: Playwright not found. Run `npm i -D playwright` and try again.");
    process.exit(1);
  }
}
const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch(fs.existsSync(mac) ? { executablePath: mac } : {});
try {
  const PAD = 48;
  const page = await browser.newPage({ viewport: { width: SIZE + 2 * PAD, height: SIZE + 2 * PAD }, deviceScaleFactor: DPR });
  for (const paper of [...new Set(papers)]) {
    // The card's own CSS and script, with nothing on the page but the mark, on nothing.
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${css}
      body{margin:0;background:transparent}
      .pc{position:absolute;left:${PAD}px;top:${PAD}px;width:${SIZE}px;height:${SIZE}px;background:transparent;container:none;overflow:visible}
      .pc__emblem{width:${SIZE}px;height:${SIZE}px}</style>
      <div class="pc" data-paper="${paper}"><span class="pc__emblem">${svg}</span></div>
      <script>${js.replace(/<\/script/g, "<\\/script")}</script>`);
    await page.evaluate(() => {
      const mark = document.querySelector(".pc__emblem > svg");
      mark.removeAttribute("width");
      mark.removeAttribute("height");
      window.PressedContact.emboss(mark);
    });
    await page.waitForTimeout(300);
    // The mark's box and a sixteenth past every side.
    const edge = SIZE / 16;
    const file = path.join(out, `coin-${paper}.png`);
    await page.screenshot({
      path: file,
      omitBackground: true,
      clip: { x: PAD - edge, y: PAD - edge, width: SIZE + 2 * edge, height: SIZE + 2 * edge },
    });
    console.log(path.relative(process.cwd(), file), `${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  }
} finally {
  await browser.close();
}
