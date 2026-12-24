import { useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { Map as MLMap } from 'maplibre-gl';
import { MAX_MAP_BOOKMARKS, type MapBookmark } from '../../../lib/map/mapBookmarks';
import { saveMapBookmarks } from '../../../lib/map/mapBookmarkSettings';
import { reducedMotion } from './mapShared';

type BookmarkArgs = {
  mapRef: { current: MLMap | null };
  mapBookmarks: MapBookmark[];
  isDemo: boolean;
  queryClient: QueryClient;
};

/** Save, delete and jump between named map views. */
export function useMapBookmarks({ mapRef, mapBookmarks, isDemo, queryClient }: BookmarkArgs) {
  const [bookmarkOpen, setBookmarkOpen] = useState(false);
  const [bookmarkName, setBookmarkName] = useState('');

  const saveView = async () => {
    const map = mapRef.current;
    if (!map || isDemo) return;
    const name = bookmarkName.trim();
    if (!name) return;
    const cam = map.getCenter();
    const next: MapBookmark[] = [
      ...mapBookmarks,
      {
        id: crypto.randomUUID(),
        name: name.slice(0, 40),
        lng: cam.lng,
        lat: cam.lat,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      },
    ].slice(0, MAX_MAP_BOOKMARKS);
    const saved = await saveMapBookmarks(next);
    if (!saved) return;
    setBookmarkOpen(false);
    setBookmarkName('');
    void queryClient.invalidateQueries({ queryKey: ['me'] });
  };

  const deleteBookmark = async (id: string) => {
    if (isDemo) return;
    const next = mapBookmarks.filter((b) => b.id !== id);
    await saveMapBookmarks(next);
    void queryClient.invalidateQueries({ queryKey: ['me'] });
  };

  const goBookmark = (b: MapBookmark) => {
    mapRef.current?.easeTo({
      center: [b.lng, b.lat],
      zoom: b.zoom,
      pitch: b.pitch,
      bearing: b.bearing,
      duration: reducedMotion() ? 0 : 700,
    });
  };

  const openSaveView = () => {
    setBookmarkName('');
    setBookmarkOpen(true);
  };

  return {
    bookmarkOpen,
    setBookmarkOpen,
    bookmarkName,
    setBookmarkName,
    openSaveView,
    saveView,
    deleteBookmark,
    goBookmark,
  };
}
