# Private candidate (not a library package)
Build from the same native base: `node integrations/kindroid-apps/build-private.cjs NEW_DIRECTORY`.
The public build remains independent and never includes this folder, external permissions, or private state.

## Initial manual text pilot
In the private profile editor, select Manual or Kyrune Mini. Existing local NPCs must match a configured backend identity; a new local NPC can bind to an unused, explicitly approved backend identity. Kindroid and user profiles are never switched. Manual is the default; the runtime requires both the explicit local selection and the trusted server allowlist. In a DM, group or scene, open Conversation actions > Private secondary reply, choose an authorized character and generate one text turn. Native Kin actions remain separate. No automatic secondary generation or media analysis yet; existing native autonomy is unchanged. Creating entirely new backend character records from the private app and legacy import remain separate tasks. The app does not use native Kindroid slots for these NPC turns.

## Deployment gates
- Verify the actual Kindroid workshop guide for network permissions, secure runtime secret binding and supported HTTP transport. The builder does NOT invent permission declarations, and its output is not yet an install-ready private release.
- Use an owner-approved server-side configuration (never state JSON, browser script or source control): ECHO_PRIVATE_APP_ENABLED, ECHO_PRIVATE_APP_OWNER_ID, ECHO_PRIVATE_APP_UNIVERSE_ID, ECHO_PRIVATE_APP_PROFILE_IDS, ECHO_PRIVATE_APP_ENDPOINT, ECHO_PRIVATE_APP_TOKEN. Adapt this interface to the actual host's secret mechanism. Do not use a broad Kindroid account key.
- Deploy the separately reviewed backend route and apply the receipt table schema to the approved private database; ensure scoped authentication, configured character overrides, limits and disabled-by-default behavior. Do not enable on production until tested.
- Test with synthetic dialogue and an explicitly allowed test profile, then verify app permissions and two-install isolation. No real private history or media for initial tests.
- Never publish the private candidate or a state backup. Use build-public.cjs for public distribution only. Review package and host approval before publishing.
