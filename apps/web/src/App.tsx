import StorageChoices from './components/legal/StorageChoices';
import { lazy, Suspense, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { usePublicConfig } from './hooks/useApi';
import { isUnauthorized } from './lib/api-client';
import { useDocumentTitle } from './hooks/useDocumentTitle';
import { installErrorReporting, setErrorReportsEnabled } from './lib/error-reports';
import { useSession } from './lib/auth';
import LoginPage from './components/auth/LoginPage';
import SignupPage from './components/auth/SignupPage';
import ForgotPage from './components/auth/ForgotPage';
import ResetPasswordPage from './components/auth/ResetPasswordPage';
import LandingPage from './components/marketing/LandingPage';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Toaster } from './components/ui/sonner';
import { Loader2 } from 'lucide-react';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (isUnauthorized(error)) return false;
        return failureCount < 2;
      },
    },
  },
});

const AuthedApp = lazy(() => import('./AuthedApp'));
// Rarely the first page anyone opens, so they stay out of the entry bundle (which
// signed-in users also download). Landing stays eager: it is the signed-out home.
const PricingPage = lazy(() => import('./components/marketing/PricingPage'));
const StatusPage = lazy(() => import('./components/marketing/StatusPage'));
const ChangelogPage = lazy(() => import('./components/marketing/ChangelogPage'));
const TimelineGuidePage = lazy(() => import('./components/marketing/TimelineGuidePage'));
const TimelineViewerPage = lazy(() => import('./components/marketing/TimelineViewerPage'));
const GuidesPage = lazy(() => import('./components/marketing/GuidesPage'));
const PrivacyRoute = lazy(() => import('./components/legal/LegalRoutes').then((m) => ({ default: m.PrivacyRoute })));
const TermsRoute = lazy(() => import('./components/legal/LegalRoutes').then((m) => ({ default: m.TermsRoute })));
const CookiesRoute = lazy(() => import('./components/legal/LegalRoutes').then((m) => ({ default: m.CookiesRoute })));

const DpaRoute = lazy(() => import('./components/legal/LegalRoutes').then((m) => ({ default: m.DpaRoute })));

const AccessibilityRoute = lazy(() => import('./components/legal/LegalRoutes').then((m) => ({ default: m.AccessibilityRoute })));

const ImpressumRoute = lazy(() => import('./components/legal/LegalRoutes').then((m) => ({ default: m.ImpressumRoute })));

const SubprocessorsRoute = lazy(() => import('./components/legal/LegalRoutes').then((m) => ({ default: m.SubprocessorsRoute })));

function bootFallback() {
  return (
    <div className="flex h-dvh w-screen items-center justify-center bg-bg text-text-muted">
      <Loader2 className="animate-spin text-accent" size={24} />
    </div>
  );
}

function AuthGate() {
  const { data: session, isPending } = useSession();
  const { data: config, isPending: configPending } = usePublicConfig();
  const landing = config?.flags?.landing !== false;

  // Only the first session check shows the spinner. Better Auth re-checks the session
  // after sign-up and sign-in requests; swapping the page out then threw away the
  // sign-up and login forms (their "enter the code" step) so the page looked like it
  // refreshed and lost what was typed.
  const [sessionLoadedOnce, setSessionLoadedOnce] = useState(false);
  if (!isPending && !sessionLoadedOnce) setSessionLoadedOnce(true);
  const firstLoad = !sessionLoadedOnce;

  // Signed in, the authed shell owns the tab title (undefined leaves it).
  useDocumentTitle(
    session?.user && !isPending && !configPending ? undefined : landing || isPending || configPending ? null : 'Sign in',
  );

  useEffect(() => {
    if (firstLoad || session?.user) void import('./AuthedApp');
  }, [firstLoad, session?.user]);

  if ((firstLoad && isPending) || (!session?.user && configPending)) {
    return bootFallback();
  }

  if (!session?.user) {
    return (
      <Routes>
        <Route path="/" element={landing ? <LandingPage /> : <LoginPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot" element={<ForgotPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  return (
    <Suspense fallback={bootFallback()}>
      <AuthedApp />
    </Suspense>
  );
}

function AppRoutes() {
  const location = useLocation();
  const { data: config } = usePublicConfig();
  const errorReports = config?.errorReports === true;
  useEffect(() => {
    setErrorReportsEnabled(errorReports);
    if (errorReports) installErrorReporting();
  }, [errorReports]);
  return (
    <ErrorBoundary resetKey={location.pathname} title="This page encountered an error.">
      <Suspense fallback={bootFallback()}>
        <Routes>
          <Route path="/dpa" element={<DpaRoute />} />
          <Route path="/accessibility" element={<AccessibilityRoute />} />
          <Route path="/impressum" element={<ImpressumRoute />} />
          <Route path="/subprocessors" element={<SubprocessorsRoute />} />
          <Route path="/privacy" element={<PrivacyRoute />} />
          <Route path="/terms" element={<TermsRoute />} />
          <Route path="/cookies" element={<CookiesRoute />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/status" element={<StatusPage />} />
          <Route path="/changelog" element={<ChangelogPage />} />
          <Route path="/timeline-guide" element={<TimelineGuidePage />} />
          <Route path="/view" element={<TimelineViewerPage />} />
          <Route path="/guides" element={<GuidesPage />} />
          <Route path="/guides/:slug" element={<GuidesPage />} />
          <Route path="/*" element={<AuthGate />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Toaster />
        <StorageChoices />
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
