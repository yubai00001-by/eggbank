import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Miniflare } from "miniflare";
import { issue, claimCheck, api } from "./worker/api.js";
import { wrap, unwrap, rotate, nonce } from "./worker/crypto.js";
import { discord } from "./worker/discord.js";
import { pool, day, eligible, canJoin, alert } from "./worker/policy.js";
const mf = new Miniflare({
  modules: true,
  script: "export default {fetch(){return new Response()}}",
  d1Databases: ["DB"],
  compatibilityDate: "2026-05-15",
});
after(() => mf.dispose());
const DB = await mf.getD1Database("DB");
for (const f of fs
  .readdirSync("drizzle")
  .filter((x) => x.endsWith(".sql"))
  .sort())
  await DB.batch(
    fs
      .readFileSync("drizzle/" + f, "utf8")
      .split("--> statement-breakpoint")
      .map((s) => DB.prepare(s.trim())),
  );
const origin = "https://bank.invalid";
const e = {
  DB,
  APP_ORIGIN: origin,
  REQUIRED_ROLE_IDS: "active",
  DONOR_ROLE_IDS: "base",
  ADMIN_DISCORD_IDS: "admin",
  SPONSOR_DISCORD_IDS: "sponsor",
  KEY_VERSION: 1,
};
for (const k of [
  "SESSION_ENCRYPTION_SECRET",
  "SESSION_SIGNING_SECRET",
  "OAUTH_TOKEN_SECRET",
  "KEY_ENCRYPTION_SECRET",
  "KEY_FINGERPRINT_SECRET",
  "RISK_HMAC_SECRET",
  "TURNSTILE_SECRET",
  "TURNSTILE_SITE_KEY",
  "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET",
  "REQUIRED_GUILD_ID",
])
  e[k] = nonce();
import { join, settle } from "./worker/rounds.js";
test("5000 slots, 6000 applicants + 1200 retries, grouped local D1 SQL", async () => {
  const now = Date.now();
  const seed =
    "with recursive seq(i) as (select 0 union all select i+1 from seq where i<6000) ";
  await DB.batch([
    DB.prepare(
      seed +
        "insert into users(uid,verified_until,created_at) select 'u'||i,?,? from seq",
    ).bind(now + 3600000, now),
    DB.prepare(
      "insert into sessions(sid,uid,access,token,expires,checked,idle,until) select uid,uid,'[\"active\"]','',verified_until,created_at,verified_until,verified_until from users",
    ),
    DB.prepare(
      "insert into pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,full_action,duration_preset) values('big','u0','test','open',?,?,500,5000,'draw','normal')",
    ).bind(now - 5000, now + 3000000),
    DB.prepare(
      seed +
        "insert into vault(id,donor,fingerprint,ciphertext,iv,key_version,pool,slot) select 'k'||i,'u0','f'||i,'fixture','i'||i,1,'big',i from seq where i between 1 and 500",
    ),
  ]);
  let reads = [],
    writes = [],
    count = 0;
  for (let k = 0; k < 7200; k += 30) {
    const ops = [];
    const env = {
      ...e,
      DB: {
        prepare: DB.prepare.bind(DB),
        batch: async (a) => {
          ops.push(...a);
          return [{ meta: { changes: 1 } }];
        },
      },
    };
    for (let z = 0; z < 30; z++) {
      const uid = "u" + (1 + ((k + z) % 6000));
      await join(env, { uid, sid: uid }, "big", uid, "desktop", true);
    }
    const r = await DB.batch(ops);
    for (let n = 0; n < r.length; n += 5)
      if (r[n].meta.changes) {
        count++;
        const sum = (key) =>
          r.slice(n, n + 5).reduce((v, a) => v + (a.meta[key] || 0), 0);
        reads.push(sum("rows_read"));
        writes.push(sum("rows_written"));
      }
  }
  assert.equal(count, 5000);
  assert.equal(
    await DB.prepare("select count(*) n from tickets").first("n"),
    5000,
  );
  await settle(e);
  assert.equal(await DB.prepare("select count(*) n from wins").first("n"), 500);
  const avg = (a) => a.reduce((s, n) => s + n, 0) / a.length;
  console.log({
    count,
    reads: avg(reads),
    p95: reads.sort((x, y) => x - y)[4749],
    writes: avg(writes),
  });
});
