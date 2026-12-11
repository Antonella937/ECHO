/** A rehearsal must never share the production DB, credentials or automation. */
if (process.env.ECHO_SELF_HOSTED_REHEARSAL === "true") {
 const url = new URL(process.env.DATABASE_URL ?? "");
 if (url.hostname !== "db" || url.pathname !== "/echo_staging" ||
     !process.env.CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_") ||
     !process.env.CLERK_SECRET_KEY?.startsWith("sk_test_") ||
     process.env.ECHO_AUTONOMY_LIVE_ENABLED !== "false" ||
     process.env.ECHO_AUTONOMY_PRIVATE_BETA_ENABLED !== "false" ||
     process.env.ECHO_PAID_IMAGE_GENERATION_ENABLED !== "false" ||
     process.env.ECHO_ACCESS_MODE !== "private_beta") {
   throw Error("UNSAFE_SELF_HOSTED_REHEARSAL_CONFIGURATION");
 }
 // Rehearsal is a closed, localhost-only stack with no external model/storage
 // credentials. The deployment manifest explicitly supplies only test keys.
}
export {};
