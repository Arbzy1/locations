# Onboarding

1. Create an account with Google (when enabled) or email + password, or use the closed-signup page if `DISABLE_SIGNUP=true`.
2. Export the file using the Android, iPhone or iPad, or older Takeout instructions. The [Timeline import guide](takeout-import.md) lists each path. The guide is also at `/timeline-guide`, in onboarding, and under **Settings > Timeline**.
3. Verify with the email link or the 6-digit code before importing. If billing is enabled, start a plan in **Settings > Billing**.
4. Choose your Timeline JSON or Takeout ZIP. Review the dates and counts before confirming, then keep the tab open until the import finishes. Map views refresh after import.

You can sign in with Google (when configured), a password, a one-time link, or a 6-digit code. Change email or password from Settings.

Units (miles/km) and timezone preference are stored per account under Settings.

If signup is disabled (`DISABLE_SIGNUP=true`), `/signup` explains that new accounts are closed. An operator creates users with `npm run auth:create-user`.
