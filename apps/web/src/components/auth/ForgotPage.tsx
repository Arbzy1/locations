import { useState, type FormEvent } from 'react';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { Link } from 'react-router-dom';
import { authClient } from '../../lib/auth';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { EjectField } from '../ui/eject-field';
import AuthShell from './AuthShell';
import TurnstileBox from './TurnstileBox';
import { InlineNote } from '../ui/states';

export default function ForgotPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  useDocumentTitle('Reset password');

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await authClient.requestPasswordReset({
        email,
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (result.error) {
        setError(result.error.message || 'Could not send reset email');
        return;
      }
      setDone(true);
    } catch {
      setError('Unable to send reset email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Reset password" subtitle="We will email a reset link if that address has an account.">
      {done ? (
        <p className="text-sm text-walk">If that email exists, we sent a reset link.</p>
      ) : (
        <form onSubmit={onSubmit}>
          <EjectField label="Email" htmlFor="email" className="mb-4">
            <Input
              id="email"
              type="email"
              required
              title="Account email for password reset"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </EjectField>
          {error ? <InlineNote className="mb-3">{error}</InlineNote> : null}
          <TurnstileBox action="reset" />
          <Button type="submit" className="w-full" title="Send reset link" disabled={loading}>
            {loading ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
      <p className="mt-4 text-center text-sm">
        <Link className="inline-flex min-h-11 items-center text-accent hover:underline" to="/login" title="Back to sign in">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}
