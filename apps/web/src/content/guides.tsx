import type { ReactNode } from 'react';
import { A, H, Steps } from './guide-parts';
import type { GuideSlug } from './guide-list';

const viewerCta = (
  <p>
    Open the <A to="/view">free Timeline viewer</A> and choose the file. It is read inside your browser tab and never uploaded.
  </p>
);

/** The body of each guide. Plain words, the steps first, no claims we cannot back. */
export const GUIDE_BODIES: Record<GuideSlug, ReactNode> = {
  'view-google-timeline-on-computer': (
    <>
      <p>
        Google moved Timeline from your Google account onto your phone. The web version in Google Maps on a computer has gone, so the
        only way to see your history on a big screen is to export it from the phone and open the file somewhere else.
      </p>
      <H>1. Export the file from your phone</H>
      <p>
        On Android see <A to="/guides/export-google-timeline-android">exporting on Android</A>; on an iPhone or iPad see{' '}
        <A to="/guides/export-google-timeline-iphone">exporting on iPhone</A>. You end up with a <strong>.json</strong> file. Move it to
        your computer (email it to yourself, or use a cloud drive or a cable).
      </p>
      <H>2. Open it</H>
      {viewerCta}
      <p>
        You see the dates it covers, how many days and places, how far you travelled and by what, the places you spent most time, and a
        heatmap of everywhere you have been.
      </p>
      <H>3. Keep it</H>
      <p>
        A file on a phone is easy to lose. With a free Locations account you keep the history and see each day as a map journal: every
        stop and journey, which you can correct when Google got the mode or place wrong.
      </p>
    </>
  ),
  'export-google-timeline-android': (
    <>
      <p>On Android, Timeline lives in the phone&apos;s own settings rather than in Google Maps.</p>
      <Steps
        items={[
          <>
            Open the phone&apos;s <strong>Settings</strong> app.
          </>,
          <>
            Tap <strong>Location</strong>, then <strong>Location services</strong>, then <strong>Timeline</strong>. If your menus
            differ, search Settings for &quot;Timeline&quot;.
          </>,
          <>
            Tap <strong>Export Timeline data</strong>, then <strong>Continue</strong>, and pick the Google account with your trips if
            asked.
          </>,
          <>
            Choose <strong>Downloads</strong> or a folder you can find again, and tap <strong>Save</strong>.
          </>,
        ]}
      />
      <p>
        The file is a <strong>.json</strong> in the folder you chose. For years of history it can be tens of megabytes; that is
        normal.
      </p>
      <H>Next</H>
      {viewerCta}
      <p>
        More detail, including older Takeout archives, is in the <A to="/timeline-guide">Timeline export guide</A>.
      </p>
    </>
  ),
  'export-google-timeline-iphone': (
    <>
      <p>On an iPhone or iPad, the export is inside the Google Maps app.</p>
      <Steps
        items={[
          <>
            Open <strong>Google Maps</strong>, tap your profile picture and check it is the account with your Timeline.
          </>,
          <>
            Open <strong>Settings</strong>, then <strong>Location &amp; Privacy</strong> (or <strong>Personal content</strong>).
          </>,
          <>
            Tap <strong>Export Timeline data</strong>, then <strong>Save to Files</strong> in the share sheet.
          </>,
          <>
            Pick a folder in <strong>On My iPhone</strong> or <strong>iCloud Drive</strong> and tap <strong>Save</strong>.
          </>,
        ]}
      />
      <p>
        The file is usually called <strong>location-history.json</strong>. Saving it to iCloud Drive makes it easy to open on a Mac or PC.
      </p>
      <H>Next</H>
      {viewerCta}
    </>
  ),
  'google-timeline-deleted': (
    <>
      <p>
        Timeline history now lives on your phone, so it can disappear in ways it could not when it was stored in your Google account.
      </p>
      <H>Common reasons</H>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <strong>Auto-delete.</strong> Timeline can delete history older than a set period. Check the auto-delete setting in Timeline
          settings and set it to keep history if you want it.
        </li>
        <li>
          <strong>A new or reset phone.</strong> On-device history does not move to a new phone unless backups were on.
        </li>
        <li>
          <strong>The move from the web.</strong> Some people missed Google&apos;s deadline to move their history to the phone, and some
          reported losing history in 2025. Google said those with encrypted backups could restore them.
        </li>
      </ul>
      <H>Check for a backup</H>
      <p>
        In Google Maps, open Timeline and look for the cloud icon or <strong>Backups</strong> in Timeline settings. If a backup exists,
        you can restore it there. Without a backup, Google cannot recover on-device history.
      </p>
      <H>Stop it happening again</H>
      <Steps
        items={[
          <>Turn on Timeline backups in Google Maps.</>,
          <>Set auto-delete to keep history (or the longest period you are comfortable with).</>,
          <>
            Export the file now and then and keep a copy somewhere else, such as a free{' '}
            <A to="/signup">Locations account</A>, which keeps every import.
          </>,
        ]}
      />
      <p>
        If you have an old <strong>Google Takeout</strong> archive with Location History, it still contains your history up to the
        date it was made. Open it in the <A to="/view">free viewer</A> to check.
      </p>
    </>
  ),
  'timeline-json-explained': (
    <>
      <p>Google has used several file formats over the years. Which one you have depends on where it came from.</p>
      <H>The phone export (Timeline.json or location-history.json)</H>
      <p>
        The current format. It holds <strong>visits</strong> (a place, with a start and end time and Google&apos;s best guess of what
        the place is), <strong>activities</strong> (a journey between two points with a distance and a transport mode), and short{' '}
        <strong>paths</strong> of raw points along the way.
      </p>
      <H>Takeout: Semantic Location History</H>
      <p>
        Older Takeout archives have a folder per year with a file per month. It contains the same visits and journeys, often with place
        names and addresses. Zip the folder to open all months at once.
      </p>
      <H>Takeout: Records.json</H>
      <p>
        Every raw location point Google recorded, with no visits or journeys. It is the largest file and the most complete. Tools work
        out stays and journeys from it.
      </p>
      <H>Which to keep</H>
      <p>
        Keep all of them. They cover different periods, and the phone export only goes back as far as your phone kept history. Locations
        reads all three, plus GPX, KML and KMZ from other apps.
      </p>
      {viewerCta}
    </>
  ),
  'hmrc-mileage-from-google-timeline': (
    <>
      <p>
        If you are self-employed and drive for work, you can claim HMRC&apos;s approved mileage rates instead of actual car costs:{' '}
        <strong>45p a mile for the first 10,000 business miles</strong> in a tax year and <strong>25p</strong> after that (motorcycles
        24p). From 6 April 2026 the first 10,000 miles are paid at <strong>55p</strong>. The Self Assessment deadline for online returns is <strong>31 January</strong>.
      </p>
      <H>What HMRC expects you to record</H>
      <ul className="list-disc space-y-1 pl-5">
        <li>the date of each business journey</li>
        <li>where it started and ended</li>
        <li>the reason for the journey</li>
        <li>the miles</li>
      </ul>
      <p>Ordinary commuting between home and a permanent workplace is not business travel.</p>
      <H>Rebuilding it from Timeline</H>
      <Steps
        items={[
          <>
            Export your Timeline (<A to="/guides/export-google-timeline-android">Android</A> or{' '}
            <A to="/guides/export-google-timeline-iphone">iPhone</A>) and import it into Locations.
          </>,
          <>
            Open <strong>Mileage</strong> and pick the tax year (6 April to 5 April). Every car journey is listed.
          </>,
          <>
            Use <strong>Mark by place</strong> to mark all journeys to a client or site as business in one go, and add the purpose.
          </>,
          <>
            Download the log as a spreadsheet, or print it or save it as a PDF for your accountant, with HMRC&apos;s rates applied.
          </>,
        ]}
      />
      <p>
        Timeline can miss journeys or misjudge distances, so check the log against your diary, invoices and fuel receipts. It supports
        your own records; it is not tax advice. The mileage log is part of <A to="/pricing">Locations Pro</A>.
      </p>
    </>
  ),
};
