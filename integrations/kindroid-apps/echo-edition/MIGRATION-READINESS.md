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
