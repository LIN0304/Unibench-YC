# The UniBench mark

Seven square tiles on a three by three grid spell a **U**. One tile is one benchmark result. The last tile, at the top right, is white-hot: it is the result the reader picked.

The mark says what the product does (many results on one grid, one of them chosen with its conditions in view), and it is made of the same parts as the interface: ember for a lit mark, the white-hot head of a meter for the one that counts, whole pixels, square corners. The cursor's cream stays out of it, because in the interface cream always means "you are here".

The ready-made files (logo with the name, animations, icon set, colours, share images) are in the [company folder](../../company/README.md). This page is the drawing rules behind them.

## Files

`node scripts/build-brand.mjs` writes every file from one definition; `--check` fails when one differs, and `tests/brand.test.ts` runs that check.

| File | Use |
|---|---|
| `docs/brand/mark.svg` | The mark on a dark ground |
| `docs/brand/mark-on-light.svg` | The mark on white or paper |
| `docs/brand/mark-one-colour.svg` | One ink (`currentColor`): print, stamps, engraving |
| `public/favicon.svg` | Browser tab |
| `public/apple-touch-icon.png` (180 px) | iPhone and iPad home screen |
| `public/icon-192.png`, `public/icon-512.png` | Android home screen (`public/site.webmanifest`), store and social avatars |

In the app the mark is `src/components/BrandMark.tsx`; in Frontier Pulse it is the same seven tiles in `public/continuum/integration.js`.

## Drawing it

- **Grid.** A tile is 4 units, the gap 1 unit, the mark 14 by 14. Draw it at sizes where a unit is a whole number of pixels: 14, 28, 42, 56. In between, the tiles come out uneven.
- **Colours.** On dark `#0e0804`: tiles `#ff7a1a`, picked tile `#fff6e8`. On white: tiles `#c94f06`, picked tile `#7a2f03`.
- **Clear space.** One tile (4 units) on every side.
- **Smallest size.** 14 px on screen. Below that, write the name.
- **With the name.** The mark, a gap of half its width, then `UniBench` in IBM Plex Mono 700, capital U and B, about two thirds of the mark's height for the capitals.
- **Unlit tiles.** The home-screen and avatar files show the two empty places as faint tiles (`#3d2110`), so the grid reads on a plain square. Nowhere else: beside the name, or under 40 px, the U closes up.

## Motion

The tiles light in the order of the pen: down the left side, along the bottom, up the right, the white-hot tile last. Three places only: once when the app loads, once when the pointer reaches the mark, and in a loop on the loading screen, where the loop ends when the page is ready. With reduced motion the finished mark is simply there.

## Please do not

- round the tiles, tilt the mark, or add a glow, a shadow or a gradient;
- move the white-hot tile, or give more than one tile that colour;
- set the mark on a photograph or on ember;
- use it as a rating, a badge or a sign that UniBench endorses a model.
