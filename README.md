# City Chaos

A browser game: drive military vehicles or fly helicopters around a destructible
downtown Toronto, Vancouver, Montréal, Ottawa, New York or Chicago, all built
from OpenStreetMap data.

**Play:** https://nullif1ed.github.io/toronto_chaos/ (keyboard and mouse)

Pick a spawn point at a landmark in each city from the menu.

## Graphics modes
**Photorealistic** (default, sized for an Apple M5 MacBook Air or better) uses a captured
sky for lighting, photo textures, ambient occlusion, bloom and 4K shadows.
**Standard** is lighter. Switch in the menu, or add `?gfx=standard` to the address.

## Controls
`WASD` move · mouse aim · left click, right click/`E` and `F` fire · `Shift` gun sight
(scroll to change magnification) · `Z` zoom · `V` gunner view · `X` boost ·
`R` unstick · `Tab` vehicles · `H`/`Esc` controls. Helicopters: `Space` up, `C` down.

## Destruction
Walls, windows and street objects have materials (`src/materials.js`).

| Weapon | Glass | Wood | Brick, street steel | Concrete, steel frame |
|---|---|---|---|---|
| 7.62 mm | yes | yes | no | no |
| .50 cal, 40 mm | yes | yes | yes | no |
| 25/30 mm and heavier | yes | yes | yes | yes |

A floor fails when it has lost over 55% of its wall sections, or over 30% concentrated on one side.

## Vehicle damage
Each vehicle has an armour class that a weapon must penetrate. Side and rear hits do
more damage; running gear, turrets and helicopter tails can be knocked out separately,
and parts break off. Cannon shells airburst next to helicopters.

## Maps
Buildings, streets, signals, trees and street furniture come from OpenStreetMap.
Where a building has no height or floor count in the data, its height is estimated.

## Police and military
Witnesses who see the chaos stop to phone 911. Once a call gets through, police
arrive, then tactical units, then the army with armoured vehicles, tanks and
helicopters as the damage grows. Their weapons damage your vehicle; you can destroy theirs.

## Run locally
No build step: `python3 -m http.server` and open http://localhost:8000.

Traffic density comes from city open data (Toronto, Montréal, New York, Chicago);
Ottawa and Vancouver are estimated from road type. Refresh counts with
`node tools/fetch-traffic.mjs` after refreshing maps.

Refresh the maps with `node tools/fetch-osm.mjs` (or name cities: `node tools/fetch-osm.mjs ottawa`).

## Credits
Textures and sky: [Poly Haven](https://polyhaven.com), CC0.
Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
[three.js](https://threejs.org) (MIT, see `vendor/THREE-LICENSE`).
