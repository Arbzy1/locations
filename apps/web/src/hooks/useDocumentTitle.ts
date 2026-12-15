import { useEffect } from 'react';

/**
 * The one place browser tab titles are set. Pass the page name and it
 * becomes "Page · Locations"; pass nothing (or "Locations") for the plain
 * site title. A title already ending in "· Locations" is kept as-is, so
 * nested names like "Admin · Users · Locations" still work. An optional
 * description updates the meta description tag to match. Pass undefined
 * to leave the title to a child component (the authed shell does this).
 */
export function useDocumentTitle(page?: string | null, description?: string) {
  useEffect(() => {
    if (page === undefined) return;
    if (!page || page === 'Locations') {
      document.title = 'Locations';
    } else if (page.endsWith('· Locations')) {
      document.title = page;
    } else {
      document.title = `${page} · Locations`;
    }
    if (description !== undefined) {
      let tag = document.querySelector<HTMLMetaElement>('meta[name="description"]');
      if (!tag) {
        tag = document.createElement('meta');
        tag.name = 'description';
        document.head.appendChild(tag);
      }
      tag.content = description;
    }
  }, [page, description]);
}
