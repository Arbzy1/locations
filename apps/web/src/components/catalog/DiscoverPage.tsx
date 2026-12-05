import { Link } from 'react-router-dom';
import { EXPLORE_LINKS } from '../../lib/nav/paths';
import CatalogPage from './CatalogPage';

/** Every section page as cards, grouped, so they can be found without the menu. */
export function DiscoverPage() {
  const groups = [...new Set(EXPLORE_LINKS.map((l) => l.group))];
  return (
    <CatalogPage title="Discover" description="Every view of your history in one place.">
      {groups.map((group) => (
        <section key={group} className="space-y-2">
          <h3 className="text-sm font-semibold text-text-muted">{group}</h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {EXPLORE_LINKS.filter((l) => l.group === group).map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className="block min-h-11 rounded-lg border border-border bg-surface-raised p-3 transition-colors duration-ui-hover ease-ui hover:border-accent"
              >
                <span className="block text-sm font-medium text-text">{l.label}</span>
                <span className="block text-xs text-text-muted">{l.title}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </CatalogPage>
  );
}
