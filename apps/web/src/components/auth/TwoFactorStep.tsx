import { useState, type FormEvent } from 'react';
import { authClient } from '../../lib/auth';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { InlineNote } from '../ui/states';

/** The second step of a password sign-in for accounts with two-step sign-in on. */
export default function TwoFactorStep({ onCancel }: { onCancel: () => void }) {
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(false);
  const [trust, setTrust] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const value = code.replace(/\s+/g, '');
      const result = backup
        ? await authClient.twoFactor.verifyBackupCode({ code: value, trustDevice: trust })
        : await authClient.twoFactor.verifyTotp({ code: value, trustDevice: trust });
      if (result.error) {
        setError(result.error.message || 'That code did not work. Check it and try again.');
        return;
      }
      window.location.assign('/hotspots');
    } catch {
      setError('Unable to check the code. Check your connection.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3" aria-label="Two-step sign-in">
      <p className="text-sm text-text-muted">
        {backup
          ? 'Enter one of the backup codes you saved when you turned on two-step sign-in. Each works once.'
          : 'Enter the 6-digit code from your authenticator app.'}
      </p>
      <Input
        title={backup ? 'One of your saved backup codes' : 'The 6-digit code from your authenticator app'}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        inputMode={backup ? 'text' : 'numeric'}
        autoComplete="one-time-code"
        maxLength={backup ? 24 : 8}

        placeholder={backup ? 'Backup code' : '123456'}
        aria-label={backup ? 'Backup code' : 'Authenticator code'}
      />
      <label className="flex min-h-11 items-center gap-2 text-sm text-text-muted">
        <input title="Skip this step on this device for 30 days" type="checkbox" className="h-4 w-4" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
        Don&apos;t ask again on this device for 30 days
      </label>
      {error ? <InlineNote>{error}</InlineNote> : null}
      <Button title="Check the code and sign in" type="submit" className="w-full" disabled={loading || !code.trim()}>
        {loading ? 'Checking…' : 'Sign in'}
      </Button>
      <div className="flex justify-between text-sm">
        <button
          title={backup ? 'Enter a code from your authenticator app instead' : 'Enter a saved backup code instead'}
          type="button"
          className="text-accent underline"
          onClick={() => {
            setBackup((b) => !b);
            setCode('');
            setError('');
          }}
        >
          {backup ? 'Use the authenticator app' : 'Use a backup code'}
        </button>
        <button title="Go back to email and password" type="button" className="text-text-muted underline" onClick={onCancel}>
          Back
        </button>
      </div>
    </form>
  );
}
