#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
mkdir -p backups
name="backups/echo-staging-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
tmp="$(mktemp backups/.staging.XXXXXX)"
trap 'rm -f "$tmp"' EXIT
# GPG requests a passphrase locally; never pass it on the command line.
docker compose --env-file staging.env exec -T db pg_dump -U echo -d echo_staging -Fc --no-owner --no-acl | gpg --symmetric --cipher-algo AES256 --output "$tmp" --yes
test -s "$tmp"
mv "$tmp" "$name"
sha256sum "$name" > "$name.sha256"
printf 'Encrypted rehearsal DB dump: %s\n' "$name"
