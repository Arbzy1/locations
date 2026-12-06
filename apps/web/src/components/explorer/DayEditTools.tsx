import { useState } from 'react';
import { Eye, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useHiddenItems } from '../../hooks/useApi';
import { useSession } from '../../lib/auth';
import { localOffset, offsetOf, placeChoice, postEdit, stamp, useRefreshAfterEdit } from '../../lib/explorer/visit-edit';
import { MODE_LABELS } from '../../types';
import { formatTime } from '../../utils/format';
import { useUnits } from '../../lib/units';
import { Button } from '../ui/button';
import { Dialog, DialogContent } from '../ui/dialog';
import { Label } from '../ui/label';
import PlacePicker, { type PickedPlace } from './PlacePicker';

const timeInput = 'h-11 w-full rounded-lg border border-border bg-bg px-3 text-sm text-text';

/**
 * Under a day's timeline: add a stay Google missed, and restore anything hidden.
 * `sampleStart` (any item of the day) gives the UTC offset the day was recorded in.
 */
export default function DayEditTools({ date, sampleStart }: { date: string; sampleStart?: string | null }) {
  const { data: session } = useSession();
  const editable = Boolean(session?.user) && (session?.user as { role?: string } | undefined)?.role !== 'demo';
  const { timezone } = useUnits();
  const refresh = useRefreshAfterEdit();
  const hidden = useHiddenItems(date, editable);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('10:00');
  const [place, setPlace] = useState<PickedPlace | null>(null);
  const [busy, setBusy] = useState(false);
  if (!editable) return null;

  const offset = sampleStart ? offsetOf(sampleStart) : localOffset(date);
  const add = async () => {
    if (!place) return;
    setBusy(true);
    try {
      await postEdit('/api/visits/manual', {
        start: stamp(date, from, offset),
        end: stamp(date, to, offset),
        place: placeChoice(place),
      });
      setOpen(false);
      refresh();
      toast.success('Stay added.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add this stay.');
    } finally {
      setBusy(false);
    }
  };

  const restore = async (kind: 'visit' | 'activity', start: string) => {
    try {
      await postEdit('/api/timeline/restore', { kind, start });
      refresh();
      toast.success('Restored.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not restore this.');
    }
  };

  const items = hidden.data?.items ?? [];
  return (
    <div className="space-y-3 border-t border-border px-4 py-3">
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full"
        title="Add a stay that is missing from this day"
        onClick={() => {
          setPlace(null);
          setOpen(true);
        }}
      >
        <Plus size={14} /> Add a stay
      </Button>

      {items.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">Hidden on this day</div>
          <ul className="space-y-1">
            {items.map((h) => (
              <li key={`${h.kind}|${h.start}`} className="flex items-center gap-2 text-sm text-text-muted">
                <span className="min-w-0 flex-1 truncate">
                  {formatTime(h.start, timezone)}
                  {h.end ? ` - ${formatTime(h.end, timezone)}` : ''} ·{' '}
                  {h.kind === 'visit' ? h.name || 'Stay' : MODE_LABELS[h.mode ?? ''] || 'Journey'}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 shrink-0"
                  title="Put this back on the day"
                  onClick={() => void restore(h.kind, h.start)}
                >
                  <Eye size={14} /> Restore
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Add a stay">
          <h2 className="mb-3 text-lg font-semibold">Add a stay</h2>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="add-from" className="mb-1 block text-sm">
                  Arrived
                </Label>
                <input
                  id="add-from"
                  type="time"
                  title="When you arrived"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className={timeInput}
                />
              </div>
              <div>
                <Label htmlFor="add-to" className="mb-1 block text-sm">
                  Left
                </Label>
                <input
                  id="add-to"
                  type="time"
                  title="When you left"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className={timeInput}
                />
              </div>
            </div>
            <PlacePicker id="add-place" picked={place} onPick={setPlace} />
            <p className="text-xs text-text-muted">
              Added stays are kept in their own source, “Added by you”, so importing again never removes them.
            </p>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" title="Close without adding" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={busy || !place || to <= from}
              title="Add this stay"
              onClick={() => void add()}
            >
              Add stay
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
