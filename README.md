# City Chaos

A browser game: drive military vehicles or fly helicopters around a destructible
downtown Toronto, Vancouver, Montréal, Ottawa, New York or Chicago, built from
open map, survey and city data.

**Play:** https://nullif1ed.github.io/toronto_chaos/ (keyboard and mouse)

Pick a spawn point at a landmark in each city from the menu.

## Graphics modes
**Photorealistic** (default, sized for an Apple M5 MacBook Air or better) uses a captured
sky for lighting, photo textures, ambient occlusion, bloom and 4K shadows.
**Standard** is lighter. Switch in the menu, or add `?gfx=standard` to the address.

## Controls
`WASD` move · mouse aim · left click, right click/`E` and `F` fire · `Shift` gun sight
(scroll to change magnification) · `Z` zoom · `V` crew view or chase view · `X` boost ·
`R` unstick · `Tab` vehicles · `H`/`Esc` controls. Helicopters: `Space` up, `C` down.

## Destruction
Walls, windows and street objects have materials (`src/materials.js`).

| Weapon | Glass | Wood | Brick, street steel | Concrete, steel frame |
|---|---|---|---|---|
| 7.62 mm | yes | yes | no | no |
| .50 cal, 40 mm | yes | yes | yes | no |
| 25/30 mm and heavier | yes | yes | yes | yes |

Steel and concrete buildings are held up by columns and a service core (`src/structure.js`);
their walls are cladding. Brick and timber buildings are held up by their walls. When the
surviving supports on a floor can no longer balance the weight above, the top rotates about
the edge of what is left; when too little is left, it pancakes. Rooms, beams and furnishings
appear in any building that has been opened up.

Expressways, their ramps, walkways and rail bridges (`src/bridges.js`) can be shot down by
destroying their piers or decks. You cannot drive up onto them.

## Controls from inside
`V` switches between the crew view (turret, cab or cockpit, the default) and a chase camera.

## Vehicle damage
Each vehicle has an armour class that a weapon must penetrate. Side and rear hits do
more damage; running gear, turrets and helicopter tails can be knocked out separately,
and parts break off. Cannon shells airburst next to helicopters, and helicopters are thin
enough that machine-gun fire damages them too. Civilian cars dent where they are hit.

## Traffic
Drivers keep to the right, obey signals and drive with limited throttle, braking and
steering. Gunfire makes them react individually: flee, pull over, stop, reverse, turn
around or abandon the car and run.

## Maps
Streets, signals, trees, street furniture and water come from OpenStreetMap. Buildings
combine OpenStreetMap outlines and parts with Overture Maps footprints, city building
datasets (Toronto, New York, Chicago) and LiDAR roof heights (Natural Resources Canada
HRDEM, USGS 3D Elevation Program). Facades are generic: shapes and heights follow the
real buildings, but windows and materials are approximations. Buildings newer than the
surveys, or missing from every source, have estimated heights or are absent.

## Destruction score
The counter at the top left adds up property you wreck: windows, wall sections, whole buildings
(bigger ones are worth more), street furniture, bridge spans, cars and response vehicles.
Casualties don't score, and neither does damage done by enemy explosions. It resets when
the city is rebuilt or the page reloads.

## Police and military
Witnesses who see the chaos stop to phone 911. Once a call gets through, police
arrive, then tactical units, then the army with armoured vehicles, tanks and
helicopters as the damage grows. Their weapons damage your vehicle; you can destroy theirs.
Army helicopters are unarmed transports: they land on a clear junction or street nearby,
drop their troops and leave. Some of those troops carry wire-guided anti-tank missiles;
take cover or shoot the gunner while he is aiming or steering the missile.

## Run locally
No build step: `python3 -m http.server` and open http://localhost:8000.

Traffic density comes from city open data (Toronto, Montréal, New York, Chicago);
Ottawa and Vancouver are estimated from road type. Refresh counts with
`node tools/fetch-traffic.mjs` after refreshing maps.

To rebuild the maps, run these in order (downloads are cached in `tools/.cache/`):

```sh
node tools/fetch-osm.mjs            # or name cities: node tools/fetch-osm.mjs ottawa
python3 tools/fuse-buildings.py     # Python packages are listed at the top of the file
node tools/fetch-traffic.mjs
```

`tools/build-models.mjs` and `tools/build-audio.py` rebuild `assets/models/` and
`assets/audio/`.

## Credits
Textures and sky: [Poly Haven](https://polyhaven.com), CC0.
Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL) and
[Overture Maps Foundation](https://overturemaps.org); elevation from Natural Resources Canada
(OGL Canada) and USGS; building data from the City of Toronto, NYC Open Data and the City of Chicago.
Vehicle models: see `assets/models/CREDITS.md` (includes CC BY 4.0 models by vinish.dev).
Sounds: CC0 recordings, see `assets/audio/CREDITS.md`.
[three.js](https://threejs.org) (MIT, see `vendor/THREE-LICENSE`).
