import { useState } from 'react';
import { EyeOff, Merge, Pencil, Scissors } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Dialog, DialogContent } from '../ui/dialog';
import { Label } from '../ui/label';
import { MODE_LABELS } from '../../types';
import { clockOf, placeChoice, postEdit, stayTimes, useRefreshAfterEdit, withClock } from '../../lib/explorer/visit-edit';
import PlacePicker, { type PickedPlace } from './PlacePicker';

/** Modes a journey can be corrected to; matches the API's OVERRIDE_MODES. */
const MODES = ['walking', 'cycling', 'car', 'bus', 'train', 'subway', 'flying', 'unknown'] as const;

const timeInput = 'h-11 w-full rounded-lg border border-border bg-bg px-3 text-sm text-text';

/**
 * Pencil button on a timeline row. A stay can get a note, new times, another place,
 * be split, merged with the next stay or hidden; a journey a note, its mode or hidden.
 * Every change is kept when the same export is imported again.
 */
export default function TimelineItemEditor({
  kind,
  start,
  end,
  note,
  mode,
  googleMode,
  detected = false,
  nextStart,
}: {
  kind: 'visit' | 'activity';
  start: string;
  end?: string;
  note?: string | null;
  mode?: string;
  /** Google's original guess when the user or GPS detection changed it. */
  googleMode?: string | null;
  /** The mode came from GPS detection: save the choice explicitly so it sticks. */
  detected?: boolean;
  /** The next stay's start, for "Merge with next stay". */
  nextStart?: string | null;
}) {
  const refresh = useRefreshAfterEdit();
  const [open, setOpen] = useState(false);
  const [draftNote, setDraftNote] = useState(note ?? '');
  const [draftMode, setDraftMode] = useState(mode ?? '');
  const [startClock, setStartClock] = useState(clockOf(start));
  const [endClock, setEndClock] = useState(end ? clockOf(end) : '');
  const [splitClock, setSplitClock] = useState('');
  const [place, setPlace] = useState<PickedPlace | null>(null);
  const [busy, setBusy] = useState(false);
  const what = kind === 'visit' ? 'stay' : 'journey';

  const reset = () => {
    setDraftNote(note ?? '');
    setDraftMode(mode ?? '');
    setStartClock(clockOf(start));
    setEndClock(end ? clockOf(end) : '');
    setSplitClock('');
    setPlace(null);
  };

  /** Run one change, then close and refresh. */
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      setOpen(false);
      refresh();
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not change this ${what}.`);
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      const original = googleMode ?? mode;
      const res = await fetch('/api/overrides', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          start,
          note: draftNote,
          // Choosing Google's own guess again clears the correction. After GPS detection the
          // choice is always saved, so "it really was a car" is not detected again later.
          mode: kind === 'activity' && draftMode && (detected || draftMode !== original) ? draftMode : null,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Could not save this ${what}.`);
      }
      if (kind !== 'visit' || !end) return;
      const timesChanged = startClock !== clockOf(start) || endClock !== clockOf(end);
      if (!timesChanged && !place) return;
      await postEdit('/api/visits/edit', {
        start,
        place: place ? placeChoice(place) : null,
        times: timesChanged ? stayTimes(start, end, startClock, endClock) : null,
      });
    }, 'Saved.');

  const split = () => {
    if (!end || !splitClock) return;
    const at = withClock(start, splitClock);
    void run(() => postEdit('/api/visits/split', { start, at }), 'Split into two stays.');
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute top-1 right-1 z-10 h-11 w-11 text-text-muted"
        title={kind === 'visit' ? 'Edit this stay' : 'Add a note or fix how you travelled'}
        aria-label={kind === 'visit' ? 'Edit this stay' : 'Edit this journey'}
        onClick={(e) => {
          e.stopPropagation();
          reset();
          setOpen(true);
        }}
      >
        <Pencil size={14} />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={`Edit this ${what}`}>
          <h2 className="mb-3 text-lg font-semibold">Edit this {what}</h2>
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
            {kind === 'activity' && (
              <div>
                <Label htmlFor="override-mode" className="mb-1 block text-sm">
                  How you travelled
                </Label>
                <select
                  id="override-mode"
                  title="Correct the transport mode for this journey"
                  value={draftMode}
                  onChange={(e) => setDraftMode(e.target.value)}
                  className={timeInput}
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABELS[m] || m}
                      {m === (googleMode ?? mode) ? " (Google's guess)" : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {kind === 'visit' && end && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="edit-arrived" className="mb-1 block text-sm">
                      Arrived
                    </Label>
                    <input
                      id="edit-arrived"
                      type="time"
                      title="When you arrived (local time there)"
                      value={startClock}
                      onChange={(e) => setStartClock(e.target.value)}
                      className={timeInput}
                    />
                  </div>
                  <div>
                    <Label htmlFor="edit-left" className="mb-1 block text-sm">
                      Left
                    </Label>
                    <input
                      id="edit-left"
                      type="time"
                      title="When you left (an earlier time means the next day)"
                      value={endClock}
                      onChange={(e) => setEndClock(e.target.value)}
                      className={timeInput}
                    />
                  </div>
                </div>
                <PlacePicker id="edit-place" picked={place} onPick={setPlace} />
              </>
            )}

            <div>
              <Label htmlFor="override-note" className="mb-1 block text-sm">
                Note
              </Label>
              <textarea
                id="override-note"
                title={`Your note for this ${what}`}
                value={draftNote}
                maxLength={500}
                rows={3}
                onChange={(e) => setDraftNote(e.target.value)}
                className="w-full rounded-lg border border-border bg-bg p-2 text-sm text-text"
                placeholder="Only you can see this."
              />
            </div>

            {kind === 'visit' && end && (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Label htmlFor="edit-split" className="mb-1 block text-sm">
                      Split this stay at
                    </Label>
                    <input
                      id="edit-split"
                      type="time"
                      title="Where to cut this stay in two"
                      value={splitClock}
                      onChange={(e) => setSplitClock(e.target.value)}
                      className={timeInput}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    disabled={busy || !splitClock}
                    title="Cut this stay into two at that time"
                    onClick={split}
                  >
                    <Scissors size={14} /> Split
                  </Button>
                </div>
                {nextStart && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full"
                    disabled={busy}
                    title="Join this stay with the next one; journeys between them are hidden"
                    onClick={() =>
                      void run(() => postEdit('/api/visits/merge', { start, nextStart }), 'Merged with the next stay.')
                    }
                  >
                    <Merge size={14} /> Merge with next stay
                  </Button>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-11 text-text-muted"
              disabled={busy}
              title={`Hide this ${what}. You can restore it from the bottom of the day.`}
              onClick={() =>
                void run(() => postEdit('/api/timeline/hide', { kind, start }), `Hidden. Restore it at the bottom of the day.`)
              }
            >
              <EyeOff size={14} /> Hide {what}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" title="Close without saving" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={busy} title={`Save this ${what}`} onClick={() => void save()}>
                Save
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
