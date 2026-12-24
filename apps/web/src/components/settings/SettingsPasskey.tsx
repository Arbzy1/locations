import { useCallback, useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { authClient, useSession } from "../../lib/auth";
import { ApiError, apiFetch } from "../../lib/api-client";
import { formatShortDate } from "../../utils/format";
import { Button } from "../ui/button";
import { Card, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { EjectField } from "../ui/eject-field";

type Props = {
  onMessage: (msg: string) => void;
  onError: (msg: string) => void;
};

type PasskeyRow = {
  id: string;
  name?: string | null;
  aaguid?: string | null;
  createdAt?: string;
  backedUp?: boolean;
};

const AUTHENTICATOR_NAMES: Record<string, string> = {
  "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": "Google Password Manager",
  "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": "Apple Passwords",
  "dd4ec289-e01d-41c9-bb89-70fa845d4bf2": "iCloud Keychain",
  "08987058-cadc-4b81-b6e1-30de50dcbe96": "Windows Hello",
  "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": "Windows Hello",
  "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": "Windows Hello",
  "bada5566-a7aa-401f-bd96-45619a55120d": "1Password",
  "d548826e-79b4-db40-a3d8-11116f7e8349": "Bitwarden",
  "531126d6-e717-415c-9320-3d9aa6981239": "Dashlane",
};

function passkeyLabel(row: PasskeyRow, index: number): string {
  const name = row.name?.trim();
  if (name) return name;
  const aaguid = row.aaguid?.trim().toLowerCase();
  if (aaguid && aaguid !== "00000000-0000-0000-0000-000000000000" && AUTHENTICATOR_NAMES[aaguid]) {
    return AUTHENTICATOR_NAMES[aaguid];
  }
  return `Passkey ${index + 1}`;
}

/** Passkeys: add, list and remove WebAuthn credentials for this account. */
export default function SettingsPasskey({ onMessage, onError }: Props) {
  const { data: session } = useSession();
  const user = session?.user as { role?: string } | undefined;
  const isDemo = user?.role === "demo";
  const [passkeys, setPasskeys] = useState<PasskeyRow[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const supported = typeof window !== "undefined" && "PublicKeyCredential" in window;

  const refresh = useCallback(async () => {
    if (isDemo) {
      setPasskeys([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const rows = await apiFetch<PasskeyRow[]>("/api/auth/passkey/list-user-passkeys");
      setPasskeys(Array.isArray(rows) ? rows : []);
    } catch (error) {
      onError(error instanceof ApiError ? error.message : "Could not load your passkeys.");
    } finally {
      setLoading(false);
    }
  }, [isDemo, onError]);

  useEffect(() => {
    if (!isDemo) void refresh();
    else setLoading(false);
  }, [isDemo, refresh]);

  const addPasskey = async () => {
    onMessage("");
    onError("");
    setBusy(true);
    try {
      const result = await authClient.passkey.addPasskey({ name: name.trim() || undefined });
      if (result.error) {
        onError(result.error.message || "Could not add a passkey. Try again.");
        return;
      }
      setName("");
      onMessage("Passkey added. You can now sign in with it on this device.");
      await refresh();
    } catch {
      onError("Unable to add a passkey. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const removePasskey = async (row: PasskeyRow, index: number) => {
    onMessage("");
    onError("");
    setBusy(true);
    try {
      await apiFetch("/api/auth/passkey/delete-passkey", {
        method: "POST",
        body: JSON.stringify({ id: row.id }),
      });
      onMessage(`${passkeyLabel(row, index)} removed.`);
      await refresh();
    } catch (error) {
      onError(
        error instanceof ApiError
          ? error.message
          : "Could not remove that passkey. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (isDemo) return null;

  return (
    <Card className="md:col-span-2">
      <CardTitle className="flex items-center gap-2 text-base">
        <KeyRound size={16} aria-hidden /> Passkeys
      </CardTitle>
      <p className="mt-1 mb-4 text-sm text-text-muted">
        Sign in with your device screen lock or password manager instead of typing a password.
        Your password, Google sign-in and emailed options stay available. Keep at least one other
        sign-in method: you cannot remove your last passkey without a password or Google account.
        If you lose a device, sign in another way and remove its passkey here. Lost the only
        passkey? Use Forgot password or sign in with Google to recover, then remove it.
      </p>

      {!supported ? (
        <p className="text-sm text-text-muted">
          This browser does not support passkeys. Use another browser or keep signing in with your
          password.
        </p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <EjectField label="Passkey name (optional)" htmlFor="passkey-name" className="min-w-0 flex-1">
              <Input
                id="passkey-name"
                title="Name for this passkey, for example Laptop"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
              />
            </EjectField>
            <Button
              type="button"
              variant="outline"
              title="Add a passkey to this account"
              disabled={busy}
              onClick={() => void addPasskey()}
            >
              Add passkey
            </Button>
          </div>

          {loading ? (
            <p className="text-sm text-text-muted">Loading your passkeys...</p>
          ) : passkeys.length === 0 ? (
            <p className="text-sm text-text-muted">No passkeys yet.</p>
          ) : (
            <ul className="space-y-2" aria-label="Your passkeys">
              {passkeys.map((row, i) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-bg/40 p-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-text">{passkeyLabel(row, i)}</div>
                    <div className="text-xs text-text-muted">
                      {row.createdAt ? `Added ${formatShortDate(row.createdAt)}` : "WebAuthn credential"}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    title={`Remove passkey ${passkeyLabel(row, i)}`}
                    disabled={busy}
                    onClick={() => void removePasskey(row, i)}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
