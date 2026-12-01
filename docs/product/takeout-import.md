# Importing Google Maps Timeline

Open the public guide at `/timeline-guide` before signing up, or follow the same instructions in onboarding or under **Settings > Timeline**.

## Get your file

- **Android.** On the device with your history, open the phone’s Settings app. Go to **Location > Location services > Timeline**, then choose **Export Timeline data**. Save the JSON in a folder you can find again, such as Downloads. [Google Maps Help for Android](https://support.google.com/maps/answer/6258979?co=GENIE.Platform%3DAndroid&hl=en)
- **iPhone or iPad.** In Google Maps, open your profile menu and go to **Settings > Location & Privacy** (or **Personal content**). Choose **Export Timeline data**, then **Save to Files**. Look for `location-history.json` in the folder you picked. [Google Maps Help for iPhone and iPad](https://support.google.com/maps/answer/6258979?co=GENIE.Platform%3DiOS&hl=en)
- **Older Takeout archive.** Use the ZIP containing Location History. If the Google account still offers Location History or Timeline in Takeout, select only that product and request a one-time ZIP. For an extracted folder of monthly JSON files, ZIP the **Semantic Location History** folder for a combined import. [Google Takeout Help](https://support.google.com/accounts/answer/3024190?hl=en)

If dates are missing, check the Google account and the dates in **Your Timeline** on the original device. Check the cloud icon in Google Maps for a backup from an old phone. `Settings.json` and saved places contain no trip history.

## Check and import

1. Open Locations on the device with the file, or move the file to a private folder accessible from the device you want to use.
2. Verify your email and activate a plan if required. Choose the Timeline JSON or Takeout ZIP from onboarding or **Settings > Timeline**. The on-screen file limit reflects your plan.
3. Compare the file name, visit and journey counts, and date range in the preview with your expected history. Cancel to choose a different file if needed.
4. Confirm the import and keep the tab open until it finishes.

Use a distinct source label for separate accounts or devices. To update an existing source, use **Re-upload** beside it. **Replace source** replaces the history for that source. **Merge** appends the entire file and can duplicate records. **Skip overlapping days** appends only dates that were absent from that source.

## Supported files and limits

- Phone Timeline JSON, including `location-history.json` and `Timeline.json`
- Timeline Edits JSON, classic visit/activity arrays, semantic segments, and legacy `Records.json`
- ZIP archives containing recognised Timeline JSON or monthly Semantic Location History files. ZIPs have entry and decompressed size limits. Open nested archives and choose the inner ZIP directly.
- One active import per account. Demo accounts can read the guide and explore sample history.
