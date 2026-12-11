import "./lib/selfHostedRehearsalGuard";
import { reconcileActiveKindroidGroups } from "./routes/group-dms";
import app from "./app";
import { recoverConfiguredKindroidDms } from "./lib/kindroid-dm-recovery";
import { publishDueScheduledPosts } from "./lib/scheduledPosts";
import { logger } from "./lib/logger";
import { startAutonomyBackgroundWorker } from "./autonomy/runtime";
import { AUTONOMY_LIVE_EXECUTION_ENABLED } from "./autonomy/constants";

// The worker is wired into the API process but remains dormant while the
// source-level live execution switch is false.
const rehearsal = process.env.ECHO_SELF_HOSTED_REHEARSAL === "true";
const autonomyWorker = !rehearsal && AUTONOMY_LIVE_EXECUTION_ENABLED ? startAutonomyBackgroundWorker() : { stop() {} };

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  // Provider readiness is checked on demand; never run a timed response-stream
  // preflight during boot, where an aborted stream can emit an unhandled error.
});

process.on("SIGTERM", () => autonomyWorker.stop());
process.on("SIGINT", () => autonomyWorker.stop());

// Independent of the AI autonomy switch: scheduled posts are explicit owner instructions.
const scheduledInterval = rehearsal ? undefined : setInterval(() => { void publishDueScheduledPosts(); }, 300000);
if (!rehearsal) void publishDueScheduledPosts();
process.on("SIGTERM", () => clearInterval(scheduledInterval));
process.on("SIGINT", () => clearInterval(scheduledInterval));

// Read-only Kindroid group history polling: never generates messages or modifies Kindroid.
let kindroidSyncRunning = false;
async function pollKindroidGroupHistory() {
  if (kindroidSyncRunning) return;
  kindroidSyncRunning = true;
  try { await reconcileActiveKindroidGroups(); }
  catch (error) { logger.warn({ kind: error instanceof Error ? error.name : "unknown" }, "Kindroid history poll skipped"); }
  finally { kindroidSyncRunning = false; }
}
const kindroidSyncInterval = rehearsal ? undefined : setInterval(() => { void pollKindroidGroupHistory(); }, 60_000);
if (!rehearsal) void recoverConfiguredKindroidDms().finally(() => { void pollKindroidGroupHistory(); });
process.on("SIGTERM", () => clearInterval(kindroidSyncInterval));
process.on("SIGINT", () => clearInterval(kindroidSyncInterval));
