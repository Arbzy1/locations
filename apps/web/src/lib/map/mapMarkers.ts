import { escapeHtml } from './escapeHtml';
import { lookaroundLinksHtml } from './mapLinks';

/**
 * HTML for map markers and small popups that show text from the user's data. Every string
 * argument is escaped here. Colours must come from the theme, never from user data.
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
  return `<div style="font-size:12px"><strong>${escapeHtml(f.time)}</strong> · ${escapeHtml(f.mode)}<br/>GPS point ${f.index} of ${f.total}${
    f.gapMin !== null ? `, ${f.gapMin} min after the last` : ''
  }</div>`;
}

export function photoMarkerHtml(p: PhotoPin, surface: string, onAccent: string): string {
  const thumb = safeThumb(p.thumb);
  const face = thumb
    ? `<img src="${thumb}" alt="" style="width:100%;height:100%;object-fit:cover;display:block"/>`
    : `<span style="display:flex;width:100%;height:100%;align-items:center;justify-content:center;font-size:16px">📷</span>`;
  return `<button type="button" aria-label="Photo at ${escapeHtml(p.time)}" style="all:unset;cursor:pointer;width:44px;height:44px;display:flex;align-items:center;justify-content:center"><span style="width:34px;height:34px;border-radius:8px;overflow:hidden;background:${surface};border:2px solid ${onAccent};box-shadow:0 1px 4px rgba(0,0,0,.45)">${face}</span></button>`;
}

export function photoPopupHtml(p: PhotoPin): string {
  const thumb = safeThumb(p.thumb);
  const big = thumb ? `<img src="${thumb}" alt="" style="display:block;width:160px;max-width:100%;border-radius:6px;margin-bottom:6px"/>` : '';
  return `${big}<strong>Photo at ${escapeHtml(p.time)}</strong><br/>${p.placed === 'gps' ? 'Location from the photo' : 'Placed from your timeline'}`;
}

export function hotspotLabelHtml(h: { label: string; badge: string; rank: number; color?: string | null }): string {
  const short = h.label.length > 28 ? `${h.label.slice(0, 26)}…` : h.label;
  const token = h.color && /^[a-z]+$/.test(h.color) ? h.color : 'accent';
  return `<div style="display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border-radius:8px;background:color-mix(in srgb, var(--surface) 92%, transparent);border:1px solid var(--${token});box-shadow:0 2px 8px rgba(0,0,0,.18);color:var(--text);font:600 11px/1.2 system-ui,sans-serif;white-space:nowrap;transform:translateY(-100%)"><span style="display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 4px;border-radius:6px;background:var(--${token});color:var(--on-accent);font-size:10px">${h.rank}</span><span>${escapeHtml(short)}</span><span style="color:var(--text-muted);font-weight:500">${escapeHtml(h.badge)}</span></div>`;
}

export function journeyBadgeHtml(j: { label: string; number: number; color: string; onAccent: string; surface: string; dim: boolean }): string {
  return `<button type="button" title="${escapeHtml(j.label)}" aria-label="${escapeHtml(j.label)}" style="all:unset;cursor:pointer;display:flex;align-items:center;justify-content:center;min-width:44px;height:44px"><span style="display:flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 4px;box-sizing:border-box;border-radius:10px;background:${j.color};color:${j.onAccent};font:700 11px/1 system-ui,sans-serif;border:2px solid ${j.surface};box-shadow:0 1px 4px rgba(0,0,0,.35);opacity:${j.dim ? 0.35 : 1}">${j.number}</span></button>`;
}

export function stopLabelHtml(s: { number: number; place: string; stay: string }): string {
  return `<div style="background:color-mix(in srgb, var(--surface) 88%, transparent);border:1px solid color-mix(in srgb, var(--visit) 27%, transparent);border-radius:4px;padding:1px 6px;font-size:10px;color:var(--text);font-weight:600;white-space:nowrap;max-width:160px;overflow:hidden;text-overflow:ellipsis"><span style="color:var(--visit)">${s.number}</span> ${escapeHtml(s.place)} <span style="color:var(--text-muted);font-weight:400">${escapeHtml(s.stay)}</span></div>`;
}

export function journeyLabelHtml(j: { time: string; mode: string; color: string }): string {
  return `<div style="background:${j.color}22;border:1px solid ${j.color}55;border-radius:4px;padding:1px 5px;font-size:9px;font-weight:600;color:${j.color};white-space:nowrap;text-shadow:0 0 4px rgba(0,0,0,0.9)">${escapeHtml(j.time)} ${escapeHtml(j.mode)}</div>`;
}
