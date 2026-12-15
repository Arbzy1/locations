import { Link } from 'react-router-dom';
import { MapPinned } from 'lucide-react';
import { Button } from '../ui/button';
import ThemeToggle from '../shell/ThemeToggle';
import { useSession } from '../../lib/auth';

const NAV = [
  { to: '/view', label: 'Free viewer', title: 'See a Timeline file on a map, no account needed' },
  { to: '/guides', label: 'Guides', title: 'How to export, view and keep your Timeline' },
  { to: '/pricing', label: 'Pricing', title: 'Plans and import access' },
  { to: '/status', label: 'Status', title: 'Worker and database health' },
  { to: '/changelog', label: 'Changelog', title: 'What changed recently' },
] as const;

export default function MarketingHeader() {
  const { data: session } = useSession();
  const signedIn = Boolean(session?.user);

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur-sm safe-pt">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-2 px-4 py-2 sm:px-6">
        <Button asChild variant="ghost" className="h-11 min-w-0 shrink-0 gap-2 px-2" title="Locations home">
          <Link to={signedIn ? '/hotspots' : '/'}>
            <MapPinned size={18} className="text-accent" />
            <span className="font-display font-semibold max-[400px]:sr-only">Locations</span>
          </Link>
        </Button>
        {/* On phones the links get a row of their own, which scrolls on narrow ones. */}
      <nav
        className="order-last flex w-full min-w-0 items-center gap-1 overflow-x-auto sm:order-none sm:w-auto sm:flex-1"
        aria-label="Product"
      >
          {NAV.map((item) => (
            <Button key={item.to} asChild variant="ghost" size="sm" className="shrink-0 whitespace-nowrap" title={item.title}>
              <Link to={item.to}>{item.label}</Link>
            </Button>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <ThemeToggle className="h-11 w-11" />
          {signedIn ? (
            <Button asChild title="Open the explorer">
              <Link to="/hotspots">Open app</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" title="Sign in">
                <Link to="/login">Sign in</Link>
              </Button>
              <Button asChild title="Create an account">
                <Link to="/signup">Sign up</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
