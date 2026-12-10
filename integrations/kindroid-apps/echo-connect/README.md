# ECHO Connect — development preview (not submitted)
 
This is an intentionally screen-only Kindroid Apps prototype. It uses the documented `kins` host message to display attached character names locally. It requests no grants, sends no data to ECHO, has no external links, credentials, storage, timers for background work or model calls. The feature tiles describe proposed integration, not available functionality. No production backend or beta controls are changed.

Official references:
- https://kindroid.ai/v2/docs/kindroid-apps/
- https://downloads.kinusercontent.com/workshop/GUIDE.md
- https://kindroid.ai/v2/docs/kindroid-legal/

## Private install / test
Use a separate git working directory containing ONLY this folder's files, not the ECHO monorepo. With Node 22+, git, network access to Kindroid's documented hosts and an owner-created coding-tool token set privately in the environment, follow the official guide to submit a new private app. Never commit, paste into a public listing or log the token. The owner must approve the app in Kindroid. Test browser/mobile, zero and several attached Kins, attachment changes, no host response and malformed host responses. Verify the permissions list is empty. Do not share this development preview to the Library as if it were a functional integration.

## Publication gates (not complete)
1. Confirm with Kindroid that an external ECHO beta connector and any future monetization are allowed. Public source is mandatory for a shared app; never include ECHO private code, founder data or secrets. A link to a sign-in page is forbidden by the coding guide.
2. Design a separate, revocable, short-lived pairing flow with user authorization on ECHO outside the sandbox. Check with Kindroid that the proposed UX is allowed. A user-issued, scoped ECHO token can be transmitted using a declared host-bound secret grant; never request Kindroid account API keys, session cookies or coding-tool tokens from library users.
3. Require authenticated, approved ECHO beta membership and explicit transfer consent for any sync; bind every connector token to exactly one owner and universe, use least privilege, expiry/revocation, hashed token storage, rate limits and idempotent writes. Never trust owner IDs or Kin IDs from a client as authorization. Keep founder-only Kindroid API routes and environment key isolated; do not broaden that allowlist.
4. First real release: link selected characters and transfer only a user-confirmed minimal profile or fictional post; explicit per-use confirmation and visible transfer destination. No private chats, group history, diary, photos, voice, scheduled actions, or cross-user sharing by default. Implement disconnect and deletion policy. Do not claim a full memory sync: Kindroid Apps cannot directly write memories or speak as a Kin.
5. Test with two separate non-founder accounts plus founder account; validate authorization, cross-tenant denial, expired/revoked token, replay, idempotence, no leaked credentials in logs, usage accounting, consent and failure modes. No live rollout before tests and operator approval.
6. Finalize and review privacy/terms, third-party data processing, age restrictions, data retention/deletion and support. Existing preliminary beta information is stale (three-seat copy, disabled AI, old provider references) and must be reconciled with actual permitted capabilities. Keep public beta limited and use original fictional demo characters rather than real-person likenesses.
7. Submit the standalone app through Kindroid Apps settings after private testing, owner approval, and publishing eligibility; public listing must accurately describe transfer and permissions. Approval is not guaranteed.

Suggested initial cohort: 10 approved adult testers, then 20–50 if isolation, cost and reliability tests pass. No seats, approvals, billing, live APIs, or provider credentials changed by this branch.
