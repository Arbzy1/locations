import { Link } from 'react-router-dom';
import { Award, CalendarRange, Globe2, Home, Sparkles, BookOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAreaStats } from '../../hooks/useAreaStats';

function HighlightCard({
  to,
  icon,
  title,
  children,
  wide,
}: {
  to: string;
  icon: ReactNode;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Link
      to={to}
      className={`block rounded-lg border border-border bg-bg p-4 transition-colors duration-ui-hover ease-ui hover:border-accent ${wide ? 'sm:col-span-2' : ''}`}
    >
      <span className="flex items-center gap-2 text-sm font-semibold text-text">
        <span className="text-accent">{icon}</span>
        {title}
      </span>
      <span className="mt-2 block text-sm text-text-muted">{children}</span>
    </Link>
  );
}

function Bar({ value, passed = 0, of, label }: { value: number; passed?: number; of: number; label: string }) {
  return (
    <span className="mt-2 block">
      <span className="flex justify-between text-xs">
        <span>{label}</span>
        <span className="text-text">
          {value} of {of}
          {passed ? <span className="text-text-muted"> (+{passed} passed through)</span> : null}
        </span>
      </span>
      <span className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
        <span className="block h-full bg-accent" style={{ width: `${of ? (value / of) * 100 : 0}%` }} />
        <span className="block h-full bg-accent/40" style={{ width: `${of ? (passed / of) * 100 : 0}%` }} />
      </span>
    </span>
  );
}

/** Headline cards at the top of Insights; each opens its full page. */
export default function InsightsHighlights({ badgesEarned, badgesTotal }: { badgesEarned?: number; badgesTotal?: number }) {
  const { stats } = useAreaStats();
  const year = new Date().getFullYear();
  return (
    <section aria-label="Highlights" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <HighlightCard to="/visited" icon={<Globe2 size={16} />} title="Where you've been" wide>
        {stats ? (
          <>
            <span className="block text-text">
              {stats.countries.length} {stats.countries.length === 1 ? 'country' : 'countries'} · {stats.cities.length}{' '}
              {stats.cities.length === 1 ? 'city' : 'cities'} · {stats.councils.length} UK councils
            </span>
            {stats.allBoroughs.length > 0 && <Bar
                value={stats.boroughs.length}
                passed={stats.passed.boroughs.length}
                of={stats.allBoroughs.length}
                label="London boroughs"
              />}
            {stats.allUkCities.length > 0 && (
              <Bar
                value={stats.cities.filter((c) => c.extra === 'United Kingdom').length}
                passed={stats.passed.cities.filter((c) => c.extra === 'United Kingdom').length}
                of={stats.allUkCities.length}
                label="UK cities"
              />
            )}
          </>
        ) : (
          'Working it out…'
        )}
      </HighlightCard>
      <HighlightCard to={`/review/${year}`} icon={<CalendarRange size={16} />} title="Year in review">
        Your {year} so far, and every year before.
      </HighlightCard>
      <HighlightCard to="/badges" icon={<Award size={16} />} title="Badges">
        {badgesTotal ? `${badgesEarned ?? 0} of ${badgesTotal} earned` : 'Coverage and visit badges'}
      </HighlightCard>
      <HighlightCard to="/moving" icon={<Home size={16} />} title="Moving history">
        Where home was, year by year.
      </HighlightCard>
      <HighlightCard to="/anomaly" icon={<Sparkles size={16} />} title="Unusual days">
        Days that broke your routine.
      </HighlightCard>
      <HighlightCard to="/chapters" icon={<BookOpen size={16} />} title="Life chapters">
        Name the periods of your life.
      </HighlightCard>
    </section>
  );
}
