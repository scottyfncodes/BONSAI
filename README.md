# BONSAI: The Studio

An iPhone-first creative game about hands-on bonsai pruning, branch shaping, composition, collection and exhibition.

> Every tree is a living sculpture. Every cut changes its character.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run e2e        # end-to-end journeys (Playwright, mobile emulation)
npm run lint && npm run typecheck && npm run build
```

## Architecture

Static, local-first web app: **Vite + React + TypeScript (strict) + three.js**. Everything runs in the browser; the one server function is the shared gallery (see Tree of the week).

```
src/tree/     Pure tree core – no renderer, no DOM. Fully unit-tested.
  types.ts      Branch graph data model (stable ids, parent/child, shape, rest shape, wire, buds, wounds)
  layout.ts     Branch graph → world-space quadratic Béziers with parallel-transported frames
  generate.ts   Deterministic sapling generation per species and preset
  ops.ts        Prune / shorten / shape (with physical bounds) / wire – pure functions
  growth.ts     Seasons, light, apical dominance, bud break, pipe-model thickening, healing, wire setting
  lapse.ts      Any moment between two states of a tree, for time-lapses
  history.ts    Snapshot undo/redo
  validate.ts   Structural validation of loaded trees
src/game/     Records, pots, scoring, challenges, unlocks
src/persist/  Versioned localStorage saves (with backups/quarantine) + IndexedDB portraits
src/render/   three.js stage: bark mesher, instanced foliage, pots, picking, capture
src/audio/    Synthesised sound effects (Web Audio) – no audio files
src/app/      State store and actions (the bridge between core, persistence, sound and renderer)
src/ui/       React screens: Studio, Challenges, Collection, Gallery, Portrait mode
```

Key design decisions:

- **Real geometry.** Each branch is a curve defined relative to its parent's frame, so bending a branch carries its subtree. Pruning removes the actual subtree; shortening cuts the curve.
- **Physics you can learn.** Thick wood bends less than thin wood. Bare wood keeps only part of a bend. Wired wood holds the whole bend and slowly *sets*. Wire left on too long bites.
- **Deterministic.** Generation and growth are seeded (`seed + day + branch id`), so the same save always regenerates the same tree.
- **Forgiving.** Health has a floor. Trees never die, and time only moves when the player advances it.
- **Transparent scoring.** Challenges score the silhouette, negative space, balance, trunk, structure, wind direction, pot harmony and finish. Each score comes with a plain-language note. Many shapes score well.

## Art direction

- **Scenery** (`src/render/scenery.ts`): a procedural ink-wash landscape behind the 3D view. It has a seasonal sky, a sun or moon disc, and mist-dissolving ridges, with parallax as the camera turns. The same layers are painted into portrait exports.
- **Presentation**: each tree sits on a walnut display stand (daiza), on a bench that fades into the scenery. Washi paper grain and a vignette sit over the view. The interface carries a 盆栽 hanko seal.
- **Trunk character**: surface roots (nebari) flare into the soil. Junipers carry a twisting band of bleached deadwood (shari).
- **Foliage**: pads are sculpted, with flat shaded undersides and a world-space grain shader that reads as sprays. Foliage self-shadows and sways in a gentle wind (vertex shader). Snow settles on it in winter.
- **Season**: spring petals, summer motes, autumn leaves and winter snow drift past. A painted moss carpet grows in the soil.
- **Time**: growth is saved at once, then played as a time-lapse: suns cross the sky, shoots extend, maples turn and drop their leaves, snow settles. Tap or Skip ends it; reduced motion never starts it.
- **Restraint**: ambient motion renders at about 30 fps, pauses whenever the Studio is hidden, and is off under reduced-motion or via Settings → Living motion. The shadow map only redraws when the tree or pot changes.

## Species and deadwood

Six species (`src/tree/species.ts`), each with its own growth, bark, foliage and year: juniper, black pine, Japanese maple, Chinese elm, flowering plum (blossoms on bare wood in late winter) and satsuki azalea (flowers over its leaves in early summer).

Junipers, pines and plums take deadwood. A branch can be stripped to a **jin**, and the trunk carved with **shari** on the side facing the viewer. Bared wood never grows, bends or heals again, and half the trunk always stays alive to feed the crown.

## Roots, rocks and forests

The Pot tool also works below the branches (`src/game/planting.ts`).

- **Repotting** combs out the roots. It is kind in early spring and costly at any other time. The surface roots (nebari) then spread over the following years. A pot lasts about three years before it starts to slow a tree down.
- **Root over rock**: the tree stands on a seeded boulder (`src/tree/rock.ts`) and its roots climb down it to the soil. After a year they have gripped it for good.
- **Forests**: up to eight more trees can share the pot. Each trunk stands on its own roots, carries its own crown and is judged on its own. The new tree finds a place where no trunk hides another from the front.

## The apprenticeship

Nine classical styles, one prepared tree for each (`src/game/lessons.ts`), on the Challenges page. A lesson is three or four things to bring about. They are checked on the live tree with the same layout and analysis the judges use, so undoing the work undoes the step. There are no marks, no clock and no fixed order.

`lessons.test.ts` works through every lesson with the tools a player has, so a change to growth or bending that makes one impossible fails the tests. Seals are kept in the profile as `lesson:<id>`; all nine earn a pot glaze.

## Judging

Challenges are marked by three judges (`src/game/judges.ts`), and no mark is shown until the tree is presented.

- Each judge weighs the challenge's brief half and half with their own taste, so they can disagree. The score is their average.
- A tree cut down to a stick loses up to half its marks with everyone (`crownFactor`).
- Fine branching is worth the most to two of the three, and only growing seasons produce it.
- A tree must meet its brief before it can be presented, and rests a season before it can be shown again.

## The Heirloom

One tree per collection lives on the real calendar (`src/game/almanac.ts`).

- A real season is one of the tree's seasons, whatever its length in days, in either hemisphere. The hemisphere is guessed from the time zone and can be changed when planting.
- It catches up whenever it is opened, and the time away plays as a time-lapse. Real time can't be undone or hurried.
- It can't die, wire comes off by itself once a branch has set, and nothing ever asks the player to come back.

## Life films

Every cut, bend and season is recorded (`src/app/recorder.ts`), and undone work is forgotten.

- `src/game/film.ts` edits the moments into a film of at most fifteen seconds, from the sapling to today. A tree keeps up to 48 moments; the least telling go first.
- Trees from before films existed open on their sapling, grown again from the seed.
- `src/render/reel.ts` draws the film onto one canvas for both watching and saving, so the video is exactly what was on screen.
- Videos are H.264 MP4, 9:16, silent, encoded on the device with WebCodecs and written by `src/render/mp4.ts`. Nothing is uploaded. Where WebCodecs is missing, films can still be watched.
- Moments live in IndexedDB beside portraits. Neither is part of the backup file.

## Tree of the week

Every Monday (00:00 UTC) everyone gets the same sapling (`src/game/weekly.ts`), three of its years to grow it, and a gallery to show it in.

- **What is shared**: the shape of the tree, its pot, and a name picked from fixed word lists. There is no text from strangers anywhere, no account and no personal data. Connections are only stored as a salted hash that changes every week, and entries are deleted after 60 days.
- **Server**: one function, `api/gallery.js`, bundled from `server/` by `npm run build`. It rebuilds and checks every tree with the game's own rules (`src/game/exhibit.ts`) before keeping it.
- **Storage**: a private [Vercel Blob](https://vercel.com/docs/vercel-blob) store connected to the project. Without one the function answers "not open yet" and the gallery shows the studio's own trees (`src/game/house.ts`). Preview deployments keep a separate gallery.
- **Moderation**: three reports from different connections take a tree down. To review one, look under `production/r/{week}/{entry}/` in the store: delete those files to put the tree back, or delete `production/e/{week}/{entry}.json` to remove it for good.

## Save data

Saves live on this device only (localStorage + IndexedDB):

- Each tree has its own key and keeps a backup copy.
- A corrupted tree is restored from its backup, or quarantined (never silently deleted).
- Saves from a newer schema are left untouched.
- Another open tab's edits are picked up rather than overwritten. Unlocks and best scores are merged across tabs, so neither tab can erase the other's progress.
- **Settings → Back up collection** downloads a JSON backup, and **Restore backup** merges it back in. A tree whose id clashes is imported as a copy, never overwritten.
- Installed Home Screen apps ask the browser for persistent storage. Clearing website data still removes saves, so keep a backup.

## Performance notes

- Growth simulation runs in a Web Worker, so advancing a year never freezes the UI. If workers are unavailable it falls back to the main thread.
- Works offline after the first visit (`src/pwa/sw.js`, written into the build with its file list by `vite.config.ts`).
- The bark mesher writes into typed arrays. Edits are coalesced to one rebuild per frame, and bark uses coarser tessellation while a handle is being dragged.
- Pixel ratio is capped at 2 and drops automatically on devices that can't keep up.

## Assets

Everything BONSAI ships is made for this project and owned by it: the app icon (`public/icon.svg` and its PNG sizes), the procedural scenery, and the synthesised sound. No third-party art or audio files are included. The two typefaces, Fraunces and Inter, come from the `@fontsource-variable` packages under the SIL Open Font License.
