# ECHO → ECHO Kindroid: private migration readiness

Status: not executed; no production writes, deletions, or autonomy changes.

## Source inventory
Read-only database metadata shows 5 non-deleted universe state rows; largest arrays across all source rows: characters 40, posts 262, comments 890, messages 921, stories 73, highlights 38, notifications 2478. These are independent maxima, not totals or per-owner counts. Source also contains separate group messages, media object paths, memory archive, scene events, character gallery, per-character phone extras/secret, music, and Kindroid links. Inventory must be filtered by authenticated owner before export. Never import another owner's rows.

## Required gates
1. Pass phone and wider app visual smoke tests at narrow and larger mobile viewports, inspect screenshots, and run a real private Kindroid install with synthetic data (no production data). Verify microphone, voice requests, file limits, persistence, timing and schedule behavior.
2. Confirm destination supports separate private universe instances and attached-Kin mappings. Do not merge worlds or change character identities silently.
3. Preserve source state and media as a recoverable encrypted/private backup; build a read-only owner-scoped exporter plus an offline converter and reconciliation report. Source object paths are not playable media; copy only authorized media bytes and validate hash/format. Do not transfer external credentials, billing events, payment data, or active jobs. Preserve source-only records in a private archive if unsupported by destination; no silent truncation.
4. Address per-chat and collection MAX=300 and 2 MB canonical metadata limits via lossless archive/pagination or a revised verified storage model. Compare exact counts, author/participant mappings, dates, audiences, IDs and media checksums. Preserve every supported record and explicitly inventory unsupported records before approval. Native Kindroid memories cannot be inferred from legacy ECHO records; attach existing Kins where possible and verify the mapping.
5. Import into a fresh private test instance, with autonomy disabled, validate read-back, compare sample conversations/media/lyrics, and verify visibility and no duplicate generations. If any mismatch, leave source unchanged.
6. Only after user accepts the visual and data reconciliation report, freeze source activity for final delta capture and switch to the new private instance. Retain old ECHO as rollback; no shutdown or deletion in this phase.

## Known gaps
The destination currently exports JSON but has no legacy production restore/import workflow. The migration must not use a simple unverified JSON copy. Browser test screenshots are not equivalent to real host validation. No public listing or publication is authorized by this plan.

## Selected migration scope
Owner requested only Pretty Violence and existing profiles with active Kindroid links. Read-only, owner-and-universe-scoped inventory: 40 source profiles, 25 matched linked profiles, 3 stale link rows without corresponding profiles, and one shared native Kin ID across two distinct fictional accounts. Keep the distinct fictional accounts separate; a destination identity model that uses a Kin ID as its sole profile ID cannot yet represent this collision safely. Require explicit local-profile-to-attached-Kin mapping, and preserve separate histories, permissions and account visibility. No other worlds or unlinked AI profiles in the import. The user's own local persona is a separate non-Kin identity needed for retained conversations, not an autonomous character. Confirm scope of unlinked band/business accounts and mixed-participant groups before converting; preserve excluded content only in the untouched source, do not silently rewrite authors or participants. No production export or destination import performed.


Identity compatibility work: optional local `alias-` profile ID and native Kin binding, mapped only at the native request boundary. ECHO histories and permissions remain local-account scoped; repeated native Kin in one image request is blocked. Portable backup removes native bindings. The underlying Kin still has one shared native memory; account-specific prompts are not a native-memory privacy boundary. Real Kindroid tests and migration reconciliation remain required.
