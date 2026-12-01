# Glass nav

The floating glass navigation bar of jjmartin.co, as a piece you can drop into any page. A rounded pane of blurred glass whose ink and tone follow whatever is behind it: white words on smoked glass over a dark picture, dark words on clear glass over a light one. Plain HTML, CSS and JavaScript, no build step and no dependencies. `nav.css` is the glass, `nav.js` builds the bar and does the reading.

Open `index.html` through any static server. From the repo root:

```
python3 -m http.server
# then http://localhost:8000/glass-nav/
```

![The bar over a dark half and a light half of the demo page](screenshots/nav-demo.jpg)

On jjmartin.co, going down /press past light and dark pictures, then hovering "Get in touch":

![The real bar on jjmartin.co](screenshots/nav-jjmartin.gif)

And the menu on a phone:

![The real menu on a phone](screenshots/nav-mobile-jjmartin.gif)

## How it works

**The glass.** Four layers stacked inside a pill, each inheriting its radius: a 5px backdrop blur with a small lift in colour, a hairline rim lit only from the bottom-left corner (a gradient cut to a ring by a mask, so it falls off instead of stopping at a join), a pale tint with a highlight from the left, and a soft inner shine. The bar casts a `box-shadow`, never a `filter`: a filter would make the bar a backdrop root and its glass would blur nothing. In `nav.css` the prefixed `-webkit-backdrop-filter` comes before the unprefixed one, always. In the other order the CSS build can drop the unprefixed one, and the glass blurs in Safari and not in Chrome.

**Ink.** Nothing is inferred from pixels. A dark surface declares `--nav-ink: light` in its CSS. Custom properties inherit, so `nav.js` reads the property off the topmost element under a point (`document.elementsFromPoint`, skipping the nav itself), and gets the nearest declaration. A surface that declares nothing is a light one and keeps dark ink. Each group (wordmark, links, actions, and each row of the open menu) reads its own point, because side by side under the bar they can sit on different surfaces.

**Tone.** When most of the bar's groups read light ink the glass goes smoked: a faint dark pane in place of the white fill, a rim cut to a hairline, hardly any shine, and blur without the lift in colour. The open menu is a second pane and takes its own tone from its own rows. Both ease over 220ms.

**Compact.** After 36px of scroll the bar is smaller and sits higher.

**The button.** A glass pill of its own, over a beam travelling its border on hover or focus: three layers (an inner glow, a stroke, a blurred bloom) on two spans, in a monochrome palette, spun by an animated `@property` angle and paused until the pointer arrives.

**The commit chip.** Optional. The latest commits of a public GitHub repo, one at a time, a new one every five seconds. Its place in the bar is held from the first paint so nothing shifts when it loads. GitHub allows 60 anonymous requests an hour, so the result is kept in `localStorage` for 15 minutes and shown stale rather than not at all. With a `fallback` it shows that when GitHub does not answer. It is hidden under 1025px.

**On a phone.** Under 821px the links fold into a burger. The menu opens under the bar as the same glass with a deeper blur, because it is rows of type over a page. It closes on Escape, on a tap outside the nav, on scrolling more than 12px from where it opened, on choosing a link, and when the window grows to desktop width.

Under reduced motion the bar's transitions and the beam stop.

## Use it

```html
<link rel="stylesheet" href="nav.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500&display=swap">

<header data-glass-nav></header>
<script type="module" src="nav.js"></script>
```

With options, either as JSON on the attribute, or by calling it:

```html
<header id="nav"></header>
<script type="module">
  import { mountNav } from "./nav.js";
  const nav = mountNav(document.getElementById("nav"), {
    name: "ada lovelace",
    cta: { href: "/contact", label: "Say hello" },
    github: { repo: "your-name/your-repo" },
  });
  // nav.update()  read the ink again (after you move content under the bar)
  // nav.close()   close the menu
  // nav.destroy() take it down
</script>
```

The bar is `position: fixed` at the top, so leave room for it: its first section needs about 100px of top padding.

### Make a surface dark

Anything the bar passes over that is dark, a colour, a gradient or a photograph, says so:

```css
.hero, .gallery-photo, footer { --nav-ink: light; }
```

It inherits, so put it on the container. That is all the bar needs to know. For a photograph with a dark and a light half, declare it on the dark half only.

## Options

| Option | Default | What it sets |
| --- | --- | --- |
| `name` | `"your name"` | The wordmark, shown in lowercase. |
| `home` | `"#top"` | Where the wordmark and mark go. |
| `mark` | A small round SVG | The mark beside the name, as an HTML string drawn in `currentColor`. `""` for none. |
| `links` | Work, Writing, Press, About | `[{ href, label }]`, shown in lowercase. |
| `cta` | `{ href: "#contact", label: "Get in touch" }` | The glass button with the beam. `null` for none. |
| `socials` | `[]` | `[{ href, label }]`, in a row under the links in the open menu. |
| `github` | `null` | The commit chip: `{ repo: "owner/name", branch: "main", fallback: [{ sha, date, url, branch }] }`. Leave `repo` out for the fallback alone. `null` for no chip. |
| `compactAfter` | `36` | Scroll distance in px before the bar shrinks. |
| `label` | `"Primary navigation"` | The nav's `aria-label`. |
| `firstInk` | `"dark"` | The ink to guess before the first read: `"light"` if your page opens on a dark surface. |

The look is tokens on `.glass-nav-shell` at the top of `nav.css`: `--gutter` (the distance from the screen's edge to the bar, 16 to 36px), `--glass-nav-display` (the face, Cormorant Garamond), and the ink colours `--foreground`, `--muted`, `--muted-dark`. The bar's other sizes and the glass layers are plain rules to edit.

The beam on the button takes `data-beam="dark"` when the button sits over a dark surface, and `nav.js` sets it. The site did not, and over dark its beam is faint.

## Where it came from

It is jjmartin.co's own nav, as the site has it. The wordmark, links and mark here are stand-ins, and the site's own face for the wordmark is the same Cormorant Garamond.

The beam is a port of border-beam's small rotate preset in its monochrome palette.

MIT licence, see `../LICENSE`.
