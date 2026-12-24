# Cookies and browser storage

## Essential and optional storage
The inventory below describes first-party app storage, its purpose and lifetime. HTTPS Better Auth cookie names have the __Secure- prefix; development HTTP names do not. Session cookies are HttpOnly, SameSite=Lax and Secure on HTTPS. Remember-me choices can shorten the normal session lifetime. OAuth security state is used only if Google sign-in is configured. Session/account cookie caches are not enabled in the current auth configuration.

Authentication and the storage-choice record are necessary for the features requested or to remember your privacy choice. Passkey setup and sign-in set a signed, HttpOnly `better-auth.passkey` challenge cookie for a few minutes and clear it after the ceremony; it stores no location data. All listed preference persistence is optional and off until you choose Allow saved preferences. Rejecting it leaves the app usable with preferences held in page memory. No analytics or advertising trackers are installed by the application. There is no sessionStorage use in the application source.

Use Storage choices on any page to allow, refuse or withdraw optional persistence equally easily. Withdrawal removes app preference keys, including recent places, saved filter presets and the last estimate. It does not sign you out, erase server history or synced filter presets, or delete downloaded files; delete synced presets in the app or delete the account to remove them from the service. Persistent localStorage has no automatic expiry; browser cleanup also removes it. Shared-device users should reject saved preferences and sign out when finished. Browser controls can block essential cookies but sign-in may then fail.

Saved filter presets sync to the account database only when you are signed in and have allowed optional storage. With storage refused they stay in page memory and are never sent to the server. The sync marker records only the account id whose local presets were merged once on first sign-in.

## Third-party services
Stripe-hosted checkout/portal and Google OAuth run on their own sites and disclose their own storage when you visit them. Map requests can disclose your IP and viewport to the configured tile provider without setting an app cookie. See Service providers and Privacy for recipients and transfer details.
