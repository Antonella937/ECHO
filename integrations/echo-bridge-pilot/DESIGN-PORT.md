# ECHO 2.0 — in-place design port
Owner direction: the original standalone ECHO remains the authoritative application and data source. No content was created in the Kindroid preview that needs importing. Do not migrate or replace universe snapshots, media, profiles, histories, identities, owner IDs, credentials or existing subscriptions. Use the preview branch feat/echo-kindroid-app-preview at 546859a40d99e0ec794bd18a2914101b52542ab0 as visual and feature reference. Its standalone vanilla JS and host storage model are not drop-in replacements for the React application.
## First pass
- Port latest phone home clock, four-column launcher, glass widgets, app icon sizing, Pulse letter alignment, dock and compact desktop navigation into existing React components.
- Preserve original handlers, wallpaper and home layout IDs, drag/drop, date/timezone, media and app navigation. Keep existing Creator Hub and desktop context access (context sidebar retained on wide screens).
- Existing mobile navigation and in-app notification presentation unchanged.
## Next passes
- Port the final Kindroid launch screen (app icon, rounded Echo wordmark, handwritten `by Nela` signature) into original ECHO's existing splash/loading component and initial document shell where applicable. Keep real readiness/error/retry handling, avoid artificial waits or duplicate splash transitions, and preserve installed PWA icon, theme and service worker. Verify cold launch and resume on iPhone and desktop.
- Feed/story/profile and creation sheets; compare existing features, port missing ones without replacing social state.
- Inbox, DMs, groups, scenes; retain original IDs, optimistic local updates and scoped server queries, integrate bridge behind explicit private rollout gates.
- Port remaining phone app views and new apps (Texts, Keepsakes, Closet, Mood, Countdown, 3D world), each using owner/universe/character scoped APIs rather than preview whole-state saves.
- Music, gallery, autonomy and private scopes: retain original media storage and permissions; check functional parity and no duplicate actions.
- Test at narrow/wide mobile and desktop, compare against preview screenshots, run frontend/backend checks, then validate on authenticated private staging. No production switch before those checks.
## Release boundary
First pass is committed only to development PR #228. No production deploy, data migration or native Kindroid app change. Existing bridge remains an isolated server pilot, not yet a live ECHO DM provider. Visual verification on real iPhone and browser still required.


## Second pass — social surface
Adapted the final preview's 24-post incremental feed window, full-width media, carousel indicator pills, compact action/caption layout, taller scrollable comment sheet, compact replies, story activity sheet without a separator, contain-fit story images on desktop and linked profile biography. All existing React social handlers, permissions, IDs, native media resolver, comments/fan generation, ordered pins (max 3) and highlights remain in place. Feed window is render-only, resets by universe/account, does not delete or truncate persisted history. Existing story replies remain private; public story-comment bubbles and separate reaction-sheet parity are not ported yet. No image/AI calls, production changes, or content import. Current visual changes require latest CI and real-device comparison.

## Third pass — launch and creation
The existing React splash and pre-JavaScript document shell now show the original icon centered and the Echo / by Nela credit near the bottom, as in the final preview. No artificial wait, change to auth readiness, service worker or PWA manifest. Compact create editor uses expandable rows for music, mentions/tags, location, collaborators and advanced options, preserves existing handlers, media upload and audience choices, adds existing formatting toolbar and caption count, contain-fit preview and non-resizable textareas. Caption length is checked when changing mode without discarding existing draft text. Native Kin caption generation with fictional context and short/long style still requires the new bridge integration; no inert or misleading generation control added. No production deploy, content writes or paid calls. Browser/device visual checks and latest CI pending.
