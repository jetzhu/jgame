# Rift Command backlog

Known weaknesses to improve later. Newest first; move an item out when it is done.

## Graphics (after the 2026-12-13 polish, tag `multiple-player-20261213`)

- **Concrete joints on the industrial map:** some section-row joints are long straight lines running across a
  whole row of poured sections (`terrain-materials.js` / `slab()`). Stagger section rows or break joints per section.
- **Team colours that clash with faction glows:** a green or teal Lumen Accord player blends with the teal crystals;
  an orange Thornkin player blends with the amber bioluminescence. Shift the faction accent away from the team colour
  when they are close (art-buildings.js, art-units.js).
- **Thornkin Hive Heart and Spawning Den look alike:** both use the carapace look and differ mainly by size, the heart
  sac against the maw, and spikes. Give one a different silhouette.
- **Fire at close zoom:** at full zoom the centre of a flame still reads a little like a bright blob, and light-damage
  smoke shows separate puffs (fx.js / fx-sprites.js).
- **First terrain chunk at game start:** the first visible chunks are built synchronously and take up to about 1 s
  longer than before on the volcanic and industrial maps. Build the starting view in pieces behind the loading screen.
- **Smaller notes from the art passes:** Lumen decks leave plain slate on the biggest footprints; the Lumen hub's corner
  fins look boxy at far zoom; soft terrain stains have soft edges (quarter-tile resolution) and craters are fairly
  round; the minimap ignores terrain decals; smoke from a structure just off-screen is not drawn.

## Game

- Hard AI is only a little stronger than Normal (about 14–10 head to head); the AI does no unit micro.
- Online games live in memory only: a deploy or restart ends them.
- Not yet tested on real phones and tablets, or online between two people on separate machines.
