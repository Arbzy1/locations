import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { authClient, useSession } from "../../lib/auth";
import { Button } from "../ui/button";
import { Card, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { EjectField } from "../ui/eject-field";
import PasswordInput from "../auth/PasswordInput";
import { setupKeyFrom } from "../../lib/settings/two-factor";

type Props = {
  onMessage: (msg: string) => void;
  onError: (msg: string) => void;
};

type Setup = { uri: string; backupCodes: string[] };

/** Two-step sign-in with an authenticator app (Better Auth two-factor, TOTP). */
export default function SettingsTwoFactor({ onMessage, onError }: Props) {
  const { data: session, refetch } = useSession();
  const enabled = Boolean((session?.user as { twoFactorEnabled?: boolean } | undefined)?.twoFactorEnabled);
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [codesShown, setCodesShown] = useState<string[] | null>(null);

  const start = async () => {
    setBusy(true);
    const res = await authClient.twoFactor.enable({ password, issuer: "Locations" });
    setBusy(false);
    if (res.error || !res.data || !("totpURI" in res.data)) {
      onError(res.error?.message || "Could not start two-step sign-in. Check your password.");
      return;
    }
    setPassword("");
    setSetup({ uri: res.data.totpURI, backupCodes: res.data.backupCodes });
  };

  const confirm = async () => {
    setBusy(true);
    const res = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s+/g, "") });
    setBusy(false);
    if (res.error) {
      onError(res.error.message || "That code did not work. Check the time on your phone and try again.");
      return;
    }
    setCodesShown(setup?.backupCodes ?? null);
    setSetup(null);
    setCode("");
    await refetch();
    onMessage("Two-step sign-in is on.");
  };

  const turnOff = async () => {
    setBusy(true);
    const res = await authClient.twoFactor.disable({ password });
    setBusy(false);
    if (res.error) {
      onError(res.error.message || "Could not turn off two-step sign-in. Check your password.");
      return;
    }
    setPassword("");
    setCodesShown(null);
    await refetch();
    onMessage("Two-step sign-in is off.");
  };

  const newCodes = async () => {
    setBusy(true);
    const res = await authClient.twoFactor.generateBackupCodes({ password });
    setBusy(false);
    if (res.error || !res.data) {
      onError(res.error?.message || "Could not make new backup codes. Check your password.");
      return;
    }
    setPassword("");
    setCodesShown(res.data.backupCodes);
    onMessage("New backup codes made. The old ones no longer work.");
  };

  const passwordField = (
    <EjectField label="Your password" htmlFor="two-factor-password" className="mb-3 max-w-sm">
      <PasswordInput
        id="two-factor-password"
        autoComplete="current-password"
        title="Your account password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        wrapperClassName=""
      />
    </EjectField>
  );

  return (
    <Card className="md:col-span-2">
      <CardTitle className="flex items-center gap-2 text-base">
        <ShieldCheck size={16} aria-hidden /> Two-step sign-in {enabled ? <span className="text-sm font-normal text-walk">· On</span> : null}
      </CardTitle>
      <p className="mt-1 mb-4 text-sm text-text-muted">
        After your password, ask for a code from an authenticator app (such as Google Authenticator, Microsoft Authenticator or
        1Password). Signing in with an emailed link or code is turned off while this is on. Accounts that only use Google sign-in
        are protected by Google instead.
      </p>

      {codesShown && (
        <div className="mb-4 rounded-lg border border-border p-3">
          <p className="mb-2 text-sm text-text">
            Save these backup codes somewhere safe. Each one signs you in once if you lose your phone. They will not be shown again.
          </p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-sm text-text sm:grid-cols-5" aria-label="Backup codes">
            {codesShown.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <Button
            title="Copy the backup codes"
            type="button"
            variant="outline"
            className="mt-3"
            onClick={() => {
              void navigator.clipboard?.writeText(codesShown.join("\n")).then(
                () => onMessage("Backup codes copied."),
                () => onError("Could not copy. Write the codes down instead."),
              );
            }}
          >
            Copy codes
          </Button>
        </div>
      )}

      {setup ? (
        <div className="space-y-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-text-muted">
            <li>
              In your authenticator app, add an account and type this setup key (time-based):
              <div className="mt-1 select-all break-all font-mono text-base text-text" aria-label="Setup key">
                {setupKeyFrom(setup.uri)}
              </div>
              On this phone you can{" "}
              <a href={setup.uri} className="text-accent underline">
                open it in your authenticator app
              </a>{" "}
              instead.
            </li>
            <li>Enter the 6-digit code the app shows to finish.</li>
          </ol>
          <EjectField label="Code from the app" htmlFor="two-factor-code" className="max-w-xs">
            <Input
              title="The 6-digit code from your authenticator app"
              id="two-factor-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={8}
            />
          </EjectField>
          <div className="flex gap-2">
            <Button title="Check the code and turn on two-step sign-in" type="button" disabled={busy || code.replace(/\s+/g, "").length < 6} onClick={() => void confirm()}>
              Turn on
            </Button>
            <Button title="Cancel setting up two-step sign-in" type="button" variant="ghost" onClick={() => setSetup(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : enabled ? (
        <>
          {passwordField}
          <div className="flex flex-wrap gap-2">
            <Button title="Make new backup codes. The old ones stop working" type="button" variant="outline" disabled={busy || !password} onClick={() => void newCodes()}>
              New backup codes
            </Button>
            <Button title="Turn off two-step sign-in" type="button" variant="outline" disabled={busy || !password} onClick={() => void turnOff()}>
              Turn off
            </Button>
          </div>
        </>
      ) : (
        <>
          {passwordField}
          <Button title="Set up two-step sign-in with an authenticator app" type="button" variant="outline" disabled={busy || !password} onClick={() => void start()}>
            Set up two-step sign-in
          </Button>
        </>
      )}
    </Card>
  );
}
