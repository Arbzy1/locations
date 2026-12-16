# Boundary files

Used by the "Where you've been" page (`src/lib/explorer/area-stats.ts`). The browser
matches visit points against these; nothing is sent anywhere.

| File | Source | Licence |
| --- | --- | --- |
| `countries.json` | Natural Earth 1:50m admin 0 countries, simplified to 25% | Public domain |
| `cities.json` | Natural Earth 1:10m populated places: 100k+ people or capitals, as `[name, country, lat, lon, population]` | Public domain |
| `uk-nations.json` | ONS Countries (December 2024) Boundaries UK BUC | Open Government Licence v3.0 |
| `uk-counties.json` | ONS Counties and Unitary Authorities (December 2024) Boundaries UK BUC | Open Government Licence v3.0 |
| `uk-councils.json` | ONS Local Authority Districts (May 2024) Boundaries UK BUC | Open Government Licence v3.0 |

ONS files: Source: Office for National Statistics licensed under the Open Government
Licence v.3.0. Contains OS data © Crown copyright and database right 2024.

UK files were simplified with `mapshaper -simplify 12% keep-shapes` (nations 8%).
Coordinates are quantised by `npm run geo:quantise` (UK and countries/cities at
3 decimal places, about 100 m; duplicate ring points dropped, output minified).
The UK files are only downloaded for histories with points in the UK bounding
box (see `hasUkPoints` in `src/lib/explorer/area-stats.ts`).
