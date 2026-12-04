/**
 * Google prefixes some place names with how it knows them: "Aliased Location, ..." for a
 * place the user labelled in Maps, "Searched Address, ..." for an address they searched.
 * Show only the place.
 */
const GOOGLE_NAME_PREFIX = /^(?:aliased location|searched address|inferred home|inferred work)\s*,\s*/i;

export function cleanGoogleName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  return trimmed.replace(GOOGLE_NAME_PREFIX, "").trim() || trimmed;
}
