import { resetProviderBreakers } from "../circuit-breaker";
import { osrmRoot } from "../osrm-base";

export const OSRM_BASE_DEFAULT = "https://router.project-osrm.org/route/v1";
/** Workers send no User-Agent by default, and the public OSRM server answers 403 without
 * one (Nominatim's policy asks for one too, see NOMINATIM_UA). */
export const OSRM_HEADERS = { "User-Agent": "LocationExplorer/1.0 (portfolio; contact via aden.website)" };
/** OSRM and Nominatim calls give up after this, so one slow upstream cannot hang a request. */
export const EXTERNAL_FETCH_TIMEOUT_MS = 6000;
export const NOMINATIM_DEFAULT = "https://nominatim.openstreetmap.org/reverse";

export let OSRM_BASE = OSRM_BASE_DEFAULT;
export let NOMINATIM = NOMINATIM_DEFAULT;

export function configureGeoEndpoints(env: { OSRM_BASE?: string; GEOCODE_BASE?: string }) {
  const root = osrmRoot(env.OSRM_BASE);
  const osrm = root ? `${root}/route/v1` : OSRM_BASE_DEFAULT;
  const nominatim = env.GEOCODE_BASE || NOMINATIM_DEFAULT;
  // This runs on every signed-in request, so only a changed endpoint may clear the
  // breakers: clearing them each time would stop them ever opening.
  if (osrm !== OSRM_BASE || nominatim !== NOMINATIM) resetProviderBreakers();
  OSRM_BASE = osrm;
  NOMINATIM = nominatim;
}
