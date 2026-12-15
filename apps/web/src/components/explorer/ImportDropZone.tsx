import { toast } from 'sonner';
import { useRef, useState, type DragEvent } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '../../lib/utils';
import { hoverSpring } from '../../lib/motion';
import { Button } from '../ui/button';
import { AlertDialog, AlertDialogContent, AlertDialogDescription } from '../ui/alert-dialog';
import { useInvalidateLocationQueries } from '../../hooks/useApi';
import { useUnits } from '../../lib/units';
import {
  prepareImport,
  runImport,
  type ImportPreview,
  type ImportProgress,
  type PreparedImport,
} from '../../lib/import/browser-import';
import { isGpsFileName } from '@locations/db/pure';
import { formatNumber } from '../../utils/format';

const formatMb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

/** GPS files without a label of their own all go into one source, so they never use up the source limit. */
const GPS_SOURCE_LABEL = 'GPS files';

export type { ImportPreview } from '../../lib/import/browser-import';

export const TIMEZONE_SKEW_COPY =
  'Some visit dates may sit on a different local day than UTC. This is a guess; stored dates are not rewritten.';

export default function ImportDropZone({
  sourceId,
  label,
  disabledReason,
  onCompleted,
}: {
  sourceId?: string | null;
  label?: string;
  disabledReason?: string;
  onCompleted?: () => void;
}) {
  const reduce = useReducedMotion();
  const { uploadLimitBytes, timezone } = useUnits();
  const invalidate = useInvalidateLocationQueries();
  const fileRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const previewTitleRef = useRef<HTMLHeadingElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<PreparedImport | null>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const preview: ImportPreview | null = prepared?.preview ?? null;
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const disabled = Boolean(disabledReason);

  const runPreview = async (picked: File[]) => {
    if (disabled || busy || prepared || !picked.length) return;
    const allGps = picked.every((f) => isGpsFileName(f.name));
    if (picked.length > 1 && !allGps) {
      setError('Choose one Timeline file at a time, or several GPS files (.gpx, .kml, .kmz).');
      return;
    }
    const size = picked.reduce((n, f) => n + f.size, 0);
    if (uploadLimitBytes && size > uploadLimitBytes) {
      setError(
        `${picked.length > 1 ? 'These files are' : 'This file is'} ${formatMb(size)}. Your plan accepts up to ${formatMb(uploadLimitBytes)}. ` +
          (allGps
            ? 'Choose fewer files at a time.'
            : 'Try a ZIP containing only your Timeline JSON, or download a Takeout archive with only Location History.'),
      );
      return;
    }
    setBusy(true);
    setFileName(picked.length > 1 ? `${picked.length} GPS files` : picked[0].name);
    setError('');
    setProgress({ stage: 'Reading your file', done: 0, total: 0 });
    try {
      // Parsed on this device: the server's free plan cannot afford the CPU.
      setPrepared(await prepareImport(picked, { sourceId, timezone }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPrepared(null);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const confirm = async (policy: 'replace' | 'merge' | 'skip-overlap') => {
    if (!prepared || busy || disabled) return;
    setBusy(true);
    setError('');
    try {
      const sourceLabel = label?.trim() || (prepared.gps ? GPS_SOURCE_LABEL : label);
      const result = await runImport(prepared, { policy, sourceId, label: sourceLabel, timezone, onProgress: setProgress });
      if (!result.statisticsReady) {
        toast.message('Timeline imported. Statistics will retry updating automatically.');
      } else if (result.skipped > 0) {
        toast.message(
          `Imported. ${formatNumber(result.skipped)} ${result.skipped === 1 ? 'record was' : 'records were'} left out because the data in the file was malformed.`,
        );
      } else {
        toast.success(prepared.gps ? 'GPS files imported.' : 'Timeline imported.');
      }
      setPrepared(null);
      onCompleted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      invalidate();
      setBusy(false);
      setProgress(null);
    }
  };

  const cancelPreview = () => {
    setError('');
    setPrepared(null);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (disabled || busy || prepared) return;
    void runPreview([...e.dataTransfer.files]);
  };

  return (
    <>
      <motion.div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !busy && !prepared) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        animate={
          reduce
            ? { opacity: dragOver ? 0.92 : 1 }
            : { scale: dragOver ? 1.02 : 1, y: dragOver ? -1 : 0 }
        }
        transition={reduce ? { duration: 0.08 } : hoverSpring}
        className={cn(
          'rounded-xl border border-dashed border-border bg-bg/40 p-4',
          dragOver && 'border-accent bg-accent/10',
          disabled && 'opacity-60',
        )}
      >
        <h3 className="mb-1 font-display text-base font-semibold text-text">Upload your Timeline file</h3>
        <p className="mb-3 text-sm text-text-muted">
          Choose or drop a Timeline .json file or a Takeout .zip. You can also add GPS files (.gpx, .kml, .kmz) from apps like
          Strava, Garmin or Komoot, several at once. Check the date range and counts in the preview before confirming.
          {uploadLimitBytes ? ` File limit ${formatMb(uploadLimitBytes)}.` : ''}
        </p>
        {disabledReason && <p className="mb-3 text-sm text-text-muted">{disabledReason}</p>}
        {!preview && error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
        {!preview && progress && (
          <div className="mt-3 space-y-1" aria-live="polite">
            <div className="flex justify-between text-xs text-text-muted">
              <span>{progress.stage}</span>
              {progress.total > 0 && (
                <span>
                  {formatNumber(progress.done)} of {formatNumber(progress.total)}
                </span>
              )}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-border">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-ui-progress ease-ui"
                style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 15}%` }}
              />
            </div>
            <p className="text-xs text-text-muted">Keep this tab open until it finishes.</p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".json,.zip,.gpx,.kml,.kmz,application/json,application/zip,application/gpx+xml,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz"
            title="Choose a Google Timeline JSON, a Takeout zip, or GPS files"
            disabled={disabled || busy}
            multiple
            hidden
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              e.target.value = '';
              void runPreview(picked);
            }}
          />
          <Button
            ref={chooseRef}
            type="button"
            variant="outline"
            disabled={disabled || busy}
            title="Choose a Timeline JSON or Takeout zip"
            onClick={() => fileRef.current?.click()}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            Choose file
          </Button>
        </div>
      </motion.div>

      <AlertDialog open={Boolean(preview)} onOpenChange={(open) => !open && !busy && cancelPreview()}>
        <AlertDialogContent
          title="Import preview"
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            previewTitleRef.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            chooseRef.current?.focus();
          }}
        >
          <h2 ref={previewTitleRef} tabIndex={-1} className="text-lg font-semibold">What this import would change</h2>
          <AlertDialogDescription>
            Check that the dates match the history you want. If dates are missing, cancel and check the export guide.
          </AlertDialogDescription>
          {preview && (
            <div className="mt-3 space-y-2 text-sm text-text">
              <p className="wrap-anywhere">File used: {preview.chosenPath || fileName}</p>
              {preview.candidates.length > 1 && (
                <p className="wrap-anywhere text-text-muted">Also found: {preview.candidates.slice(0, 8).join(', ')}</p>
              )}
              <p>
                {formatNumber(preview.visitCount)} visits, {formatNumber(preview.activityCount)} journeys
                {preview.dateMin && preview.dateMax ? ` (${preview.dateMin} to ${preview.dateMax})` : ''}
              </p>
              {sourceId && (
                <p>{preview.newDays} new days, {preview.overlappingDays} overlapping, {preview.existingDays} already stored</p>
              )}
              {!sourceId && prepared?.gps && (
                <>
                  <p>
                    {preview.newDays} {preview.newDays === 1 ? 'day' : 'days'} not yet in your history, {preview.overlappingDays}{' '}
                    already there
                  </p>
                  <ul className="list-disc space-y-1 pl-5 text-text-muted">
                    <li><strong>Add new days only</strong> fills in days your history is missing.</li>
                    <li><strong>Add everything</strong> also adds days you already have, which can show a journey twice.</li>
                  </ul>
                </>
              )}
              {preview.overlappingDays > 0 && preview.overlappingSample.length > 0 && (
                <p className="text-xs text-text-muted">
                  Overlapping sample: {preview.overlappingSample.slice(0, 5).join(', ')}
                  {preview.overlappingDays > 5 ? ` (+${preview.overlappingDays - 5} more)` : ''}
                </p>
              )}
              {sourceId && (
                <ul className="list-disc space-y-1 pl-5 text-text-muted">
                  <li><strong>Replace source</strong> removes the source’s existing visits and journeys, including dates missing from this file.</li>
                  <li><strong>Merge</strong> adds the whole file and can duplicate trips on overlapping days.</li>
                  <li><strong>Skip overlapping days</strong> adds only dates that are new to this source.</li>
                </ul>
              )}
              {preview.timezoneWarning.warn && (
                <p className="rounded-lg border border-border bg-bg/60 px-3 py-2 text-text-muted">
                  {TIMEZONE_SKEW_COPY}
                </p>
              )}
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
          {progress && (
            <div className="mt-3 space-y-1" aria-live="polite">
              <div className="flex justify-between text-xs text-text-muted">
                <span>{progress.stage}</span>
                {progress.total > 0 && (
                  <span>
                    {formatNumber(progress.done)} of {formatNumber(progress.total)}
                  </span>
                )}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-border">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-ui-progress ease-ui"
                  style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 15}%` }}
                />
              </div>
              <p className="text-xs text-text-muted">Keep this tab open until it finishes.</p>
            </div>
          )}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <Button
              type="button"
              variant="outline"
              title="Cancel this import"
              disabled={busy}
              onClick={cancelPreview}
            >
              Cancel
            </Button>
            {sourceId && (
              <>
                <Button
                  type="button"
                  variant="destructive"
                  title="Replace this source with the file"
                  disabled={busy || disabled}
                  onClick={() => void confirm('replace')}
                >
                  Replace source
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  title="Append all rows from the file"
                  disabled={busy || disabled}
                  onClick={() => void confirm('merge')}
                >
                  Merge
                </Button>
              </>
            )}
            {!sourceId && prepared?.gps ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  title="Add every day in these files, including days you already have"
                  disabled={busy || disabled}
                  onClick={() => void confirm('merge')}
                >
                  Add everything
                </Button>
                <Button
                  type="button"
                  title="Add only days that are not in your history yet"
                  disabled={busy || disabled || preview?.newDays === 0}
                  onClick={() => void confirm('skip-overlap')}
                >
                  {busy ? <Loader2 size={16} className="animate-spin" /> : null}
                  Add new days only
                </Button>
              </>
            ) : (
              <Button
                type="button"
                title={sourceId ? 'Add only dates that are new to this source' : 'Import this Timeline file'}
                disabled={busy || disabled || Boolean(sourceId && preview?.newDays === 0)}
                onClick={() => void confirm(sourceId ? 'skip-overlap' : 'merge')}
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : null}
                {sourceId ? 'Skip overlapping days' : 'Import Timeline'}
              </Button>
            )}
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
