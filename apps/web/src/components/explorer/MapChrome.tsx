import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Layers, Bookmark, Ruler, Box } from 'lucide-react';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { EjectField } from '../ui/eject-field';
import { Switch } from '../ui/switch';
import { Sheet, SheetContent } from '../ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { BasemapId } from '../../lib/map/mapStyle';
import type { MapBookmark } from '../../lib/map/mapBookmarks';
import type { JourneyColoring } from '../../lib/map/journeyColors';

export type MapChromeProps = {
  isNarrow: boolean;
  sheetOpen: boolean;
  onSheetOpenChange: (open: boolean) => void;
  basemap: BasemapId;
  onBasemap: (id: BasemapId) => void;
  hasVectorStyle: boolean;
  buildings3d: boolean;
  onBuildings3d: (on: boolean) => void;
  hasHeatmap: boolean;
  heatmapOn: boolean;
  onHeatmapOn: (on: boolean) => void;
  hasVisitedLayer?: boolean;
  visitedOn?: boolean;
  onVisitedOn?: (on: boolean) => void;
  opacityPct: number;
  onOpacityPct: (n: number) => void;
  intensityPct: number;
  onIntensityPct: (n: number) => void;
  measuring: boolean;
  measureLabel: string;
  onToggleMeasure: () => void;
  bookmarks: MapBookmark[];
  canEditBookmarks: boolean;
  onSaveView: () => void;
  onGoBookmark: (b: MapBookmark) => void;
  onDeleteBookmark: (id: string) => void;
  /** Day View: colour journey lines by transport mode or by journey. */
  showJourneyColoring?: boolean;
  journeyColoring?: JourneyColoring;
  onJourneyColoring?: (next: JourneyColoring) => void;
};

function ChromeFields(props: MapChromeProps) {
  return (
    <div className="space-y-4 text-left">
      <EjectField label="Basemap" htmlFor="map-basemap">
        <select
          id="map-basemap"
          title="Choose basemap"
          value={props.basemap}
          onChange={(e) => props.onBasemap(e.target.value as BasemapId)}
          className="h-11 w-full rounded-lg border border-border bg-bg px-3 text-sm text-text"
        >
          <option value="auto">Auto (theme)</option>
          <option value="street">Street</option>
          <option value="satellite">Satellite</option>
        </select>
      </EjectField>

      {props.hasVectorStyle && (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Box size={14} className="text-accent" />
            <Label htmlFor="map-3d">3D buildings</Label>
          </div>
          <Switch
            id="map-3d"
            title={props.buildings3d ? 'Turn 3D buildings off' : 'Turn 3D buildings on'}
            checked={props.buildings3d}
            onCheckedChange={props.onBuildings3d}
          />
        </div>
      )}

      {props.hasVisitedLayer && props.onVisitedOn && (
        <div className="flex items-center justify-between gap-3">
          <div>
            <Label htmlFor="map-visited">Where you've been</Label>
            <p className="text-xs text-text-muted">Shades countries and UK councils you have been to, and lightly those you passed through.</p>
          </div>
          <Switch
            id="map-visited"
            title={props.visitedOn ? "Hide where you've been" : "Shade where you've been"}
            checked={Boolean(props.visitedOn)}
            onCheckedChange={props.onVisitedOn}
          />
        </div>
      )}

      {props.hasHeatmap && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="map-heat">Heatmap</Label>
            <Switch
              id="map-heat"
              title={props.heatmapOn ? 'Turn heatmap off' : 'Turn heatmap on'}
              checked={props.heatmapOn}
              onCheckedChange={props.onHeatmapOn}
            />
          </div>
          <div className={props.heatmapOn ? '' : 'pointer-events-none opacity-40'}>
            <div className="mb-1 flex justify-between text-xs text-text-muted">
              <span>Heatmap opacity</span>
              <span className="font-mono tabular-nums">{props.opacityPct}%</span>
            </div>
            <input
              type="range"
              min={12}
              max={100}
              value={props.opacityPct}
              onChange={(e) => props.onOpacityPct(Number(e.target.value))}
              disabled={!props.heatmapOn}
              title="Heatmap opacity so map labels stay readable"
              className="h-2 w-full cursor-pointer accent-accent disabled:cursor-not-allowed"
            />
          </div>
          <div className={props.heatmapOn ? '' : 'pointer-events-none opacity-40'}>
            <div className="mb-1 flex justify-between text-xs text-text-muted">
              <span>Strength</span>
              <span className="font-mono tabular-nums">{props.intensityPct}%</span>
            </div>
            <input
              type="range"
              min={40}
              max={180}
              step={5}
              value={props.intensityPct}
              onChange={(e) => props.onIntensityPct(Number(e.target.value))}
              disabled={!props.heatmapOn}
              title="Heatmap colour strength"
              className="h-2 w-full cursor-pointer accent-accent disabled:cursor-not-allowed"
            />
          </div>
        </div>
      )}

      {props.showJourneyColoring && props.onJourneyColoring && (
        <div>
          <div className="mb-1.5 text-sm">Colour lines by</div>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Colour lines by">
            {(
              [
                ['mode', 'Transport', 'Each transport mode has its own colour'],
                ['journey', 'Journey', 'Each journey of the day has its own colour'],
              ] as const
            ).map(([id, label, title]) => (
              <Button
                key={id}
                type="button"
                variant={props.journeyColoring === id ? 'default' : 'outline'}
                aria-pressed={props.journeyColoring === id}
                title={title}
                onClick={() => props.onJourneyColoring?.(id)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={props.measuring ? 'default' : 'outline'}
          title={props.measuring ? 'Stop measuring (Esc)' : 'Measure distance'}
          onClick={props.onToggleMeasure}
        >
          <Ruler size={16} />
          {props.measuring ? props.measureLabel || 'Measuring' : 'Measure'}
        </Button>
        {props.canEditBookmarks && (
          <Button type="button" variant="outline" title="Save this map view" onClick={props.onSaveView}>
            <Bookmark size={16} />
            Save view
          </Button>
        )}
        {props.bookmarks.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" title="Saved map views">
                Views
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {props.bookmarks.map((b) => (
                <DropdownMenuItem
                  key={b.id}
                  title={`Go to ${b.name}`}
                  className="justify-between gap-3"
                  onSelect={() => props.onGoBookmark(b)}
                >
                  <span className="truncate">{b.name}</span>
                  {props.canEditBookmarks && (
                    <button
                      type="button"
                      title={`Delete ${b.name}`}
                      aria-label={`Delete ${b.name}`}
                      className="h-11 px-2 text-xs text-text-muted"
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onDeleteBookmark(b.id);
                      }}
                    >
                      Delete
                    </button>
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {props.measuring && (
        <p className="text-xs text-text-muted">Click the map to add points. Esc cancels.</p>
      )}
    </div>
  );
}

export default function MapChrome(props: MapChromeProps) {
  useEffect(() => {
    if (!props.isNarrow || !props.sheetOpen) return;
    const id = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 450);
    return () => window.clearTimeout(id);
  }, [props.isNarrow, props.sheetOpen]);

  if (props.isNarrow) {
    return (
      <>
        <div className="pointer-events-auto absolute top-3 right-3 z-[500]">
          <Button
            type="button"
            size="icon"
            variant="outline"
            title="Map layers and tools"
            aria-label="Map layers and tools"
            onClick={() => props.onSheetOpenChange(true)}
          >
            <Layers size={18} />
          </Button>
        </div>
        <Sheet open={props.sheetOpen} onOpenChange={props.onSheetOpenChange}>
          <SheetContent title="Map layers and tools" side="bottom" className="safe-pb">
            <h2 className="mb-3 text-sm font-semibold text-text">Map layers and tools</h2>
            <ChromeFields {...props} />
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return <DesktopLayers {...props} />;
}

/** Desktop: one "Layers" button in the top-right corner that opens the tools card. */
function DesktopLayers(props: MapChromeProps) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  // Measuring shows its distance in the card, so keep it open while measuring.
  const shown = open || props.measuring;
  // Escape or a click elsewhere closes it, like any other menu.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);
  return (
    <div ref={rootRef} className="pointer-events-auto absolute top-3 right-3 z-[500] flex flex-col items-end gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-11 bg-surface/95 shadow-md backdrop-blur-sm"
        title={shown ? 'Hide map layers and tools' : 'Show map layers and tools'}
        aria-expanded={shown}
        onClick={() => setOpen((v) => !v)}
      >
        <Layers size={16} />
        Layers
      </Button>
      <AnimatePresence>
        {shown && (
          <motion.div
            key="layers-card"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            transition={reduce ? { duration: 0.08 } : { type: 'spring', stiffness: 400, damping: 30 }}
            className="w-[min(100vw-3rem,18rem)] rounded-lg border border-border bg-surface/95 p-3 text-left shadow-lg backdrop-blur-sm"
          >
            <ChromeFields {...props} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
