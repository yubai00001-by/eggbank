import fs from "node:fs";
import { Miniflare } from "miniflare";
import { tick, settleAll } from "./worker/rounds.js";

const env = {};
if (fs.existsSync("/opt/xxnm-bank/.env.prod")) {
  for (const line of fs.readFileSync("/opt/xxnm-bank/.env.prod", "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx > 0) env[trimmed.slice(0, idx)] = trimmed.slice(idx + 1);
  }
}

const mf = new Miniflare({
  modules: true,
  script: "export default { fetch() { return new Response('ok'); } }",
  d1Databases: { DB: "00000000-0000-4000-8000-000000000000" },
  d1Persist: "/opt/xxnm-bank/data/v3/d1",
  compatibilityDate: "2026-05-15",
});

try {
  const DB = await mf.getD1Database("DB");
  const e = { ...env, DB };
  const now = Date.now();
  const runCleanup = new Date(now).getUTCMinutes() % 10 === 0;
  if (runCleanup) {
    await DB.batch(
      ["sessions", "oauth_states", "rates"].map((table) =>
        DB.prepare(
          "DELETE FROM " +
            table +
            " WHERE rowid IN (SELECT rowid FROM " +
            table +
            " WHERE until<=? LIMIT 1000)",
        ).bind(now),
      ),
    );
    await tick(e);
    console.log("CRON_FULL_TICK_OK", new Date(now).toISOString());
  } else {
    await settleAll(e);
    console.log("CRON_SETTLE_OK", new Date(now).toISOString());
  }
} finally {
  await mf.dispose();
}
