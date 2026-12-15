import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useLiveSync } from './hooks/useLiveSync';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { TabId } from './types';
import {
  useImportStatus,
  useInvalidateLocationQueries,
  useAggregatesStatus,
  useOverview,
} from './hooks/useApi';
import { useSession, signOut } from './lib/auth';
import { UnitsProvider, useUnits } from './lib/units';
import { MODE_DETECTOR_VERSION } from '@locations/db/rail';
import { toast } from 'sonner';
import { useTheme } from './lib/theme';
import { openStorageChoices } from './lib/preference-storage';
import { loadNavExpanded, saveNavExpanded } from './lib/nav/nav-memory';
import { interactiveMotion, reducedInteractiveMotion } from './lib/motion';
import { cn } from './lib/utils';
import ThemeToggle from './components/shell/ThemeToggle';
import CommandPalette from './components/shell/CommandPalette';
import { AppVersion } from './components/shell/AppVersion';
import { Button } from './components/ui/button';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Sheet, SheetContent } from './components/ui/sheet';
import SectionTabs from './components/shell/SectionTabs';
import MapModeSwitch from './components/shell/MapModeSwitch';
import { loadMapMode, mapModePath, saveMapMode, type MapMode } from './lib/nav/map-mode';
import { isCatalogPath, catalogTitle, sectionFor } from './lib/nav/paths';
import { shouldFireImportCutIn, type ImportCutInJob } from './lib/explorer/import-cut-in';
import { adminPageLabel } from './components/admin/adminNav';
import {
  Fuel,
  Map as MapIcon,
  MapPin,
  Calendar,
  Compass,
  TrendingUp,
  Loader2,
  LogOut,
  Settings,
  MoreHorizontal,
  PanelLeft,
  PanelLeftClose,
  Shield,
  LayoutGrid,
} from 'lucide-react';

const loadHotspotsView = () => import('./components/explorer/HotspotsView');
const loadDayView = () => import('./components/explorer/DayView');
const loadRoutesView = () => import('./components/explorer/RoutesView');
const loadDayTripsView = () => import('./components/explorer/DayTripsView');
const loadInsightsView = () => import('./components/explorer/InsightsView');
const loadSettingsView = () => import('./components/settings/SettingsView');
const loadCatalogRouter = () => import('./components/catalog/CatalogRouter');
const loadJourneyCostView = () => import('./components/brim/JourneyCostView');
const loadGetStarted = () => import('./components/shell/GetStarted');
const loadImportCutIn = () => import('./components/ImportCutIn');
const loadDemoTour = () => import('./components/shell/DemoTour');

const HotspotsView = lazy(loadHotspotsView);
const DayView = lazy(loadDayView);
const RoutesView = lazy(loadRoutesView);
const DayTripsView = lazy(loadDayTripsView);
const InsightsView = lazy(loadInsightsView);
const SettingsView = lazy(loadSettingsView);
const CatalogRouter = lazy(loadCatalogRouter);
const JourneyCostView = lazy(loadJourneyCostView);
const GetStarted = lazy(loadGetStarted);
const ImportCutIn = lazy(loadImportCutIn);
const DemoTour = lazy(loadDemoTour);

function ViewFallback() {
  return (
    <div className="flex h-full items-center justify-center text-text-muted">
      <Loader2 className="animate-spin text-accent" size={24} />
    </div>
  );
}

const TAB_LABELS: Record<TabId, string> = {
  hotspots: 'Hotspots',
  day: 'Day View',
  routes: 'Routes',
  trips: 'Day Trips',
  insights: 'Insights',
  'journey-cost': 'Journey Cost',
  settings: 'Settings',
};

type NavId = 'map' | 'day' | 'trips' | 'places' | 'insights' | 'journey-cost';

/** The primary destinations. Map opens the heatmap or the journey lines. */
const NAV: { id: NavId; label: string; short: string; icon: React.ReactNode }[] = [
  { id: 'map', label: 'Map', short: 'Map', icon: <MapIcon size={18} /> },
  { id: 'day', label: 'Days', short: 'Days', icon: <Calendar size={18} /> },
  { id: 'trips', label: 'Trips', short: 'Trips', icon: <Compass size={18} /> },
  { id: 'places', label: 'Places', short: 'Places', icon: <MapPin size={18} /> },
  { id: 'insights', label: 'Insights', short: 'Insights', icon: <TrendingUp size={18} /> },
  { id: 'journey-cost', label: TAB_LABELS['journey-cost'], short: 'Cost', icon: <Fuel size={18} /> },
];

function tabFromPath(pathname: string): TabId {
  if (pathname.startsWith('/day')) return 'day';
  if (pathname.startsWith('/routes')) return 'routes';
  if (pathname === '/trips' || pathname === '/trips/') return 'trips';
  if (pathname.startsWith('/insights') || pathname.startsWith('/review')) return 'insights';
  if (pathname.startsWith('/settings')) return 'settings';
  if (pathname.startsWith('/journey-cost')) return 'journey-cost';
  return 'hotspots';
}

function pathForTab(id: TabId, date?: string) {
  if (id === 'day') return date ? `/day/${date}` : '/day';
  return `/${id}`;
}

function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

const RAIL_COLLAPSED = 56;
const RAIL_EXPANDED = 208;

function RailLabel({ show, children }: { show: boolean; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.span
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: -6 }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, x: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: -4 }}
          transition={reduce ? { duration: 0.08 } : { duration: 0.2 }}
          className="min-w-0 truncate whitespace-nowrap text-sm"
        >
          {children}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

function NavTabButton({
  tab,
  active,
  onSelect,
  compact,
  expanded,
}: {
  tab: { label: string; short: string; icon: React.ReactNode };
  active: boolean;
  onSelect: () => void;
  compact?: boolean;
  expanded?: boolean;
}) {
  const reduce = useReducedMotion();
  const motionProps = reduce ? reducedInteractiveMotion : interactiveMotion;
  return (
    <motion.button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex items-center rounded-lg transition-colors duration-300 ease-ui',
        compact
          ? 'h-11 min-w-0 flex-1 flex-col justify-center gap-0.5 px-0.5 text-xs'
          : expanded
            ? 'h-11 w-full justify-start gap-2 px-3'
            : 'h-11 w-11 justify-center',
        active ? 'bg-accent/20 text-accent-strong' : 'text-text-muted hover:bg-bg/50 hover:text-text',
      )}
      title={tab.label}
      aria-label={tab.label}
      aria-current={active ? 'page' : undefined}
      {...motionProps}
    >
      {tab.icon}
      {compact && <span className="truncate">{tab.short}</span>}
      <RailLabel show={!!expanded}>{tab.label}</RailLabel>
    </motion.button>
  );
}

function AppContent({ onReplayTour }: { onReplayTour?: () => void }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams();
  const activeTab = tabFromPath(location.pathname);
  const dayViewDate = params.date ?? '';
  const [moreOpen, setMoreOpen] = useState(false);
  const [navExpanded, setNavExpanded] = useState(loadNavExpanded);
  const [cutInJob, setCutInJob] = useState<ImportCutInJob | null>(null);
  const [hostSplit, setHostSplit] = useState(false);
  const reduceMotion = useReducedMotion();
  const navReady = useRef(false);
  const cutInPrimed = useRef(false);
  const cutInPrev = useRef<{ id: string; status: string } | null>(null);
  const { data: overview, isLoading: overviewLoading } = useOverview();
  const { data: importStatus } = useImportStatus({
    poll: true,
  });
  const invalidateLocation = useInvalidateLocationQueries();
  const { timezone: userTimezone } = useUnits();
  const { data: session } = useSession();
  const { moodName } = useTheme();
  const isDemo = (session?.user as { role?: string } | undefined)?.role === 'demo';
  const sessionUserId = (session?.user as { id?: string } | undefined)?.id;
  const isStaff =
    (session?.user as { role?: string } | undefined)?.role === 'admin' ||
    (session?.user as { role?: string } | undefined)?.role === 'developer';
  const adminActive = location.pathname.startsWith('/admin');

  const exploring = isCatalogPath(location.pathname);
  useDocumentTitle(
    adminActive
      ? `Admin · ${adminPageLabel(location.pathname)} · Locations`
      : `${exploring ? catalogTitle(location.pathname) : TAB_LABELS[activeTab]} · Locations`,
  );

  const selectTab = (id: TabId, date?: string) => {
    setMoreOpen(false);
    void navigate(pathForTab(id, date ?? dayViewDate));
  };

  const onMapTab = !exploring && (activeTab === 'hotspots' || activeTab === 'routes');
  const mapMode: MapMode = activeTab === 'routes' ? 'lines' : 'heat';
  useEffect(() => {
    if (onMapTab) saveMapMode(mapMode);
  }, [onMapTab, mapMode]);

  // Every page belongs to one main tab (lib/nav/paths SECTION_TABS); that tab lights up.
  const section = sectionFor(location.pathname);
  const navActive = (id: NavId) => {
    if (id === 'journey-cost') return !exploring && activeTab === 'journey-cost';
    return section === id;
  };
  const settingsActive = activeTab === 'settings' || section === 'settings';
  const showSectionTabs = Boolean(section) && (section !== 'map' || location.pathname === '/replay');
  const selectNav = (id: NavId) => {
    setMoreOpen(false);
    if (id === 'map') void navigate(mapModePath(loadMapMode()));
    // Places opens on Where you've been; the full list is one sub-tab away.
    else if (id === 'places') void navigate('/visited');
    else selectTab(id);
  };

  const importing =
    importStatus?.latestJob?.status === 'pending' ||
    importStatus?.latestJob?.status === 'processing';

  const hasData =
    isDemo ||
    (overview?.total_visits ?? 0) > 0 ||
    (overview?.total_activities ?? 0) > 0;

  useEffect(() => {
    if (exploring) {
      void loadCatalogRouter();
      return;
    }
    if (activeTab === 'journey-cost') {
      void loadJourneyCostView();
      return;
    }
    if (activeTab === 'settings') {
      void loadSettingsView();
      return;
    }
    if (activeTab === 'hotspots') void loadHotspotsView();
    else if (activeTab === 'day') void loadDayView();
    else if (activeTab === 'routes') void loadRoutesView();
    else if (activeTab === 'trips') void loadDayTripsView();
    else if (activeTab === 'insights') void loadInsightsView();
  }, [activeTab, exploring]);

  useEffect(() => {
    if (!overviewLoading && !hasData && !importing) void loadGetStarted();
  }, [overviewLoading, hasData, importing]);

  useEffect(() => {
    cutInPrimed.current = false;
    cutInPrev.current = null;
  }, [sessionUserId]);

  useEffect(() => {
    if (!importStatus) return;
    const latest = importStatus.latestJob;
    const snapshot = latest ? { id: latest.id, status: latest.status } : null;
    if (!cutInPrimed.current) {
      cutInPrimed.current = true;
      cutInPrev.current = snapshot;
      return;
    }
    if (shouldFireImportCutIn(cutInPrev.current, snapshot) && latest && !isDemo) {
      setCutInJob(latest);
    }
    // Cached location queries never go stale on their own; reload them once new data lands.
    const prev = cutInPrev.current;
    if (
      latest?.status === 'ready' &&
      prev?.id === latest.id &&
      (prev.status === 'pending' || prev.status === 'processing')
    ) {
      invalidateLocation();
    }
    cutInPrev.current = snapshot;
  }, [importStatus, isDemo, sessionUserId, invalidateLocation]);

  // Statistics are computed in the browser (Worker free-plan CPU limit). When the server
  // flags them out of date (after an import, a delete or a timezone change), rebuild here.
  const { data: aggregates, refetch: refetchAggregates } = useAggregatesStatus(!isDemo && !importing);
  // Journeys are checked once per detector version for trains Google labelled as driving
  // (and similar). It runs before the statistics rebuild, which picks up the new modes.
  const modesOutdated = Boolean(aggregates) && aggregates?.modeVersion !== MODE_DETECTOR_VERSION;
  useEffect(() => {
    if (!modesOutdated || isDemo || importing) return;
    let cancelled = false;
    const id = toast.loading('Checking your journeys for trains…');
    void import('./lib/import/browser-import')
      .then((m) => m.detectJourneyModes())
      .then(({ changed }) => {
        if (cancelled) return;
        if (changed) {
          toast.success(`Fixed the transport mode of ${changed} ${changed === 1 ? 'journey' : 'journeys'} from your GPS points.`, { id });
          invalidateLocation();
        } else toast.dismiss(id);
        void refetchAggregates();
      })
      .catch(() => toast.error('Could not check your journeys. It will retry next time.', { id }));
    return () => {
      cancelled = true;
    };
  }, [modesOutdated, isDemo, importing, invalidateLocation, refetchAggregates]);
  useEffect(() => {
    if (!aggregates?.stale || modesOutdated || isDemo || importing) return;
    let cancelled = false;
    const id = toast.loading('Updating your statistics…');
    void import('./lib/import/browser-import')
      .then((m) => m.rebuildAggregates({ timezone: userTimezone }))
      .then(() => {
        if (cancelled) return;
        toast.success('Statistics up to date.', { id });
        invalidateLocation();
        void refetchAggregates();
      })
      .catch(() => toast.error('Could not update statistics. They will retry next time.', { id }));
    return () => {
      cancelled = true;
    };
  }, [aggregates?.stale, modesOutdated, isDemo, importing, userTimezone, invalidateLocation, refetchAggregates]);

  // Finished days from the phone buffer: the aggregates rebuild above picks them up.
  const onLiveSynced = useCallback(
    (written: number) => {
      if (written > 0) toast.success(`Added ${written} ${written === 1 ? 'day' : 'days'} from your phone.`);
      invalidateLocation();
      void refetchAggregates();
    },
    [invalidateLocation, refetchAggregates],
  );
  useLiveSync({ enabled: !isDemo && !importing && Boolean(sessionUserId), timezone: userTimezone, onSynced: onLiveSynced });

  useEffect(() => {
    if (isDemo || overviewLoading || importing || hasData) return;
    if (location.pathname === '/hotspots') {
      void navigate('/onboarding', { replace: true });
    }
  }, [isDemo, overviewLoading, importing, hasData, location.pathname, navigate]);

  useEffect(() => {
    if (!navReady.current) {
      navReady.current = true;
      return;
    }
    const delay = reduceMotion ? 80 : 450;
    const id = window.setTimeout(() => window.dispatchEvent(new Event('resize')), delay);
    return () => window.clearTimeout(id);
  }, [navExpanded, reduceMotion]);

  const toggleNav = () => {
    setNavExpanded((current) => {
      const next = !current;
      saveNavExpanded(next);
      return next;
    });
  };

  const handleSelectDate = (date: string) => {
    selectTab('day', date);
  };

  const signOutTitle = session?.user?.email ? `Sign out (${session.user.email})` : 'Sign out';
  const signOutButton = (
    <Button
      type="button"
      variant="ghost"
      size={navExpanded ? 'default' : 'icon'}
      onClick={() => {
        queryClient.clear();
        void signOut();
      }}
      title={signOutTitle}
      aria-label="Sign out"
      className={navExpanded ? 'h-11 w-full justify-start gap-2 px-3' : undefined}
    >
      <LogOut size={16} />
      <RailLabel show={navExpanded}>Sign out</RailLabel>
    </Button>
  );

  return (
    <div className="relative flex h-dvh w-screen flex-col overflow-hidden bg-bg safe-pt safe-px">
      {cutInJob ? (
        <Suspense fallback={null}>
          <ImportCutIn
            job={cutInJob}
            onHostSplit={setHostSplit}
            onDone={() => {
              setCutInJob(null);
              setHostSplit(false);
            }}
          />
        </Suspense>
      ) : null}
      {isDemo && (
        <section aria-label="Demo notice" className="flex shrink-0 flex-col gap-2 border-b border-accent/30 bg-accent/10 px-4 py-2 text-xs text-accent-strong sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <span>
            You&apos;re viewing the <strong className="font-semibold">public demo</strong> with
            sample places - not real personal history.
          </span>
          <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Replay the guided demo tour"
              onClick={() => onReplayTour?.()}
            >
              Tour
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Exit demo and return to the sign-in screen"
              onClick={() => {
                queryClient.clear();
                void signOut();
              }}
            >
              Exit demo
            </Button>
          </div>
        </section>
      )}
      <div
        className={cn(
          'import-cut-in-host flex min-h-0 flex-1 overflow-hidden',
          hostSplit && 'import-cut-in-host--split',
        )}
      >
        <motion.aside
          aria-label="Sidebar"
          className={cn(
            'import-cut-in-host__upper hidden shrink-0 flex-col gap-1 overflow-hidden border-r border-border bg-surface py-4 lg:flex',
            navExpanded ? 'items-stretch px-2' : 'items-center',
          )}
          initial={false}
          animate={{ width: navExpanded ? RAIL_EXPANDED : RAIL_COLLAPSED }}
          transition={
            reduceMotion
              ? { duration: 0.08 }
              : { type: 'spring', stiffness: 400, damping: 28 }
          }
        >
          <Link
            to="/hotspots"
            className={cn(
              'mb-4 font-display font-bold tracking-tight text-accent',
              navExpanded ? 'px-3 text-base' : 'text-lg',
            )}
            title="Locations"
          >
            {navExpanded ? 'Locations' : 'L'}
          </Link>

          {NAV.map((tab) => (
            <NavTabButton
              key={tab.id}
              tab={tab}
              active={navActive(tab.id)}
              onSelect={() => selectNav(tab.id)}
              expanded={navExpanded}
            />
          ))}
          <Button
            asChild
            variant="ghost"
            size={navExpanded ? 'default' : 'icon'}
            className={cn(
              navExpanded ? 'h-11 w-full justify-start gap-2 px-3' : 'h-11 w-11',
              location.pathname === '/discover' && 'bg-accent/20 text-accent-strong',
            )}
            title="All pages"
            aria-label="All pages"
            aria-current={location.pathname === '/discover' ? 'page' : undefined}
          >
            <Link to="/discover">
              <LayoutGrid size={18} />
              <RailLabel show={navExpanded}>All pages</RailLabel>
            </Link>
          </Button>
          {isStaff && (
            <Button
              asChild
              variant="ghost"
              size={navExpanded ? 'default' : 'icon'}
              className={cn(
                navExpanded ? 'h-11 w-full justify-start gap-2 px-3' : 'h-11 w-11',
                adminActive && 'bg-admin/15 text-admin hover:text-admin',
              )}
              title="Open Admin panel"
              aria-label="Open Admin panel"
              aria-current={adminActive ? 'page' : undefined}
            >
              <Link to="/admin">
                <Shield size={18} />
                <RailLabel show={navExpanded}>Admin</RailLabel>
              </Link>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size={navExpanded ? 'default' : 'icon'}
            onClick={toggleNav}
            title={navExpanded ? 'Collapse navigation' : 'Expand navigation'}
            aria-label={navExpanded ? 'Collapse navigation' : 'Expand navigation'}
            aria-expanded={navExpanded}
            className={navExpanded ? 'h-11 w-full justify-start gap-2 px-3' : 'h-11 w-11'}
          >
            {navExpanded ? <PanelLeftClose size={16} /> : <PanelLeft size={16} />}
            <RailLabel show={navExpanded}>Collapse</RailLabel>
          </Button>

          <div
            className={cn(
              'mt-auto flex flex-col gap-2',
              navExpanded ? 'items-stretch' : 'items-center',
            )}
          >
            <ThemeToggle className={navExpanded ? undefined : 'h-11 w-11'} showLabel={navExpanded} />
            <AppVersion compact={!navExpanded} className={navExpanded ? 'w-full' : undefined} />
            {navExpanded && (
              <Button
                asChild
                variant="ghost"
                className="h-11 w-full justify-start px-3"
                title="Open colour moods in Settings"
              >
                <Link to="/settings?section=display">
                  <span className="truncate text-xs text-text-muted">{moodName}</span>
                </Link>
              </Button>
            )}
            {!isDemo && (
              <Button
                type="button"
                variant="ghost"
                size={navExpanded ? 'default' : 'icon'}
                onClick={() => selectTab('settings')}
                className={cn(
                  navExpanded && 'h-11 w-full justify-start gap-2 px-3',
                  settingsActive ? 'bg-accent/20 text-accent-strong' : '',
                )}
                title="Settings"
                aria-label="Settings"
              >
                <Settings size={16} />
                <RailLabel show={navExpanded}>Settings</RailLabel>
              </Button>
            )}
            {signOutButton}
            {navExpanded && (
              <div className="flex flex-wrap gap-x-2 px-3 text-xs">
                <Link to="/impressum" className="inline-flex min-h-11 items-center text-text-muted hover:text-text" title="Read legal policies and operator details">Legal</Link>
                <button type="button" onClick={openStorageChoices} className="inline-flex min-h-11 items-center text-text-muted hover:text-text" title="Change optional browser storage choices">Storage choices</button>
              </div>
            )}
          </div>
        </motion.aside>

        <div className="import-cut-in-host__lower relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex items-center gap-3 border-b border-border px-4 py-2">
            <CommandPalette />
          </div>
          {showSectionTabs && <SectionTabs />}
          <main className="min-h-0 flex-1 overflow-hidden mobile-nav-pad lg:pb-0">
            <ErrorBoundary resetKey={location.pathname} title="This view encountered an error.">
              <Suspense fallback={<ViewFallback />}>
                {exploring ? (
                  <div key={location.pathname} className="ui-enter h-full overflow-hidden">
                    <CatalogRouter />
                  </div>
                ) : activeTab === 'journey-cost' ? (
                  <div key="journey-cost" className="ui-enter h-full overflow-hidden">
                    <JourneyCostView />
                  </div>
                ) : activeTab === 'settings' ? (
                  <div key="settings" className="ui-enter h-full">
                    <SettingsView />
                  </div>
                ) : overviewLoading && !isDemo ? (
                  <div className="flex h-full items-center justify-center text-text-muted">
                    <Loader2 className="animate-spin text-accent" size={24} />
                  </div>
                ) : !hasData ? (
                  importing ? (
                    <div className="ui-enter flex h-full flex-col items-center justify-center gap-3 bg-bg text-text-muted">
                      <Loader2 className="animate-spin text-accent" size={24} />
                      <p className="text-sm">
                        Importing Timeline data…
                        {importStatus?.latestJob?.parsedCount
                          ? ` ${importStatus.latestJob.parsedCount} records`
                          : ''}
                      </p>
                    </div>
                  ) : (
                    <div key="empty" className="ui-enter h-full">
                      <GetStarted isDemo={isDemo} />
                    </div>
                  )
                ) : (
                  <div key={activeTab} className="ui-enter relative h-full overflow-hidden">
                    {onMapTab && (
                      <MapModeSwitch
                        mode={mapMode}
                        onChange={(m) => void navigate(mapModePath(m))}
                        className="absolute top-3 left-1/2 z-[1100] -translate-x-1/2 lg:left-[calc(50%+12rem)]"
                      />
                    )}
                    {activeTab === 'hotspots' && <HotspotsView />}
                    {activeTab === 'day' && <DayView initialDate={dayViewDate} />}
                    {activeTab === 'routes' && <RoutesView />}
                    {activeTab === 'trips' && <DayTripsView onSelectDate={handleSelectDate} />}
                    {activeTab === 'insights' && <InsightsView />}
                  </div>
                )}
              </Suspense>
            </ErrorBoundary>
          </main>

          <nav
            className="absolute inset-x-0 bottom-0 z-[1200] flex items-stretch border-t border-border bg-surface/95 px-0.5 pt-1 min-[375px]:gap-0.5 min-[375px]:px-1 backdrop-blur-sm safe-pb lg:hidden"
            aria-label="Main"
          >
            {NAV.map((tab) => (
              <NavTabButton
                key={tab.id}
                tab={tab}
                active={navActive(tab.id)}
                onSelect={() => selectNav(tab.id)}
                compact
              />
            ))}
            <div className="relative flex min-w-0 flex-1">
              <button
                type="button"
                title="More options"
                aria-label="More options"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
                className={`flex h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-xs transition-colors duration-300 ease-ui ${
                  moreOpen || settingsActive || location.pathname === '/discover'
                    ? 'bg-accent/20 text-accent-strong'
                    : 'text-text-muted hover:bg-bg/50 hover:text-text'
                }`}
              >
                <MoreHorizontal size={18} />
                <span>More</span>
              </button>
              <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
                <SheetContent side="bottom" title="More" className="safe-pb">
                  <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-xs text-text-muted">Theme</span>
                    <ThemeToggle className="h-11 w-11" />
                  </div>
                  <AppVersion className="w-full justify-start" />
                  <Button
                    asChild
                    variant="ghost"
                    className="h-11 justify-start"
                    title="Open colour moods in Settings"
                  >
                    <Link to="/settings?section=display" onClick={() => setMoreOpen(false)}>
                      <span className="text-text-muted">Colour mood:</span> {moodName}
                    </Link>
                  </Button>
                  <Button asChild variant="ghost" className="h-11 justify-start" title="Every page, grouped by tab">
                    <Link to="/discover" onClick={() => setMoreOpen(false)}>
                      <LayoutGrid size={16} />
                      All pages
                    </Link>
                  </Button>
                  {isStaff && (
                    <Button asChild variant="ghost" className="h-11 justify-start" title="Open Admin panel">
                      <Link to="/admin" onClick={() => setMoreOpen(false)}>
                        <Shield size={16} />
                        Admin
                      </Link>
                    </Button>
                  )}
                  {!isDemo && (
                    <Button
                      type="button"
                      variant="ghost"
                      title="Settings"
                      aria-label="Settings"
                      onClick={() => selectTab('settings')}
                      className="h-11 justify-start"
                    >
                      <Settings size={16} />
                      Settings
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setMoreOpen(false);
                      queryClient.clear();
                      void signOut();
                    }}
                    className="h-11 justify-start"
                    title={
                      session?.user?.email ? `Sign out (${session.user.email})` : 'Sign out'
                    }
                    aria-label="Sign out"
                  >
                    <LogOut size={16} />
                    Sign out
                  </Button>
                  <div className="flex gap-1 border-t border-border pt-1">
                    <Button asChild variant="ghost" size="sm" title="Read legal policies and operator details">
                      <Link to="/impressum" onClick={() => setMoreOpen(false)}>Legal</Link>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      title="Change optional browser storage choices"
                      onClick={() => {
                        setMoreOpen(false);
                        openStorageChoices();
                      }}
                    >
                      Storage choices
                    </Button>
                  </div>
                </div>
                </SheetContent>
              </Sheet>
            </div>
          </nav>
        </div>
      </div>
    </div>
  );
}

function DemoTourGate({ replaySignal }: { replaySignal: number }) {
  const { data: session } = useSession();
  const isDemo = (session?.user as { role?: string } | undefined)?.role === 'demo';
  if (!isDemo) return null;
  return (
    <Suspense fallback={null}>
      <DemoTour replaySignal={replaySignal} />
    </Suspense>
  );
}

export default function AuthedApp() {
  const [tourReplay, setTourReplay] = useState(0);
  const replayTour = () => setTourReplay((c) => c + 1);
  const content = <AppContent onReplayTour={replayTour} />;

  return (
    <UnitsProvider>
      <DemoTourGate replaySignal={tourReplay} />
      <Routes>
        <Route path="/" element={<Navigate to="/hotspots" replace />} />
        <Route path="/hotspots" element={content} />
        <Route path="/day/:date?" element={content} />
        <Route path="/routes" element={content} />
        <Route path="/trips" element={content} />
        <Route path="/trips/new" element={content} />
        <Route path="/trips/:start/:end" element={content} />
        <Route path="/insights" element={content} />
        <Route path="/journey-cost" element={content} />
        <Route path="/journey-cost/:section" element={content} />
        <Route path="/settings" element={content} />
        <Route path="/discover" element={content} />
        <Route path="/places" element={content} />
        <Route path="/places/:key" element={content} />
        <Route path="/corridors/:a/:b" element={content} />
        <Route path="/areas" element={content} />
        <Route path="/visited" element={content} />
        <Route path="/areas/:settlement" element={content} />
        <Route path="/coverage" element={content} />
        <Route path="/compare" element={content} />
        <Route path="/replay" element={content} />
        <Route path="/month/:ym" element={content} />
        <Route path="/week/:date" element={content} />
        <Route path="/on-this-day" element={content} />
        <Route path="/gaps" element={content} />
        <Route path="/review" element={content} />
        <Route path="/review/:year" element={content} />
        <Route path="/holidays" element={content} />
        <Route path="/commute" element={content} />
        <Route path="/mileage" element={content} />
        <Route path="/weekday" element={content} />
        <Route path="/firsts" element={content} />
        <Route path="/chapters" element={content} />
        <Route path="/moving" element={content} />
        <Route path="/anomaly" element={content} />
        <Route path="/onboarding" element={content} />
        <Route path="/imports" element={content} />
        <Route path="/health" element={content} />
        <Route path="/admin" element={content} />
        <Route path="/admin/*" element={content} />
        <Route path="/globe" element={content} />
        <Route path="/updates" element={content} />
        <Route path="/badges" element={content} />
        <Route path="/guesses" element={content} />
        <Route path="*" element={<Navigate to="/hotspots" replace />} />
      </Routes>
    </UnitsProvider>
  );
}
