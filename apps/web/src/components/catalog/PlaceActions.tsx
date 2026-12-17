import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EyeOff, Eye, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { EjectField } from '../ui/eject-field';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { useInvalidateLocationQueries } from '../../hooks/useApi';
import { PLACE_COLOR_TOKENS, isPlaceColorToken } from '../../lib/explorer/hotspots';
import { ApiError, apiFetch } from '../../lib/api-client';

const COLOR_BG: Record<(typeof PLACE_COLOR_TOKENS)[number], string> = {
  accent: 'bg-accent',
  visit: 'bg-visit',
  walk: 'bg-walk',
  train: 'bg-train',
  car: 'bg-car',
  bus: 'bg-bus',
  cycle: 'bg-cycle',
};

async function patchLabel(body: Record<string, unknown>): Promise<string | null> {
  try {
    await apiFetch('/api/places/labels', { method: 'PATCH', body: JSON.stringify(body) });
    return null;
  } catch (error) {
    return error instanceof ApiError ? (error.serverMessage ?? error.message) : 'Could not save that change.';
  }
}

/** Rename, favourite, colour, tag, hide, or delete everything at one real place. */
export default function PlaceActions({
  placeKey,
  label,
  hidden,
  favourite = false,
  color = null,
  tags = [],
  mergedFrom = 1,
}: {
  placeKey: string;
  label: string;
  hidden: boolean;
  favourite?: boolean;
  color?: string | null;
  tags?: string[];
  mergedFrom?: number;
}) {
  const navigate = useNavigate();
  const invalidate = useInvalidateLocationQueries();
  const [name, setName] = useState(label);
  const [tagsDraft, setTagsDraft] = useState(() => tags.join(', '));
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    setName(label);
  }, [label]);

  useEffect(() => {
    setTagsDraft(tags.join(', '));
  }, [tags]);

  const save = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    const failure = await patchLabel({ placeKey, ...body });
    setBusy(false);
    if (failure) {
      toast.error(failure);
      return;
    }
    invalidate();
    toast.success(done);
  };

  const saveTags = () => {
    const nextTags = [
      ...new Set(
        tagsDraft
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ].slice(0, 5);
    void save({ tags: nextTags }, nextTags.length ? 'Tags saved.' : 'Tags cleared.');
  };

  const split = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/places/split', { method: 'POST', body: JSON.stringify({ key: placeKey }) });
    } catch (error) {
      setBusy(false);
      toast.error(error instanceof ApiError ? (error.serverMessage ?? 'Could not split that place.') : 'Could not split that place.');
      return;
    }
    setBusy(false);
    invalidate();
    toast.success('Split. They count as separate places again.');
  };

  const deleteAll = async () => {
    setBusy(true);
    let body: { visitCount: number; activityCount: number };
    try {
      body = await apiFetch(`/api/places/${encodeURIComponent(placeKey)}/data`, { method: 'DELETE' });
    } catch (error) {
      setBusy(false);
      setConfirmOpen(false);
      toast.error(error instanceof ApiError ? (error.serverMessage ?? 'Could not delete this place.') : 'Could not delete this place.');
      return;
    }
    setBusy(false);
    setConfirmOpen(false);
    invalidate();
    toast.success(`Deleted ${body.visitCount} stays and ${body.activityCount} journeys.`);
    void navigate('/places');
  };

  const activeColor = isPlaceColorToken(color) ? color : null;

  return (
    <div className="space-y-4 rounded-lg border border-border bg-bg p-3">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ label: name.trim() || label }, 'Renamed. Day View uses this name now.');
        }}
      >
        <EjectField label="Name" htmlFor="place-name" className="min-w-0 flex-1">
          <Input
            id="place-name"
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
            title="Your name for this place"
          />
        </EjectField>
        <Button type="submit" disabled={busy || name.trim() === label} title="Save this name">
          Save name
        </Button>
      </form>

      <div>
        <p className="mb-1.5 text-xs font-medium text-text-muted">Colour</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant={activeColor ? 'outline' : 'default'}
            size="sm"
            className="h-11 px-3"
            disabled={busy}
            title="Clear custom place colour"
            onClick={() => void save({ color: null }, 'Colour cleared.')}
          >
            Clear
          </Button>
          {PLACE_COLOR_TOKENS.map((token) => (
            <Button
              key={token}
              type="button"
              variant="outline"
              size="icon"
              disabled={busy}
              title={`Set place colour to ${token}`}
              aria-label={`Set place colour to ${token}`}
              className={activeColor === token ? 'h-11 w-11 ring-2 ring-accent' : 'h-11 w-11'}
              onClick={() => void save({ color: token }, `Colour set to ${token}.`)}
            >
              <span className={`h-5 w-5 rounded ${COLOR_BG[token]}`} />
            </Button>
          ))}
        </div>
      </div>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          saveTags();
        }}
      >
        <EjectField
          label="Tags (comma-separated)"
          htmlFor="place-tags"
          className="min-w-0 flex-1"
        >
          <Input
            id="place-tags"
            value={tagsDraft}
            maxLength={160}
            onChange={(e) => setTagsDraft(e.target.value)}
            title="Comma-separated tags for this place (up to 5)"
          />
        </EjectField>
        <Button
          type="submit"
          variant="outline"
          disabled={busy || tagsDraft.trim() === tags.join(', ').trim()}
          title="Save comma-separated tags"
        >
          Save tags
        </Button>
      </form>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={favourite ? 'default' : 'outline'}
          disabled={busy}
          title={favourite ? 'Remove from favourites' : 'Mark this place as a favourite'}
          aria-pressed={favourite}
          onClick={() =>
            void save(
              { favourite: !favourite },
              favourite ? 'Removed from favourites.' : 'Added to favourites.',
            )
          }
        >
          <Star size={14} className={favourite ? 'fill-current' : ''} />
          {favourite ? 'Favourited' : 'Favourite'}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          title={
            hidden
              ? 'Show this place on the map and in the directory again'
              : 'Hide this place from the map and the directory'
          }
          onClick={() =>
            void save(
              { hidden: !hidden, label: name.trim() || label },
              hidden ? 'Shown again.' : 'Hidden from the map and directory.',
            )
          }
        >
          {hidden ? <Eye size={14} /> : <EyeOff size={14} />}
          {hidden ? 'Show again' : 'Hide'}
        </Button>
        {mergedFrom > 1 && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            title="Count these as separate places again"
            onClick={() => void split()}
          >
            Split {mergedFrom} places
          </Button>
        )}
      </div>

      {/* Kept apart from everyday edits, so it is never one slip away. */}
      <div className="mt-6 rounded-lg border border-destructive/40 p-3">
        <h2 className="text-sm font-semibold text-text">Delete this place's history</h2>
        <p className="mt-1 text-xs text-text-muted">
          Removes every stay here, journeys to and from it, and GPS points within 200 m.
        </p>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          className="mt-2"
          disabled={busy}
          title="Delete every stay here, journeys to and from it, and nearby GPS points"
          onClick={() => setConfirmOpen(true)}
        >
          <Trash2 size={14} />
          Delete everything here
        </Button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent title="Delete everything at this place">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete everything at {label}?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes every stay here, journeys that start or end here, and GPS points within
              200 m of it. It cannot be undone here; re-importing your Google export brings it back.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel title="Keep this place">Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              title="Delete everything at this place"
              onClick={() => void deleteAll()}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
