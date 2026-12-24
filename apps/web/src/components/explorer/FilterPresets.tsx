import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { EjectField } from '../ui/eject-field';
import { useSession } from '../../lib/auth';
import { ApiError, apiFetch } from '../../lib/api-client';
import { storageChoice } from '../../lib/preference-storage';
import {
  deleteFilterPreset,
  loadFilterPresets,
  loadFilterPresetsSynced,
  markFilterPresetsSynced,
  replaceFilterPresets,
  saveFilterPreset,
  type FilterPreset,
} from '../../lib/nav/nav-memory';
import {
  missingLocalPresets,
  shouldSyncFilterPresets,
  type SyncFilterPreset,
} from '../../lib/explorer/filter-presets-sync';
import { hasSavableFilters } from '../../lib/nav/view-search-params';

type SaveResponse = { preset: SyncFilterPreset };

export default function FilterPresets() {
  const location = useLocation();
  const navigate = useNavigate();
  const { data: session } = useSession();
  const user = session?.user as { id?: string; role?: string } | undefined;
  const userId = user?.id ?? null;
  const canSync = shouldSyncFilterPresets({
    userId,
    role: user?.role,
    storage: storageChoice(),
  });
  const [presets, setPresets] = useState<FilterPreset[]>(() => loadFilterPresets());
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const savable = hasSavableFilters(location.pathname, location.search);
  const path = `${location.pathname}${location.search}`;

  // On first sign-in with storage allowed, merge this device's presets once.
  // Declined storage keeps the list local-only and never calls the API.
  useEffect(() => {
    if (!canSync || !userId) {
      setPresets(loadFilterPresets());
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        let server = await apiFetch<SyncFilterPreset[]>('/api/filter-presets');
        const local = loadFilterPresets();
        if (loadFilterPresetsSynced() !== userId) {
          const upload = missingLocalPresets(server, local);
          for (const preset of upload) {
            const saved = await apiFetch<SaveResponse>('/api/filter-presets', {
              method: 'POST',
              body: JSON.stringify({ name: preset.name, path: preset.path }),
            });
            server = [saved.preset, ...server.filter((row) => row.name !== saved.preset.name)];
          }
          markFilterPresetsSynced(userId);
        }
        if (!cancelled) {
          setPresets(server);
          replaceFilterPresets(server);
        }
      } catch {
        if (!cancelled) setPresets(loadFilterPresets());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canSync, userId]);

  const save = useCallback(
    (rawName: string) => {
      const trimmed = rawName.replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!trimmed) return;
      setPresets(saveFilterPreset(trimmed, path));
      if (!canSync) return;
      void (async () => {
        try {
          const saved = await apiFetch<SaveResponse>('/api/filter-presets', {
            method: 'POST',
            body: JSON.stringify({ name: trimmed, path }),
          });
          setPresets(
            replaceFilterPresets([
              saved.preset,
              ...loadFilterPresets().filter((p) => p.name !== saved.preset.name),
            ]),
          );
        } catch (error) {
          toast.error(
            error instanceof ApiError
              ? `${error.message} Saved on this device only.`
              : 'Saved on this device only. Could not sync it.',
          );
        }
      })();
    },
    [canSync, path],
  );

  const remove = useCallback(
    (preset: FilterPreset) => {
      if (canSync && preset.id) {
        void (async () => {
          try {
            await apiFetch(`/api/filter-presets/${encodeURIComponent(preset.id!)}`, {
              method: 'DELETE',
            });
          } catch (error) {
            if (!(error instanceof ApiError && error.status === 404)) {
              toast.error(
                error instanceof ApiError
                  ? error.message
                  : 'Could not delete that saved view. Try again.',
              );
              return;
            }
          }
          setPresets(deleteFilterPreset(preset.name));
        })();
        return;
      }
      setPresets(deleteFilterPreset(preset.name));
    },
    [canSync],
  );

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        {presets.map((p) => (
          <Button
            key={`${p.id ?? 'local'}-${p.name}`}
            type="button"
            variant="outline"
            size="sm"
            title={`Open saved view ${p.name}`}
            onClick={() => void navigate(p.path)}
          >
            {p.name}
          </Button>
        ))}
        {savable && !saving && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={canSync ? 'Save these filters as a view for your account' : 'Save these filters as a view on this device'}
            onClick={() => setSaving(true)}
          >
            Save view
          </Button>
        )}
        {presets.length > 0 && !saving && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title="Rename or delete saved views"
            onClick={() => setSaving(true)}
          >
            Manage
          </Button>
        )}
      </div>
      {saving && savable && (
        <div className="flex gap-2">
          <EjectField label="View name" htmlFor="filter-preset-name" className="min-w-0 flex-1">
            <Input
              id="filter-preset-name"
              title="Name for this saved view"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </EjectField>
          <Button
            type="button"
            variant="outline"
            title={canSync ? 'Save current filters to your account' : 'Save current filters on this device'}
            disabled={!name.trim()}
            onClick={() => {
              save(name);
              setName('');
              setSaving(false);
            }}
          >
            Save
          </Button>
        </div>
      )}
      {saving && presets.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {presets.map((p) => (
            <Button
              key={`del-${p.id ?? 'local'}-${p.name}`}
              type="button"
              variant="ghost"
              size="sm"
              title={`Delete saved view ${p.name}`}
              onClick={() => remove(p)}
            >
              Delete {p.name}
            </Button>
          ))}
          <Button
            title="Finish editing saved views"
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSaving(false)}
          >
            Done
          </Button>
        </div>
      )}
      {saving && presets.length === 0 && (
        <Button
          title="Cancel saving this view"
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setSaving(false)}
        >
          Cancel
        </Button>
      )}
    </div>
  );
}
