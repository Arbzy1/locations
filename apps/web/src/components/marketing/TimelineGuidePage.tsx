import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../lib/auth';
import TimelineExportGuide from '../explorer/TimelineExportGuide';
import { Button } from '../ui/button';
import MarketingLayout from './MarketingLayout';

export default function TimelineGuidePage() {
  const { data: session } = useSession();
  const user = session?.user as { role?: string } | undefined;

  useEffect(() => {
    document.title = 'Google Timeline export guide · Locations';
  }, []);

  return (
    <MarketingLayout title="Google Timeline export guide">
      <div className="max-w-2xl space-y-4">
        <TimelineExportGuide />
        <div className="space-y-2">
          <h2 className="font-display text-base font-semibold text-text">Once you have the file</h2>
          <p>Open Locations on the device with the file. In Settings, open Timeline and choose your file. Check the dates and counts in the preview before you import.</p>
          {user?.role === 'demo' ? (
            <p>To import your own history, sign out of the demo and sign in to your Locations account.</p>
          ) : (
            <Button asChild title={user ? 'Open Timeline settings' : 'Sign in to import your Timeline'}>
              <Link to={user ? '/settings?section=data' : '/login'}>{user ? 'Open Timeline settings' : 'Sign in to import'}</Link>
            </Button>
          )}
        </div>
      </div>
    </MarketingLayout>
  );
}
