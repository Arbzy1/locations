import { LegalFooter } from './LegalFooter';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Button } from '../ui/button';
import { STORAGE_CHOICES_EVENT, openStorageChoices, storageChoice, setStorageChoice } from '../../lib/preference-storage';
import { enterMotion, reducedEnterMotion } from '../../lib/motion';

/** A plain button that opens the storage choices panel. */
export function StorageChoicesButton({ className }: { className?: string }) {
  return (
    <Button type="button" variant="ghost" size="sm" className={className} title="Change optional browser storage choices" onClick={openStorageChoices}>
      Storage choices
    </Button>
  );
}

export default function StorageChoices() {
  const [open, setOpen] = useState(() => storageChoice() === null);
  const reduce = useReducedMotion();
  const choose = (allow: boolean) => { setStorageChoice(allow); setOpen(false); };
  // No floating buttons: they covered maps and lists. The choice is reopened from the
  // legal footer, the More menu and Settings > Privacy.
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(STORAGE_CHOICES_EVENT, show);
    return () => window.removeEventListener(STORAGE_CHOICES_EVENT, show);
  }, []);
  return <>
    <AnimatePresence>{open && <motion.section id="storage-choices" aria-label="Browser storage choices" className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[1220] mx-auto max-h-[60dvh] max-w-xl overflow-auto rounded-xl border border-border bg-surface p-4 text-text shadow-lg lg:bottom-4" {...(reduce ? reducedEnterMotion : enterMotion)}>
      <h2 className="font-semibold">Remember preferences on this device?</h2>
      <p className="my-3 text-sm text-text-muted">Essential sign-in storage is always used. With your permission we also save appearance, recent places, filters, goals and the last journey estimate. Refusing keeps preferences in memory for this page. No advertising or analytics trackers. Change or withdraw here at any time. See the Cookies link in the legal footer for the full inventory.</p>
      <LegalFooter />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="ghost" title="Close without changing your choice" onClick={() => setOpen(false)}>Close</Button>
        <Button variant="outline" title="Refuse optional persistent storage and remove saved preferences" onClick={() => choose(false)}>Reject saved preferences</Button>
        <Button variant="outline" title="Allow optional preferences to persist on this device" onClick={() => choose(true)}>Allow saved preferences</Button>
      </div>
    </motion.section>}</AnimatePresence>
  </>;
}
