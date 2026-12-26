# UniBench company folder

Everything that shows who we are: the icon, the logo, how they move, the icon set, the colours and the share images. Orange on black.

![The UniBench logo: seven tiles light up in the shape of a U, then the name comes up letter by letter](animation/unibench-logo-reveal.gif)

## What to use where

| You need | Take |
|---|---|
| An app icon or a profile picture | [`icon/unibench-icon-1024.png`](icon/unibench-icon-1024.png), or a smaller size beside it |
| A browser tab icon | [`icon/favicon.ico`](icon/favicon.ico) |
| The mark by itself, no background | [`icon/unibench-mark.svg`](icon/unibench-mark.svg); on white, [`unibench-mark-on-light.svg`](icon/unibench-mark-on-light.svg) |
| One ink, for print or a stamp | [`icon/unibench-mark-black.svg`](icon/unibench-mark-black.svg), [`unibench-mark-white.svg`](icon/unibench-mark-white.svg) |
| The logo with the name | [`logo/unibench-logo.svg`](logo/unibench-logo.svg); on white, [`unibench-logo-on-light.svg`](logo/unibench-logo-on-light.svg) |
| The logo in a tall space | [`logo/unibench-logo-stacked.svg`](logo/unibench-logo-stacked.svg) |
| A link preview | [`social/unibench-share-1200x630.png`](social/unibench-share-1200x630.png) |
| A profile banner (X) | [`social/unibench-banner-1500x500.png`](social/unibench-banner-1500x500.png) |

Every logo is an SVG with a PNG beside it. The letters are outlines, so no font is needed.

## The icon

<img src="icon/unibench-icon-512.png" width="200" alt="The UniBench icon: a U of seven tiles, six orange and the top right one white" />

Seven tiles spell a **U**. Six are orange. **The top right one is always white-hot**: it is the one result the reader picked. If all seven are orange, it isn't our icon.

## The icon in motion

| Reveal | Loading |
|---|---|
| <img src="animation/unibench-icon-reveal.gif" width="200" alt="The tiles light one after the other" /> | <img src="animation/unibench-icon-loading.gif" width="200" alt="The tiles light and go out in a loop" /> |
| Plays once: a title, the end of a video | Repeats: something is on its way |

Each tile lights white-hot and cools to orange, in the order a pen writes the U. The last one stays white.

| Format | For |
|---|---|
| `.svg` | Web pages. Plays by itself and stands still for people who ask for less motion |
| `.lottie.json` | iPhone, Android and web apps, with a Lottie player |
| `.mp4` | Video editors, slides, posts |
| `.webm` | Video with a see-through background |
| `.gif` | Everywhere else |

## The icon set

![Twelve icons drawn in points of light](icon-set/animated/sheet.gif)

`score` `compare` `source` `gap` `search` `report`<br />
`check` `new` `coding` `science` `agents` `safety`

Drawn in round points, five by five, in the order of the logo's tiles. One point is white-hot. `gap` has none, because it stands for a score nobody reported. [`icon-set/`](icon-set) has the still ones and [`icon-set/animated/`](icon-set/animated) the moving ones. Show them at 24 px or a multiple of it, so the points stay sharp.

## The style

![Colours, headline, buttons, bars and icons on one sheet](style/style-sheet.png)

| Colour | Hex | For |
|---|---|---|
| Ground | `#050403` | The page. Always black |
| Ember | `#ff7a1a` | The company colour, and the one main button |
| White-hot | `#fff6e8` | The one thing that counts |
| Text | `#faf7f4` | Headlines. The second line is quiet, `#968e87` |

All of them are in [`style/colours.css`](style/colours.css) and [`style/colours.json`](style/colours.json). [`style/house.css`](style/house.css) has the whole look for a new page. Everything is set in one font, Inter, which is in [`style/fonts/`](style/fonts) with its open licence.

## Please do not

- round the tiles, tilt the icon, or add a glow, a shadow or a gradient to it;
- move the white tile, or colour a second one;
- put the icon on a photo or on orange;
- use it as a rating, or as a sign that we endorse a model.

The exact grid, spacing and smallest size are in [`docs/brand/README.md`](../docs/brand/README.md).

## Changing something

Every file comes from one script, so the icon can't drift apart between copies:

```sh
node scripts/build-company.mjs           # the drawings
node scripts/build-company.mjs --media   # also the PNG, GIF, MP4 and WebM files (needs ffmpeg)
node scripts/build-company.mjs --check   # fails if a drawing was changed by hand
```
