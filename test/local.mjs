import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Miniflare } from "miniflare";
import { issue, claimCheck, api } from "../worker/api.js";
import { wrap, unwrap, rotate, nonce } from "../worker/crypto.js";
import { discord, discordAvatar, defaultDiscordAvatar } from "../worker/discord.js";
import { pool, day, eligible, canJoin, alert } from "../worker/policy.js";
import { captchaPayload } from "./support/captcha.mjs";
import {
  signCronPayload,
  resolveCronUrl,
  triggerHttpCron,
} from "../cron-tick.mjs";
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
const q = (sql, ...b) => DB.prepare(sql).bind(...b);
function req(path, cookie = "", data) {
  return new Request(origin + "/bank/" + path, {
    headers: {
      origin,
      cookie,
      "x-bank": "1",
      "Content-Type": "application/json",
    },
    ...(data ? { method: "POST", body: JSON.stringify(data) } : {}),
  });
}
const cookie = (x) => x.split(";")[0],
  t = { expires_in: 3600, access_token: nonce(), refresh_token: nonce() };
let memberCalls = 0;
// The customised build replaced Cloudflare Turnstile with its own Spirit-Sigil
// puzzle. Human-proof tokens now come from /bank/captcha -> /bank/captcha/verify.
async function passToken() {
  const challengeRes = await api(req("captcha"), e, false);
  assert.equal(challengeRes.status, 200);
  const challenge = await challengeRes.json();
  const verified = await api(
    req("captcha/verify", "", captchaPayload(challenge)),
    e,
    false,
  );
  assert.equal(verified.status, 200);
  const data = await verified.json();
  assert.equal(data.verified, true, data.message);
  return data.pass_token;
}
async function login(id, roles) {
  const stub = async (url) => {
    if (url.includes("siteverify"))
      return Response.json({
        success: true,
        hostname: "bank.invalid",
        action: "login",
      });
    if (url.endsWith("/token")) return Response.json(t);
    if (url.endsWith("/member")) {
      memberCalls++;
      return Response.json({ roles, user: { id } });
    }
    if (url.endsWith("@me")) return Response.json({ id, username: "u_" + id });
    throw Error("unexpected");
  };
  const start = await api(
    req("start", "", { challenge: await passToken() }),
    e,
    false,
    stub,
  );
  const state = new URL((await start.json()).url).searchParams.get("state");
  const callback = req(
    "callback?code=test&state=" + state,
    cookie(start.headers.get("set-cookie")),
  );
  const result = await api(callback, e, false, stub);
  assert.equal(result.status, 303);
  assert.equal(
    (await api(callback, e, false, stub)).headers.get("set-cookie"),
    null,
  );
  return result.headers.get("set-cookie");
}
test("OAuth denial, no records, one-use state, split roles, production mock off", async () => {
  assert.equal(await login("denied", []), null);
  for (const table of ["users", "sessions"])
    assert.equal(
      await DB.prepare("SELECT count(*) n FROM " + table).first("n"),
      0,
    );
  assert.equal((await api(req("mock", "", { role: "admin" }), e)).status, 404);
  for (const [id, roles, expected] of [
    ["donor", ["base"], ["donor"]],
    ["member", ["active"], ["member"]],
    ["both", ["base", "active"], ["member", "donor"]],
    ["admin", [], ["admin", "donor"]],
    ["admin", ["active"], ["member", "admin", "donor"]],
  ]) {
    const full = await login(id, roles);
    assert.match(full, /HttpOnly; SameSite=Lax; Max-Age=432000; Secure/);
    const c = cookie(full);
    for (const k of ["admin", "sponsor", "member", "donor"])
      assert.equal(
        (await api(req("probe/" + k, c, {}), e)).status,
        expected.includes(k) ? 200 : 403,
      );
  }
  // Role-less admin still records Discord identity on callback, and idle TTL < session TTL
  const adminId = await q("SELECT detail FROM events WHERE id='identity:admin'").first("detail");
  assert.equal(JSON.parse(adminId).name, "u_admin");
  assert.equal(JSON.parse(adminId).username, "u_admin");
  assert.equal(JSON.parse(adminId).avatar, null);

  // Periodic role refresh check() automatically backfills @username & guild nick for existing sessions without re-login
  const refreshCookie = cookie(await login("legacy_u", ["active"]));
  await q(
    "INSERT OR REPLACE INTO events VALUES('identity:legacy_u','legacy_u','identity','',?,?)",
    JSON.stringify({ name: "重名昵称", avatar: null }),
    Date.now(),
  ).run();
  await q("UPDATE sessions SET checked=0 WHERE uid='legacy_u'").run();
  const probeRes = await api(
    req("probe/member", refreshCookie, {}),
    e,
    false,
    async () =>
      Response.json({
        roles: ["active"],
        nick: "服务器群名片",
        user: {
          id: "legacy_u",
          username: "unique_handle_99",
          global_name: "重名昵称",
        },
      }),
  );
  assert.equal(probeRes.status, 200);
  const backfilled = JSON.parse(
    await q("SELECT detail FROM events WHERE id='identity:legacy_u'").first(
      "detail",
    ),
  );
  assert.equal(backfilled.name, "重名昵称");
  assert.equal(backfilled.username, "unique_handle_99");
  assert.equal(backfilled.nick, "服务器群名片");
  // Numeric Discord snowflake without custom avatar records official default avatar URL
  const sf = "123456789012345678";
  await login(sf, ["active"]);
  const sfId = await q("SELECT detail FROM events WHERE id=?", "identity:" + sf).first("detail");
  assert.equal(
    JSON.parse(sfId).avatar,
    "https://cdn.discordapp.com/embed/avatars/" + Number((BigInt(sf) >> 22n) % 6n) + ".png",
  );
  assert.equal(
    discordAvatar({ id: sf, avatar: "a_deadbeef" }),
    "https://cdn.discordapp.com/avatars/" + sf + "/a_deadbeef.png",
  );
  assert.equal(
    defaultDiscordAvatar(sf, "1234"),
    "https://cdn.discordapp.com/embed/avatars/4.png",
  );
  const adminSess = await q("SELECT idle, until FROM sessions WHERE uid='admin' ORDER BY until DESC LIMIT 1").first();
  assert.ok(adminSess.idle < adminSess.until);
  // HTTP-layer routing check for new super-admin actions (15-char name, privileged check, non-admin 403)
  const adminC = cookie(await login("admin", ["active"]));
  const memC = cookie(await login("member", ["active"]));
  assert.equal(
    (await api(req("round", adminC, { action: "admin_ledger" }), e)).status,
    200,
  );
  assert.equal(
    (await api(req("round", adminC, { action: "admin_logs" }), e)).status,
    200,
  );
  assert.equal(
    (await api(req("round", adminC, { action: "admin_edit_pool", id: "missing" }), e)).status,
    404,
  );
  assert.equal(
    (await api(req("round", memC, { action: "admin_ledger" }), e)).status,
    403,
  );
  assert.equal(
    (await api(req("round", memC, { action: "ban_user", who: "donor" }), e)).status,
    403,
  );
});
test("role expiry and logout", async () => {
  const c = cookie(await login("lost", ["active"]));
  await q("UPDATE sessions SET checked=0 WHERE uid=?", "lost").run();
  const r = await api(req("probe/member", c, {}), e, false, async () =>
    Response.json({ roles: [] }),
  );
  assert.equal(r.status, 403);
  await api(req("logout", c, {}), e);
  assert.equal((await api(req("me", c), e)).status, 401);
});
test("429 retry-after and bounded fallback", async () => {
  let attempts = 0;
  const x = await discord(
    "test",
    {},
    async () =>
      ++attempts === 1
        ? Response.json({ retry_after: 0.1 }, { status: 429 })
        : Response.json({ ok: true }),
    async (ms) => assert.ok(ms >= 100),
  );
  assert.ok(x.ok);
  assert.equal(attempts, 2);
  await assert.rejects(
    discord("test", {}, async () =>
      Response.json({ retry_after: 30 }, { status: 429 }),
    ),
    { status: 429, retry: 30 },
  );
});
test("500 unique signed sessions + 500 encrypted allocations, no Discord member requests", async () => {
  const before = memberCalls;
  const rawFetch = globalThis.fetch;
  let outbound = 0;
  const cookies = [];
  await DB.prepare(
    "INSERT INTO pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,full_action,duration_preset) VALUES('test','donor','fixture','settled',0,60000,500,500,'draw','flash')",
  ).run();
  for (let start = 1; start <= 500; start += 20) {
    await Promise.all(
      Array.from({ length: 20 }, async (_, offset) => {
        const i = start + offset;
        const uid = "fixture" + i;
        cookies[i - 1] = cookie(await issue(e, uid, ["active"], t));
        const a = await wrap(e, "a" + i, "donor", "TEST-ONLY-" + i);
        await DB.batch([
          q(
            "INSERT INTO tickets VALUES('test',?,?,0)",
            uid,
            String(i).padStart(48, "0"),
          ),
          q(
            "INSERT INTO vault(id,donor,fingerprint,ciphertext,iv,key_version,pool,slot,winner) VALUES(?,'donor',?,?,?,1,'test',?,?)",
            a.id,
            a.fingerprint,
            a.ciphertext,
            a.iv,
            i,
            uid,
          ),
        ]);
      }),
    );
  }
  assert.equal(new Set(cookies).size, 500);
  await DB.prepare("UPDATE sessions SET checked=0").run();
  globalThis.fetch = async (...args) => {
    if (String(args[0]).includes("discord.com")) outbound++;
    return rawFetch(...args);
  };
  try {
    const ok = await Promise.all(
      cookies.map((c, i) => claimCheck(e, req("claim", c), "a" + (i + 1))),
    );
    assert.equal(ok.filter(Boolean).length, 500);
    assert.equal(memberCalls - before + outbound, 0);
    await assert.rejects(claimCheck(e, req("claim", cookies[1]), "a1"), {
      status: 403,
    });
  } finally {
    globalThis.fetch = rawFetch;
  }
});
test("existing allocation after loss grants only claim access", async () => {
  const c = cookie(await login("fixture1", []));
  assert.ok(await claimCheck(e, req("claim", c), "a1"));
  assert.equal((await api(req("probe/member", c, {}), e)).status, 403);
  assert.equal((await api(req("probe/donor", c, {}), e)).status, 403);
});
test("AES-GCM rotation, stable fingerprint, old key retirement and wrong context", async () => {
  const get = () => q("SELECT * FROM vault WHERE id=?", "a1").first();
  const old = await get(),
    next = {
      ...e,
      KEY_VERSION: 2,
      KEY_ENCRYPTION_SECRET: nonce(),
      OLD_KEYS_JSON: JSON.stringify({ 1: e.KEY_ENCRYPTION_SECRET }),
    };
  assert.equal(await unwrap(e, old), "TEST-ONLY-1");
  assert.ok(await rotate(next, "a1"));
  assert.equal(await rotate(next, "a1"), false);
  const a = await get();
  assert.notEqual(a.iv, old.iv);
  assert.equal(a.fingerprint, old.fingerprint);
  assert.equal(
    await unwrap({ ...next, OLD_KEYS_JSON: "{}" }, a),
    "TEST-ONLY-1",
  );
  await assert.rejects(unwrap(next, { ...a, id: "different" }));
  await assert.rejects(unwrap({ ...next, KEY_ENCRYPTION_SECRET: nonce() }, a));

  // Salted / shared vault keys (fpSalt non-empty) also rotate cleanly while keeping fingerprint intact
  const salted = await wrap(e, "a_shared", "donor", "TEST-SHARED-1", "share:1:salt123");
  await q(
    "INSERT INTO vault(id,donor,fingerprint,ciphertext,iv,key_version) VALUES(?,'donor',?,?,?,1)",
    salted.id,
    salted.fingerprint,
    salted.ciphertext,
    salted.iv,
  ).run();
  assert.ok(await rotate(next, "a_shared"));
  const afterSalted = await q("SELECT * FROM vault WHERE id=?", "a_shared").first();
  assert.equal(afterSalted.key_version, 2);
  assert.equal(afterSalted.fingerprint, salted.fingerprint);
  assert.equal(await unwrap({ ...next, OLD_KEYS_JSON: "{}" }, afterSalted), "TEST-SHARED-1");
});
test("UTC+8 midnight, no forced skip, pool rules, webhook whitelist", async () => {
  const midnight = Date.UTC(2026, 11, 24, 16);
  assert.notEqual(day(midnight - 1), day(midnight));
  assert.ok(!eligible(midnight, midnight - 1, 0));
  assert.ok(eligible(midnight, midnight - 3600000, 1));
  assert.ok(!eligible(midnight, null, 2));
  assert.deepEqual([3, 4, 20].map(pool), ["flash", "normal", "tea"]);
  assert.ok(!canJoin({ member: true, uid: "me" }, "me"));
  for (const type of ["blocked", "half", "day"])
    assert.ok(
      await alert(
        { DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/placeholder" },
        type,
        async (url, o) => {
          assert.deepEqual(JSON.parse(o.body).allowed_mentions.parse, []);
          return new Response();
        },
      ),
    );
});
test("login-only Turnstile default, opt-in TURNSTILE_ROUND_ACTIONS, and claimed state", async () => {
  const defaultCfg = await (await api(req("config"), e, false)).json();
  assert.deepEqual(defaultCfg.roundVerify, []);

  const strictEnv = { ...e, TURNSTILE_ROUND_ACTIONS: "join, bogus" };
  const strictCfg = await (await api(req("config"), strictEnv, false)).json();
  assert.deepEqual(strictCfg.roundVerify, ["join"]);

  const c = cookie(await login("fixture2", []));
  const before = await (
    await api(req("round", c, { action: "list" }), e, false)
  ).json();
  assert.equal(before.rows[0].claimed, 0);

  // Logged-in claim succeeds without Turnstile token by default
  const claimRes = await api(
    req("round", c, { action: "claim", id: "a2" }),
    e,
    false,
  );
  assert.equal(claimRes.status, 200);
  const after = await (
    await api(req("round", c, { action: "list" }), e, false)
  ).json();
  assert.equal(after.rows[0].claimed, 1);

  // Opt-in TURNSTILE_ROUND_ACTIONS enforces Turnstile on specified actions only
  const memberCookie = cookie(await login("ts_member", ["active"]));
  const blockedJoin = await api(
    req("round", memberCookie, { action: "join", id: "nonexistent" }),
    strictEnv,
    false,
    async () => Response.json({ success: false }),
  );
  assert.equal(blockedJoin.status, 403);
  const blockedBody = await blockedJoin.json();
  assert.equal(blockedBody.verifyRequired, true);
  assert.equal(blockedBody.verifyAction, "bank");

  // Passive list does NOT extend session idle TTL
  const idleBefore = (
    await q("SELECT idle FROM sessions WHERE uid=?", "ts_member").first("idle")
  );
  await q("UPDATE sessions SET idle=? WHERE uid=?", Date.now() + 600000, "ts_member").run();
  const shortIdle = await q("SELECT idle FROM sessions WHERE uid=?", "ts_member").first("idle");
  assert.equal(
    (await api(req("round", memberCookie, { action: "list" }), e, false)).status,
    200,
  );
  assert.equal(
    await q("SELECT idle FROM sessions WHERE uid=?", "ts_member").first("idle"),
    shortIdle,
  );
  await q("UPDATE sessions SET idle=? WHERE uid=?", idleBefore, "ts_member").run();

  // Smart >1h session join verification: stale session gets verifyRequired, valid token refreshes human_until
  const staleNow = Date.now();
  await q(
    "UPDATE sessions SET human_until=?, until=? WHERE uid=?",
    staleNow - 1000,
    staleNow + 20000000,
    "ts_member",
  ).run();
  const staleJoin = await api(
    req("round", memberCookie, { action: "join", id: "nonexistent" }),
    e,
    false,
  );
  assert.equal(staleJoin.status, 403);
  assert.equal((await staleJoin.json()).verifyRequired, true);

  const verifiedJoin = await api(
    req("round", memberCookie, {
      action: "join",
      id: "nonexistent",
      challenge: await passToken(),
    }),
    e,
    false,
  );
  // Passes Turnstile and reaches business logic (409 pool not open) + refreshes human_until
  assert.equal(verifiedJoin.status, 409);
  const refreshedHumanUntil = await q(
    "SELECT human_until FROM sessions WHERE uid=?",
    "ts_member",
  ).first("human_until");
  assert.ok(refreshedHumanUntil > Date.now() + 3000000);

  // Atomic GET /bank/boot returns config + me + data in 1 round trip (guest, member, claimOnly)
  const guestBoot = await (await api(req("boot"), e, false)).json();
  assert.equal(guestBoot.me, null);
  assert.equal(guestBoot.config.site, "spirit");
  assert.ok(Array.isArray(guestBoot.data.rows));
  assert.ok(guestBoot.data.garden);

  const memberBoot = await (
    await api(req("boot", memberCookie), e, false)
  ).json();
  assert.equal(memberBoot.me.member, true);
  assert.equal(memberBoot.me.claimOnly, false);
  assert.ok(memberBoot.data.now > 0);
  assert.ok(memberBoot.data.garden);

  const claimBoot = await (await api(req("boot", c), e, false)).json();
  assert.equal(claimBoot.me.claimOnly, true);
  assert.equal(claimBoot.data.garden, undefined);
  assert.equal(claimBoot.data.rows[0].claimed, 1);

  // del_comment routes cleanly through POST /bank/round -> garden.interact()
  const nowDel = Date.now();
  await q(
    "INSERT INTO pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,full_action,duration_preset,rules_json) VALUES('p_del','donor','deltest','open',?,?,1,5,'lock','normal','{\"comments\":1,\"screen\":1}')",
    nowDel - 1000,
    nowDel + 600000,
  ).run();
  const commentRes = await api(
    req("round", memberCookie, {
      action: "comment",
      id: "p_del",
      text: "即将删除的留言",
      share: false,
    }),
    e,
    false,
  );
  assert.equal(commentRes.status, 200);
  const cid = await q("SELECT id FROM comments WHERE pool='p_del'").first("id");
  assert.ok(cid);
  const delRes = await api(
    req("round", memberCookie, { action: "del_comment", id: "p_del", mid: cid }),
    e,
    false,
  );
  assert.equal(delRes.status, 200);
  assert.equal(
    await q("SELECT count(*) n FROM comments WHERE id=?", cid).first("n"),
    0,
  );
});

test("POST /bank/cron HMAC auth, 60s window, replay rejection, loopback BANK_CRON_URL, and cleanup+settle", async () => {
  const cronPost = (url, body, sig) =>
    api(
      new Request(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(sig ? { "x-bank-cron-sig": sig } : {}),
        },
        body: JSON.stringify(body),
      }),
      e,
      false,
    );

  const now = Date.now();
  // 1) Missing signature -> 401
  assert.equal(
    (await cronPost(origin + "/bank/cron", { ts: now, nonce: nonce(16) }, ""))
      .status,
    401,
  );
  // 2) Bad signature -> 401
  assert.equal(
    (
      await cronPost(
        origin + "/bank/cron",
        { ts: now, nonce: nonce(16), mode: "settle" },
        "bad_sig_000000000000000000000000000000000000",
      )
    ).status,
    401,
  );
  // 3) Expired timestamp (>60s old and >60s in future) -> 401
  const oldSigned = signCronPayload(
    e.SESSION_SIGNING_SECRET,
    now - 65000,
    nonce(18),
    "settle",
  );
  assert.equal(
    (
      await cronPost(
        origin + "/bank/cron",
        { ts: oldSigned.ts, nonce: oldSigned.nonce, mode: oldSigned.mode },
        oldSigned.sig,
      )
    ).status,
    401,
  );
  const futureSigned = signCronPayload(
    e.SESSION_SIGNING_SECRET,
    now + 65000,
    nonce(18),
    "settle",
  );
  assert.equal(
    (
      await cronPost(
        origin + "/bank/cron",
        {
          ts: futureSigned.ts,
          nonce: futureSigned.nonce,
          mode: futureSigned.mode,
        },
        futureSigned.sig,
      )
    ).status,
    401,
  );

  // 4) Valid signature works over loopback BANK_CRON_URL (http://127.0.0.1:8787/bank/cron) AND rejects replay
  assert.equal(
    resolveCronUrl({
      APP_ORIGIN: origin,
      BANK_CRON_URL: "http://127.0.0.1:8787/bank/cron",
    }),
    "http://127.0.0.1:8787/bank/cron",
  );
  assert.equal(resolveCronUrl({ APP_ORIGIN: origin + "/" }), origin + "/bank/cron");

  const validSigned = signCronPayload(
    e.SESSION_SIGNING_SECRET,
    now,
    nonce(18),
    "settle",
  );
  const firstRun = await cronPost(
    "http://127.0.0.1:8787/bank/cron",
    { ts: validSigned.ts, nonce: validSigned.nonce, mode: validSigned.mode },
    validSigned.sig,
  );
  assert.equal(firstRun.status, 200);
  const firstBody = await firstRun.json();
  assert.equal(firstBody.ok, true);
  assert.equal(firstBody.kind, "settle");

  // Replaying the exact same signed request within 60s -> 409
  const replayRun = await cronPost(
    "http://127.0.0.1:8787/bank/cron",
    { ts: validSigned.ts, nonce: validSigned.nonce, mode: validSigned.mode },
    validSigned.sig,
  );
  assert.equal(replayRun.status, 409);

  // 5) End-to-end triggerHttpCron settles due pool and cleans expired state rows in main process
  await q(
    "INSERT OR IGNORE INTO users(uid,verified_until,created_at) VALUES('cron_d',0,0),('cron_w',0,0)",
  ).run();
  await q(
    "INSERT INTO oauth_states VALUES('expired_cron_state',?)",
    now - 5000,
  ).run();
  await q(
    "INSERT INTO pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,current_count,full_action,duration_preset) VALUES('p_cron','cron_d','cron_pool','open',?,?,1,5,1,'lock','flash')",
    now - 120000,
    now - 1000,
  ).run();
  const asset = await wrap(e, "v_cron", "cron_d", "TEST-CRON-KEY");
  await q(
    "INSERT INTO vault(id,donor,fingerprint,ciphertext,iv,key_version,pool,slot) VALUES(?,?,?,?,?,?,?,1)",
    asset.id,
    asset.donor,
    asset.fingerprint,
    asset.ciphertext,
    asset.iv,
    asset.key_version,
    "p_cron",
  ).run();
  await q(
    "INSERT INTO tickets(pool,uid,lot,joined_at) VALUES('p_cron','cron_w',?,?)",
    "a".repeat(48),
    now - 50000,
  ).run();

  const cronOut = await triggerHttpCron(
    {
      APP_ORIGIN: origin,
      BANK_CRON_URL: "http://127.0.0.1:8787/bank/cron",
      SESSION_SIGNING_SECRET: e.SESSION_SIGNING_SECRET,
    },
    {
      now: Date.now(),
      mode: "cleanup",
      send: (url, init) => api(new Request(url, init), e, false),
    },
  );
  assert.equal(cronOut.ok, true);
  assert.equal(cronOut.kind, "full_tick");
  assert.equal(
    await q("SELECT status FROM pools WHERE id='p_cron'").first("status"),
    "settled",
  );
  assert.equal(
    await q("SELECT winner FROM vault WHERE id='v_cron'").first("winner"),
    "cron_w",
  );
  assert.equal(
    await q(
      "SELECT count(*) n FROM oauth_states WHERE digest='expired_cron_state'",
    ).first("n"),
    0,
  );
});
