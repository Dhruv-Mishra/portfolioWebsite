# Look and feel

A cartoon sketchbook. Two rules decide how anything new should look:

- **The page is painted, the props are inked.** Page surfaces (canvas, chalkboard, cork, wood) are soft textures, like the background plate of a cartoon. Everything on them (notes, cards, tabs, pins, tape, the title) is cel shaded: one ink outline, flat colour, one hard-edged shade, one hard cast shadow, lit from the top left. No blurred shadows, gradients that fade, masks or blend modes on props.
- **Motion answers someone.** The home title drops in once, and a page's own entrance plays only when the visit starts there. Everything else moves because somebody tapped it.

## Tokens

`app/globals.css` holds `--cel-line` (ink), `--cel-cast` (cast shadow), `--cel-shade` (the hard shade), and the shadows built from them: `--shadow-note`, `--shadow-sticker` and `--shadow-polaroid`. Timings are `--dur-*` and easings `--ease-*`. A note gets the whole treatment from the `note-material` or `sheet-material` class in `app/look.css`.

## Motion

| File | What it owns |
|---|---|
| `app/motion.css` | Every shared entrance and exit (one `enter` / `leave` keyframe pair, driven by `--from` and `--to`), the page turn, hover and press answers, and the reduced-motion rules |
| `components/ui/Presence.tsx` | Keeps a leaving element mounted until its exit ends |
| `lib/fasteners.ts` | How a pin, a strip of tape or a binder clip lets go and takes hold again |
| `lib/flight.ts` | A card flying open into its sheet and back |
| `components/home/hero-title.css` | The title drop, and the hop it does on later visits |

Animate only `transform`, `translate`, `rotate`, `scale` and `opacity`, so motion stays smooth while the main thread is busy.

**Page turns.** `RouteLink` marks a pending trip and its direction (`lib/pageTurn.ts`). The current page starts leaving on the tap, which hides the time the next page takes to render; the next page lands from the side it came from. The View Transitions API was tried and measured at 6x CPU slowdown: its snapshots added about a second of style work per tap, so it is not used for navigation.

**Opening a note.** The fastener lets go in plain view, then the note leaves and the room dims. The card's face stays opaque over the sheet until the sheet has replaced it. Reduced motion fades instead.

## Preferences

Settings > Customization stores these with the other site prefs (`dhruv-admin-prefs` in localStorage) and mirrors them onto `<html data-*>` before first paint, so switching never flashes.

| Setting | `<html>` attribute | Options (default first) |
|---|---|---|
| Paper stock | `data-paper-stock` | Cream, Blueprint, Kraft, Sage |
| Page in light mode | `data-surface` | Canvas, Drawing paper, Graph |
| Page in dark mode | `data-chalkboard` | Greenboard, Blackboard, Slate |
| Doodles and props | `data-decor` | Lots, Some, None |

Paper grain, tape, sketch outlines and motion are toggles. The theme defaults to dark (the green chalkboard). Old `/settings#look` and `#appearance` links open the drawer.

`lib/lookPrefs.ts` is the table behind the store, the boot script (`lib/lookBoot.ts`, which also preloads first-paint textures), the attributes and the Settings controls. The first option of each list is the default. To add an option, add it there, label it in `LOOK_CHOICES` (`components/SettingsPanel.tsx`) and write its CSS.

## Assets

- **Home title:** `scripts/build-hero-letters.py` turns Titan One (SIL Open Font License) into the outlines in `components/home/heroLetters.json`. No display font is downloaded.
- **Project cards:** `torn-card-{1,2,3}.svg` are whole cards drawn as nine-slice `border-image` files, so a card costs one small image and no mask.
- **Textures:** see [textures](textures.md). A texture downloads only once a rule that uses it matches.
