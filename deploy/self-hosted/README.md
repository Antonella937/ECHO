# ECHO portable infrastructure — stage 1
This is a localhost-only rehearsal, not a production cutover. It does not require Render. No live provider calls or production credentials should be used.
## Rehearsal
Requirements: Docker Engine with Compose v2, Linux amd64 initially, pnpm lockfile in repo. PostgreSQL 18 matches the source server major version (verified Dec 2026).
1. Copy staging.env.example to staging.env; use a random hexadecimal password and a separate Clerk test instance, with a real test user ID.
2. Run from this directory: docker compose --env-file staging.env up -d --build
3. Verify localhost:8080/api/healthz. This verifies process liveness only, not schema or provider readiness.
4. The DB volume is initially empty. Restore a reviewed, sanitized schema/data fixture before testing authenticated features. Do not restore real customer data into a public test instance.
5. Stop with docker compose --env-file staging.env down (without -v).
For remote rehearsal, keep the web port bound to loopback; use an SSH tunnel. Production HTTPS/domain configuration is a separate gated step.
## Migration gates
- Inventory actual media bytes and missing objects, including legacy uploads and R2. 1,037 R2 / 351 legacy registered paths as of the initial inventory; counts do not prove the objects are available. Keep logical object paths unchanged.
- Export the PostgreSQL database with pg_dump 18 (custom format); restore into a new database, never overwrite the source. Include all tables, sequences, views and extensions; verify counts, constraints, and read paths.
- Copy media to an independent encrypted backup; preserve content type, key, size and checksum. Never delete the source during copying. R2 and legacy upload signing are distinct paths; a local storage adapter including range reads, signed upload/claim, generated images, audio/video/music and access checks is still required.
- Keep Clerk initially; migrate identity only with stable owner-ID mapping. No authentication bypass.
- Rehearse with test users and stubbed providers; check mobile PWA, push, uploads, timeline, DM/group/scene/Texts and isolation. Load test API latency and resource usage with concurrent synthetic users.
- Before final copy: freeze writes and disable all workers on the old deployment, drain or reconcile in-flight native receipts, take a final consistent database dump and media delta. Do not run two live autonomy workers.
- Verify backup restoration independently, set up HTTPS and configure origins/auth redirects/PWA scope. Then move traffic; keep old system read-only until verified. Rollback must reconcile any post-cutover writes before reopening old production.
## Backup safety
Do not store credentials, raw dumps or media in Git. Use encrypted backups in a separate failure domain, not just a snapshot of the same VPS. Test restore regularly. The helper below is only for the rehearsal database, not a complete backup of production.

## Portable media export (read-only)
In a trusted local checkout with pnpm installed, set DATABASE_URL to the source, ECHO_EXPORT_DIR to an absolute **new** private directory, and source storage credentials in the environment (prefer restricted read-only R2 credentials). Run:
```sh
pnpm --filter @workspace/api-server run export:portable-media
```
The tool iterates registered objects, verifies bytes, writes a manifest and returns nonzero if any object could not be retrieved. It does not retrieve credentials from Render, change source data or delete objects. Keep this export private and encrypt it before copying off the machine. Counts in the DB alone cannot establish whether old Supabase files are still available. For a complete production backup, freeze writes and all workers, drain outstanding native receipts, use PostgreSQL 18 pg_dump, copy all media and verify a restore of both. A missing file must be resolved or explicitly accepted before cutover.

The local media reader can preserve existing logical /objects/r2 and /objects/uploads keys. It is opt-in (ECHO_STORAGE_PROVIDER=local and ECHO_LOCAL_MEDIA_ROOT pointing to an absolute private directory). The export's objects directory follows that layout. Do not enable this mode in production yet: signed uploads, video playback tickets, generated audio, music and every other provider-specific storage writer still require integration testing. Do not expose the media directory through Caddy. Existing API authorization remains the only read path.
