# Pressed contact

A coin blind-embossed into coloured paper beside a contact form. The fields are wells sunk into the paper, the send button is a plate raised from it, the labels are raised letters, and the profile links are pressed in below. No ink and no white boxes: everything is the paper's own colour with light on it from the upper left. It is the design of jjmartin.co's /contact page, which is also the home page's last card. Plain HTML, CSS and one classic script, with no build and no dependencies.

Open `index.html` through any static server. From the repo root:

```
python3 -m http.server
# then http://localhost:8000/pressed-contact/
```

![The page on jjmartin.co](screenshots/contact-jjmartin.jpg)

The page above is the real one, with JJ's own coin. This folder ships a stand-in mark (a disc with a rosette) in its place, which looks like this:

![The demo](screenshots/contact-demo.jpg)

The three papers, as they look on the site:

![Oxblood, rust and white](screenshots/contact-jjmartin-papers.jpg)

And on a phone, where the mark stacks above the form:

<img src="screenshots/contact-jjmartin-phone.jpg" alt="The page on a phone" width="390">

## Use it

Copy `contact.css` and `contact.js` and put the card's markup from `index.html` on your page (everything inside `<main class="pc">`, minus the demo's switch bar):

```html
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Aboreto&family=Cormorant+Garamond:wght@400;500&family=EB+Garamond:ital,wght@0,400;1,400&display=swap">
<link rel="stylesheet" href="contact.css">

<main class="pc" data-pressed-contact data-paper="oxblood" data-endpoint="https://formspree.io/f/your-form">
  …
</main>

<script src="contact.js"></script>
```

Every `[data-pressed-contact]` is mounted on load; `PressedContact.mount(el)` mounts one you add later.

### The form

It posts JSON `{ "name", "email", "message" }` (the form's fields, by `name`) to `data-endpoint`. That is what Formspree takes, and anything else that accepts JSON will do. Add fields by adding markup with a `name`: they are all sent.

- The states are sending (the plate goes down and says "Sending"), sent (the form gives way to a confirmation and a "Send another" button) and error (one plain sentence under the plate, which does not move the card).
- With no `data-endpoint`, a send only simulates the states and sends nothing: that is the demo's mode. `data-demo="error"` makes the simulated send fail.
- `data-error-text` and `data-sending-word` change the two sentences. The card also fires `pressedcontact:sent` and `pressedcontact:error` events.
- Inputs are 16px or larger, so iOS does not zoom on focus. Focus sinks a well further and rings it thinly. The focus moves to the confirmation and back, for a keyboard reader.

### The paper

Everything on the card derives from a few custom properties on `.pc`. Three papers are set by `data-paper`: `oxblood` (the default), `rust` and `white`.

| Token | What it is |
| --- | --- |
| `--paper` | The paper, and what a raised letter is made of. |
| `--umbra` | What turns from the light, as an `r g b` triplet: the shade. |
| `--light` | What turns to the light, as a triplet. |
| `--lit` | How strongly the light shows. 1 on a pale paper, about 0.5 on a dark one, where an emboss reads more by its lit edge than by its shade. |
| `--ink` | What is typed, the focus ring and the error. |
| `--fill` | How much ink the profile links have in their fill. |

For your own paper, write a block like the existing ones: `.pc[data-paper="mine"] { --paper: #20324a; --umbra: 0 6 20; --light: 150 190 255; --lit: 0.5; --ink: #e6eefb; --fill: 22%; color-scheme: dark; }`. Start from a dark paper's shade near black and its light a tint of the paper; on white the light has nowhere to go, so the emboss is its shade alone.

Other settings, also on `.pc`: `--pc-caps`, `--pc-serif` and `--pc-display` (the three faces: Aboreto for every capital, EB Garamond for what is typed, Cormorant Garamond for names, which this piece barely uses) and `--pc-top`, the room kept clear above the content for a nav. The card is `max(100svh, 38rem)` tall by default and sizes itself by its container, so give it a definite height of your own if you want another.

### Phones

Below 44rem of card width the mark stacks above the form, the form's gaps and wells tighten, and on a phone short enough to crowd the top the mark gives up the rest of the height. Below 22rem the four links tighten so they stay on one line. All of it is container queries on the card, so it follows the card's size, not the window's.

### The profile links

The four words under the form are raised letters with a little ink in the fill. Reached (hover, press or keyboard focus) a word is pressed in, as the plate goes down, and a groove opens under it. Replace the list with yours.

## The embossed mark

The mark is an inline `<svg>` in `.pc__emblem`. `contact.js` presses it into the paper with an SVG lighting filter, live, so any monochrome SVG works: put your own in its place. Only its alpha is used, so its colour does not matter, and it needs a `viewBox`. The stand-in is a disc with a ring, a rim of ticks and a rosette cut out of it with a mask.

How the filter works, in `emboss(svg)`:

1. The shape's alpha, softened by a small blur (so fine hatching turns into grooves), is a height map.
2. `feDiffuseLighting` lights that surface with a distant light from the upper left (azimuth 225, elevation 46). A flat surface reads a fixed brightness, and that is the dead point: where the surface is flat, nothing is drawn and the paper shows through as it is.
3. Where the surface turns from the light, one colour matrix turns the shortfall into an alpha of the paper's `--umbra`. Where it turns to the light, another turns the excess into an alpha of `--light`, times `--lit`.
4. The two merge over nothing. The result is only shade and light, with the paper under it, which is what makes it look pressed rather than printed.

The tokens are read from the card's computed style, so the mark follows the paper. Change `data-paper` and it updates by itself; if you set the tokens some other way, call `root.__pressedContact.refresh()`. `emboss(svg, { relief: "sunk" })` (or `data-relief="sunk"` on the `<svg>`) cuts the shape into the paper instead of raising it. The constants (the blur, the relief's height, the light, the gains) are `EMBOSS` at the top of `contact.js`.

### Bake it, for speed

A browser draws a lighting filter on the CPU: a blur, a lighting pass and two colour passes over the mark's pixels. On a laptop that is a few milliseconds; on a phone it is far more, and it lands in the frame the card first shows. The picture never changes, so you can draw it once and ship an image. `bake-coin.mjs` does that:

```
npm i -D playwright
node bake-coin.mjs my-mark.svg --size 512
```

It renders the live filter in headless Chrome at twice the size the mark is shown at, for each paper in `contact.css`, and writes `coin-oxblood.png`, `coin-rust.png` and `coin-white.png`: the shade and the light alone, with alpha, over nothing. Swap the inline `<svg>` for the one that fits the card's paper:

```html
<span class="pc__emblem"><img class="pc__engraving" src="coin-oxblood.png" alt=""></span>
```

`.pc__engraving` is the mark's box and a sixteenth of it past every side, where the rim is lit and shaded. A baked coin belongs to one paper: bake again when the mark or a paper's tokens change. (On jjmartin.co the coin is baked as a lossless WebP, a few hundred KB, from the site's own copy of this script.)

## What is in the folder

| File | What it is |
| --- | --- |
| `index.html` | The demo: the card, and switches for the paper and for what a send does. |
| `contact.css` | The papers, the card and everything on it. |
| `contact.js` | `emboss()` and the form. |
| `bake-coin.mjs` | Bakes your mark to one image per paper. |

The screenshots of jjmartin.co show the site's own coin; it is not in this folder.

MIT licence, see `../LICENSE`.
