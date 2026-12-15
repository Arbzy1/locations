import { useState } from 'react';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { Link } from 'react-router-dom';
import { Camera, Download, FileUp, Fuel, Map as MapIcon, Play, Receipt, ShieldCheck, TrainFront } from 'lucide-react';
import dayDark from '../../assets/landing/day-dark.webp';
import dayDarkPhone from '../../assets/landing/day-dark-phone.webp';
import dayLight from '../../assets/landing/day-light.webp';
import dayLightPhone from '../../assets/landing/day-light-phone.webp';
import insightsDark from '../../assets/landing/insights-dark.webp';
import insightsDarkPhone from '../../assets/landing/insights-dark-phone.webp';
import insightsLight from '../../assets/landing/insights-light.webp';
import insightsLightPhone from '../../assets/landing/insights-light-phone.webp';
import visitedDark from '../../assets/landing/visited-dark.webp';
import visitedDarkPhone from '../../assets/landing/visited-dark-phone.webp';
import visitedLight from '../../assets/landing/visited-light.webp';
import visitedLightPhone from '../../assets/landing/visited-light-phone.webp';
import { usePublicConfig } from '../../hooks/useApi';
import { startDemoSession } from '../../lib/demo';
import { LegalFooter } from '../legal/LegalFooter';
import { Button } from '../ui/button';
import { InlineNote } from '../ui/states';
import MarketingHeader from './MarketingHeader';
import Screenshot from './Screenshot';

const STEPS = [
  {
    icon: Download,
    title: 'Export',
    body: 'Save your Timeline from the Google Maps app on your phone. The guide shows each tap.',
  },
  {
    icon: FileUp,
    title: 'Upload',
    body: 'Choose the file. Your browser reads it and shows what it found before anything is added.',
  },
  {
    icon: MapIcon,
    title: 'Explore',
    body: 'Open any day, see where you spend your time, and look back over years of trips.',
  },
] as const;

const MORE = [
  {
    icon: TrainFront,
    title: 'Trains that Google missed',
    body: 'Rides in Great Britain and Ireland that Google called drives are found from your GPS points and drawn along the railway.',
  },
  {
    icon: Receipt,
    title: 'HMRC mileage',
    body: 'Mark your business drives and print a mileage claim for any UK tax year.',
  },
  {
    icon: Fuel,
    title: 'What a drive costs',
    body: 'Fuel or charging, tolls and clean-air charges for a UK journey.',
  },
  {
    icon: Camera,
    title: 'Photos on the map',
    body: 'See your photos where you took them. They stay on your device.',
  },
] as const;

const PRIVACY = [
  'Your history is private to your account. The database itself stops one account reading another.',
  'We keep the stays, journeys and GPS points from your export, but not the file.',
  'No ads, no analytics trackers, and your data is never sold.',
  'Download everything, or delete your account and all of it, from Settings.',
] as const;

const heading = 'font-display text-2xl font-semibold tracking-tight';

export default function LandingPage() {
  const { data: config } = usePublicConfig();
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState('');

  useDocumentTitle();

  const tryDemo = async () => {
    setError('');
    setDemoLoading(true);
    const result = await startDemoSession();
    if (!result.ok) {
      setError(result.error);
      setDemoLoading(false);
      return;
    }
    window.location.assign('/hotspots');
  };

  return (
    <div className="min-h-dvh w-full min-w-0 bg-bg text-text">
      <MarketingHeader />
      <main className="mx-auto max-w-5xl space-y-16 px-4 pt-8 sm:px-6 sm:pt-14">
        <section className="ui-enter">
          <div className="max-w-2xl">
            <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-5xl">
              Your Google Timeline on a private map
            </h1>
            <p className="mt-4 text-base leading-relaxed text-text-muted">
              Every day, trip and place you have been, from the history Google already recorded for you.
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                title="Try the public demo with sample journeys"
                onClick={() => void tryDemo()}
                disabled={demoLoading}
              >
                <Play size={16} />
                {demoLoading ? 'Starting demo…' : 'Try the demo'}
              </Button>
              {config?.signupDisabled ? (
                <p className="self-center text-sm text-text-muted">New accounts are closed for now.</p>
              ) : (
                <Button asChild variant="outline" title="Create an account">
                  <Link to="/signup">Create account</Link>
                </Button>
              )}
            </div>
            <p className="mt-2 text-sm text-text-muted">The demo uses made-up journeys and needs no account.</p>
            {error ? (
              <InlineNote boxed className="mt-3">
                {error}
              </InlineNote>
            ) : null}
          </div>
          <div className="mt-8">
            <Screenshot
              eager
              dark={{ desktop: dayDark, phone: dayDarkPhone }}
              light={{ desktop: dayLight, phone: dayLightPhone }}
              alt="Day View in the demo: a walk and a bus ride across a city map, numbered to match the day's timeline"
            />
          </div>
        </section>

        <section aria-labelledby="steps">
          <h2 id="steps" className={heading}>
            Three steps
          </h2>
          <ol className="mt-6 grid gap-6 sm:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, body }, i) => (
              <li key={title}>
                <Icon size={22} className="text-accent" aria-hidden />
                <h3 className="mt-3 font-semibold">
                  {i + 1}. {title}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-text-muted">{body}</p>
              </li>
            ))}
          </ol>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button asChild variant="outline" title="How to export your Google Maps Timeline">
              <Link to="/timeline-guide">Timeline export guide</Link>
            </Button>
            <Button asChild variant="ghost" title="See a Timeline file on a map, read in your browser, no account needed">
              <Link to="/view">View a file without an account</Link>
            </Button>
          </div>
        </section>

        <section aria-labelledby="look-back" className="space-y-10">
          <h2 id="look-back" className={heading}>
            Look back over years
          </h2>
          <div className="grid gap-8 sm:grid-cols-2">
            <div>
              <Screenshot
                dark={{ desktop: visitedDark, phone: visitedDarkPhone }}
                light={{ desktop: visitedLight, phone: visitedLightPhone }}
                alt="Where you've been in the demo: counts of countries, cities and UK councils above a world map"
              />
              <h3 className="mt-4 font-semibold">Where you've been</h3>
              <p className="mt-1 text-sm leading-relaxed text-text-muted">
                Every country, city and UK council you have visited, counted from your own history.
              </p>
            </div>
            <div>
              <Screenshot
                dark={{ desktop: insightsDark, phone: insightsDarkPhone }}
                light={{ desktop: insightsLight, phone: insightsLightPhone }}
                alt="Insights in the demo: distance, days, journeys and places this year, compared with last year"
              />
              <h3 className="mt-4 font-semibold">Any period, compared</h3>
              <p className="mt-1 text-sm leading-relaxed text-text-muted">
                Distance, places and time spent for any dates, next to the same dates a year earlier.
              </p>
            </div>
          </div>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {MORE.map(({ icon: Icon, title, body }) => (
              <li key={title}>
                <Icon size={20} className="text-accent" aria-hidden />
                <h3 className="mt-2 text-sm font-semibold">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-text-muted">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="privacy" className="rounded-2xl border border-border bg-surface p-6 sm:p-8">
          <h2 id="privacy" className={heading}>
            Your history stays yours
          </h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {PRIVACY.map((line) => (
              <li key={line} className="flex items-start gap-3 text-sm leading-relaxed">
                <ShieldCheck size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm leading-relaxed text-text-muted">
            Maps, routes and place names come from other services, which are sent the coordinates they need to answer.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild variant="outline" title="Read the privacy policy">
              <Link to="/privacy">Privacy policy</Link>
            </Button>
            <Button asChild variant="ghost" title="See which services Locations uses, and where they are">
              <Link to="/subprocessors">Services we use</Link>
            </Button>
          </div>
        </section>
        <p className="text-xs text-text-muted">
          Screenshots show the demo. Map data © OpenStreetMap contributors, OpenMapTiles and OpenFreeMap.
        </p>
      </main>
      <div className="mx-auto max-w-5xl px-4 pt-10 pb-10 sm:px-6">
        <LegalFooter />
      </div>
    </div>
  );
}
