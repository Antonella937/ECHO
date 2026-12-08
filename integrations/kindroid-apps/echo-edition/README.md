# ECHO — Social Universe (Kindroid edition, v0.1 private test)

Standalone fictional social-world app. This is a separate distribution from the ECHO web platform. The only folder to upload is this one; never upload the ECHO monorepo, the older echo-connect prototype, personal worlds, or credentials. No external ECHO service or account is needed. No network grants, no chat-history permission, no background schedule.

## Implemented
- Import attached Kins as editable fictional profiles; use their existing avatars. Add original NPCs and a user persona.
- Private chronological feed, author-specific likes and comments, stories shown for 24h, private journal, manual entry removal, editable world name.
- Explicit, on-demand Kin-written drafts of posts, stories, comments and journal entries. User reviews/edits before saving. Each draft uses app credits; existing avatar reads do not use selfie credits according to the guide. No posting to real Kindroid chats or public social sites.
- Versioned JSON backup via the host save bridge, with local profile IDs substituted for Kin IDs. Backup includes uploaded post/story photos but does not include avatar files, real chat history or credentials. Export compatibility with standalone ECHO is not implemented; mobile host may refuse saving.
- Own app file storage; failed reads never overwrite state. Revision check detects many stale edits, but the platform file bridge has no atomic compare-and-swap: use one editing window at a time. Storage intentionally bounded to 300 items per collection, 100 profiles and 2 MB total. Expired stories are hidden, not automatically deleted.

## Added world and phone foundation
- Fictional place map with editable coordinates, character positions and timed movement calculated from the local clock (refreshes every 15 seconds while viewing). No GPS or real device data. First placement is immediate; travel begins from an established location. Co-located markers can overlap. No routing engine, world events or autonomous movement yet.
- Directional relationship records and per-profile Phone button: manual Notes, Inner Thoughts, Search History, Unsent Messages, Dream Journal and character-filtered Private Diary with on-demand drafts. These are fictional entries, not extracted real chats. The draft prompt includes only the selected character’s fictional current location, not other characters’ private phone entries.
- Export includes these modules and remaps character references. No standalone import yet. Backward compatible defaults for existing saved v1 data.

## Not implemented
Automatic posting, notifications, AI-generated photo posts, profile follower counts, fictional private and group DMs, automatic relationship evolution, multiple universes, full virtual phone, music, video, migration importer, full media backups. Do not advertise these as available. No real-world identity claims or invented verification badges. No ads, referrals or promotion of another AI companion app: the Kindroid Library explicitly prohibits these.

## Private testing / publication
Official guide: https://downloads.kinusercontent.com/workshop/GUIDE.md
Use Node 22+, git, a local copy of only this folder, and the official kin.mjs CLI. In a private terminal, set KIN_TOKEN using your own Kindroid coding-tool key; never commit it. Set KIN_PROGRAM=echo-social-universe. Commit the folder as its own repository, and run node /path/to/kin.mjs send . . Approve the new app in Kindroid Apps. Attach at least two original fictional Kins. No actual Kindroid install or approval has been performed from this PR.

Test imports, avatar retrieval, selecting different Kins, failed generation, edited drafts, save and reload, likes/comments, story expiry, export, malformed/failed host storage, and mobile layout. Test two independent copies and ensure neither has the other's data. Check credits and permission prompts. Verify no actual chat messages are generated and no external transfer. The included sample is fictional reviewer data, not actual user state. Use the Settings > share workflow only after successful private tests and owner approval; publication is subject to Kindroid review. Do not include the other ECHO edition or any migration promotion in the listing.

Current proposed permissions: kin:read (explicit draft requests), kin:picture (avatars only; this permission also enables media generation at platform level, but no such command is used). The runtime does not request chat history, secrets or external hosts.

## Original Echo UI update
Near-black background, centered white Echo wordmark, circular story avatars, full-width photo posts, floating five-icon navigation and local activity list. Users can upload JPEG/PNG/WebP photos (up to four per post, one per story); images are resized and re-encoded to bounded JPEGs in-browser, saved in private app state, and included in backup. Total state remains capped at 2 MB; this is a limited private-test media implementation, not the final storage architecture. Messages opens an explicit not-yet-available screen. No AI image generation or live host/browser verification yet. Personal founder images and worlds are not included in the distributable app.

## Glass phone update
Two swipeable home pages, per-character wallpaper and widget photo, clock/date (device local time), widget visibility and order, translucent dock, optional Pulse shortcut. Secret Space folders, manual notes/searches/calendar/Pulse drafts, posted-photo gallery, relationship contacts and navigation to feed/world/activity. Music widget, calls, screen time, voice memos and messages explicitly show their unimplemented state. No device access. Full app/dock rearrangement, real music widget data, per-character timezone and AI autonomy are pending. Local wallpaper and widget images are included in JSON backups, subject to the existing 2 MB total cap. Not live-host verified.

## Fictional phone locks
Optional independent 4–6 digit phone and Secret Space PINs, editable under Personalize. Numeric glass keypad, session unlock, five failed attempts trigger a 30-second in-memory cooldown. PIN records are salted hashes; Web Crypto support is required. Reset from the profile removes locks without deleting data. Backups omit PIN records. These are roleplay UI gates, not encryption or access control: the owner can reset them and app state, exports and the global journal remain accessible. Never reuse real device PINs. No gesture-pattern lock. Private host/browser testing remains required.

## Phone collections and widgets
Manual keepsakes (optional giver/date/photo), closet (optional photo and selected outfit), mood history, dated calendar and countdown collections. Per-character optional live fictional location, mood, next-event and countdown widgets; hide optional launcher apps in Personalize. Location and countdown refresh in the open phone. The selected Kin's outfit text is included in its explicit draft requests, not image generation. These collections are not autonomous. Existing 2 MB shared state limit applies; no native host testing yet. Illustrated dreams and podcast are pending.

## Appearance and close friends
Universe-level Dark / Light / System theme, seven accent presets and custom hex color picker; default dark/rose. Preferences persist in the app's private state, including exports. Accent colors also tint the phone glass surfaces; custom wallpaper remains per character. Each fictional profile has a separate editable close-friends list. Stories can be shared with all profiles or a snapshot of the selected author's list at publication. The feed's fictional viewer selector filters stories and marks close-friends stories green; older stories without audience metadata remain visible to all. The owner can inspect all characters' data through their galleries, profile switching and backups; this is narrative visibility, not a separate security boundary. Future AI/autonomy paths must apply the same audience filter before including a story or its media in prompts. Host UI, system theme changes, and persistence across devices need live testing.
