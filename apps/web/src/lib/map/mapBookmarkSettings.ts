import { apiFetch } from '../api-client';
import type { MapBookmark } from './mapBookmarks';

/** Persist saved map views through the shared API client. Returns false on any failure. */
export async function saveMapBookmarks(bookmarks: MapBookmark[]): Promise<boolean> {
  try {
    await apiFetch('/api/account/settings', {
      method: 'PATCH',
      body: JSON.stringify({ mapBookmarks: bookmarks }),
    });
    return true;
  } catch {
    return false;
  }
}
