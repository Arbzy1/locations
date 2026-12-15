# Stuck import

Use this when an import says it's still running, or someone can't start a new one because one is already active.

Imports run in the person's browser, which sends small batches to the server. Closing the tab stops the import. The old data stays until the new import finishes, so a stuck import doesn't lose anything.

## Before you start

- A staff account, for `/admin/imports`.

## Steps

1. Wait first, if you can. The app marks a job as failed and deletes its partial rows by itself:
   - 3 minutes after the last batch, when the person opens the import page again
   - 15 minutes after the last batch, at the next housekeeping run (02:00, 08:00, 14:00 and 20:00 UTC)
2. To clear it now, find the job in `/admin/imports` and press **Fail stuck job**. This deletes its partial rows and tells the person.
3. Ask them to import the file again in **Settings**, and to keep the tab open until it finishes.
4. If it fails again, ask for the message on screen, the file size, and whether it's a `.json` or `.zip`. Don't ask for the file: it's their location history.

## Check it worked

- The job shows as failed in `/admin/imports`, and then a new one shows as done.
- The person sees their old or new data, not a mix.

## Undo

You can't restart a failed job. Importing the file again gives the same result.
