# Journey cost reference data check

- Checked on: 2027-01-01
- Mode: live public source check
- Max age limit: 180 days
- Items inspected: 42
- Stale or invalid dates: 1
- Total items with findings: 25

## Script checks

- brim:verify-zones: passed (brim:verify-zones ok (23 features; today=2027-01-01))
- brim:sync-carbon --dry-run: passed (> locations@0.0.1 brim:sync-carbon > tsx scripts/brim/sync-carbon.mjs --dry-run  ◇ injected env (0) from .env ◇ injected env (0) from .dev.vars pulled 191 carbon intensity periods dry-run: not writin)

## Reference files

| File | Item | Source URL | Last Verified | Status | Difference |
| --- | --- | --- | --- | --- | --- |
| `data/brim/zones/aberdeen-lez.geojson` | aberdeen-lez | https://www.aberdeencity.gov.uk/services/roads-transport-and-parking/low-emission-zone | 2026-11-24 (38d) | fetch-error | Fetch error: fetch failed |
| `data/brim/zones/bath-caz.geojson` | bath-caz | https://beta.bathnes.gov.uk/clean-air-zone | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/zones/birmingham-caz.geojson` | birmingham-caz | https://www.birmingham.gov.uk/caz | 2026-11-24 (38d) | diff-found | Redirected to https://www.brumbreathes.co.uk/ |
| `data/brim/zones/bradford-caz.geojson` | bradford-caz | https://www.bradford.gov.uk/breathe-better-bradford/clean-air-zone/ | 2026-11-24 (38d) | diff-found | Redirected to https://www.bradford.gov.uk/clean-air-zone/clean-air-zone/ |
| `data/brim/zones/bristol-caz.geojson` | bristol-caz | https://www.bristol.gov.uk/residents/streets-travel/bristol-clean-air-zone | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/zones/dundee-lez.geojson` | dundee-lez | https://www.dundeecity.gov.uk/service-area/neighbourhood-services/environment/low-emission-zone | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/zones/edinburgh-lez.geojson` | edinburgh-lez | https://www.edinburgh.gov.uk/lez | 2026-11-24 (38d) | ok | No differences detected |
| `data/brim/zones/glasgow-lez.geojson` | glasgow-lez | https://www.glasgow.gov.uk/lez | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/zones/london-cc.geojson` | london-cc | https://tfl.gov.uk/modes/driving/congestion-charge | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/zones/london-ulez.geojson` | london-ulez | https://tfl.gov.uk/modes/driving/ultra-low-emission-zone | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/zones/oxford-zez.geojson` | oxford-zez | https://www.oxfordshire.gov.uk/residents/roads-and-transport/oxford-zero-emission-zone-zez | 2026-11-24 (38d) | fetch-error | Fetch error: The operation was aborted due to timeout |
| `data/brim/zones/sheffield-caz.geojson` | sheffield-caz | https://www.sheffield.gov.uk/campaigns/clean-air-zone | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/zones/tyneside-caz.geojson` | tyneside-caz | https://www.breathe-cleanair.com/ | 2026-11-24 (38d) | ok | No differences detected |
| `data/brim/tolls/blackwall-silvertown-tunnel.geojson` | blackwall-silvertown-tunnel | https://tfl.gov.uk/modes/driving/silvertown-and-blackwall-tunnels-charge | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/tolls/clifton-bridge.geojson` | clifton-bridge | https://cliftonbridge.org.uk/visit/crossing-the-bridge/ | 2026-11-24 (38d) | diff-found | Redirected to https://cliftonbridge.org.uk/crossing-the-bridge/ |
| `data/brim/tolls/dart-charge.geojson` | dart-charge | https://www.gov.uk/dart-charge | 2026-11-24 (38d) | diff-found | Redirected to https://www.gov.uk/pay-dartford-crossing-charge |
| `data/brim/tolls/humber-bridge.geojson` | humber-bridge | https://www.humberbridge.co.uk/toll-charges/ | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/tolls/itchen-bridge.geojson` | itchen-bridge | https://www.southampton.gov.uk/travel-transport/apply-pay/itchen-bridge/ | 2026-11-24 (38d) | ok | No differences detected |
| `data/brim/tolls/m6-toll.geojson` | m6-toll | https://www.m6toll.co.uk/pricing/ | 2026-11-24 (38d) | ok | No differences detected |
| `data/brim/tolls/mersey-gateway.geojson` | mersey-gateway | https://www.merseyflow.co.uk/ | 2026-11-24 (38d) | ok | No differences detected |
| `data/brim/tolls/mersey-tunnels.geojson` | mersey-tunnels | https://www.merseytunnels.co.uk/tolls-and-fees/ | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/tolls/tamar-bridge.geojson` | tamar-bridge | https://www.tamarcrossings.org.uk/fees/ | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/tolls/tyne-tunnel.geojson` | tyne-tunnel | https://www.tt2.co.uk/tolls/ | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/tariffs/networks.json` | fallback:home | https://www.ofgem.gov.uk/energy-advice-households/get-cheaper-electricity-rates-electric-vehicles | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/tariffs/networks.json` | fallback:public | https://www.zap-map.com/ev-stats/charging-price-index | 2026-11-24 (38d) | diff-found | Redirected to https://www.zapmap.com/ev-stats/charging-price-index |
| `data/brim/tariffs/networks.json` | ionity | https://ionity.eu/en/for-drivers/our-pricing | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/tariffs/networks.json` | tesla-supercharger | https://www.tesla.com/en_gb/support/supercharger | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/tariffs/networks.json` | bp-pulse-dc | https://www.bp.com/en_gb/united-kingdom/home/products-and-services/bp-pulse.html | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/tariffs/networks.json` | bp-pulse-ac | https://www.bp.com/en_gb/united-kingdom/home/products-and-services/bp-pulse.html | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/tariffs/networks.json` | shell-recharge | https://www.shell-recharge.com/en-gb/charge-your-car | 2026-11-24 (38d) | fetch-error | Fetch error: fetch failed |
| `data/brim/tariffs/networks.json` | instavolt | https://instavolt.co.uk/pricing/ | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/tariffs/networks.json` | pod-point | https://pod-point.com/guides/driver/ev-public-charging-costs | 2026-11-24 (38d) | diff-found | Redirected to https://podenergy.com/ |
| `data/brim/tariffs/networks.json` | osprey | https://ospreycharging.co.uk/drivers/ | 2026-11-24 (38d) | diff-found | Redirected to https://www.ospreycharging.co.uk/electric-car-charging-help |
| `data/brim/tariffs/networks.json` | electroverse | https://electroverse.octopus.energy/ | 2026-11-24 (38d) | diff-found | Redirected to https://electroverse.com/ |
| `data/brim/tariffs/networks.json` | gridserve | https://www.gridserve.com/electric-vehicle-charging/pricing/ | 2026-11-24 (38d) | diff-found | Redirected to https://www.gridserve.com/pricing-2/ |
| `data/brim/tariffs/networks.json` | fastned | https://fastnedcharging.com/en/rates | 2026-11-24 (38d) | http-404 | HTTP 404 from source URL |
| `data/brim/tariffs/networks.json` | mfg-ev-power | https://www.mfgevpower.com/ | 2026-11-24 (38d) | ok | No differences detected |
| `data/brim/tariffs/networks.json` | chargeplace-scotland | https://chargeplacescotland.org/ | 2026-11-24 (38d) | ok | No differences detected |
| `data/brim/tariffs/networks.json` | mer | https://uk.mer.eco/drivers/tariffs/ | 2026-11-24 (38d) | http-403-blocked | HTTP 403 (automated fetch blocked; verify manually) |
| `data/brim/vca/metadata.json` | vca-metadata | https://carfueldata.vehicle-certification-agency.gov.uk/downloads/default.aspx | 2026-08-16 (138d) | diff-found | Redirected to https://carfueldata.vehicle-certification-agency.gov.uk/ |
| `packages/brim/src/shared/constants/emissions.2025.ts` | defra-ghg-factors | https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2025 | 2025-06-01 (579d) | stale | verified_on 2025-06-01 is 579 days old (limit 180); Dataset year 2025 is behind current year 2027 |
| `packages/brim/src/shared/hmrc.ts` | hmrc-amap-rates | https://www.gov.uk/government/publications/rates-and-allowances-travel-mileage-and-fuel-allowances/travel-mileage-and-fuel-allowances-rates-for-vehicles | n/a | http-404 | HTTP 404 from source URL |
