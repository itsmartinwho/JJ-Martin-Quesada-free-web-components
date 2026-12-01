# Corner coin

A coin for the corner of a page. At rest it is a still, engraved, monochrome disc. Hover it, press it or tab to it and it colours in and turns about its horizontal axis; let go and a spring settles it onto a face, never edge-on. It is the badge in the bottom-right corner of jjmartin.co, where pressing it opens a random essay and it keeps spinning until the essay is on screen. Plain HTML, CSS and JavaScript: `coin.css` and one ES module, `coin.js`, with no dependencies and no build.

Open `index.html` through any static server. From the repo root:

```
python3 -m http.server
# then http://localhost:8000/corner-coin/
```

On jjmartin.co (hover, spin, settle):

![The coin on jjmartin.co](screenshots/coin-jjmartin.gif)

The stand-in coin in this demo, large:

![The stand-in coin](screenshots/coin-demo.gif)

The faces here are drawn in code (an engraved grey coin and a bronze one, with a monogram). The site's own coin art is not included; pass your own images, see Options.

## How it moves

It is one CSS 3D element in both states. Two faces (front and back, so a half turn lands on the same picture) and five thin rim discs stacked through the thickness sit inside a body that rotates with `rotateX(var(--angle))`. Both pictures load with the page, so nothing mounts or resizes on hover: the colour picture simply fades in over the mono one in 360ms, the rim goes from grey to bronze, and the coin scales to 1.22.

While engaged, its speed comes up to 240 deg/s on a first-order lag (time constant 0.05s), so it is at speed almost at once. When it lets go, a critically damped spring pulls the angle onto a multiple of 180 degrees: forward onto the next face, or back onto the one it has only just passed (45 degrees' grace), whichever is shorter. Critically damped means it never rings and never overshoots. Each frame writes `--angle`, and `--shade`, `0.5 * (1 - |cos angle|)`: a black layer over each face that darkens it as it turns away, which is the whole lighting. The frame loop runs only while something is moving; at rest there is no `requestAnimationFrame`.

The press is the `pointerdown`, not the click, so it is turning before the finger lifts. A mouse spins on enter; a touch only on press, and a touch that turns into a scroll (`pointercancel`) lets go. Keyboard focus spins it, but a tap's focus does not (`:focus-visible`), or on a phone it would stay spinning.

## Physics

The `COIN` export, overridable per coin with the `physics` option:

| Key | Value | What it does |
| --- | --- | --- |
| `spin` | `240` | Degrees per second while engaged. |
| `spinUp` | `0.05` | Seconds: time constant of the spin reaching full speed. |
| `settle` | `11` | Natural frequency (rad/s) of the spring that settles it on leave. Within a couple of degrees of rest in about half a second. Higher is snappier. |
| `coast` | `4.5` | The softer spring an arrival coasts down on, about a second and a half. The target is a face at least 60 degrees ahead, so it slows into it without swinging past. |

## Use it

```html
<link rel="stylesheet" href="coin.css">
<script type="module">
  import { createCoin } from "./coin.js";

  // A link: pressing it spins the coin until the page goes.
  createCoin({ href: "/somewhere", label: "Discover something" });
</script>
```

Or run your own work behind it. A promise returned from `onPress` makes the coin spin until it settles, then coast onto a face:

```js
const coin = createCoin({
  onPress: () => fetch("/api/next").then((r) => r.json()).then(show),
});
```

The same, by hand, from anywhere: `coin.spinWhile(promise)`, or `coin.travel()` when the wait starts and `coin.arrive()` when it is over (this is the site's route change). `createCoin` returns `{ el, press(), release(), travel(), arrive(), spinWhile(promise), destroy() }`. `release()` does nothing while travelling.

## Options

| Option | Default | What it sets |
| --- | --- | --- |
| `parent` | `document.body` | Where the coin goes. |
| `href` | none | Makes it an `<a>`. Pressing it keeps it spinning while the page leaves. Without it, it is a `<button>`. |
| `onPress` | none | `(event, coin) => void \| Promise`. |
| `mono`, `colour` | drawn in code | URLs of your two faces (square, any image; they are cropped to a circle). Make them the same composition, so the fade reads as the coin colouring in. |
| `letter` | `"M"` | The monogram on the stand-in faces. |
| `label` | `"Coin"` | Accessible name. The faces are hidden from screen readers. |
| `fixed` | `true` | In the corner. `false` puts it in the flow, for a coin of any size. |
| `size`, `depth` | 62px, 3px | Set `--coin-size` and `--coin-depth` (45px and 2.4px under 700px wide). |
| `reducedMotion` | `"respect"` | See below. |
| `physics` | `COIN` | Overrides for the table above. |

In CSS, on `:root` or on the coin: `--coin-size`, `--coin-depth`, `--coin-right` and `--coin-bottom` (its distance from the corner), `--coin-perspective` (6.77 times the size, 420px at 62px) and `--coin-ink` (the focus ring).

## Reduced motion

On jjmartin.co the coin does not have a rule of its own. `coin.js` makes one: with `prefers-reduced-motion: reduce` the coin still colours in, scales and shows its bronze rim on engage, but never turns, and `spinWhile` leaves it face-on. Pass `reducedMotion: "ignore"` to always turn.

MIT licence, see `../LICENSE`.
