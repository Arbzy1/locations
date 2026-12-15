# timeline

Tiny made-up Google Timeline and Takeout files for `tests/unit/db/timeline-import`. Never real exports. Do not name a file `Records.json` or `*location-history.json`: the root gitignore blocks those names so a real export is never committed, and the test would then fail only in CI.

One file per shape Google has used: `android-timeline`, `iphone-timeline`, `timeline-edits`, `raw-locations` (Records.json) and `semantic-month` (old Takeout). `read-export.test.ts` lists what each must produce.

## When Google changes the format

1. Write a small file here by hand with the new structure, the made-up place 10, 20 and `fake-` ids. Never copy or trim a real export.
2. Add a row for it to the table in `read-export.test.ts`, and run `npm run test:unit` to see it fail.
3. Teach `packages/db/src/timeline-parse.ts` the new shape. Keep the old shapes working: people import old files.
