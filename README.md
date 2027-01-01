# Toronto Chaos

A browser game: drive military vehicles or fly helicopters around a destructible
downtown Toronto, Vancouver, Montréal, Ottawa, New York or Chicago, all built
from OpenStreetMap data.

**Play:** https://nullif1ed.github.io/toronto_chaos/ (keyboard and mouse)

## Controls
`WASD` move · mouse aim · left/right click and `F` fire · `Z` zoom · `V` gunner view ·
`R` unstick · `Tab` vehicles · `H`/`Esc` controls. Helicopters: `Space` up, `Shift`/`C` down.

## Destruction
Each wall bay is a support with 12 HP. Machine guns cannot finish one off;
25/30 mm cannons do 2, rockets 8, 120 mm shells 12, Hellfires 20. A floor fails when
it has lost over 55% of its supports, or over 30% concentrated on one side.

## Police and military
Witnesses who see the chaos stop to phone 911. Once a call gets through, police
arrive, then tactical units, then the army with armoured vehicles, tanks and
helicopters as the damage grows. Their weapons damage your vehicle; you can destroy theirs.

## Run locally
No build step: `python3 -m http.server` and open http://localhost:8000.

Refresh the maps with `node tools/fetch-osm.mjs` (or name cities: `node tools/fetch-osm.mjs ottawa`).

## Credits
Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
[three.js](https://threejs.org) (MIT, see `vendor/THREE-LICENSE`).
