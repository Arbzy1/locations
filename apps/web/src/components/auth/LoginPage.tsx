import { useState, type FormEvent } from 'react';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { Link } from 'react-router-dom';
import { authClient, signIn, continueWithGoogle } from '../../lib/auth';
import { startDemoSession } from '../../lib/demo';
import { Play, KeyRound } from 'lucide-react';
import PasswordInput from './PasswordInput';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { EjectField } from '../ui/eject-field';
import AuthShell from './AuthShell';
import GoogleButton from './GoogleButton';
import { usePublicConfig } from '../../hooks/useApi';
import TurnstileBox from './TurnstileBox';
import TwoFactorStep from './TwoFactorStep';
import { InlineNote } from '../ui/states';

/** Better Auth's answer to a password sign-in when the account has two-step sign-in on. */
function needsSecondStep(data: unknown): boolean {
  return Boolean(data && typeof data === 'object' && (data as { twoFactorRedirect?: boolean }).twoFactorRedirect);
}

export default function LoginPage() {
  const { data: config } = usePublicConfig();
  const googleAuth = Boolean(config?.googleAuth);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [passwordless, setPasswordless] = useState(false);
  /** Set when a password sign-in is refused because the email was never verified. */
  const [verifyNeeded, setVerifyNeeded] = useState(false);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [secondStep, setSecondStep] = useState(false);

  useDocumentTitle('Sign in');

  const busy = loading || demoLoading || googleLoading || passkeyLoading;
  const passkeySupported =
    typeof window !== 'undefined' && 'PublicKeyCredential' in window;

  const sendMagicLink = async () => {
    setError('');
    if (!email) {
      setError('Enter your email first.');
      return;
    }
    setLoading(true);
    try {
      const result = await authClient.signIn.magicLink({
        email,
        callbackURL: `${window.location.origin}/hotspots`,
      });
      if (result.error) {
        setError(result.error.message || 'Could not send sign-in link');
        return;
      }
      setLinkSent(true);
    } catch {
      setError('Unable to send sign-in link.');
    } finally {
      setLoading(false);
    }
  };

  const sendOtp = async () => {
    setError('');
    if (!email) {
      setError('Enter your email first.');
      return;
    }
    setOtpLoading(true);
    try {
      const result = await authClient.emailOtp.sendVerificationOtp({
        email,
        type: 'sign-in',
      });
      if (result.error) {
        setError(result.error.message || 'Could not send sign-in code');
        return;
      }
      setOtpSent(true);
    } catch {
      setError('Unable to send sign-in code.');
    } finally {
      setOtpLoading(false);
    }
  };

  const verifyOtp = async () => {
    setError('');
    setOtpLoading(true);
    try {
      const result = await authClient.signIn.emailOtp({ email, otp });
      if (result.error) {
        setError(result.error.message || 'Invalid code');
      }
    } catch {
      setError('Unable to verify code.');
    } finally {
      setOtpLoading(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await signIn.email({ email, password });
      if (result.error) {
        if (result.error.code === 'EMAIL_NOT_VERIFIED') {
          // Sign-in alone never re-sends anything: email a fresh code and ask for it here.
          await sendVerifyCode();
          return;
        }
        setError(result.error.message || 'Sign in failed');
        return;
      }
      if (needsSecondStep(result.data)) setSecondStep(true);
    } catch {
      setError('Unable to sign in. Check your connection.');
    } finally {
      setLoading(false);
    }
  };

  const sendVerifyCode = async () => {
    const sent = await authClient.emailOtp.sendVerificationOtp({ email, type: 'email-verification' });
    if (sent.error) {
      setError(sent.error.message || 'Your email is not verified, and we could not send a new code.');
      return;
    }
    setVerifyNeeded(true);
  };

  const confirmVerifyCode = async () => {
    setError('');
    setVerifyLoading(true);
    try {
      const verified = await authClient.emailOtp.verifyEmail({ email, otp: verifyCode });
      if (verified.error) {
        setError(verified.error.message || 'That code did not work. Check it, or send a new one.');
        return;
      }
      const result = await signIn.email({ email, password });
      if (result.error) setError(result.error.message || 'Email verified. Sign in again.');
      else if (needsSecondStep(result.data)) setSecondStep(true);
    } catch {
      setError('Unable to verify code.');
    } finally {
      setVerifyLoading(false);
    }
  };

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

  const tryPasskey = async () => {
    setError('');
    setPasskeyLoading(true);
    try {
      const result = await authClient.signIn.passkey();
      if (result.error) {
        setError(
          result.error.message ||
            'Passkey sign-in did not complete. Try again or sign in another way.',
        );
        return;
      }
      window.location.assign('/hotspots');
    } catch {
      setError('Unable to use a passkey. Try another sign-in method.');
    } finally {
      setPasskeyLoading(false);
    }
  };

  const tryGoogle = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      const result = await continueWithGoogle();
      if (result.error) {
        setError(result.error.message || 'Google sign-in failed');
        setGoogleLoading(false);
      }
    } catch {
      setError('Unable to start Google sign-in.');
      setGoogleLoading(false);
    }
  };

  if (secondStep) {
    return (
      <AuthShell title="Two-step sign-in" subtitle="One more step to keep your history private.">
        <TwoFactorStep
          onCancel={() => {
            setSecondStep(false);
            setPassword('');
          }}
        />
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Sign in" subtitle="Your Google Timeline, private, as a map journal.">
      {googleAuth ? (
        <GoogleButton disabled={busy} onClick={() => void tryGoogle()} />
      ) : null}

      {passkeySupported ? (
        <Button
          type="button"
          variant="outline"
          className="mt-3 w-full"
          title="Sign in with a passkey on this device"
          disabled={busy}
          onClick={() => void tryPasskey()}
        >
          <KeyRound size={16} />
          {passkeyLoading ? 'Waiting for passkey...' : 'Sign in with a passkey'}
        </Button>
      ) : null}

      {googleAuth ? (
        <div className="my-5 flex items-center gap-3">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs text-text-muted">or use email</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      ) : null}

      <form onSubmit={onSubmit}>
        <EjectField label="Email" htmlFor="email" className="mb-4">
          <Input
            id="email"
            type="email"
            required
            autoComplete="email"
            title="Your account email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </EjectField>
        <EjectField label="Password" htmlFor="password" className="mb-4">
          <PasswordInput
            id="password"
            required
            autoComplete="current-password"
            title="Your account password"
            wrapperClassName=""
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </EjectField>
        {error ? (
          <InlineNote boxed className="mb-4">{error}</InlineNote>
        ) : null}
        {verifyNeeded ? (
          <div className="mb-4 space-y-2 rounded-lg border border-border bg-bg p-3">
            <p className="text-sm text-text">
              Your email is not verified yet. We have sent a new 6-digit code to {email}. Check spam
              if it is not there in a minute.
            </p>
            <EjectField label="Verification code" htmlFor="verify-code">
              <Input
                id="verify-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                title="Six-digit verification code from your email"
                value={verifyCode}
                onChange={(e) => setVerifyCode(e.target.value.trim())}
              />
            </EjectField>
            <div className="flex gap-2">
              <Button
                type="button"
                className="flex-1"
                title="Verify your email and sign in"
                disabled={verifyLoading || verifyCode.length < 6}
                onClick={() => void confirmVerifyCode()}
              >
                {verifyLoading ? 'Verifying…' : 'Verify and sign in'}
              </Button>
              <Button
                type="button"
                variant="outline"
                title="Email a new verification code"
                disabled={verifyLoading}
                onClick={() => void sendVerifyCode()}
              >
                Send again
              </Button>
            </div>
          </div>
        ) : null}
        <TurnstileBox action="login" />
        <Button type="submit" className="w-full" title="Sign in" disabled={busy}>
          {loading ? 'Signing in…' : 'Sign in'}
        </Button>
        <div className="mt-2 flex justify-between text-sm">
          <Link className="inline-flex min-h-11 items-center text-accent hover:underline" to="/signup" title="Create an account">
            Create account
          </Link>
          <Link className="inline-flex min-h-11 items-center text-accent hover:underline" to="/forgot" title="Reset your password">
            Forgot password
          </Link>
        </div>
      </form>

      <Button
        type="button"
        variant="ghost"
        className="mt-4 w-full justify-center text-text-muted"
        title="Sign in with a magic link or email code"
        onClick={() => setPasswordless((open) => !open)}
      >
        {passwordless ? 'Hide passwordless options' : 'Sign in without a password'}
      </Button>
      {passwordless ? (
        <div className="mt-2 flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            title="Email a one-time sign-in link"
            disabled={busy}
            onClick={() => void sendMagicLink()}
          >
            {linkSent ? 'Link sent' : 'Email me a sign-in link'}
          </Button>
          <Button
            type="button"
            variant="outline"
            title="Email a six-digit sign-in code"
            disabled={otpLoading || demoLoading || googleLoading}
            onClick={() => void sendOtp()}
          >
            {otpSent ? 'Code sent' : 'Email me a code'}
          </Button>
          {otpSent ? (
            <>
              <EjectField label="Sign-in code" htmlFor="signin-otp">
                <Input
                  id="signin-otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  title="Six-digit sign-in code from email"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                />
              </EjectField>
              <Button
                type="button"
                title="Verify sign-in code"
                disabled={otpLoading || otp.length < 6}
                onClick={() => void verifyOtp()}
              >
                {otpLoading ? 'Verifying…' : 'Verify code'}
              </Button>
            </>
          ) : null}
        </div>
      ) : null}

      <div className="my-5 flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs text-text-muted">new here?</span>
        <span className="h-px flex-1 bg-border" />
      </div>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        title="Try the public demo with sample journeys"
        onClick={() => void tryDemo()}
        disabled={busy}
      >
        <Play size={16} />
        {demoLoading ? 'Starting demo…' : 'Try the demo'}
      </Button>

      <p className="mt-4 text-center text-sm">
        <Link className="inline-flex min-h-11 items-center text-accent hover:underline" to="/" title="Product home">
          About Locations
        </Link>
      </p>
    </AuthShell>
  );
}
