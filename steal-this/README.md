# steal-this

Part of [JJ-Martin-Quesada-free-web-components](../README.md). Like the desktop hero, this one is React with a Next.js demo rather than a plain-JavaScript module. Paths below are relative to this folder.

A page that lists repos as relics burning under an eclipse. Black mountains stand against a vermilion sun, and as the reader goes down the page a moon covers it, until it is a black disc in a red corona. In front of the mountains each repo has a god of its own, built in three.js, with its name in smoke type beside it. This is the page as it stands on [jjmartin.co/steal-this](https://jjmartin.co/steal-this), with the site's nav and footer left out.

![Down the page on jjmartin.co: each relic in turn as the eclipse closes](screenshots/steal-this-scroll.gif)

![The eclipse at the top of the page, the Listener and its staff](screenshots/eclipse.jpg)

Each relic, moving:

<p>
  <img src="screenshots/listener.gif" width="49%" alt="The Listener writing its ring of burning ink over the healer's staff" />
  <img src="screenshots/janus.gif" width="49%" alt="Janus: a black ovoid split in two, a face on either half" />
  <img src="screenshots/eye.gif" width="49%" alt="An eye engraved in gold, a galaxy for its iris" />
  <img src="screenshots/island.gif" width="49%" alt="A floating island with a walk-up, a bare tree and a waterfall" />
  <img src="screenshots/kings.gif" width="49%" alt="Two colossal kings at the screen's edges, swords raised" />
  <img src="screenshots/masks.gif" width="49%" alt="A great black mask, lesser masks circling it" />
  <img src="screenshots/proteus.gif" width="49%" alt="Proteus unwound into a leaning helix of cards" />
</p>

<p>
  <img src="screenshots/phone-listener.jpg" width="24%" alt="The Listener on a phone" />
  <img src="screenshots/phone-eye.jpg" width="24%" alt="The eye on a phone" />
  <img src="screenshots/phone-kings.jpg" width="24%" alt="The kings on a phone, their swords crossed" />
  <img src="screenshots/phone-proteus.jpg" width="24%" alt="Proteus as a bust of small plates on a phone" />
</p>

## The pantheon

Each relic is a god for what its repo does, never a picture of the thing itself. They are made in different styles but of the same few materials: a glossy black, a matte black for what they stand on, one vermilion (`#ff5124`) as light, and white-hot for a core. Embers circle every one. Each moves on its own, answers the pointer, and flares when its row is hovered or focused (on a phone, when it is in the middle of the screen).

| Relic | What it is |
|---|---|
| `listener` | A ring of burning ink written round from the top, as in Arrival. It hangs whole, goes to smoke, and the next is begun. It crowns a staff with a serpent of the same ink coiled up it. A small cloaked figure stands before it. |
| `janus` | A smooth black ovoid with a face on either side, split down the middle. Every so often the halves are thrown apart, molten inside. |
| `eye` | An eye at the scale of worlds, engraved in fine gold. Its iris is a spiral galaxy, its pupil a black hole with a real opening. Scrolled past, it comes forward and grows until its pupil is the screen. |
| `isle` | Black strata with lanterns on vines, a waterfall off the edge, a walk-up whose windows burn and go dark, a bare tree with embers for buds, crows. |
| `kings` | Two colossal figures at the screen's edges, after the 1930s' monuments. The scroll raises their swords. They are carved as one distance field and meshed in web workers. |
| `masks` | A great black mask with eight lesser masks on a ring. Each speaks as it comes to the front, and its verdict shows. |
| `proteus` | A bust of 3,000 small plates that unwinds into a helix of cards, pours down as burning pixels, and gathers again. |
| `shell` | A black lens on its edge over the mist, for a repo without a relic. |

Behind them, the ground is the eclipse (one fragment shader: the sun, three ranges of mountains trucking at their own speeds, red mist, a black lake of glints) fused with a scene of plates, a back wall of type and afterimage trails. Every dial of that scene is drawn from a seed. `?ground=eclipse|void|fusion` picks a ground (`fusion` is the default) and `?seed=<n>` pins its seed.

The play mark in the top-right corner plays the end of Mahler's Second. The recordings are streamed from YouTube and Spotify, and nothing is asked of either until the mark is pressed.

## Run the demo

```bash
cd steal-this
npm install
npm run dev
```

Then open http://localhost:3000. `app/repos.ts` is the list: each entry has a title, a line, its code and live links, and the `relic` that stands for it. Edit that list to make the page yours.

`?rlt=<s>` freezes the clock, for stills.

## What's in it

- `src/components/relics/Relics.tsx` is the page: a plain list of links that the canvases follow. Without hardware WebGL the page is a CSS eclipse with a glow on each relic's spot.
- `scene.ts` makes two canvases after the first paint, so three.js is never in the server bundle. The ground is fixed behind. The relics' canvas travels with the page and is only re-anchored near its overscan's edge.
- `pieces/` has one relic to a file, built with the shared materials and particles in `kit.ts`. `solid.ts` meshes a distance field with surface nets, for the kings.
- `landscape.ts` is the eclipse. `grounds/` holds the three grounds. `src/scene/` is the plate and wall system they borrow from the site's essay pages.
- `quality.ts` and `governor.ts` are a ladder of five quality levels, started from the GPU's name and stepped by measured frame times, so a weak laptop GPU still gets a smooth page.
- Reduced motion gets one still, redrawn on scroll so the relics stay on their links.

To add a relic: a file in `pieces/` that returns a group about one unit across, facing +z, and an `update(t, engaged, look, frame)`. Then a case in `artifacts.ts` and an entry in `relics.ts`.

## Credits

- The relics take ideas from Virgilio Villoresi's Babele Fantasma, the ink rings and the shell of Arrival, the Argonath, and Juan de Ávalos's colossi. None of their imagery is included.
- The music is Zubin Mehta's recordings of the end of Mahler's Second, streamed from their publishers (medici.tv on YouTube, and Spotify's preview). Nothing of them is in the repository.
- Designed and built for [jjmartin.co](https://jjmartin.co) by José Martín Quesada ([@itsmartinwho](https://github.com/itsmartinwho)).

## License

[MIT](../LICENSE), the same as the rest of the repository.
