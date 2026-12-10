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

## Phone extensions from community-app inspiration
Optional per-character independent phone and Secret Space fictional passcodes with editable numeric keypad, reset and clearly simulated privacy (implemented, pending host validation). Proposed complementary modules: Keepsakes (fictional gifts, ownership and shared memories); Closet/Inventory (outfits and belongings linked to scene context, not real purchases); Mood widget (optional fictional status); Dream Journal already exists in Secret Space and should gain illustrated generation rather than a duplicate app. Podcast belongs in Music/Studio. Unsent messages belong in Messages/Secret Space. Prioritize shared event data and character autonomy over duplicate generators. These additional modules are proposals, not implemented.

## Phone extension implementation
Keepsakes, Closet, Mood, Countdown and dated Calendar records now have manual creation, editing and deletion. Keepsakes may store a giver, date and uploaded photo; Closet supports a selected look and its text is supplied only to the selected Kin's draft context. Optional location, mood, next calendar event and countdown widgets use character-scoped data; location and countdown update while the phone remains open. Optional launcher apps may be hidden. No autonomous generation of these records, illustrated dreams, podcast, AI outfit image generation or full drag-and-drop layout yet. Uses local fictional records and existing storage limits; requires live Kindroid host tests.

## Imported gallery as an autonomy source
Device import must accept user-owned photos irrespective of generation source. No external generator API, no required native image purchase. Each character has private saved media with optional owner description, explicit feed/story/either permission, story audience, and one-use autonomous posting with native Kin caption generation. The owner can revoke unused authorization or remove photos. Native generated-image saving will join this same gallery once its host protocol is verified. A separate media store is a prerequisite for large libraries; current test edition retains its bounded JSON state.

## Photos-style gallery
Use an iPhone-inspired full-screen library with ECHO theme, custom character albums, Favorites and Published tabs. Albums are non-destructive groupings; photos may belong to multiple albums. Favorites are independent of authorization. Batch import and individual photo details provide optional short description, destination and story audience. No third-party generation API.

## Caption style
Default short social captions, including emoji-only; optional long natural feed captions per character and per saved photo/draft. Stories always short with optional hashtags and selected fictional account mentions. Do not force roleplay-length narrative into the social feed. No extra generation provider.

## Private media storage
Use individual content-addressed files in the user's Kindroid app copy, one stored compressed photo per exact encoded content, shared references for gallery/posts/stories/avatars/wallpaper. Keep metadata separately, lazy-load visible media, retain safe legacy migration and portable backup. Show referenced usage, not a fabricated platform quota. Safe orphan reclamation and real host quota/rate testing remain release gates.

## Native photo generation
User-triggered native picture generation with selfie-credit warning, selected attached Kin, aspect, up to two companions, durable job and explicit status check. Finished photos enter the private gallery and can be authorized for visual autonomy. Never repeat a paid request automatically. No external API or default autonomous spending.

## Visual-aware reactions
Send the actual eligible publication images to the selected Kin using native attachments rather than treating caption as visual evidence. Honor visibility and interaction rules, keep one text/model request per action, and do not silently fall back on corrupted photos. Video/audio and manual draft uploads follow separately.

## Visual identity and grounding
Separate visible scene evidence from owner-confirmed fictional cast, social metadata and usual appearance notes. Never infer identity from facial resemblance or from account tags. Ask for observable hair, clothes, objects, surroundings, lighting and text when available, but respond naturally, not with an inventory. Keep labels optional and user-controlled.

## Conversation vision
DMs, groups and scenes share the publication visual interpretation path: actual photo attachments, text and optional fictional cast, scoped to the participating character and conversation. Photo-only messages are allowed. Bounded recent photo context prevents unbounded credit use. No cross-channel leakage or inferred facial identity.

## Autonomous photo messages
Allow explicit saved-photo permission for one chosen conversation, with participant snapshot and per-character autonomy. Use Kindroid for natural accompanying text, never generate a paid image in this mode. Native paid autonomous generation remains a separate opt-in feature.

## Paid native photo autonomy
Independent explicit opt-in with rolling global attempt cap and one attempt per Kin/day. User chooses themes and format, private review by default or authorized feed/story gallery destination. No automatic retries, group photos or direct newly generated photo messaging in this beta step. Store or leave ready for manual import depending on host format; maintain existing saved-photo autonomy.

Generated images may also enter the single-conversation gallery queue with a locked recipient roster. Changes to policy or recipients default to private; manual import remains private. Limit automated polling and avoid repeating failed imports.

Spontaneous group photos: independent opt-in, explicit attached companion, shared location or recent scene, shared total budget plus group sub-limit, existing scoped destination. First beta supports two Kins per photo; manual generation supports three.

## Mobile-native UI contract for subsequent features
Keep the feed social-first: no persistent technical subtitles, identity picker or configuration panels. Use the existing theme tokens and line icons; preserve dark, light and custom accents. Use disclosureTitle/menuRow for optional settings and secondary actions: one clear row, leading icon, trailing chevron, optional compact selected value; explanatory copy belongs inside the expanded section. Use full-width mobile screens for navigation, and profile-edit-style bottom sheets for editing with a scrollable body, visible close affordance and pinned cancel/save actions. Preserve native select semantics and clear labels; never replace accessible controls with decorative pills. Avoid duplicate entry points for private diary and world; keep the existing phone access and global world settings. Keep essential actions accessible without scrolling past optional metadata, avoid adding new permanently visible technical controls, and retain all existing permissions and validation. For upcoming video/GIF/audio support, reuse the existing media picker, gallery and message composer, show inline playback where supported, and put generation, metadata and permissions in compact optional sections. Do not imply playback, generation or interpretation works before implementing and verifying it. Test new flows at mobile widths and both themes; retain a navigable demo with mocked media and no paid requests. Live Kindroid verification remains a separate release gate.

Motion media import: native-looking picker, MP4 playback, original animated GIF, shared gallery permissions and separate media refs. Initial 3 MB raw cap, MP4 up to 60 s. No external provider. Native video generation and reliable GIF analysis are separate milestones.

Native video selfie generation: manual 8/15-second requests with separate credit notice, reuse durable generation queue and private gallery review. No autonomous paid video generation until explicit budgeting and live verification. GIF import preserves motion, GIF creation/conversion and interpretation remain pending.

Motion interpretation: original MP4 visual attachment, timed ordered GIF frame samples from local decoding, no invented audio or continuous GIF motion. One native ask per interaction, explicit omitted mixed-media context, latest chat media prioritization, no extra services. Verify live using movement, cuts and animation examples.

Audio interpretation: attach real standalone recordings to chat, optional local MP4 soundtrack extraction plus separate native ask to the same selected Kin, with explicit opt-in for extra calls. No unsupported music/speaker identification, no external provider. Native audio format and iOS extraction require testing.

Native character voice in video: one selected Kin, explicit dialogue, generated audio review, duration check, separate confirmation for video credits. New native voice grant requires approval. Preserve the user's configured voice; no external voice provider. No-dialogue prompt does not guarantee silence; live lip sync and actual playback require testing.

Voice notes: direct microphone capture with local preview and cancellation, file import fallback, actual audio attachment interpretation, native selected Kin voice reply with durable scoped request and separate review/send. No extra providers. Spontaneous audio generation needs separate opt-in budget and live validation.

Spontaneous conversations: same selected Kin chooses text or voice in one native ask, using separately opted-in characters/conversations and rolling audio budget. Foreground/background share runtime; original roster/anchor and pause rechecked before delivery. Text remains available, no external service.

Notification UX: owner-scoped phone notification center, native-style foreground banners, message/social toggles, preview privacy and accurate unread badges; original ECHO icon from public assets. No claim of OS push or separate iOS installation under Kindroid.

Music and Podcasts library foundation: imported MP3/WAV with original byte reassembly, cover and supplied lyrics/transcripts, compact library UI, linked story and conversation shares. No external music generator. Spoken podcast generation using native Kin voices is a subsequent step; do not claim music synthesis or song analysis from metadata.

Podcast pilot: short user-directed episode with up to three attached speaking Kins, at most five contributions; each drafts its own part, approved native voice per part, durable generation status and sequential private library playback. Manual generation only until live verification.

Match original ECHO Music now-playing design: darkened artwork backdrop, large aspect-preserving cover, controls, lyric card, Song DNA portraits, artist logo and bio, trivia, about, credits and related tracks. All metadata editable; podcasts use equivalent episode/show/host sections. LRC-based timing only until reliable native alignment is verified. No overlaying nav on player controls.

Post/story music: optional typed commercial title/artist without audio, library link, or locally extracted 15/30s excerpt with start selection and preview. Stable excerpt storage, no external services, user-initiated playback, visual feed rule unchanged. Actual sound interpretation is separate.


Music excerpt context: for authorized post comments and story replies, supply only creator-provided timestamped lyric line starts inside the exact selected interval, and request bounded native Kindroid audio interpretation of the stored WAV separately from visual media. Native provider may expose speech only; never claim unavailable sound details. This may use one additional native text request per generated comment/reply; likes and views remain free of analysis. Credit-only shares never trigger an audio request. Selector preview shows the selected start/end range; native audio analysis and mobile playback require host verification. Automatic lyric alignment remains pending.


Complete song analysis: explicit per-song lyric interpretation and original MP3/WAV audio analysis via attached Kin; complete audio bytes reassembled with integrity checks, bounded to the imported 12 MB limit. Separate cached reports, clear/reanalyze controls and source-edit invalidation. Authorized full-song social links and recent same-channel messages include saved reports and creator lyrics; new whole-song shares may request native audio once per fresh response if no saved audio report exists. No additional provider; audio availability, duration limits and full-song coverage must be validated in real Kindroid. Native lyrics alignment remains separate. Credits-only music is not analyzed as audio. No claim of listening from metadata or a saved report.


Lyric synchronization: native Kindroid timestamp proposal on explicit request, one call, validated ordered per-line numeric times or null; no estimated/interpolated timing if evidence is unavailable. Proposed timing stays a draft until approved in the lyric editor. Manual playback time stamping, editable seconds and bulk shift, existing LRC import, active line highlighting and autoscroll. Confirmed alignment is used in selected fragment context. Replacing audio or lyrics invalidates saved alignment. Actual native timestamp availability and mobile playback require host validation; no external provider.


Music capability review: official Kindroid documentation describes native recording transcription, not validated musical audio recognition. Full-recording report remains an explicit experimental library action, not a paid auto-analysis on each share. Creator sound notes are separately labeled. Same-channel musical recall retrieves older retained song shares on explicit title or music cues and retrieves only the acting Kin’s anchored prior replies; retained story reply context requires current story access. No private cross-channel recall, no new model call for retrieval; existing channel capacity and deletion apply. Real Kindroid host still required for audio capability validation.


Personal music: each profile has independent favorite track references (songs or podcast episodes), ordered song playlists with editable title, description and optional artwork, add/remove/reorder, and collection-scoped playback queue. No audio duplication, generation credits, cross-character sharing, or autonomous changes. Removal from shared library cleans all playlist/favorite references. Up to 30 playlists per profile; existing library maximum 100 items. Playback transition/autoplay needs real mobile host validation. Persistent mini-player and autonomous music actions remain separate.


Persistent in-app music: single audio element outside replaceable screens, shared full player and compact bar in feed, chat and dialog/phone. Current song, elapsed time, play/pause, next, collection queue, shuffle and repeat survive navigation; bar can open player or stop. Audio loading is guarded against stale track requests, full player follows global session, podcast segments advance without closing screens. Other media pauses music; switching to another character or changing/deleting playing audio stops the session. No persistent playback across Kindroid app closure, reload, iOS background suspension or system lock promised. Mobile autoplay and layout require live host testing.


Autonomous music: five independent opt-in actions (DM/group dedication, story link, feed link, personal favorite, create/append playlist). Attached Kin selects existing catalog song IDs or skips using one native text request, budgeted by existing autonomy scheduler and at most one attempt per action type per Kin per 24 hours. Chat respects channel and peer rules; social music requires existing cover art and avoids visible blocked peers. No generated audio, no automatic clip extraction, no new API, no text-only feed. Own collections only; no deletes or overwrites; duplicate track/share checks and bounded playlist additions. Foreground and scheduled runtime share one server action implementation. Host behavior and Kin decisions need live testing.


Autonomous podcasts: opt-in plan/script, voice, and publish permissions per Kin; one proposal attempt per universe per rolling seven days, one active autonomous draft, 3–5 contributions from 1–3 attached Kins. Cohosts must mutually permit interaction and share an approved open chat. No private chat text in episode prompts. Each script/plan/voice request counts against general autonomy receipts; maximum three automatic podcast voice requests per rolling 24h, separate explicit consent. One durable step per run, ordered speaker turns, native asynchronous voice jobs, collection only after successful media result, no retries for uncertain generation; pending can be polled. Complete episodes saved to the private universe music library only after publish permission. Manual review remains available. No external provider, no automatic social publication, no claim of live host execution.


Calls: documented Kindroid Apps bridge has no live call start/control or streaming microphone interface. ECHO adds an explicitly labeled turn-based voice call UI for existing DMs with an attached Kin: typed or user-recorded turns (microphone access depends on host), native ask/say voice job, user-triggered collection and playback, same-channel transcript/audio and per-profile call history. No real-time native calling, incoming or group calls, background recording, native video calls or automatic audio spending. Calls pause the music player. Existing grants only; live microphone and voice playback need host validation.


Incoming calls: opt-in autonomous CALL/SKIP choice using one native text request, existing allowed DM and reciprocal blocked-peer checks, per-Kin 24h cooldown and general budget. Five-minute invitation with accept/decline/missed states and participant-only history, callback, in-app incoming banner and missed-call activity notice. Per-profile autonomous-call availability plus optional quiet hours using explicit UTC offset. Accepting uses existing turn-based voice screen; no audio request until a spoken/typed turn. No system push, closed-app ringing, real-time calls or native video integration claimed. Runtime and iPhone tests required.


Phone review: replaced remaining launcher placeholders with personal voice memo recording/import, playback and deletion, plus approximate session-only ECHO phone usage (not iOS Screen Time). Voice memos use existing private content-addressed audio storage. Fixed five-column header, compact four-column launcher, small screen safe areas and clean borderless icon treatment. Added synthetic playable song in isolated preview. Actual microphone and Kindroid permissions remain live-host tests.


Release freeze: no new optional product features until full visual/browser and native host review. Portable export remaps resolved call participants and validates the exported state; pending invitations are closed, not transferred as active calls. This is not a legacy production importer.


Mobile visual polish from user screenshots: shared compact conversation header and composer, actions only in a bottom sheet opened by +; formatting moved inside that sheet. DM/group/scene background editing uses the same existing storage with visual preview. Clean sheets for media, chat settings, relationships, highlights and close friends, translated primary labels and accessible file controls. Fictional world uses a deterministic local SVG city plan with roads, blocks, parks, markers and schematic travel lines; tap/keyboard place positioning, no geographic tracking or map provider. Escaped newline rendering fixed without mutating saved messages. Needs real device visual verification.


Social visual refinement: profile photos and tagged entries open the shared feed card renderer in a full-page, chronological publication list, positioned at the selected card, with back navigation preserving the source tab. Normal and highlighted stories share a full-height viewer, persistent top controls, segmented manual navigation, caption and mentions overlay, archive status, owner view/reaction list and visible story likes/replies in existing DMs. Story media retains its aspect ratio. No new external services. Mobile browser coverage includes profile and tagged post lists, archived highlights and normal stories.


Story reshares use a sharedPostId reference to a visible original visual publication. Normal and archived/highlight stories show a centered original-author media card with navigation to the full publication feed and back to the story. Missing or restricted originals are unavailable, and native reply context and attachments check original visibility and peer rules. No media duplication or automatic reshare.

Account selection in post/story composers, gallery and chat media uses query-only search by name or handle, limited to eight visible matches with removable selected chips. Pictured cast can include the publishing account and retains the twelve-character limit; tags, mentions and collaborators exclude the publishing account.
