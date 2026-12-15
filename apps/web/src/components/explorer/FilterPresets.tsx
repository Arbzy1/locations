import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { EjectField } from '../ui/eject-field';
import {
  deleteFilterPreset,
  loadFilterPresets,
  saveFilterPreset,
} from '../../lib/nav/nav-memory';
import { hasSavableFilters } from '../../lib/nav/view-search-params';

export default function FilterPresets() {
  const location = useLocation();
  const navigate = useNavigate();
  const [presets, setPresets] = useState(() => loadFilterPresets());
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const savable = hasSavableFilters(location.pathname, location.search);
  const path = `${location.pathname}${location.search}`;

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        {presets.map((p) => (
          <Button
            key={p.name}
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
          <Button type="button" variant="ghost" size="sm" title="Save these filters as a view on this device" onClick={() => setSaving(true)}>
            Save view
          </Button>
        )}
        {presets.length > 0 && !saving && (
          <Button type="button" variant="ghost" size="sm" title="Rename or delete saved views" onClick={() => setSaving(true)}>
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
            title="Save current filters on this device"
            disabled={!name.trim()}
            onClick={() => {
              setPresets(saveFilterPreset(name, path));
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
              key={`del-${p.name}`}
              type="button"
              variant="ghost"
              size="sm"
              title={`Delete saved view ${p.name}`}
              onClick={() => setPresets(deleteFilterPreset(p.name))}
            >
              Delete {p.name}
            </Button>
          ))}
          <Button title="Finish editing saved views" type="button" variant="ghost" size="sm" onClick={() => setSaving(false)}>
            Done
          </Button>
        </div>
      )}
      {saving && presets.length === 0 && (
        <Button title="Cancel saving this view" type="button" variant="ghost" size="sm" onClick={() => setSaving(false)}>
          Cancel
        </Button>
      )}
    </div>
  );
}
