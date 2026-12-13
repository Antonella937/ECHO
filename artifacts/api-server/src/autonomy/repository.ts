import { and, count, desc, eq, gte, isNull, lt, ne, sql } from "drizzle-orm";
import {
  db,
  echoAutonomyWorkerLeasesTable,
  echoAutonomyCharactersTable,
  echoAutonomyOwnersTable,
  echoAutonomyRunsTable,
  echoUniversesTable,
} from "@workspace/db";
import { orderedBridgeScopeMatches } from "../ai-engine/echo-bridge-dm";
import { DEFAULT_CHARACTER_CONTROL, isAutonomyLiveExecutionEnabled, isAutonomyOwnerAuthorized } from "./constants";

import { resolveSocialPermissions, type SocialPermissions } from "./policy";

export { DEFAULT_CHARACTER_CONTROL } from "./constants";

export async function readOwnerControls(ownerId: string, universeId = "primary") {
  const [owner] = await db.select().from(echoAutonomyOwnersTable)
    .where(eq(echoAutonomyOwnersTable.ownerId, ownerId)).limit(1);
  const [universe] = await db.select({ state: echoUniversesTable.state }).from(echoUniversesTable)
    .where(and(eq(echoUniversesTable.ownerId, ownerId), eq(echoUniversesTable.universeId, universeId))).limit(1);
  const universeState = universe?.state as { settings?: { autonomyPaused?: boolean } } | undefined;
  const characters = await db.select().from(echoAutonomyCharactersTable)
    .where(and(
      eq(echoAutonomyCharactersTable.ownerId, ownerId),
      eq(echoAutonomyCharactersTable.universeId, universeId),
    ));
  return {
    ownerKillSwitchEngaged: owner?.killSwitchEngaged ?? true,
    globalKillSwitchEngaged: (owner?.killSwitchEngaged ?? true) || universeState?.settings?.autonomyPaused === true,
    liveExecutionEnabled: isAutonomyLiveExecutionEnabled() && isAutonomyOwnerAuthorized(ownerId),
    characters: new Map(characters.map((row) => [row.characterId, {
      enabled: row.enabled,
      socialPermissions: resolveSocialPermissions(row.socialPermissions),
      dmEnabled: row.dmEnabled,
      directReplyEnabled: row.directReplyEnabled,
      storyReplyEnabled: row.storyReplyEnabled,
      dmFrequency: (['rarely', 'sometimes', 'frequently'].includes(row.dmFrequency) ? row.dmFrequency : 'sometimes') as 'rarely' | 'sometimes' | 'frequently',
      dmMediaPreference: (['text', 'mixed', 'voice'].includes(row.dmMediaPreference) ? row.dmMediaPreference : 'text') as 'text' | 'mixed' | 'voice',
      dmInstructions: row.dmInstructions,
      maxActionsPerDay: Math.max(1, Math.min(24, row.maxActionsPerDay)),
      minCooldownMinutes: Math.max(15, Math.min(1440, row.minCooldownMinutes)),
    }])),
  };
}

export async function updateOwnerKillSwitch(ownerId: string, engaged: boolean) {
  await db.insert(echoAutonomyOwnersTable)
    .values({ ownerId, killSwitchEngaged: engaged })
    .onConflictDoUpdate({
      target: echoAutonomyOwnersTable.ownerId,
      set: { killSwitchEngaged: engaged, updatedAt: new Date() },
    });
}

export async function updateCharacterControl(ownerId: string, characterId: string, enabled: boolean, universeId = "primary", lane: "social" | "dm" | "direct" | "story" = "social") {
  const patch = lane === 'direct' ? {directReplyEnabled:enabled} : lane === 'story' ? {storyReplyEnabled:enabled} : lane === 'dm' ? {dmEnabled:enabled} : {enabled};
  await db.insert(echoAutonomyCharactersTable)
    .values({ ownerId, universeId, characterId, ...patch })
    .onConflictDoUpdate({
      target: [
        echoAutonomyCharactersTable.ownerId,
        echoAutonomyCharactersTable.universeId,
        echoAutonomyCharactersTable.characterId,
      ],
      set: { ...patch, updatedAt: new Date() },
    });
}

export async function updateSocialPermissions(ownerId: string, characterId: string, universeId: string, socialPermissions: SocialPermissions) {
  await db.insert(echoAutonomyCharactersTable).values({ ownerId, universeId, characterId, socialPermissions })
    .onConflictDoUpdate({ target: [echoAutonomyCharactersTable.ownerId, echoAutonomyCharactersTable.universeId, echoAutonomyCharactersTable.characterId], set: { socialPermissions, updatedAt: new Date() } });
}

export async function updateDmPreferences(ownerId: string, characterId: string, universeId: string, preferences: { dmFrequency: "rarely" | "sometimes" | "frequently"; dmMediaPreference: "text" | "mixed" | "voice"; dmInstructions: string }) {
  await db.insert(echoAutonomyCharactersTable).values({ ownerId, universeId, characterId, ...preferences })
    .onConflictDoUpdate({ target: [echoAutonomyCharactersTable.ownerId, echoAutonomyCharactersTable.universeId, echoAutonomyCharactersTable.characterId], set: { ...preferences, updatedAt: new Date() } });
}

export async function getExecutedActionHistory(ownerId: string, characterId: string, since: Date, universeId = "primary") {
  return db.select({
    status: echoAutonomyRunsTable.status,
    action: echoAutonomyRunsTable.action,
    situation: echoAutonomyRunsTable.situation,
    targetId: echoAutonomyRunsTable.targetId,
    createdAt: echoAutonomyRunsTable.createdAt,
  }).from(echoAutonomyRunsTable).where(and(
    eq(echoAutonomyRunsTable.ownerId, ownerId),
    eq(echoAutonomyRunsTable.universeId, universeId),
    eq(echoAutonomyRunsTable.characterId, characterId),
    eq(echoAutonomyRunsTable.status, "executed"),
    gte(echoAutonomyRunsTable.createdAt, since),
  )).orderBy(desc(echoAutonomyRunsTable.createdAt));
}

export async function listLiveOptInTargets() {
  const rows = await db.select({
    ownerId: echoAutonomyCharactersTable.ownerId,
    universeId: echoAutonomyCharactersTable.universeId,
    characterId: echoAutonomyCharactersTable.characterId,
    socialEnabled: echoAutonomyCharactersTable.enabled,
    socialPermissions: echoAutonomyCharactersTable.socialPermissions,
    dmEnabled: echoAutonomyCharactersTable.dmEnabled,
    storyEnabled: echoAutonomyCharactersTable.storyReplyEnabled,
    directReplyEnabled: echoAutonomyCharactersTable.directReplyEnabled,
  }).from(echoAutonomyCharactersTable).innerJoin(
    echoAutonomyOwnersTable,
    eq(echoAutonomyOwnersTable.ownerId, echoAutonomyCharactersTable.ownerId),
  ).innerJoin(echoUniversesTable, and(
    eq(echoUniversesTable.ownerId, echoAutonomyCharactersTable.ownerId),
    eq(echoUniversesTable.universeId, echoAutonomyCharactersTable.universeId),
  )
  ).where(and(
    // Include peer-only DM characters even when social and unsolicited owner DMs are off.
    // Both sides must have enabled permission rows that allow each other.
    sql`(${echoAutonomyCharactersTable.enabled} = true OR ${echoAutonomyCharactersTable.dmEnabled} = true
      OR ${echoAutonomyCharactersTable.storyReplyEnabled} = true OR ${echoAutonomyCharactersTable.directReplyEnabled} = true
      OR EXISTS (
        SELECT 1 FROM echo_character_dm_permissions sender
        JOIN echo_character_dm_permissions peer
          ON peer.owner_id = sender.owner_id AND peer.universe_id = sender.universe_id
          AND peer.character_id <> sender.character_id
        WHERE sender.owner_id = ${echoAutonomyCharactersTable.ownerId}
          AND sender.universe_id = ${echoAutonomyCharactersTable.universeId}
          AND sender.character_id = ${echoAutonomyCharactersTable.characterId}
          AND sender.enabled = true AND peer.enabled = true
          AND sender.allowed_peer_ids @> jsonb_build_array(peer.character_id)
          AND peer.allowed_peer_ids @> jsonb_build_array(sender.character_id)
      ))`,
    eq(echoAutonomyOwnersTable.killSwitchEngaged, false),
    isNull(echoUniversesTable.archivedAt),
    isNull(echoUniversesTable.deletedAt),
    // The owner's own identity is not an autonomous Kin. Never schedule it
    // as an AI actor, even if legacy autonomy/DM permission rows exist.
    sql`${echoAutonomyCharactersTable.characterId} <> COALESCE(${echoUniversesTable.state}::jsonb ->> 'primaryCharacterId', '')`,
    // Per-universe pause is independent of the account-wide emergency stop.
    // Missing setting defaults to running, preserving existing worlds.
    sql`COALESCE((${echoUniversesTable.state}::jsonb #>> '{settings,autonomyPaused}')::boolean, false) = false`,
  ));
  return rows.filter((row) => isAutonomyOwnerAuthorized(row.ownerId));
}

export async function claimAutonomyWorkerLease(token: string, now = new Date(), ttlMs = 5 * 60_000) {
  const rows = await db.insert(echoAutonomyWorkerLeasesTable).values({
    name: "autonomy-live-worker",
    token,
    expiresAt: new Date(now.getTime() + ttlMs),
    updatedAt: now,
  }).onConflictDoUpdate({
    target: echoAutonomyWorkerLeasesTable.name,
    set: { token, expiresAt: new Date(now.getTime() + ttlMs), updatedAt: now },
    setWhere: lt(echoAutonomyWorkerLeasesTable.expiresAt, now),
  }).returning({ token: echoAutonomyWorkerLeasesTable.token });
  return rows.length === 1 && rows[0]?.token === token;
}

/** Reserve secondary social work once per 30-minute slot across overlapping deploy instances.
 * Keep the lease until the slot ends rather than releasing it after work: a
 * second instance must not replay passive views, groups or collaborations.
 */
export async function claimAutonomySecondarySlot(slot: number, now = new Date()): Promise<boolean> {
  const slotEnd = new Date((slot + 1) * 30 * 60_000);
  if (slotEnd.getTime() <= now.getTime()) return false;
  const token = `secondary-${slot}`;
  const rows = await db.insert(echoAutonomyWorkerLeasesTable).values({
    name: "autonomy-secondary-social-slot", token, expiresAt: slotEnd, updatedAt: now,
  }).onConflictDoUpdate({
    target: echoAutonomyWorkerLeasesTable.name,
    set: { token, expiresAt: slotEnd, updatedAt: now },
    setWhere: lt(echoAutonomyWorkerLeasesTable.expiresAt, now),
  }).returning({ token: echoAutonomyWorkerLeasesTable.token });
  return rows.length === 1 && rows[0]?.token === token;
}

export async function releaseAutonomyWorkerLease(token: string) {
  await db.delete(echoAutonomyWorkerLeasesTable).where(and(
    eq(echoAutonomyWorkerLeasesTable.name, "autonomy-live-worker"),
    eq(echoAutonomyWorkerLeasesTable.token, token),
  ));
}

type Reservation =
  | { kind: "created"; runId: string }
  | { kind: "duplicate"; runId: string; status: string; characterId: string }
  | { kind: "idempotency_conflict"; runId: string; characterId: string }
  | { kind: "rate_limited" };

/** Serialize owner-scoped idempotency reservations and enforce persisted call caps. */
export async function reserveDryRun(
  ownerId: string,
  characterId: string,
  idempotencyKey: string,
  sourceRevision: number,
  universeId = "primary",
  lane: "dm" | "social" = "social",
): Promise<Reservation> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${ownerId}), hashtext(${universeId}))`);
    // Linked Kindroid conversations are stateful. Serialize all reservations
    // for this character (not the whole universe) across processes. The
    // provider may still be working after a local timeout, so do not reclaim
    // an ambiguous reservation automatically.
    const linked = await tx.execute(sql`SELECT 1 FROM echo_kindroid_character_links
      WHERE owner_id=${ownerId} AND universe_id=${universeId}
      AND character_id=${characterId} AND enabled=true LIMIT 1`);
    const kindroidLinked = linked.rows.length > 0;
    if (kindroidLinked) {
      const active = await tx.execute(sql`SELECT 1 FROM echo_ai_autonomy_runs
        WHERE owner_id=${ownerId} AND universe_id=${universeId}
        AND character_id=${characterId} AND status='running'
        AND updated_at>now()-interval '15 minutes' AND idempotency_key<>${idempotencyKey} LIMIT 1`);
      if (active.rows.length) return { kind: "rate_limited" };
    }
    // Prevent a background scan and a direct trigger from spending two Kyrune calls at once.
    if (lane === "dm" && universeId === "94a3f816-b207-4bb6-9e08-c3db955a82e8") {
      const active=await tx.execute(sql`SELECT 1 FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND status='running' AND updated_at>now()-interval '120 seconds' AND idempotency_key<>${idempotencyKey} LIMIT 1`);
      if(active.rows.length)return {kind:"rate_limited"};
    }
    const [existing] = await tx.select({
      id: echoAutonomyRunsTable.id,
      status: echoAutonomyRunsTable.status,
      characterId: echoAutonomyRunsTable.characterId,
      updatedAt: echoAutonomyRunsTable.updatedAt,
      attemptCount: echoAutonomyRunsTable.attemptCount,
      lastErrorCode: echoAutonomyRunsTable.lastErrorCode,
    }).from(echoAutonomyRunsTable).where(and(
      eq(echoAutonomyRunsTable.ownerId, ownerId),
      eq(echoAutonomyRunsTable.universeId, universeId),
      eq(echoAutonomyRunsTable.idempotencyKey, idempotencyKey),
    )).limit(1);
    if (existing) {
      const dmAttemptLimit = universeId === "94a3f816-b207-4bb6-9e08-c3db955a82e8" ? 4 : 3;
      if (existing.characterId !== characterId) {
        return { kind: "idempotency_conflict", runId: String(existing.id), characterId: existing.characterId };
      }
      // Retry a persisted failed DM reservation within the universe's attempt limit. A new attempt
      // still rechecks the saved conversation before contacting the provider.
      // The old generic context budget error occurs before any native receipt
      // or provider dispatch. The ordered runtime checks for receipts before
      // reserving, and the native provider claims a durable receipt before sending.
      // Only this explicit pre-dispatch error is reclaimable; never replay ambiguity.
      const nativeContextRetry = kindroidLinked && existing.status === "provider_failed" &&
        existing.lastErrorCode === "CONTEXT_BUDGET_EXCEEDED" &&
        process.env.ECHO_BRIDGE_DM_GENERATION === "native" &&
        orderedBridgeScopeMatches({ownerId,universeId,characterId});
      if (lane === "dm" && (!kindroidLinked || existing.lastErrorCode === "KINDROID_RATE_LIMITED" || nativeContextRetry) && (existing.status === "provider_failed" || existing.status === "live_failed" || (universeId === "94a3f816-b207-4bb6-9e08-c3db955a82e8" && existing.status === "stale_revision")) && existing.attemptCount < dmAttemptLimit &&
          Date.now() - existing.updatedAt.getTime() >= (universeId === "94a3f816-b207-4bb6-9e08-c3db955a82e8" ? 60_000 : 120_000)) {
        const [reclaimed] = await tx.update(echoAutonomyRunsTable).set({
          status: "running", sourceRevision, updatedAt: new Date(),
          attemptCount: existing.attemptCount + 1, lastErrorCode: null, finishedAt: null,
        }).where(and(
          eq(echoAutonomyRunsTable.ownerId, ownerId),
          eq(echoAutonomyRunsTable.universeId, universeId),
          eq(echoAutonomyRunsTable.id, existing.id),
          eq(echoAutonomyRunsTable.status, existing.status),
        )).returning({ id: echoAutonomyRunsTable.id });
        if (reclaimed) return { kind: "created", runId: String(existing.id) };
      }
      // Social group prompts are not idempotent on Kindroid: never replay a
      // potentially delivered prompt after a timeout or server restart.
      if (!kindroidLinked && lane === "dm" && existing.status === "running" && Date.now() - existing.updatedAt.getTime() >= 120_000 &&
        existing.attemptCount < dmAttemptLimit) {
        const [reclaimed] = await tx.update(echoAutonomyRunsTable).set({
          status: "running", sourceRevision, updatedAt: new Date(),
          attemptCount: existing.attemptCount + 1, lastErrorCode: null,
        }).where(and(
          eq(echoAutonomyRunsTable.ownerId, ownerId),
          eq(echoAutonomyRunsTable.universeId, universeId),
          eq(echoAutonomyRunsTable.id, existing.id),
          eq(echoAutonomyRunsTable.status, "running"),
          lt(echoAutonomyRunsTable.updatedAt, new Date(Date.now() - 120_000)),
        )).returning({ id: echoAutonomyRunsTable.id });
        if (reclaimed) return { kind: "created", runId: String(existing.id) };
      }
      if (existing.status === "running" && Date.now() - existing.updatedAt.getTime() >= (kindroidLinked ? 15 * 60_000 : 120_000)) {
        await tx.update(echoAutonomyRunsTable).set({
          status: "stale_failed", lastErrorCode: "LEASE_EXPIRED", finishedAt: new Date(), updatedAt: new Date(),
        }).where(and(
          eq(echoAutonomyRunsTable.ownerId, ownerId),
          eq(echoAutonomyRunsTable.universeId, universeId),
          eq(echoAutonomyRunsTable.id, existing.id),
          eq(echoAutonomyRunsTable.status, "running"),
        ));
        return { kind: "duplicate", runId: String(existing.id), status: "stale_failed", characterId: existing.characterId };
      }
      return { kind: "duplicate", runId: String(existing.id), status: existing.status, characterId: existing.characterId };
    }

    // DM reservations do not use social activity caps: skip four unnecessary COUNT queries.
    if (lane === "social" && ownerId !== "user_3LeoBfUicTthDVixNbkPlqXFkdZ") {
      const now = new Date();
      const hourAgo = new Date(now.getTime() - 60 * 60_000);
      const dayAgo = new Date(now.getTime() - 24 * 60 * 60_000);
      const [perCharacterHour] = await tx.select({ value: count() }).from(echoAutonomyRunsTable).where(and(
        eq(echoAutonomyRunsTable.ownerId, ownerId),
        eq(echoAutonomyRunsTable.universeId, universeId),
        eq(echoAutonomyRunsTable.characterId, characterId),
        gte(echoAutonomyRunsTable.createdAt, hourAgo),
        eq(echoAutonomyRunsTable.status, "executed"),
        ne(echoAutonomyRunsTable.situation, "dm"),
      ));
      const [ownerHour] = await tx.select({ value: count() }).from(echoAutonomyRunsTable).where(and(
        eq(echoAutonomyRunsTable.ownerId, ownerId),
        gte(echoAutonomyRunsTable.createdAt, hourAgo),
        eq(echoAutonomyRunsTable.status, "executed"),
        ne(echoAutonomyRunsTable.situation, "dm"),
      ));
      const [perCharacterDay] = await tx.select({ value: count() }).from(echoAutonomyRunsTable).where(and(
        eq(echoAutonomyRunsTable.ownerId, ownerId),
        eq(echoAutonomyRunsTable.universeId, universeId),
        eq(echoAutonomyRunsTable.characterId, characterId),
        gte(echoAutonomyRunsTable.createdAt, dayAgo),
        eq(echoAutonomyRunsTable.status, "executed"),
        ne(echoAutonomyRunsTable.situation, "dm"),
      ));
      const [ownerDay] = await tx.select({ value: count() }).from(echoAutonomyRunsTable).where(and(
        eq(echoAutonomyRunsTable.ownerId, ownerId),
        gte(echoAutonomyRunsTable.createdAt, dayAgo),
        eq(echoAutonomyRunsTable.status, "executed"),
        ne(echoAutonomyRunsTable.situation, "dm"),
      ));
      if ((perCharacterHour?.value ?? 0) >= 3 || (perCharacterDay?.value ?? 0) >= 10 ||
        (ownerHour?.value ?? 0) >= 6 || (ownerDay?.value ?? 0) >= 30) {
        return { kind: "rate_limited" };
      }
  
    }

    const [created] = await tx.insert(echoAutonomyRunsTable).values({
      ownerId,
      universeId,
      characterId,
      idempotencyKey,
      status: "running",
      sourceRevision,
      attemptCount: 1,
    }).returning({ id: echoAutonomyRunsTable.id });
    return { kind: "created", runId: String(created.id) };
  });
}

export async function completeDryRun(
  ownerId: string,
  runId: string,
  result: {
    status: string;
    action?: string | null;
    situation?: string | null;
    targetId?: string | null;
    sourceRevision?: number;
    contextHash?: string | null;
    model?: string | null;
    lastErrorCode?: string | null;
  },
  universeId = "primary",
) {
  await db.update(echoAutonomyRunsTable).set({
    status: result.status,
    action: result.action ?? null,
    situation: result.situation ?? null,
    targetId: result.targetId ?? null,
    sourceRevision: result.sourceRevision,
    contextHash: result.contextHash ?? null,
    model: result.model ?? null,
    lastErrorCode: result.lastErrorCode ?? null,
    finishedAt: result.status === "running" ? null : new Date(),
    updatedAt: new Date(),
  }).where(and(
    eq(echoAutonomyRunsTable.ownerId, ownerId),
    eq(echoAutonomyRunsTable.universeId, universeId),
    eq(echoAutonomyRunsTable.id, Number(runId)),
  ));
}
