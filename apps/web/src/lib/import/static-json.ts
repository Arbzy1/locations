/**
 * A JSON file that browsers keep for a year (public/_headers), or null if there is none.
 * A missing file is answered with the app's page, which is kept for a year too, so a page
 * here means asking the server again past the cached copy.
 */
export async function fetchStaticJson<T>(url: string): Promise<T | null> {
  const isPage = (r: Response) => (r.headers.get('content-type') ?? '').includes('text/html');
  try {
    let res = await fetch(url);
    if (res.ok && isPage(res)) res = await fetch(url, { cache: 'reload' });
    return res.ok && !isPage(res) ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}
