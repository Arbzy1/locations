# Accessibility statement

## Our commitment
We aim to make Locations usable to WCAG 2.1 Level AA and to evaluate relevant WCAG 2.2 improvements. This is a commitment to improvement, not a claim of certified conformance. European Accessibility Act and US accessibility obligations depend on the operator, service and applicable exemptions; no blanket exemption is asserted.

## Features and known limitations
The interface includes keyboard-focus indicators, labelled controls, show/hide password buttons, semantic dialogs, responsive layouts, light/dark themes and reduced-motion support. Static JSX accessibility linting (`eslint-plugin-jsx-a11y` recommended rules) runs in `lint:web` and catches common issues when code is written. An automated `axe` scan checks the main pages in light and dark, at phone and desktop width, on every change, and fails on serious or critical findings. These features do not establish full compliance. Interactive maps, animated playback, complex charts, colour-coded modes and some dense controls may present barriers. Complete screen-reader, keyboard, contrast, zoom and mobile assistive-technology testing has not been completed. Day View can list a day as a table (time, place or journey, duration and distance), and each row can be chosen from the keyboard to show it on the map. Other text and list views and exports can assist access but do not reproduce every map interaction.

## Remaining manual tests
Linting is the first layer only. The following still need hands-on checks with keyboard and assistive technology before we can claim broader coverage:

1. Day View timeline and table: tab through every stop and activity row; confirm focus order matches visual order and Enter/Space activate the same actions as click.
2. Day View calendar / date picker: move between days with arrow keys and Tab; confirm there is no keyboard trap and Escape closes overlays.
3. MapLibre maps (Hotspots, Day View, Journey cost): pan/zoom remain mouse-first; confirm an equivalent list or text path exists for the same task, and that map chrome (layers, legends, pin mode) is reachable without hovering.
4. Command Palette and nested dialogs/sheets: focus moves into the dialog on open, returns to the trigger on close, and Escape dismisses without trapping focus in the page behind.
5. Charts (insights / year review): confirm data is available as text or a table alternative, not colour alone.
6. Mobile bottom sheet and tablet drawer (`MobilePanel`): dismiss via Escape and the dismiss control; confirm the scrim is announced or skipped appropriately and does not steal focus from the dialog.
7. Contrast and zoom: spot-check light and dark themes at 200% zoom on auth forms, settings, and map side panels.
8. Screen reader pass (VoiceOver or NVDA): sign-in (including two-step code), import progress, and one full Day View session without relying on the map canvas.

## Reporting a barrier
Contact the operator below with the page, task, assistive technology and preferred accessible response format. Do not include routes, coordinates or private location files. We will acknowledge the report within five working days and aim to provide an update or accessible alternative within 20 working days. If unresolved, request escalation to the operator. You may also contact your national accessibility enforcement body or equality authority; the relevant body depends on your residence and applicable law. UK advice is available from the Equality Advisory and Support Service at https://www.equalityadvisoryservice.com/.
