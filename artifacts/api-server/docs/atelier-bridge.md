# Unscripted / Atelier Moon private bridge (phase 1)

Opt-in, server-to-server, read-only recall. No copying into visible threads, no cross-owner selection, no public exposure. This draft enables only ordinary private text DMs for the single configured character pair. Group messages, public publishing, social actions, media sync, story replies and cross-channel scheduling remain out of scope. Other universes retain their existing routing.

## Configuration

ECHO server: ECHO_ATELIER_BRIDGE_ENABLED=true, ECHO_ATELIER_OWNER_ID, ECHO_ATELIER_UNIVERSE_ID, ECHO_ATELIER_ACTOR_ID, ECHO_ATELIER_PEER_ID, ECHO_ATELIER_BRIDGE_TOKEN, ECHO_ATELIER_ORIGIN (HTTPS origin only).

Atelier function: ATELIER_ECHO_BRIDGE_ENABLED=true, ATELIER_ECHO_BRIDGE_TOKEN (same freshly generated high-entropy token), ATELIER_ECHO_ORIGIN (HTTPS origin only). Keep existing SETTINGS_KEY, SETUP_HASH and bot settings intact. Never add actual credentials, owner identifiers, or private conversations to this repository. Use deployment secrets.

Both routes use POST, fixed scope, bearer authentication, no redirects, private no-store responses, 5-second peer timeout, bounded text and no media. Recall is recent only (up to 40 rows, roughly 8k characters), not permanent memory. The ECHO side fails closed if the linked private recall is unavailable; Telegram can fall back to its own history.

## Before activation
- Verify the actual deployment source and preserve existing settings/secrets.
- Run the existing ECHO test/build suite plus `pnpm --filter @workspace/api-server exec tsx --test tests/atelier-bridge.test.ts`.
- Run Atelier `node --test memory-bridge.test.mjs`.
- Verify both endpoints with synthetic/private test data, wrong bearer, archived universe, disabled flags, and nonmatching owner/actor.
- Verify private DM permissions, current-turn priority, narration format, no duplicate UI messages, and no public disclosures. Test provider outage and concurrent replies.
- Deploy code disabled first; verify health and legacy universes/bot. Set the secrets privately, then enable both sides only after owner approval and test a single message.
- Leave autonomy paused until cross-channel scheduling, social action routing, media and duplicate prevention are separately tested.
- Rollback: disable flags, revert deployments if needed; no database migration or deletion is required.

## ECHO social autonomy

`ECHO_ATELIER_SOCIAL_ENABLED=true` enables ECHO social decisions for the configured actor when character autonomy is enabled. ECHO uses Kyrune for captions, comments and written story replies, and OpenRouter for likes and emoji reactions. Passive story views use ECHO’s existing worker. The scheduler uses the existing story permission, follow graph, visibility and action limits.

Autonomous stories and feed posts can use a matching eligible ECHO gallery image or publish a text update. Telegram history is fetched only for an ordinary private DM to the configured peer. ECHO story replies are excluded from the history exported to Telegram. Disable the social flag to pause these actions while preserving private DM replies.
