# Hunger for Power

An original real-time conquest game for one player against computer-led rival leaders. You
start with a small warband on a generated island and win by bringing a decisive share of its
people and land under your banner: feed your army, give your captains orders that take time to
reach them, arm your soldiers in the villages you hold, and cross the water when you must.

![Your captain stands at the edge of the island, with your army near the village of Rathdale and the hills, rivers and villages beyond](docs/screenshot.png)

It runs in the browser and as an Android app, from one codebase: TypeScript, Three.js, Vite
and Capacitor. Almost everything on screen is made in code; a few models are by other people
(see Credits).

The game is in development. What it is to become, and how far it has got, is in
[PLAN.md](PLAN.md).

## Running it

You need [Node.js](https://nodejs.org/) (developed with version 26).

```sh
npm install
npm run dev
```

| Command | Does |
|---|---|
| `npm run dev` | Starts the game in the browser with live reload |
| `npm test` | Runs the tests |
| `npm run build` | Type-checks and builds into `dist/` |
| `npm run android:sync` | Builds and copies the result into the Android project |
| `npm run android:open` | Opens the Android project in Android Studio |

The Android build needs JDK 21 and an Android SDK with platform 36.

## Credits

These models, in `models/`, were made by others and are used under their own licences. The
game also lists them on its Credits page.

| Model | By | Licence | Source |
|---|---|---|---|
| Fantasy House | Quaternius | CC0 | [poly.pizza](https://poly.pizza/m/BH2XHWUNmF) |
| Sickle | Pichuliru | CC0 | [poly.pizza](https://poly.pizza/m/tQOrJKM3pz) |
| Axe | CreativeTrio | CC0 | [poly.pizza](https://poly.pizza/m/OhZDdlrx29) |
| Short Sword | joney_lol | CC-BY | [poly.pizza](https://poly.pizza/m/8euoHHy9Le) |
| Bow | Zsky | CC-BY | [poly.pizza](https://poly.pizza/m/XkJVO6cACA) |
| Scythe | FloopBadModels123 | CC-BY | [poly.pizza](https://poly.pizza/m/gEPfoXAXQf) |
| Sheep | Poly by Google | CC-BY | [poly.pizza](https://poly.pizza/m/dXBMV4AY2DL) |
| Windmill | Pixel | CC-BY | [poly.pizza](https://poly.pizza/m/9BIMVqxyHV) |

## Licence

All rights reserved. The code is public to be read; no licence to copy, change or
redistribute it is given. The models listed under Credits keep their own licences.
