export function streetViewUrl(lat: number, lon: number): string {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}`;
}

export function mapillaryUrl(lat: number, lon: number): string {
  return `https://www.mapillary.com/app/?lat=${lat}&lng=${lon}&z=17`;
}

export function lookaroundLinksHtml(lat: number, lon: number): string {
  const sv = streetViewUrl(lat, lon);
  const my = mapillaryUrl(lat, lon);
  return `<div class="mp-links">
    <a href="${sv}" target="_blank" rel="noopener noreferrer" title="Open location in Google Street View" class="mp-accent">Street View</a>
    <span class="mp-muted"> · </span>
    <a href="${my}" target="_blank" rel="noopener noreferrer" title="Open location in Mapillary" class="mp-accent">Mapillary</a>
  </div>`;
}
