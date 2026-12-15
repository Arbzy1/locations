import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, RefreshCw, Smartphone, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Card, CardTitle } from "../ui/card";
import { ErrorState } from "../ui/states";
import { useLiveStatus } from "../../hooks/useApi";
import { agoText, liveWarnings } from "../../lib/live/status";
import { runLiveSync, syncText } from "../../lib/live/sync";
import { useUnits } from "../../lib/units";
import { formatNumber } from "../../utils/format";

type Props = {
  onMessage: (msg: string) => void;
  onError: (msg: string) => void;
};

/** The three things worth a second thought, and what each one costs. */
const CONFIRM = {
  token: {
    title: "Make a new token?",
    body: "The phone using the old one will stop syncing until you update it.",
    action: "Make a new token",
    destructive: false,
  },
  off: {
    title: "Turn off phone sync?",
    body: "Your phone's token stops working. Points already received stay until they are added to your Timeline.",
    action: "Turn off",
    destructive: true,
  },
  wipe: {
    title: "Turn off and delete waiting points?",
    body: "Your phone's token stops working, and every point waiting to be added to your Timeline is deleted. This cannot be undone.",
    action: "Turn off and delete",
    destructive: true,
  },
} as const;

async function send(path: string, method: "POST" | "DELETE"): Promise<Record<string, unknown>> {
  const res = await fetch(path, { method, credentials: "include" });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof body.error === "string" ? body.error : `Request failed (${res.status})`);
  return body;
}

function CopyField({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const codeRef = useRef<HTMLElement>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopy("copied");
    } catch {
      // Some browsers refuse clipboard access: select the text so it can be copied by hand.
      const range = document.createRange();
      if (codeRef.current) range.selectNodeContents(codeRef.current);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      setCopy("failed");
    }
  };
  return (
    <div>
      <div className="mb-1 text-xs text-text-muted">{label}</div>
      <div className="flex items-center gap-2">
        <code
          ref={codeRef}
          className={`min-w-0 flex-1 rounded-lg border border-border bg-bg px-3 py-2 text-xs text-text ${secret ? "break-all" : "truncate"}`}
        >
          {value}
        </code>
        <Button type="button" variant="outline" size="icon" title={`Copy the ${label.toLowerCase()}`} onClick={() => void onCopy()}>
          <Copy size={16} />
        </Button>
      </div>
      {copy !== "idle" && (
        <p className="mt-1 text-xs text-text-muted" role="status">
          {copy === "copied" ? "Copied." : "This browser would not copy it. The text is selected: copy it by hand."}
        </p>
      )}
    </div>
  );
}

/** Phone sync: a token for OwnTracks or Overland, setup steps, and what has arrived. */
export default function SettingsPhoneSync({ onMessage, onError }: Props) {
  const { data, isLoading, isError, refetch, dataUpdatedAt } = useLiveStatus();
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<keyof typeof CONFIRM | null>(null);
  // Outlives `confirming`, so the words do not vanish while the dialog closes.
  const [asked, setAsked] = useState<keyof typeof CONFIRM>("token");
  const ask = (what: keyof typeof CONFIRM) => {
    setAsked(what);
    setConfirming(what);
  };
  const endpoint = `${window.location.origin}/api/live/ingest`;
  const status = data?.status ?? null;
  // "Now" is when the status was fetched (refreshed every minute), keeping render pure.
  const nowSec = Math.floor(dataUpdatedAt / 1000);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["live-status"] });
  const { timezone } = useUnits();
  const [syncing, setSyncing] = useState(false);

  async function syncNow() {
    setSyncing(true);
    try {
      onMessage(syncText(await runLiveSync({ timezone })));
      await refresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not add your phone's days");
    } finally {
      setSyncing(false);
    }
  }

  async function createToken() {
    setBusy(true);
    try {
      const body = await send("/api/live/token", "POST");
      setToken(typeof body.token === "string" ? body.token : null);
      onMessage("New phone sync token made. Copy it into your phone app now; it will not be shown again.");
      await refresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not make a token");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(wipe: boolean) {
    setBusy(true);
    try {
      await send(`/api/live/token${wipe ? "?wipe=1" : ""}`, "DELETE");
      setToken(null);
      onMessage(wipe ? "Phone sync turned off and waiting points deleted." : "Phone sync turned off.");
      await refresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not turn off phone sync");
    } finally {
      setBusy(false);
    }
  }

  // The dialog stays up while the request runs, so focus can go back to an enabled button.
  async function confirmed() {
    await (asked === "token" ? createToken() : revoke(asked === "wipe"));
    setConfirming(null);
  }

  if (isLoading) return <p className="text-sm text-text-muted">Loading phone sync…</p>;
  if (isError && !data) {
    return (
      <Card>
        <ErrorState title="Phone sync did not load." onRetry={() => void refetch()} />
      </Card>
    );
  }
  if (!data?.enabled) {
    return (
      <Card className="p-4">
        <CardTitle className="mb-1 flex items-center gap-2">
          <Smartphone size={18} /> Phone sync
        </CardTitle>
        <p className="text-sm text-text-muted">Phone sync is coming soon.</p>
      </Card>
    );
  }

  const warnings = status ? liveWarnings(status, nowSec) : [];

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4">
        <CardTitle className="flex items-center gap-2">
          <Smartphone size={18} /> Phone sync
        </CardTitle>
        <p className="text-sm text-text-muted">
          Let a tracking app on your phone send your location here, so your history keeps growing without exporting
          from Google. Points wait in a private buffer and are added to your Timeline when a day is finished.
        </p>
        {token ? (
          <div className="space-y-3 rounded-lg border border-accent/40 bg-accent/5 p-3">
            <p className="text-sm font-medium text-text">Copy this token into your phone app now. It is shown only once.</p>
            <CopyField label="Token" value={token} secret />
          </div>
        ) : null}
        <CopyField label="Endpoint URL" value={endpoint} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy} onClick={() => (status?.token ? ask("token") : void createToken())} title="Make a token for your phone app">
            <RefreshCw size={16} /> {status?.token ? "Make a new token" : "Turn on phone sync"}
          </Button>
          {status?.token && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => ask("off")} title="Stop accepting points from your phone">
              Turn off
            </Button>
          )}
          {(status?.token || (status?.pending.points ?? 0) > 0) && (
            <Button type="button" variant="destructive" disabled={busy} onClick={() => ask("wipe")} title="Turn off and delete waiting points">
              <Trash2 size={16} /> Turn off and delete waiting points
            </Button>
          )}
        </div>
      </Card>

      {status?.token && (
        <Card className="space-y-2 p-4">
          <CardTitle>What has arrived</CardTitle>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-text-muted">Last upload</dt>
              <dd className="text-text">{agoText(status.lastReceivedAt, nowSec)}</dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Points today</dt>
              <dd className="text-text">{formatNumber(status.today.points)}</dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Points kept</dt>
              <dd className="text-text">{formatNumber(status.pending.points)}</dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Device</dt>
              <dd className="truncate text-text">{status.token.device ?? "Not named"}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" disabled={syncing} onClick={() => void syncNow()} title="Add finished days to your Timeline now">
              <RefreshCw size={16} className={syncing ? "animate-spin" : undefined} /> {syncing ? "Adding days…" : "Sync now"}
            </Button>
            <span className="text-xs text-text-muted">
              Finished days are added automatically while the app is open. A day is finished 3 hours after midnight
              once you have left your last stop, or after 36 hours.
            </span>
          </div>
          <p className="text-xs text-text-muted">
            Daily limit: {formatNumber(status.caps.requests)} uploads or {formatNumber(status.caps.points)} points.
            Points are kept for 60 days, so a day can be worked out again when late points arrive.
          </p>
          {warnings.map((w) => (
            <p key={w} role="status" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-text">
              {w}
            </p>
          ))}
        </Card>
      )}

      <Card className="space-y-3 p-4">
        <CardTitle>Set up your phone</CardTitle>
        <details className="rounded-lg border border-border p-3" open>
          <summary className="cursor-pointer text-sm font-medium text-text">iPhone: Overland</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-text-muted">
            <li>Install Overland GPS Tracker from the App Store and allow location access Always.</li>
            <li>In Settings, set Receiver Endpoint to the endpoint URL above, and Access Token to your token.</li>
            <li>Set Points per Batch to 200 to 500 and Send Interval to 5 minutes (fewer uploads, longer battery life).</li>
            <li>
              Turn on Visit Tracking and Pause Updates Automatically, and leave Tracking on Standard. Avoid Significant
              Location mode: it sends too few points to tell where you stopped.
            </li>
            <li>Switch tracking on. Points appear under What has arrived after the first batch is sent.</li>
          </ol>
        </details>
        <details className="rounded-lg border border-border p-3" open>
          <summary className="cursor-pointer text-sm font-medium text-text">Android (or iPhone): OwnTracks</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-text-muted">
            <li>Install OwnTracks and allow location access all the time.</li>
            <li>In Preferences → Connection, set Mode to HTTP and Host (URL) to the endpoint URL above.</li>
            <li>Under Identification, set Username to a name for this phone and Password to your token.</li>
            <li>Leave the encryption key empty.</li>
            <li>
              Choose Significant changes monitoring: it uses the least battery and stays well inside the daily limit.
              Avoid Move mode on its default 10 seconds: it sends thousands of points a day and goes over the limit.
            </li>
          </ol>
        </details>
        <p className="text-xs text-text-muted">
          Use one phone per account. Your token works like a password: anyone with it can add points to your history, so
          make a new one if it is ever shared.
        </p>
      </Card>

      <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && !busy && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{CONFIRM[asked].title}</AlertDialogTitle>
            <AlertDialogDescription>{CONFIRM[asked].body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy} title="Keep phone sync as it is">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant={CONFIRM[asked].destructive ? "destructive" : "default"}
              disabled={busy}
              title={CONFIRM[asked].action}
              onClick={() => void confirmed()}
            >
              {CONFIRM[asked].action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
