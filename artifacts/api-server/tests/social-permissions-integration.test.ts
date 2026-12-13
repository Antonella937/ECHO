import test from "node:test";
import assert from "node:assert/strict";
import { db, pool, echoUniversesTable, echoAutonomyRunsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { readOwnerControls, updateOwnerKillSwitch, updateCharacterControl, updateSocialPermissions } from "../src/autonomy/repository";
import { executeAutonomyDecision } from "../src/autonomy/executor";
import { isAutonomyOwnerAuthorized } from "../src/autonomy/constants";
import { resolveSocialPermissions, socialOpportunityAllowed, type Opportunity } from "../src/autonomy/policy";

const ownerId = "user_EchoSocialIntegrationOnly";
const characterId = "integration-mar";
const restricted = { feedPublishing: false, storyPublishing: false, feedComments: true,
  feedLikes: true, storyInteractions: false, dmReactions: false, secondaryActions: false };

test("isolated PostgreSQL: permission persistence, universe isolation and revoked publication", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "127.0.0.1");
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/echo_social_test");
  assert.equal(isAutonomyOwnerAuthorized(ownerId), true);
  try {
    for (const universeId of ["primary", "alternate"]) {
      await db.insert(echoUniversesTable).values({ ownerId, universeId, revision: 1, state: {} });
      await updateCharacterControl(ownerId, characterId, true, universeId, "social");
      await updateCharacterControl(ownerId, characterId, true, universeId, "direct");
    }
    await updateOwnerKillSwitch(ownerId, false);
    await updateSocialPermissions(ownerId, characterId, "primary", restricted);
    const primary = (await readOwnerControls(ownerId, "primary")).characters.get(characterId);
    const other = (await readOwnerControls(ownerId, "alternate")).characters.get(characterId);
    assert.deepEqual(primary?.socialPermissions, restricted);
    assert.deepEqual(other?.socialPermissions, resolveSocialPermissions({}));
    assert.equal(primary?.enabled, true);
    assert.equal(primary?.directReplyEnabled, true);
    for (const situation of ["like_post", "like_comment", "comment"] as const) {
      assert.equal(socialOpportunityAllowed(primary?.socialPermissions, { situation } as Opportunity), true);
    }
    const [run] = await db.insert(echoAutonomyRunsTable).values({
      ownerId, universeId: "primary", characterId, idempotencyKey: "restricted-post",
      status: "running", sourceRevision: 1,
    }).returning({ id: echoAutonomyRunsTable.id });
    const result = await executeAutonomyDecision({
      ownerId, universeId: "primary", characterId, runId: String(run.id),
      sourceRevision: 1, opportunity: { situation: "post" } as Opportunity,
      decision: { action: "draft", situation: "post", text: "Synthetic only", reason: "Integration test",
        suggestedDelayMinutes: 0, contextSections: ["identity"] },
      liveEnabled: true,
    });
    assert.deepEqual(result, { status: "blocked", reasonCode: "SOCIAL_ACTION_DISABLED" });
    const [world] = await db.select({ revision: echoUniversesTable.revision }).from(echoUniversesTable)
      .where(and(eq(echoUniversesTable.ownerId, ownerId), eq(echoUniversesTable.universeId, "primary")));
    assert.equal(world.revision, 1);
    const [ledger] = await db.select({ status: echoAutonomyRunsTable.status }).from(echoAutonomyRunsTable)
      .where(eq(echoAutonomyRunsTable.id, run.id));
    assert.equal(ledger.status, "blocked");
  } finally { await pool.end(); }
});
