/**
 * 7D.16-M3: imported FIRST by run.mts, before any product module reads its environment.
 * The lab's order passes NODE_ENV through. With NODE_ENV=production the product requires PUBLIC_URL at import
 * (server/mailer.ts) and the run would die before its first step; production mode also changes product settings
 * (ENV.isProd) that the free preflight, the frozen arm-A snapshot and the dry run never had. The experiment runs on a
 * dummy database in a lab folder, so it always runs with the same non-production settings, in both arms, and records
 * what it found. Nothing here touches a key.
 */
export const ORIGINAL_NODE_ENV = process.env.NODE_ENV ?? "";
if (process.env.NODE_ENV === "production") {
  delete process.env.NODE_ENV;
  process.env.K3_ORIGINAL_NODE_ENV = "production";
}
