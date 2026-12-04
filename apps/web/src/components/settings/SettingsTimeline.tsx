import { useState } from "react";
import { Loader2, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import type { DataSourceInfo } from "../../types";
import { useImportStatus, useInvalidateLocationQueries, usePublicConfig, useRouteProgress, useSources } from "../../hooks/useApi";
import { useSession } from "../../lib/auth";
import { useUnits } from "../../lib/units";
import { PLACE_COLOR_TOKENS, sourceTokenVar } from "../../lib/explorer/hotspots";
import { Button } from "../ui/button";
import { Card, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { EjectField } from "../ui/eject-field";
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
import ImportDropZone, { TIMEZONE_SKEW_COPY } from "../explorer/ImportDropZone";
import TimelineExportGuide from "../explorer/TimelineExportGuide";

type Props = {
  onError: (msg: string) => void;
};

export default function SettingsTimeline({ onError }: Props) {
  const { data: session } = useSession();
  const { data: config } = usePublicConfig();
  const { entitlements } = useUnits();
  const { data: sources, isLoading } = useSources();
  const { data: importStatus } = useImportStatus();
  const invalidate = useInvalidateLocationQueries();
  const user = session?.user as { role?: string; emailVerified?: boolean } | undefined;
  const isDemo = user?.role === "demo";
  const isStaff = user?.role === "admin" || user?.role === "developer";
  const verified = Boolean(user?.emailVerified);
  const needsPlan = config?.billingConfigured && !isStaff && (!entitlements?.entitled || entitlements.readOnlyGrace);

  const [label, setLabel] = useState("");
  const [reuploadSourceId, setReuploadSourceId] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteSource, setDeleteSource] = useState<DataSourceInfo | null>(null);
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [rangeSourceId, setRangeSourceId] = useState("");
  const [rangeOpen, setRangeOpen] = useState(false);
  const [rewarmBusy, setRewarmBusy] = useState(false);
  const { data: routeProgress, refetch: refetchRouteProgress } = useRouteProgress();
  const [rewarmMsg, setRewarmMsg] = useState("");

  const latest = importStatus?.latestJob;
  const labelInUse = !reuploadSourceId && Boolean(label.trim()) && sources?.some((source) => source.label === label.trim());

  const onRename = async (source: DataSourceInfo) => {
    const next = renameValue.trim();
    if (!next || next === source.label) {
      setRenameId(null);
      return;
    }
    onError("");
    const res = await fetch(`/api/sources/${source.id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: next }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onError(body.error || "Rename failed");
      return;
    }
    setRenameId(null);
    invalidate();
  };

  const onDelete = async (source: DataSourceInfo) => {
    onError("");
    const res = await fetch(`/api/sources/${source.id}`, {
      method: "DELETE",
      credentials: "include",
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onError(body.error || "Delete failed");
      return;
    }
    setDeleteSource(null);
    invalidate();
  };

  const patchSourceColor = async (source: DataSourceInfo, color: string | null) => {
    onError("");
    const res = await fetch(`/api/sources/${source.id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ color }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onError(body.error || "Could not update colour");
      return;
    }
    invalidate();
  };

  const deleteRange = async () => {
    onError("");
    const params = new URLSearchParams({ from: rangeFrom, to: rangeTo });
    if (rangeSourceId) params.set("sourceId", rangeSourceId);
    const res = await fetch(`/api/days?${params.toString()}`, {
      method: "DELETE",
      credentials: "include",
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onError(body.error || "Could not delete that date range");
      return;
    }
    setRangeOpen(false);
    invalidate();
  };

  const rewarm = async () => {
    setRewarmBusy(true);
    setRewarmMsg("");
    onError("");
    try {
      const res = await fetch("/api/routes/rewarm", { method: "POST", credentials: "include" });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        warmed?: number;
        remaining?: number;
      };
      if (!res.ok) throw new Error(body.error || "Rewarm failed");
      setRewarmMsg(`Prepared ${body.warmed ?? 0} routes. ${body.remaining ?? 0} still to do.`);
      invalidate();
      void refetchRouteProgress();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setRewarmBusy(false);
    }
  };

  const beginReupload = (source: DataSourceInfo) => {
    setReuploadSourceId(source.id);
    setLabel(source.label);
    onError("");
    document.getElementById("timeline-upload")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="space-y-4">
      {/* A failed import is shown here, not in the page-wide error bar, so it does not
          follow the user to Account, Display and the other sections. */}
      {latest?.status === "error" && (
        <Card className="border-train/50" role="status">
          <p className="text-sm font-medium text-text">Your last import did not finish</p>
          <p className="mt-1 text-sm text-text-muted">
            {latest.error || "Import failed."}
            {/upload/i.test(latest.error ?? "") ? "" : " Upload the file again below to retry."}
          </p>
        </Card>
      )}
      <Card>
        <CardTitle className="text-base">Add or replace Timeline</CardTitle>
        <div className="my-4">
          <TimelineExportGuide collapsible />
        </div>

        {importStatus?.timezoneWarning?.warn && (
          <p className="mb-4 rounded-lg border border-border bg-bg/60 px-3 py-2 text-sm text-text-muted">
            {TIMEZONE_SKEW_COPY}
          </p>
        )}

        {(latest?.status === "pending" || latest?.status === "processing") && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-sm text-accent">
            <Loader2 size={16} className="animate-spin" />
            Importing…{" "}
            {latest?.parsedCount
              ? `${latest.parsedCount} records parsed`
              : latest?.status === "processing"
                ? "parsing file"
                : "queued"}
          </div>
        )}

        {latest?.status === "ready" && (
          <div className="mb-4 rounded-lg border border-walk/40 bg-walk/10 px-3 py-2 text-sm text-walk">
            Imported {latest.visitCount ?? 0} visits, {latest.activityCount ?? 0} activities
            {latest.chosenFile ? ` from ${latest.chosenFile}` : ""}. Map views will refresh
            automatically.
          </div>
        )}

        <div id="timeline-upload" className="space-y-3 rounded-lg border border-border bg-bg/50 p-4">
          <div className="text-sm font-medium text-text">
            {reuploadSourceId ? `Update ${label}` : "Add a Timeline source"}
          </div>
          {!reuploadSourceId && (
            <div>
              <EjectField label="Source label (optional)" htmlFor="src-label">
                <Input
                  id="src-label"
                  value={label}
                  maxLength={80}
                  onChange={(e) => setLabel(e.target.value)}
                  title="Label for this Google account / Timeline source"
                />
              </EjectField>
              <p className="mt-2 text-xs text-text-muted">Give each account or device a distinct label. To update an existing source, choose Re-upload beside it below.</p>
            </div>
          )}
          <ImportDropZone
            key={reuploadSourceId}
            sourceId={reuploadSourceId}
            label={label}
            disabledReason={
              isDemo ? "Demo accounts cannot import Timeline data." : !verified
                ? "Verify your email to choose a file." : needsPlan
                  ? "An active plan is required to import Timeline data."
                  : labelInUse ? "This label belongs to an existing source. Choose Re-upload for that source or use a different label." : undefined
            }
            onCompleted={() => {
              setLabel("");
              setReuploadSourceId(null);
            }}
          />
          {!isDemo && !verified && (
            <Button asChild variant="outline" title="Open onboarding to verify your email">
              <Link to="/onboarding">Verify email</Link>
            </Button>
          )}
          {!isDemo && verified && needsPlan && (
            <Button asChild variant="outline" title="Manage your plan in Billing Settings">
              <Link to="/settings?section=billing">Open Billing Settings</Link>
            </Button>
          )}
          {reuploadSourceId && (
            <Button
              type="button"
              variant="outline"
              title="Cancel re-upload and keep existing source data"
              onClick={() => {
                setReuploadSourceId(null);
                setLabel("");
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </Card>

      <Card>
        <CardTitle className="text-base">Your sources ({sources?.length ?? 0})</CardTitle>
        {isLoading && (
          <div className="flex justify-center py-8 text-text-muted">
            <Loader2 className="animate-spin" size={20} />
          </div>
        )}
        {!isLoading && (!sources || sources.length === 0) && (
          <p className="py-4 text-sm text-text-muted">
            No Timeline data yet. Upload a JSON or zip export above.
          </p>
        )}
        <ul className="mt-3 space-y-2">
          {sources?.map((source) => (
            <li key={source.id} className="rounded-lg border border-border bg-bg/40 px-4 py-3">
              {renameId === source.id ? (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void onRename(source);
                  }}
                >
                  <EjectField label="New label" htmlFor={`rename-${source.id}`} className="min-w-0 flex-1">
                    <Input
                      id={`rename-${source.id}`}
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      title="New label for this Timeline source"
                    />
                  </EjectField>
                  <Button type="submit" title="Save the new source label">
                    Save
                  </Button>
                </form>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-text">{source.label}</div>
                    <div className="mt-0.5 text-xs text-text-muted">
                      {source.visitCount} visits · {source.activityCount} activities
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {PLACE_COLOR_TOKENS.map((token) => (
                        <Button
                          key={token}
                          type="button"
                          size="icon"
                          variant="outline"
                          title={`Set ${source.label} colour to ${token}`}
                          aria-label={`Set ${source.label} colour to ${token}`}
                          className={source.color === token ? "ring-2 ring-text" : ""}
                          onClick={() => void patchSourceColor(source, token)}
                          disabled={isDemo}
                        >
                          <span
                            className="h-5 w-5 rounded-full"
                            style={{ background: sourceTokenVar(token) }}
                          />
                        </Button>
                      ))}
                      {source.color && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          title={`Clear custom colour for ${source.label}`}
                          onClick={() => void patchSourceColor(source, null)}
                          disabled={isDemo}
                        >
                          Clear colour
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      title="Choose a new Timeline file for this source"
                      onClick={() => beginReupload(source)}
                    >
                      <RefreshCw size={12} />
                      Re-upload
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      title="Rename this Timeline source"
                      aria-label="Rename"
                      onClick={() => {
                        setRenameId(source.id);
                        setRenameValue(source.label);
                      }}
                    >
                      <Pencil size={14} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      title="Delete this Timeline source and its data"
                      aria-label="Delete"
                      onClick={() => setDeleteSource(source)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardTitle className="text-base">Delete a date range</CardTitle>
          <p className="mt-1 mb-4 text-xs text-text-muted">
            Removes visits and journeys in this window, then rebuilds day stats. Route cache is
            kept.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <EjectField label="From" htmlFor="range-from">
              <Input
                id="range-from"
                type="date"
                title="Start date to delete"
                value={rangeFrom}
                onChange={(e) => setRangeFrom(e.target.value)}
              />
            </EjectField>
            <EjectField label="To" htmlFor="range-to">
              <Input
                id="range-to"
                type="date"
                title="End date to delete"
                value={rangeTo}
                onChange={(e) => setRangeTo(e.target.value)}
              />
            </EjectField>
          </div>
          <div className="mt-3">
            <EjectField label="Source (optional)" htmlFor="range-source">
              <select
                id="range-source"
                title="Limit delete to one Timeline source"
                value={rangeSourceId}
                onChange={(e) => setRangeSourceId(e.target.value)}
                className="h-11 w-full rounded-lg border border-border bg-bg px-3 text-sm text-text"
              >
              <option value="">All sources</option>
              {sources?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            </EjectField>
          </div>
          <Button
            type="button"
            variant="destructive"
            className="mt-4"
            disabled={isDemo || !rangeFrom || !rangeTo || rangeFrom > rangeTo}
            title="Delete visits in this date range"
            onClick={() => setRangeOpen(true)}
          >
            Delete date range
          </Button>
        </Card>

        <Card>
          <CardTitle className="text-base">Road routes</CardTitle>
          <p className="mt-1 mb-4 text-xs text-text-muted">
            Day View draws each journey along real roads and saves the result. Preparing them ahead
            makes days open faster. This does a few journeys at a time; press again to continue.
            {routeProgress && (
              <>
                {' '}
                <span className="text-text">{routeProgress.percent}% ready</span> ({routeProgress.cached} of{' '}
                {routeProgress.total}).
              </>
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={isDemo || rewarmBusy}
            title="Prepare road routes for more journeys"
            onClick={() => void rewarm()}
          >
            {rewarmBusy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            Prepare more routes
          </Button>
          {rewarmMsg && <p className="mt-3 text-sm text-text-muted">{rewarmMsg}</p>}
        </Card>
      </div>

      <AlertDialog open={Boolean(deleteSource)} onOpenChange={(o) => !o && setDeleteSource(null)}>
        <AlertDialogContent title="Delete source">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove source?</AlertDialogTitle>
            <AlertDialogDescription>
              Remove "{deleteSource?.label}" and all visits from that Google account? Other sources
              stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel title="Cancel" onClick={() => setDeleteSource(null)}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              title="Confirm delete source"
              onClick={() => deleteSource && void onDelete(deleteSource)}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={rangeOpen} onOpenChange={setRangeOpen}>
        <AlertDialogContent title="Delete date range">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this date range?</AlertDialogTitle>
            <AlertDialogDescription>
              Remove visits from {rangeFrom} to {rangeTo}
              {rangeSourceId ? " for the selected source" : " for all sources"}. Day stats will
              rebuild. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel title="Cancel" onClick={() => setRangeOpen(false)}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              title="Confirm delete date range"
              onClick={() => void deleteRange()}
            >
              Delete range
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
