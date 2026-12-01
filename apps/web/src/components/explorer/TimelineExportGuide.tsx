import { useId, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Archive, ChevronDown, CircleHelp, ExternalLink, FileJson, Smartphone } from 'lucide-react';
import { enterMotion, reducedEnterMotion } from '../../lib/motion';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

const GOOGLE_MAPS_HELP = 'https://support.google.com/maps/answer/6258979';

const exportPaths = {
  android: {
    label: 'Android',
    icon: Smartphone,
    steps: [
      <>On the phone that has your Timeline, open the phone’s <strong>Settings</strong> app.</>,
      <>Tap <strong>Location</strong>, then <strong>Location services</strong>, then <strong>Timeline</strong>. If the menus differ, search Settings for <strong>Timeline</strong>.</>,
      <>Tap <strong>Export Timeline data</strong>, then <strong>Continue</strong>. If asked to pick an account, choose the one with your trips.</>,
      <>Choose <strong>Downloads</strong> or another folder you can find again. Tap <strong>Save</strong> and wait for the export to finish.</>,
    ],
    file: <>Open your phone’s file manager and look in the folder you chose for the exported <strong>.json</strong> file.</>,
    help: `${GOOGLE_MAPS_HELP}?co=GENIE.Platform%3DAndroid&hl=en`,
  },
  ios: {
    label: 'iPhone or iPad',
    icon: Smartphone,
    steps: [
      <>Open <strong>Google Maps</strong> on the iPhone or iPad that has your Timeline. Tap your profile picture or initial and check the account.</>,
      <>Open <strong>Settings</strong> in Google Maps. Tap <strong>Location &amp; Privacy</strong>. If you see <strong>Personal content</strong>, open that instead.</>,
      <>Tap <strong>Export Timeline data</strong>. In the share sheet, tap <strong>Save to Files</strong>.</>,
      <>Choose a folder in <strong>On My iPhone</strong>, <strong>On My iPad</strong>, or <strong>iCloud Drive</strong>. Tap <strong>Save</strong>.</>,
    ],
    file: <>Open the <strong>Files</strong> app and find <strong>location-history.json</strong> in the folder you chose.</>,
    help: `${GOOGLE_MAPS_HELP}?co=GENIE.Platform%3DiOS&hl=en`,
  },
  takeout: {
    label: 'Older Takeout export',
    icon: Archive,
    steps: [
      <>If you already downloaded a Takeout ZIP with Location History, skip to <strong>Find the file to upload</strong> below. Otherwise, open <strong>Google Takeout</strong> with the account that has your history.</>,
      <>Choose <strong>Deselect all</strong>, then select only <strong>Location History</strong> or <strong>Timeline</strong>, if listed. If it’s missing, use the Android or iPhone export instead.</>,
      <>Select <strong>Next step</strong>. Choose email delivery, <strong>Export once</strong>, and <strong>.zip</strong>, then select <strong>Create export</strong>.</>,
      <>When Google emails you, download the archive. If Google gives you multiple ZIPs, open them to find the one containing your Location History or Timeline folder.</>,
    ],
    file: <>Choose the <strong>.zip</strong> with your history. If you already extracted it, choose <strong>Timeline.json</strong> or <strong>Records.json</strong>. For a folder of monthly files, ZIP the <strong>Semantic Location History</strong> folder to include all its months.</>,
    help: 'https://support.google.com/accounts/answer/3024190?hl=en',
  },
} satisfies Record<string, { label: string; icon: typeof Smartphone; steps: ReactNode[]; file: ReactNode; help: string }>;

type ExportPath = keyof typeof exportPaths;
const exportPathIds = Object.keys(exportPaths) as ExportPath[];

function ExternalGuideLink({ href, children }: { href: string; children: string }) {
  return (
    <Button asChild variant="ghost" className="gap-1 px-2 text-accent underline hover:text-accent" title={`${children} (opens in a new tab)`}>
      <a href={href} target="_blank" rel="noreferrer">
        {children}<ExternalLink size={14} aria-hidden="true" />
      </a>
    </Button>
  );
}

export default function TimelineExportGuide({ collapsible = false }: { collapsible?: boolean }) {
  const [expanded, setExpanded] = useState(!collapsible);
  const [path, setPath] = useState<ExportPath | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const guideId = useId();
  const helpId = useId();
  const reduce = useReducedMotion();
  const transition = reduce ? reducedEnterMotion : enterMotion;
  const selected = path ? exportPaths[path] : null;

  return (
    <Card className="p-4 sm:p-5">
      {collapsible ? (
        <Button
          type="button"
          variant="ghost"
          className="h-auto w-full justify-start px-0 text-left text-text hover:text-accent"
          title="Show or hide the Timeline export guide"
          aria-expanded={expanded}
          aria-controls={guideId}
          onClick={() => setExpanded(!expanded)}
        >
          <FileJson size={18} aria-hidden="true" className="shrink-0 text-accent" />
          How to get your Timeline file
          <ChevronDown size={16} aria-hidden="true" className={cn('ml-auto shrink-0', expanded && 'rotate-180')} />
        </Button>
      ) : (
        <h2 className="flex items-center gap-2 font-display text-base font-semibold text-text">
          <FileJson size={18} aria-hidden="true" className="text-accent" />
          How to get your Timeline file
        </h2>
      )}
      <div id={guideId}>
        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div key="guide" {...transition} className="space-y-4 pt-3 text-sm leading-relaxed text-text-muted">
              <p>
                Google Maps stores recent Timeline history on your phone or tablet. Choose the device that has your history, or use an older Takeout archive.
              </p>
              <div role="group" aria-label="Choose where your Timeline history is stored" className="flex flex-wrap gap-2">
                {exportPathIds.map((id) => {
                  const { icon: Icon, label } = exportPaths[id];
                  return (
                    <Button
                      key={id}
                      type="button"
                      variant={path === id ? 'default' : 'outline'}
                      title={`Show ${label} export steps`}
                      aria-pressed={path === id}
                      onClick={() => setPath(id)}
                    >
                      <Icon size={16} aria-hidden="true" />
                      {label}
                    </Button>
                  );
                })}
              </div>
              <AnimatePresence initial={false} mode="wait">
                {selected && (
                  <motion.section key={path} {...transition} aria-label={`${selected.label} instructions`} className="space-y-3 rounded-lg border border-border bg-bg/50 p-4">
                    <ol className="list-decimal space-y-2 pl-5 marker:font-semibold marker:text-accent [&_strong]:font-semibold [&_strong]:text-text">
                      {selected.steps.map((step, index) => <li key={index} className="pl-1">{step}</li>)}
                    </ol>
                    <div className="rounded-lg border border-accent/25 bg-accent/10 p-3 [&_strong]:text-text">
                      <h3 className="mb-1 font-semibold text-text">Find the file to upload</h3>
                      <p>{selected.file}</p>
                    </div>
                    {path !== 'takeout' && (
                      <p>
                        You can upload from the same device. To upload from a computer, move the file to a private folder you can open there, such as iCloud Drive or Google Drive, or transfer it by USB.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {path === 'takeout' && <ExternalGuideLink href="https://takeout.google.com/">Open Google Takeout</ExternalGuideLink>}
                      <ExternalGuideLink href={selected.help}>Google’s instructions</ExternalGuideLink>
                    </div>
                  </motion.section>
                )}
              </AnimatePresence>
              <div className="border-t border-border pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto w-full justify-start px-0 text-left text-text hover:text-accent"
                  aria-expanded={showHelp}
                  aria-controls={helpId}
                  title="Show or hide fixes for common export problems"
                  onClick={() => setShowHelp(!showHelp)}
                >
                  <CircleHelp size={16} aria-hidden="true" className="shrink-0 text-accent" />
                  Missing export or missing trips?
                  <ChevronDown size={16} aria-hidden="true" className={cn('ml-auto shrink-0', showHelp && 'rotate-180')} />
                </Button>
                <div id={helpId}>
                  <AnimatePresence initial={false}>
                    {showHelp && (
                      <motion.dl key="help" {...transition} className="space-y-3 pt-2">
                        <div>
                          <dt className="font-semibold text-text">I can’t find the export button</dt>
                          <dd>Update Google Maps. In Maps, open your profile menu and check <strong>Your Timeline</strong> for a day you remember travelling. Check the Google account and try the phone you used on that day. Then follow the steps above for that phone.</dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-text">I changed phones or older dates are missing</dt>
                          <dd>If you still have the old phone, export directly from it. Otherwise, open <strong>Your Timeline</strong> on your current phone, tap the cloud icon and look for the old device under <strong>Your backups</strong>. Open its menu and choose <strong>Import</strong>, then export again. You can also use an older Takeout archive. If Timeline never recorded the dates, or the data was deleted and you have no other copy, those trips can’t be recovered here.</dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-text">My download only has Settings.json or saved places</dt>
                          <dd><strong>Settings.json</strong>, bookmarks and saved places don’t contain your trips. Export from the phone where you can see the trips in <strong>Your Timeline</strong>.</dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-text">My Takeout file is a .tgz</dt>
                          <dd>Extract the Timeline JSON from the archive or request a new Takeout export in <strong>.zip</strong> format.</dd>
                        </div>
                      </motion.dl>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Card>
  );
}
