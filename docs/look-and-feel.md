# Look and feel

A cartoon sketchbook. Two rules decide how anything new should look:

- **The page is painted, the props are inked.** Page surfaces (canvas, chalkboard, cork, wood) are soft textures, like the background plate of a cartoon. Everything on them (notes, cards, tabs, pins, tape) is cel shaded: one outline, flat colour, one hard-edged shade, one hard cast shadow, lit from the top left. The default ink is soft: a thin pencil-brown line over a real, blurred shadow. No masks or blend modes on props.
- **Motion answers someone.** The home title drops in once, and a page's own entrance plays only when the visit starts there. Everything else moves because somebody tapped it.

## Tokens

`app/globals.css` holds the ink: `--cel-line` (colour) and `--cel-w` (width) of the outline, `--cel-cast` and `--cel-reach` (colour and length of the hard shadow), `--cel-drop` (the soft shadow under it), `--cel-band` and `--cel-shade` (the hard shade), and the shadows built from them: `--shadow-note`, `--shadow-sticker` and `--shadow-polaroid`. `html[data-ink]` swaps the whole set, so write outlines as multiples of `--cel-w` and never as fixed pixels. Timings are `--dur-*` and easings `--ease-*`. A note gets the whole treatment from the `note-material` or `sheet-material` class in `app/look.css`.

## Motion

| File | What it owns |
|---|---|
| `app/motion.css` | Every shared entrance and exit (one `enter` / `leave` keyframe pair, driven by `--from` and `--to`), the page turn, hover and press answers, and the reduced-motion rules |
| `components/ui/Presence.tsx` | Keeps a leaving element mounted until its exit ends |
| `lib/fasteners.ts` | How a pin, a strip of tape or a binder clip lets go and takes hold again |
| `lib/flight.ts` | `fly`: a card growing open into its sheet and back. `flip`: a card turning over in the air, with the sheet as its back |
| `components/home/hero-title.css` | The title drop, and the hop it does on later visits |
| `components/ui/word-art.css` | How the other page titles look and arrive |

Animate only `transform`, `translate`, `rotate`, `scale` and `opacity`, so motion stays smooth while the main thread is busy.

**Page turns.** `RouteLink` marks a pending trip and its direction (`lib/pageTurn.ts`). The current page starts leaving on the tap, which hides the time the next page takes to render; the next page lands from the side it came from. The View Transitions API was tried and measured at 6x CPU slowdown: its snapshots added about a second of style work per tap, so it is not used for navigation.

**Opening a note.** The fastener lets go in plain view, then the note leaves and the room dims. With `fly` the card's face stays opaque over the sheet until the sheet has replaced it. With `flip` (the experience photos) the two sides swap while they are edge-on, so nothing is stretched or cross-faded; a wide photo turns head over heels and a tall one like a page, which keeps the edges the same length. Reduced motion fades instead.

**Torn sheets.** An open sheet starts with `<TornPaper />` (`components/ui/TornPaper.tsx`) and has the `torn-sheet` class. Its outline is a generated `clip-path` whose points sit at fractions of each side but dip in by fixed pixels, so the tear fits any size without stretching and costs three flat fills. Content is never clipped.

A sheet is never wider than the screen, and the back of a photo is never taller: its writing scrolls inside it and the close button stays put.

**Small answers.** `.press` squashes a control under the finger, `.wiggle` shakes its icon on hover, and switches stretch as they cross. All three are in `app/motion.css`.

## Sound

`lib/soundManager.ts` synthesizes every cue; nothing is downloaded. Fastener cues (`pin-*`, `tape-*`, `clip-*`) are timed to the keyframes in `lib/fasteners.ts`, so change them together. A cue marked `layer` plays over others instead of cutting them off.

## Words

A project tile shows one `hook` (`lib/projects.ts`) and an experience photo one `impact` line (`lib/experienceTimeline.ts`): why anyone would open it, complete, never cut off with an ellipsis. Numbers and detail wait until it is open.

## Preferences

Settings > Customization stores these with the other site prefs (`dhruv-admin-prefs` in localStorage) and mirrors them onto `<html data-*>` before first paint, so switching never flashes.

| Setting | `<html>` attribute | Options (default first) |
|---|---|---|
| Paper stock | `data-paper-stock` | Cream, Blueprint, Kraft, Sage |
| Page in light mode | `data-surface` | Canvas, Drawing paper, Graph |
| Page in dark mode | `data-chalkboard` | Greenboard, Blackboard, Slate |
| Cartoon ink | `data-ink` | Soft, Bold, None (shown as Off) |
| Doodles and props | `data-decor` | Lots, Some, None |

Paper grain, tape, sketch outlines and motion are toggles. The theme defaults to dark (the green chalkboard). Old `/settings#look` and `#appearance` links open the drawer.

`lib/lookPrefs.ts` is the table behind the store, the boot script (`lib/lookBoot.ts`, which also preloads first-paint textures), the attributes and the Settings controls. The first option of each list is the default. To add an option, add it there, label it in `LOOK_CHOICES` (`components/SettingsPanel.tsx`) and write its CSS.

## Assets

- **Home title:** `scripts/build-hero-letters.py` redraws Titan One (SIL Open Font License) with a slightly unsteady hand into the outlines in `components/home/heroLetters.json`. `hero-title.css` renders them as hatched chalk on the board and as pen and marker on paper. No display font is downloaded.
- **Page titles:** `components/ui/WordArt.tsx` sets each page's title in one hand-drawn alphabet and a material that suits the page: cut paper (projects), blueprint (notes), sticky notes (guestbook), stickers, notebook paper (chat), a label strip (settings) and marker (about). Each arrives once in under a second. The font holds only the letters in use (3 KB); add new ones to `TITLES` in `scripts/build-title-font.py` and run it.
- **Project cards:** `torn-soft-*`, `torn-card-*` (bold) and `torn-plain-*` (off) are whole cards drawn as nine-slice `border-image` files, one set per ink strength, so a card costs one small image and no mask. Only the set in use is downloaded.
- **Textures:** see [textures](textures.md). A texture downloads only once a rule that uses it matches.
