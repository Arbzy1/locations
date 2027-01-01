/** Guide slugs and titles, shared with the API's sitemap (no JSX here). */
export const GUIDES = [
  {
    slug: 'view-google-timeline-on-computer',
    title: 'How to view your Google Maps Timeline on a computer',
    description:
      'Google removed Timeline from the web. Export it from your phone and see every place and journey on a big screen, with nothing uploaded.',
  },
  {
    slug: 'export-google-timeline-android',
    title: 'How to export your Google Timeline on Android',
    description: 'Step by step: save your Timeline history from an Android phone as a file you can keep and open on a computer.',
  },
  {
    slug: 'export-google-timeline-iphone',
    title: 'How to export your Google Timeline on iPhone',
    description: 'Step by step: save your Timeline from Google Maps on an iPhone or iPad to the Files app.',
  },
  {
    slug: 'google-timeline-deleted',
    title: 'Google Timeline deleted or missing? What you can do',
    description: 'Why Timeline history disappears, how to check for a backup, and how to stop it happening again.',
  },
  {
    slug: 'timeline-json-explained',
    title: "What's in Google's Timeline.json and Records.json files",
    description: 'The Timeline export formats explained: visits, journeys, raw points, and which file to keep.',
  },
  {
    slug: 'hmrc-mileage-from-google-timeline',
    title: 'Business mileage for HMRC from your Google Timeline',
    description:
      "Rebuild last tax year's business journeys from your Timeline for a Self Assessment claim at HMRC's mileage rates.",
  },
] as const;

export type GuideSlug = (typeof GUIDES)[number]['slug'];
