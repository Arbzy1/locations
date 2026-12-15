import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SECTION_TABS, sectionFor, tabMatches } from '../../lib/nav/paths';
import { cn } from '../../lib/utils';

/**
 * The sub-pages of the current main tab as a row of tabs (Days: Day view, On this
 * day, Compare, Gaps…). Scrolls sideways on a phone and keeps the current one in view.
 */
export default function SectionTabs({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const section = sectionFor(pathname);
  const activeRef = useRef<HTMLAnchorElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pathname]);
  if (!section) return null;
  const tabs = SECTION_TABS[section];
  return (
    <nav
      aria-label="Pages in this section"
      className={cn('flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-surface px-3 py-1.5', className)}
    >
      {tabs.map((t) => {
        const active = tabMatches(t, pathname);
        return (
          <Link
            key={t.to}
            ref={active ? activeRef : undefined}
            to={t.to}
            title={t.title}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-sm transition-colors duration-ui-hover ease-ui',
              active ? 'bg-accent/15 font-medium text-text' : 'text-text-muted hover:bg-bg hover:text-text',
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
