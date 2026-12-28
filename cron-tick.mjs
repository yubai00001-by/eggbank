import fs from "node:fs";
import { Miniflare } from "miniflare";
import { tick, settleAll } from "./worker/rounds.js";

const ENV_FILE = process.env.BANK_ENV_FILE || "/opt/xxnm-bank/.env.prod";
const D1_PERSIST = process.env.BANK_D1_PERSIST || "/opt/xxnm-bank/data/v3/d1";
const D1_ID =
  process.env.BANK_D1_ID || "00000000-0000-4000-8000-000000000000";

const env = {};
if (fs.existsSync(ENV_FILE)) {
  for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx > 0) {
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if (
        val.length >= 2 &&
        ((val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'")))
      ) {
        val = val.slice(1, -1);
      }
      env[key] = val;
    }
  }
}

const mf = new Miniflare({
  modules: true,
  script: "export default { fetch() { return new Response('ok'); } }",
  d1Databases: { DB: D1_ID },
  d1Persist: D1_PERSIST,
  compatibilityDate: "2026-05-15",
});

try {
  const DB = await mf.getD1Database("DB");
  const e = { ...env, DB };
  const now = Date.now();
  const runCleanup = new Date(now).getUTCMinutes() % 10 === 0;
  if (runCleanup) {
    let ok = true;
    try {
      await DB.batch(
        ["sessions", "oauth_states", "rates", "captcha_state"].map((table) =>
          DB.prepare(
            "DELETE FROM " +
              table +
              " WHERE rowid IN (SELECT rowid FROM " +
              table +
              " WHERE until<=? LIMIT 1000)",
          ).bind(now),
        ),
      );
    } catch (err) {
      ok = false;
      console.error("CRON_CLEANUP_ERR", err);
      process.exitCode = 1;
    }
    try {
      await tick(e);
      if (ok) console.log("CRON_FULL_TICK_OK", new Date(now).toISOString());
    } catch (err) {
      console.error("CRON_TICK_ERR", err);
      process.exitCode = 1;
    }
  } else {
    try {
      await settleAll(e);
      console.log("CRON_SETTLE_OK", new Date(now).toISOString());
    } catch (err) {
      console.error("CRON_SETTLE_ERR", err);
      process.exitCode = 1;
    }
  }
} finally {
  await mf.dispose();
}
