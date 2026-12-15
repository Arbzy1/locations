import { escapeHtml } from './escapeHtml';
import { lookaroundLinksHtml } from './mapLinks';

/**
 * HTML for map markers and small popups that show text from the user's data. Every string
 * argument is escaped here. Colours must come from the theme, never from user data.
 *
 * No style attributes: the Content Security Policy blocks them. Looks live in map-html.css;
 * a colour or angle known only at run time goes in data-color / data-angle, which
 * paintMapColors applies once the HTML is in the page.
 * tests/unit/security/map-xss.test.ts runs each builder against hostile strings.
 */

export type PhotoPin = { id: string; lat: number; lon: number; time: string; thumb: string | null; placed: 'gps' | 'timeline' };

/** Only our own canvas previews (data:image/jpeg) go into marker HTML. */
const safeThumb = (t: string | null) => (t && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(t) ? t : null);

export function areaPopupHtml(a: { label: string; visits: number; lat: number; lon: number }): string {
  return `<strong>${escapeHtml(a.label)}</strong><br/>${a.visits} visits${lookaroundLinksHtml(a.lat, a.lon)}`;
}

export function homeWorkPopupHtml(title: string, p: { label: string; lat: number; lon: number }): string {
  return `<strong>${escapeHtml(title)}</strong><br/>${escapeHtml(p.label)}${lookaroundLinksHtml(p.lat, p.lon)}`;
}

export function gpsFixPopupHtml(f: { time: string; mode: string; index: number; total: number; gapMin: number | null }): string {
  return `<div class="mp-fix"><strong>${escapeHtml(f.time)}</strong> · ${escapeHtml(f.mode)}<br/>GPS point ${f.index} of ${f.total}${
    f.gapMin !== null ? `, ${f.gapMin} min after the last` : ''
  }</div>`;
}

export function photoMarkerHtml(p: PhotoPin): string {
  const thumb = safeThumb(p.thumb);
  const face = thumb
    ? `<img src="${thumb}" alt=""/>`
    : `📷`;
  return `<button type="button" aria-label="Photo at ${escapeHtml(p.time)}" class="mm-hit"><span class="mm-photo">${face}</span></button>`;
}

export function photoPopupHtml(p: PhotoPin): string {
  const thumb = safeThumb(p.thumb);
  const big = thumb ? `<img src="${thumb}" alt="" class="mp-photo"/>` : '';
  return `${big}<strong>Photo at ${escapeHtml(p.time)}</strong><br/>${p.placed === 'gps' ? 'Location from the photo' : 'Placed from your timeline'}`;
}

export function hotspotLabelHtml(h: { label: string; badge: string; rank: number; color?: string | null }): string {
  const short = h.label.length > 28 ? `${h.label.slice(0, 26)}…` : h.label;
  const token = h.color && /^[a-z]+$/.test(h.color) ? h.color : 'accent';
  return `<div class="mm-hotspot" data-color="var(--${token})"><span class="mm-rank">${h.rank}</span><span>${escapeHtml(short)}</span><span class="mm-badge">${escapeHtml(h.badge)}</span></div>`;
}

export function journeyBadgeHtml(j: { label: string; number: number; color: string; dim: boolean }): string {
  return `<button type="button" title="${escapeHtml(j.label)}" aria-label="${escapeHtml(j.label)}" class="mm-hit"><span class="mm-journey${j.dim ? ' mm-dim' : ''}" data-color="${escapeHtml(j.color)}">${j.number}</span></button>`;
}

export function stopLabelHtml(s: { number: number; place: string; stay: string }): string {
  return `<div class="mm-stop-label"><span class="mm-stop-num">${s.number}</span> ${escapeHtml(s.place)} <span class="mm-stay">${escapeHtml(s.stay)}</span></div>`;
}

export function journeyLabelHtml(j: { time: string; mode: string; color: string }): string {
  return `<div class="mm-journey-label" data-color="${escapeHtml(j.color)}">${escapeHtml(j.time)} ${escapeHtml(j.mode)}</div>`;
}

export function homeWorkPinHtml(p: { label: string; color: string }): string {
  const label = escapeHtml(p.label);
  return `<button type="button" title="${label}" aria-label="${label}" class="mm-hit"><span class="mm-home-work" data-color="${escapeHtml(p.color)}"></span></button>`;
}

export function stopNumberHtml(s: { number: number; color: string }): string {
  return `<div class="mm-stop" data-color="${escapeHtml(s.color)}">${s.number}</div>`;
}

export function arrowHtml(a: { angle: number; color: string; dim: boolean }): string {
  return `<div class="mm-arrow${a.dim ? ' mm-dim' : ''}" data-angle="${a.angle - 90}" data-color="${escapeHtml(a.color)}">&#9654;</div>`;
}

/**
 * Hand run-time colours and angles to map-html.css. Goes through the CSSOM, which the
 * Content Security Policy allows; a style attribute in the HTML would be dropped.
 */
export function paintMapColors(root: HTMLElement): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-color], [data-angle]')) {
    const { color, angle } = el.dataset;
    if (color) el.style.setProperty('--c', color);
    if (angle) el.style.setProperty('--angle', `${Number(angle)}deg`);
  }
}
