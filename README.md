# JJ-Martin-Quesada-free-web-components

Animations, components and page designs from [jjmartin.co](https://jjmartin.co), free to reuse.

Some are pieces JJ designed for his site and then cut, in October 2026: most from the home page, and the grid that sat behind the rest of it. The others are still on the site: its glass navbar, the coin in its corner, its contact page and its /steal-this page. The animations are small modules in plain JavaScript, and so are the navbar, the coin and the contact page. Each comes with a demo page. The desktop hero and the relics are React with Next.js demos. The demos use stand-in pictures made in code, so there is nothing to download and none of the site's own imagery in them. The recordings below show each piece as it ran on jjmartin.co. Take what is useful.

## What is here

### [floating-marks](floating-marks/)

A few marks cross a hero picture while a figure stands in it. Spheres, coins, an orbit, a deck of plates and a quiet index.

[![Floating marks: the company marks as spheres rising past JJ on jjmartin.co](floating-marks/screenshots/spheres-jjmartin.gif)](floating-marks/)

### [figure-to-sprite](figure-to-sprite/)

A picture turns to type, and the type to a 1-bit sprite that plays on in the rain. Three ways across (erosion, rain, retype) and four palettes.

[![Figure to sprite: JJ retyped into a kitten in the rain on jjmartin.co](figure-to-sprite/screenshots/retype-jjmartin.gif)](figure-to-sprite/)

### [card-transitions](card-transitions/)

Five ways to move between full-screen cards on one scroll. The helix is the one that shipped; calm, ribbon, crate and sheets are the options it was chosen from.

[![Card transitions: the helix between the home page's cards on jjmartin.co](card-transitions/screenshots/helix-jjmartin.gif)](card-transitions/)

### [bulging-grid](bulging-grid/)

A hairline grid that bulges under the pointer and under three slow swells that drift and breathe. The background of the site's blog, press and contact pages.

[![Bulging grid](bulging-grid/screenshots/grid.gif)](bulging-grid/)

### [desktop-hero](desktop-hero/)

A React hero dressed as a desktop: a wallpaper under fluted glass, a cut-out figure, posts as files and a dock, and on a phone an iOS-style home screen.

[![Desktop hero on jjmartin.co](desktop-hero/docs/hero-jjmartin.gif)](desktop-hero/)

### [steal-this](steal-this/)

Repos as relics burning under an eclipse: black mountains, a red corona, and a god for each repo in three.js. The design of the site's /steal-this page.

[![Steal this on jjmartin.co](steal-this/screenshots/steal-this-scroll.gif)](steal-this/)

### [glass-nav](glass-nav/)

The site's floating navbar: a pane of blurred glass whose ink and tone follow whatever is behind it, a beam round its button, and a glass menu on a phone.

[![Glass nav on jjmartin.co](glass-nav/screenshots/nav-jjmartin.gif)](glass-nav/)

### [corner-coin](corner-coin/)

The coin in the bottom-right corner of the site. Engraved and still at rest; hovered or pressed it colours in and spins, and a spring settles it face-on.

[![Corner coin on jjmartin.co](corner-coin/screenshots/coin-jjmartin.gif)](corner-coin/)

### [pressed-contact](pressed-contact/)

The site's contact page: a coin blind-embossed into coloured paper beside a form of debossed wells and a raised send plate.

[![Pressed contact on jjmartin.co](pressed-contact/screenshots/contact-jjmartin.jpg)](pressed-contact/)

Each folder has its own README with the pieces, their options and where they came from.

## Run it

The animations have no build step and nothing to install. Any static server will do:

```
python3 -m http.server
```

Then open `http://localhost:8000/`. The demo pages need a server because they load ES modules. The navbar, the coin and the contact page are the same: open `glass-nav/`, `corner-coin/` or `pressed-contact/`, and each folder's README says how to use it in your own page.

Pages load Aboreto, Cormorant Garamond and EB Garamond from Google Fonts. Everything else is in the repo.

The desktop hero and the relics are the exception. They are React with Next.js demos, so they need Node and an install:

```
cd desktop-hero && npm install && npm run dev
```

```
cd steal-this && npm install && npm run dev
```

Then open `http://localhost:3000/`.

## Use a piece in your own page

This is for the plain-JavaScript pieces. Each is a module that exports `sketches = { name: async (env) => sketch }`. `shared/runtime.js` mounts them, runs their frames only while they are on screen, and draws the controls:

```html
<link rel="stylesheet" href="shared/stage.css">
<div class="stage" data-sketch="./floating-marks/coins.js#coins"></div>
<script type="module" src="shared/runtime.js"></script>
```

What a factory gets, `env`:

- `stage`: the element to draw into.
- `canvas(type)`: a canvas filling the stage at the device's density, as `{ canvas, ctx, w, h, dpr }`.
- `img(src)`: a promise of an image.
- `settings`: the state of the page's toggles.
- `reduced`: whether the reader asked for reduced motion.

What it returns: a sketch with `render(u, time, dt)`, where `u` runs 0 to 1 over `duration` seconds (a loop), or for the scroll pieces `render(s)` with `s` the scroll in screens, plus an optional `resize(w, h)`.

To use one without the runtime, import the module, call `sketches.name(env)` with an `env` of your own, and call `render` from your own loop. The header of `shared/runtime.js` is the full contract.

The pictures the pieces draw over (the figure, the marks, the cards) are in each group's `placeholders.js`. Swap that file for your own and the pieces follow.

The desktop hero is used as a React component instead: copy `desktop-hero/src/hero/` into your project and see its [README](desktop-hero/README.md) for the props.

## Credits

The pieces are reworkings of ideas, not copies of anyone's code:

- 100k.studio's floating balls, for the spheres.
- Unveil's stacked records, for the deck, the crate and the helix's stations, and its filter bar, for the index.
- Simon Rogers' ribbon (loadmo.re), for the ribbon and the helix.
- Bureau Cool's orbit tile, for the orbit.
- The split-flap departure board, for the retype.
- YUDHO's "I will survive" inspired the idea of a sprite in the rain. None of its art is in the code; the recordings from jjmartin.co show the kitten from it, as the site did, credited there.
- border-beam's small rotate preset, for the beam round the navbar's button.

The relics on /steal-this take ideas from Virgilio Villoresi's Babele Fantasma, Arrival, the Argonath and Juan de Ávalos's colossi; none of their imagery is included. Its music is streamed, never copied.

The desktop hero uses [Paper Design's shaders](https://github.com/paper-design/shaders) (Apache-2.0) for its fluted glass, as a dependency. Its post icons port the shader's contour flute to a 2D canvas.

## Licence

MIT, see [LICENSE](LICENSE). It covers the whole repo, except what jjmartin.co's own recordings and screenshots show: JJ's portrait, his writing, his coin and his companies' marks (the files named `*-jjmartin.*`, and those in `desktop-hero/docs/` and `steal-this/screenshots/`). Those are pictures of the site, not assets to reuse, and none of the underlying files are in the repo.

By José (JJ) Martín Quesada, [@itsmartinwho](https://github.com/itsmartinwho).
