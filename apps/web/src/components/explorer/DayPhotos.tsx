import { useRef, useState } from 'react';
import { Camera, ImageOff } from 'lucide-react';
import { Button } from '../ui/button';
import { MAX_PHOTOS, photoDays, type DayPhoto, type LoadedPhoto } from '../../lib/photos/day-photos';
import { formatDate, formatNumber } from '../../utils/format';

type Props = {
  date: string;
  all: LoadedPhoto[];
  placed: DayPhoto[];
  unplaced: number;
  onLoad: (files: File[], onProgress: (done: number) => void) => Promise<void>;
  onClear: () => void;
  onShow: (photo: DayPhoto) => void;
  onGoToDay: (date: string) => void;
};

/** Photos from the device for this day: read in the browser, never uploaded. */
export default function DayPhotos({ date, all, placed, unplaced, onLoad, onClear, onShow, onGoToDay }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const days = all.length ? photoDays(all) : [];
  const undated = all.filter((p) => !p.meta.takenLocal).length;

  const pick = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length) return;
    setBusy({ done: 0, total: Math.min(files.length, MAX_PHOTOS) });
    try {
      await onLoad(files, (done) => setBusy((b) => (b ? { ...b, done } : b)));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <section className="border-t border-border p-4" aria-label="Photos">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-text">
          <Camera size={16} aria-hidden /> Photos
        </h3>
        <div className="flex gap-1">
          {all.length ? (
            <Button title="Remove the photos from the map" type="button" size="sm" variant="ghost" onClick={onClear}>
              Clear
            </Button>
          ) : null}
          <Button title="Choose photos from this device. They are never uploaded" type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => input.current?.click()}>
            {busy ? `Reading ${busy.done} of ${busy.total}…` : all.length ? 'Add more' : 'Add photos'}
          </Button>
        </div>
        <input
          title="Choose photos to show on the map"
          ref={input}
          type="file"
          accept="image/jpeg,image/heic,image/heif,.jpg,.jpeg,.heic,.heif"
          multiple
          hidden
          onChange={(e) => void pick(e.target.files)}
        />
      </div>

      {!all.length ? (
        <p className="mt-2 text-xs text-text-muted">
          Pick photos from your device to see them on the days and places they were taken. They are read in your browser and
          never uploaded or saved; they go when you close this page. Photos without location are placed where your timeline
          says you were at that time.
        </p>
      ) : (
        <>
          {placed.length ? (
            <ul className="mt-3 grid grid-cols-4 gap-2" aria-label={`Photos from ${formatDate(date)}`}>
              {placed.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onShow(p)}
                    title={`${p.name} · ${p.time} · ${p.placed === 'gps' ? 'location from the photo' : 'placed from your timeline'}`}
                    className="block w-full overflow-hidden rounded-md border border-border hover:border-accent focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {p.thumb ? (
                      <img src={p.thumb} alt={`Taken at ${p.time}`} className="aspect-square w-full object-cover" />

                    ) : (
                      <span className="flex aspect-square w-full items-center justify-center bg-bg text-text-muted">
                        <ImageOff size={18} aria-hidden />
                      </span>
                    )}
                    <span className="block py-0.5 text-center text-xs text-text-muted">{p.time}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-text-muted">None of your photos are from this day.</p>
          )}
          <p className="mt-2 text-xs text-text-muted">
            {formatNumber(all.length)} photo{all.length === 1 ? '' : 's'} read
            {unplaced ? ` · ${unplaced} from this day could not be placed` : ''}
            {undated ? ` · ${undated} had no date` : ''}. Nothing is uploaded.
          </p>
          {days.length > 0 && (days.length > 1 || days[0].date !== date) ? (
            <div className="mt-2 flex flex-wrap gap-1" aria-label="Days with photos">
              {days.slice(0, 12).map((d) => (
                <button
                  title={`Open ${formatDate(d.date)}`}
                  key={d.date}
                  type="button"
                  onClick={() => onGoToDay(d.date)}
                  aria-current={d.date === date ? 'date' : undefined}
                  className={`min-h-11 rounded-full border px-2.5 text-xs ${d.date === date ? 'border-accent bg-accent/15 text-text' : 'border-border text-text-muted hover:text-text'}`}
                >
                  {formatDate(d.date)} ({d.count})
                </button>
              ))}
              {days.length > 12 ? <span className="self-center text-xs text-text-muted">and {days.length - 12} more days</span> : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
