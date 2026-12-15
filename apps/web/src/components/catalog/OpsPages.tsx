import { formatDate } from '../../utils/format';
import { Link } from 'react-router-dom';
import CatalogPage from './CatalogPage';
import { Button } from '../ui/button';
import { useCachedAnalytics, useImportJobs, useImportStatus } from '../../hooks/useApi';
import { TIMEZONE_SKEW_COPY } from '../explorer/ImportDropZone';
import ChangelogList from '../marketing/ChangelogList';
import GetStarted from '../shell/GetStarted';
import { useSession } from '../../lib/auth';
import { InlineNote } from '../ui/states';

/** `/onboarding` is the same first-run screen new accounts land on. */
export function OnboardingPage() {
  const { data: session } = useSession();
  const isDemo = (session?.user as { role?: string } | undefined)?.role === 'demo';
  return <GetStarted isDemo={isDemo} />;
}

const IMPORT_STATUS: Record<string, string> = {
  ready: 'Imported',
  pending: 'Waiting to start',
  processing: 'Importing',
  error: 'Did not finish',
};

export function ImportsPage() {
  const { data: jobs = [] } = useImportJobs();
  const { data: session } = useSession();
  const isDemo = (session?.user as { role?: string } | undefined)?.role === 'demo';
  return (
    <CatalogPage title="Import history" description="Every Timeline file you have imported, newest first.">
      <ul className="space-y-2 text-sm">
        {jobs.map((j) => (
          <li key={j.id} className="rounded-lg border border-border bg-bg px-3 py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className={`font-medium ${j.status === 'error' ? 'text-destructive' : 'text-text'}`}>
                {IMPORT_STATUS[j.status] ?? j.status}
              </span>
              <span className="text-xs text-text-muted">{formatDate(j.createdAt)}</span>
            </div>
            {j.status === 'ready' && (
              <div className="text-text-muted">
                {(j.visitCount ?? 0).toLocaleString()} visits · {(j.activityCount ?? 0).toLocaleString()} journeys
                {j.chosenFile ? ` · ${j.chosenFile}` : ''}
              </div>
            )}
            {j.error && <InlineNote live={false}>{j.error}</InlineNote>}
          </li>
        ))}
        {jobs.length === 0 && <p className="text-text-muted">No imports yet.</p>}
      </ul>
      {!isDemo && (
        <Button variant="outline" asChild title="Open Settings to import again">
          <Link to="/settings">Import a Timeline file</Link>
        </Button>
      )}
    </CatalogPage>
  );
}

export function HealthPage() {
  const { data } = useCachedAnalytics<{
    duplicateVisits: number;
    overlappingActivities: number;
    unknownModes: number;
    midnightCrossings: number;
  }>('data-health');
  const { data: importStatus } = useImportStatus();
  const stats = data && !Array.isArray(data) ? data : null;
  const midnightHigh = (stats?.midnightCrossings ?? 0) >= 20;
  const tzWarn = Boolean(importStatus?.timezoneWarning?.warn) || midnightHigh;
  return (
    <CatalogPage title="Data health" description="Things in your import that may make a day look odd.">
      {stats ? (
        <ul className="space-y-2 text-sm">
          <li>Duplicate visits: {stats.duplicateVisits.toLocaleString()}</li>
          <li>Journeys that overlap another: {stats.overlappingActivities.toLocaleString()}</li>
          <li>Journeys with no travel type: {stats.unknownModes.toLocaleString()}</li>
          <li>Stays that ran past midnight: {stats.midnightCrossings.toLocaleString()}</li>
        </ul>
      ) : (
        <p className="text-sm text-text-muted">Health stats appear after the next Timeline import.</p>
      )}
      {tzWarn && (
        <p className="mt-4 rounded-lg border border-border bg-bg/60 px-3 py-2 text-sm text-text-muted">
          {TIMEZONE_SKEW_COPY}
        </p>
      )}
    </CatalogPage>
  );
}

export function UpdatesPage() {
  return (
    <CatalogPage title="Changelog" description="What changed in Locations.">
      <ChangelogList />
    </CatalogPage>
  );
}
