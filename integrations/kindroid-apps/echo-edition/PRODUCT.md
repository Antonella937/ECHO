# ECHO Kindroid edition — product direction
## Goal
Instagram-style fictional social network as the default home, not a collection of unrelated minigames. Match the original ECHO experience wherever Kindroid permits it, using original code and visual design. Independent data and runtime; never publish the private ECHO monorepo or founder universe.
## Information architecture
- Feed: profiles, follows, posts/photos, stories, comments, likes, reactions, timestamps, optional location tags. Explore and search. 
- World: fictional places and character live-location view, travel durations and arrivals; optional character-driven movement, encounters, events and shared scene context. No real device GPS. Each move is canonical, and historical post location remains fixed.
- Profile: relationships, memories within app scope, avatar/gallery, personal feed and a Phone button. Phone contains Private Diary, Inner Thoughts, Notes, Search History, Unsent Messages, Dreams, Gallery, Calendar, inventory/gifts, and fictional messages when implemented. Private entries do not become other characters' knowledge automatically.
- Messages: private and group fictional conversations within app data, user-controlled persona, spectator view. Only selected participants receive relevant context. Not impersonation in the real Kindroid chat.
- Music / Studio: artist profiles, songs, lyrics, albums, covers and optional uploaded audio, podcast episodes and interviews with opt-in voices. No claim of native music generation or audio mixing until verified. Publish creative works into the shared feed.
- Autonomy: opt-in per character and per action, pauses, schedule, daily credit budget, activity log, bounded turns, deduplication, no activity when paused. User persona is never autonomously authored. Private knowledge scoped to the owner/participants. Store generated fictional actions as app events, not as invented real chat history. 
- Multiple universes: strict isolation, separate canon, migration-safe versioned exports; no sync or promotion of competing apps in the Library.
## Current implementation (not live tested)
Text feed, text stories, manually applied likes/comments, attached Kin avatar support, fictional profiles, on-demand drafts, per-character diary, manual phone artifacts, directional relationships, schematic world with timed movement, JSON export. The original ECHO is unchanged.
## Release gates
1. Verify existing host bridge and storage behavior in private Kindroid app.
2. Photo posts/stories and gallery with user opt-in, credit disclosure and media lifecycle.
3. Shared event model + bounded autonomy, fictional DMs/groups, relationship updates and private context filters.
4. Full phone navigation and connected content, world events/encounters, multiple worlds.
5. ECHO Music and podcast voice generation with permitted credits, licensing, and file support; add only tested capabilities to listing.
6. Two-copy isolation and migration/backup tests, mobile accessibility, permission review, publication approval. No release before main workflows pass.
Official limits: https://kindroid.ai/v2/docs/kindroid-apps/ — apps can request answers, use voice/picture/video, schedule jobs, store files and tell Kins temporary facts; they cannot directly write Kin memories or speak as the Kin in actual chat. Use scoped app records instead. Guide protocol must be validated in actual host. This is a product roadmap, not a publication guarantee.

## Original phone reference (2026-12-07)
Match the founder's supplied ECHO screenshots, not a generic tile menu. Two swipeable glass pages, dark purple default gradient, per-character wallpaper, large local-time clock and date, photo and latest-track widgets, translucent rounded-square icons, three-column app grid, two page dots, four-icon translucent dock (Messages / Echo / Gallery / Music). The app page includes Pulse, Notes, Secret Space, Calendar, Personalize, Calls, Screen time, Browser, Places, Voice Memos, Notifications, Contacts. Secret Space includes Private Diary, Inner Thoughts, Memories, Unfinished Ideas, Unsent Letters and Dream Journal. Preserve original visual direction without shipping the founder's own character assets.
Current launcher: custom wallpaper and photo uploads, clock/photo/music visibility, widget order, Pulse visibility, manual private folders, manual calendar and Pulse drafts, gallery from posted images, contacts via relationship editor, navigation to feed/world/activity. Music widget is explicitly a placeholder; calls, screen time, voice memos and messages lack implementations. Full freely rearrangeable app/widget/dock layout, per-character timezones, native-style in-phone screens, standalone gallery, AI generation, real fictional activity metrics and audio playback remain pending. No real phone data is collected. The app uses the existing 2 MB state cap; large media requires redesigned storage.
