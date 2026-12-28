import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Miniflare } from "miniflare";
import { issue, claimCheck, api } from "../worker/api.js";
import { wrap, unwrap, rotate, nonce } from "../worker/crypto.js";
import { discord } from "../worker/discord.js";
import { pool, day, eligible, canJoin, alert } from "../worker/policy.js";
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
import { business, settle, tick } from "../worker/rounds.js";
const q3 = (s, ...a) => DB.prepare(s).bind(...a);
async function user(uid, access, p) {
  await issue(e, uid, access, { expires_in: 600 }, true);
  const s = await q3("select * from sessions where uid=?", uid).first();
  return (action, b = {}) =>
    business(e, s, p, { ...b, action }, true, new Request(origin));
}
test("round lifecycle, undo, freeze, split, limits, recycle", async () => {
  const donor = await user("d", ["base", "active"], {
      donor: true,
      member: true,
    }),
    admin = await user("admin", ["active"], { admin: true }),
    m = await user("m", ["active"], { member: true });
  await donor("donate", {
    title: "one",
    kind: "tea",
    codes: "TEST-foo",
    baseUrl: "https://api.example.com/v1",
    models: "demo",
    usageCount: "10次",
    expireLabel: "7天",
    validity: "7天",
    instructions: "仅测试",
    fixed: 1,
    full: "draw",
  });
  const id = (await admin("list")).rows[0].id;
  const tally = async (expected) => {
    const { donated, waiting, queued, awarded, claimed, returned } = (
      await admin("list")
    ).stats;
    assert.deepEqual(
      [donated, waiting, queued, awarded - claimed, claimed, returned],
      expected,
    );
  };
  // Customised build: the first tea-egg donation publishes immediately as the
  // shared pool (no approval step); other pool types wait in 鸡蛋留存处.
  await tally([1, 0, 1, 0, 0, 0]);
  if (
    (await q3("select duration_preset from pools where id=?", id).first(
      "duration_preset",
    )) === "slow"
  )
      await q3(
        "update pools set max_participants=case when title like 'one%' then 1 else 5 end where id=?",
        id,
      ).run();
  await assert.rejects(donor("join", { id }));
  await m("join", { id });
  await Promise.all([settle(e), settle(e)]);
  const a = (await m("list")).rows.find((r) => r.id === id);
  assert.ok(a.prize);
  await tally([1, 0, 0, 1, 0, 0]);
  await assert.rejects(donor("claim", { id: a.prize }));
  assert.ok(!JSON.stringify(await admin("list")).includes("api.example.com"));
  const received = await m("claim", { id: a.prize });
  assert.equal(received.plain, "TEST-foo");
  assert.deepEqual(received.info, {
    baseUrl: "https://api.example.com/v1",
    models: "demo",
    validity: "7天",
    instructions: "仅测试",
  });
  await m("claim", { id: a.prize });
  await tally([1, 0, 0, 0, 1, 0]);
  await m("feedback", { id: a.prize, value: "ok" });
  await donor("donate", {
    title: "two",
    codes: "TEST-bar\nTEST-baz",
    baseUrl: "https://example.org/v1",
    models: "demo",
    usageCount: "10次",
    expireLabel: "7天",
    direct: true,
    parts: 2,
  });
  const ids = (await donor("list")).rows
    .filter((r) => r.title.startsWith("two"))
    .map((r) => r.id);
  assert.equal(ids.length, 2);
  // Non-tea donations land in 鸡蛋留存处 and need a manual release by the donor or admin.
  await admin("approve", { id: ids[0] });
  await admin("approve", { id: ids[1] });
  await assert.rejects(m("join", { id: ids[1] }), /冷却/);
  await donor("pause", { id: ids[1] });
  await donor("resume", { id: ids[1] });
  await admin("freeze", { id: ids[1], reason: "test" });
  await assert.rejects(donor("withdraw", { id: ids[1] }));
  await admin("restore", { id: ids[1] });
  await donor("withdraw", { id: ids[1] });
  const assets = (await donor("list")).inventory;
  assert.equal(assets.length, 1);
  await tally([3, 0, 1, 0, 1, 1]);
  await donor("donate", {
    title: "reuse",
    reuse: assets.map((x) => x.id),
    modelItems: [{ model: "demo", usage: "10次" }],
    expireLabel: "7天",
    direct: true,
    kind: "tea",
  });
  assert.equal((await donor("list")).inventory.length, 0);
  await tally([3, 0, 2, 0, 1, 0]);
  await donor("withdraw", {
    id: (await donor("list")).rows.find((x) => x.title.startsWith("reuse")).id,
  });
  await tick(e);
});
test("same cutoff ordered substitution and daily third excluded; no forced skip", async () => {
  const t = Date.UTC(2025, 11, 14, 1);
  await DB.batch(
    ["x1", "x2", "x3", "x4"].map((uid) =>
      q3("insert into users(uid,verified_until,created_at) values(?,0,0)", uid),
    ),
  );
  for (const [i, h] of [0, 0, 1, 2].entries()) {
    const id = "past" + i,
      end = t + h * 3600000;
    await DB.batch([
      q3(
        "insert into pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,current_count,full_action,duration_preset) values(?,'d','fixture','open',?,?,1,4,4,'lock','flash')",
        id,
        end - 60000,
        end,
      ),
      q3(
        "insert into vault(id,donor,fingerprint,ciphertext,iv,key_version,pool,slot) values(?,'d',?,'fixture',?,1,?,1)",
        id,
        id,
        id,
        id,
      ),
      ...["x1", "x2", "x3", "x4"].map((uid, j) =>
        q3(
          "insert into tickets values(?,?,?,?)",
          id,
          uid,
          String(j).padStart(48, "0"),
          end - 1000,
        ),
      ),
    ]);
  }
  for (let i = 0; i < 4; i++) await settle(e);
  assert.deepEqual(
    (
      await DB.prepare(
        "select winner from allocations where pool like 'past%' order by pool",
      ).all()
    ).results.map((a) => a.winner),
    ["x1", "x2", "x1", "x2"],
  );
});
test("parallel applicants and retries; closed winner restriction, appeal and release", async () => {
  const admin = await user("chief", ["active"], { admin: true });
  const donor = await user("submitter", ["base"], { donor: true });
  const people = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      user("p" + i, ["active"], { member: true }),
    ),
  );
  await donor("donate", {
    title: "mass",
    kind: "tea",
    codes: "TEST-mass",
    baseUrl: "https://example.org/v1",
    models: "demo",
    usageCount: "10次",
    expireLabel: "7天",
    full: "draw",
    fixed: 5,
  });
  const id = await DB.prepare(
    "select id from pools where title like 'mass%'",
  ).first("id");
  if (
    (await q3("select duration_preset from pools where id=?", id).first(
      "duration_preset",
    )) === "slow"
  )
      await q3(
        "update pools set max_participants=case when title like 'one%' then 1 else 5 end where id=?",
        id,
      ).run();
  await Promise.allSettled(
    [...people, ...people].map((m) => m("join", { id })),
  );
  await settle(e);
  assert.equal(
    await q3("select count(*) n from tickets where pool=?", id).first("n"),
    5,
  );
  const a = await q3("select * from vault where pool=?", id).first();
  const person = people[+a.winner.slice(1)];
  await q3(
    "insert into reviews values(?,?,'watch','test',?)",
    a.winner,
    id,
    Date.now(),
  ).run();
  await admin("hold", { id, who: a.winner });
  await assert.rejects(person("claim", { id: a.id }));
  await person("appeal", { id, reason: "校园网" });
  await admin("release", { id, who: a.winner });
  assert.equal((await person("claim", { id: a.id })).plain, "TEST-mass");
});
import { garden, interact } from "../worker/garden.js";
test("public whitelist, registered participant, consent, pinned hearts, withdrawal, private site", async () => {
  const session = (uid) => ({ uid }),
    person = { member: true };
  const admin = await user("host", ["active"], { admin: true });
  const donor = await user("farmer", ["base"], { donor: true });
  const player = await user("player", ["active"], person);
  await donor("donate", {
    title: "garden",
    codes: "TEST-garden",
    baseUrl: "https://example.org/v1",
    models: "demo",
    usageCount: "10次",
    expireLabel: "7天",
    privacy: "named",
    alias: "Sun",
    honor: true,
    screen: true,
  });
  const id = await DB.prepare(
    "select id from pools where title like 'garden%'",
  ).first("id");
  await admin("approve", { id });
  if (
    (await q3("select duration_preset from pools where id=?", id).first(
      "duration_preset",
    )) === "slow"
  )
    await q3(
      "update pools set max_participants=case when title='one' then 1 else 5 end where id=?",
      id,
    ).run();
  const note = (uid, text, share) =>
    interact(e, session(uid), person, { action: "comment", id, text, share });
  // Non-members / claimOnly users still cannot comment
  await assert.rejects(
    interact(e, session("outsider"), { claimOnly: true }, {
      action: "comment",
      id,
      text: "blocked",
      share: false,
    }),
    { status: 403 },
  );
  // Community members can thank donor even WITHOUT joining the pool first
  await note("player", "private\nline2", false);
  await note("player", "public", true);
  const pub = await garden(e);
  assert.equal(pub.feed[0].text, "public");
  assert.equal(pub.wall[0].thanks, 1);
  assert.ok(
    !JSON.stringify(pub).includes("TEST-garden") &&
      !JSON.stringify(pub).includes("private") &&
      !JSON.stringify(pub).includes("player"),
  );
  const mid = (await garden(e, session("player"), [id])).threads.find(
    (x) => x.share,
  ).id;
  const act = (uid, action) =>
    interact(e, session(uid), person, { action, id, mid });
  await assert.rejects(act("player", "pin"));
  await act("farmer", "pin");
  await act("farmer", "like");
  await assert.rejects(act("player", "like"));
  await act("player", "unshare");
  assert.equal((await garden(e)).feed.length, 0);
  await act("farmer", "hide");
  await note("player", "last", true);
  await assert.rejects(note("player", "extra", true));
  await admin("setting", { name: "visibility", value: "1" });
  assert.equal((await garden(e)).showcase.length, 0);
  assert.equal((await garden(e, session("player"))).feed.length, 1);
});
test("shared tea, race, withdrawal, elapsed short ticket", async () => {
  await q3("insert or replace into settings values('pool_mutex','1')").run();
  const a = await user("t1", ["base"], { donor: true }),
    b = await user("t2", ["base"], { donor: true }),
    admin = await user("ta", ["active"], { admin: true }),
    m = await user("tm", ["active"], { member: true });
  async function give(f, title, kind = "tea") {
    await f("donate", {
      codes: "TEST-" + title,
      title,
      kind,
      baseUrl: "https://example.org/" + title,
      models: "demo",
      usageCount: "10次",
      expireLabel: "7天",
    });
    const id = await q3("select id from pools where title like ? || '%'", title).first(
      "id",
    );
    if (kind !== "tea") await admin("approve", { id });
    return id;
  }
  const id = await give(a, "tea1");
  await give(b, "tea2");
  const pool = () => q3("select * from pools where id=?", id).first();
  assert.equal((await pool()).key_count, 2);
  assert.equal((await pool()).max_participants, 100);
  assert.equal((await pool()).draw_at - (await pool()).opens_at, 18000000);
  await a("withdraw", { id });
  assert.equal((await pool()).donor, "t2");
  await give(a, "tea3");
  const flash = await give(a, "fast", "flash");
  assert.equal(
    await q3("select draw_at-opens_at as d from pools where id=?", flash).first(
      "d",
    ),
    60000,
  );
  const race = await Promise.allSettled([
    m("join", { id: flash }),
    m("join", { id }),
  ]);
  assert.equal(race.filter((x) => x.status === "fulfilled").length, 1);
  const player = await user("m43", ["active"], { member: true });
  await player("join", { id: flash });
  await q3("update pools set status='settled' where id=?", flash).run();
  await assert.rejects(player("join", { id }), /互斥/);
  const t = await user("m44", ["active"], { member: true });
  await t("join", { id });
  const normal = await give(a, "nn", "normal");
  assert.equal(
    await q3(
      "select draw_at-opens_at as d from pools where id=?",
      normal,
    ).first("d"),
    180000,
  );
  assert.equal((await t("list")).rows.find((x) => x.id === normal).conflict, 1);
  await assert.rejects(t("join", { id: normal }), /互斥/);
  await q3(
    "update pools set opens_at=opens_at-18001000,draw_at=draw_at-18001000 where id=?",
    id,
  ).run();
  await settle(e);
  assert.equal((await pool()).status, "settled");
  const win = (await t("list")).rows.find((r) => r.id === id);
  assert.ok(win.prize);
  const prize = await t("claim", { id: win.prize });
  assert.equal(
    prize.info.baseUrl,
    "https://example.org/" + prize.plain.slice(5),
  );
  await q3("delete from settings where name='pool_mutex'").run();
});
test("admin console: live rules, draw_now, admin donate, kick, admin_data", async () => {
  const admin = await user("adm_boss", ["base", "active"], {
    admin: true,
    donor: true,
    member: true,
  });
  const m = await user("adm_mem", ["active"], { member: true });

  // Non-admin rejected from admin_data / rules / kick
  await assert.rejects(m("admin_data"), { status: 403 });
  await assert.rejects(m("kick", { who: "adm_boss" }), { status: 403 });

  // Update live rules: disable cooldown & mutex, enable short full_action=draw, mult=3
  await admin("rules", {
    dailyLimit: 5,
    cooldown: 0,
    shortFullAction: "draw",
    poolMutex: false,
    flashMin: 2,
    normalMin: 4,
    shortMult: 3,
    teaMin: 60,
    teaCap: 50,
  });
  const listAfterRules = await admin("list");
  assert.equal(listAfterRules.rules.dailyLimit, 5);
  assert.equal(listAfterRules.rules.cooldown, 0);
  assert.equal(listAfterRules.rules.shortFullAction, "draw");
  assert.equal(listAfterRules.rules.poolMutex, false);

  // Admin can directly publish without pre-existing trusted profile
  await admin("donate", {
    title: "adm_direct",
    kind: "flash",
    codes: "TEST-adm-direct",
    baseUrl: "https://example.org/adm",
    models: "demo",
    usageCount: "10次",
    expireLabel: "7天",
    direct: true,
  });
  const reviewRow = (await admin("list")).rows.find(
    (r) => r.title.startsWith("adm_direct"),
  );
  assert.equal(reviewRow.status, "review");
  // Admin donations also wait in 鸡蛋留存处 until manually released.
  await admin("approve", { id: reviewRow.id });
  const poolRow = (await admin("list")).rows.find(
    (r) => r.id === reviewRow.id,
  );
  assert.equal(poolRow.status, "scheduled");
  assert.equal(poolRow.full_action, "draw");
  assert.equal(poolRow.max_participants, 3);
  assert.equal(poolRow.draw_at - poolRow.opens_at, 120000);

  // Member joins, then admin triggers draw_now immediately
  await m("join", { id: poolRow.id });
  await admin("draw_now", { id: poolRow.id });
  const settledRow = (await m("list")).rows.find((r) => r.id === poolRow.id);
  assert.equal(settledRow.status, "settled");
  assert.ok(settledRow.prize);

  // Admin data lists users and audit logs cleanly
  const ad = await admin("admin_data", { query: "adm_mem" });
  assert.equal(ad.users.length, 1);
  assert.equal(ad.users[0].uid, "adm_mem");
  assert.ok(ad.logs.some((l) => l.kind === "draw_now"));
  assert.ok(ad.logs.some((l) => l.kind === "rules"));

  // Kick deletes target sessions & blocks kicking self
  await assert.rejects(admin("kick", { who: "adm_boss" }), { status: 403 });
  await admin("kick", { who: "adm_mem" });
  assert.equal(
    await q3("select count(*) n from sessions where uid=?", "adm_mem").first(
      "n",
    ),
    0,
  );
});
test("key auto-verification is capped and keeps outgoing requests within Worker limits", async () => {
  await user("vk_donor", ["base"], { donor: true });
  const s = await q3("select * from sessions where uid=?", "vk_donor").first();
  const codes = Array.from({ length: 45 }, (_, i) => "vk-test-" + i).join("\n");
  const rawFetch = globalThis.fetch;
  let calls = 0,
    inFlight = 0,
    maxInFlight = 0;
  globalThis.fetch = async () => {
    calls++;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    return Response.json({ data: [{ id: "demo" }] });
  };
  try {
    const res = await business(
      e,
      s,
      { donor: true },
      {
        action: "donate",
        title: "vk",
        kind: "normal",
        codes,
        baseUrl: "https://api.example.com/v1",
        models: "demo",
        usageCount: "1次",
        expireLabel: "7天",
      },
      false,
      new Request(origin),
    );
    assert.match(res.msg, /已自动校验前 20 枚，其余 25 枚未校验/);
  } finally {
    globalThis.fetch = rawFetch;
  }
  // One request per key here, capped at 20, never more than 6 in flight.
  assert.equal(calls, 20);
  assert.ok(maxInFlight <= 6, `max in-flight ${maxInFlight}`);
  // Every submitted key is still accepted into 鸡蛋留存处.
  const poolId = await q3(
    "select id from pools where title like 'vk · %'",
  ).first("id");
  assert.equal(
    await q3("select count(*) n from vault where pool=?", poolId).first("n"),
    45,
  );

  // VERIFY_KEY_LIMIT=0 turns the automatic check off entirely.
  let offCalls = 0;
  globalThis.fetch = async () => {
    offCalls++;
    return Response.json({ data: [] });
  };
  try {
    const res = await business(
      { ...e, VERIFY_KEY_LIMIT: "0" },
      s,
      { donor: true },
      {
        action: "donate",
        title: "vkm",
        kind: "normal",
        codes: "vkm-test-1\nvkm-test-2",
        baseUrl: "https://api.example.com/v1",
        models: "demo",
        usageCount: "1次",
        expireLabel: "7天",
      },
      false,
      new Request(origin),
    );
    assert.match(res.msg, /2 枚未自动校验/);
  } finally {
    globalThis.fetch = rawFetch;
  }
  assert.equal(offCalls, 0);
});
test("regressions: delete_inventory & delete pool after settle, setting cooldown=0, duplicate keys, tea merge display, SSRF, showcase tags", async () => {
  const donorA = await user("reg_a", ["base"], { donor: true });
  const donorB = await user("reg_b", ["base"], { donor: true });
  const admin = await user("reg_adm", ["active"], { admin: true, donor: true, member: true });
  const mem = await user("reg_m", ["active"], { member: true });

  // 1) setting cooldown=0 must succeed (was failing with 403 because bounded(0) is falsy)
  await admin("setting", { name: "cooldown", value: "0" });
  assert.equal(
    await q3("select value from settings where name='cooldown'").first("value"),
    "0",
  );
  // playlist accepts both plain HTTPS URLs and "歌名 | https://..." lines, and rejects http://
  await admin("setting", {
    name: "playlist",
    value:
      "海愿 - Arknights | https://cdn.example.com/1.mp3\nhttps://cdn.example.com/Wet Hands-Minecraft.mp3",
  });
  await assert.rejects(
    admin("setting", { name: "playlist", value: "坏歌 | http://insecure.example.com/a.mp3" }),
    { status: 403 },
  );

  // 2) duplicate keys allowed within a batch and across rounds
  await donorA("donate", {
    title: "dup1",
    kind: "flash",
    codes: "TEST-DUP-KEY\nTEST-DUP-KEY",
    baseUrl: "https://api.example.com/v1",
    modelItems: [{ model: "4C", usage: "20次" }],
    expireLabel: "长期有效",
  });
  const dupPool = (await donorA("list")).rows.find((r) => r.title.startsWith("dup1"));
  assert.equal(dupPool.key_count, 2);
  // Donor can release from 鸡蛋留存处, 1 member joins, pool settles -> 1 awarded, 1 returned (with allocations row!)
  await donorA("approve", { id: dupPool.id });
  await mem("join", { id: dupPool.id });
  await admin("draw_now", { id: dupPool.id });
  const returnedInv = (await donorA("list")).inventory;
  assert.equal(returnedInv.length, 1);

  // 3) Re-donating the same key string in a second round also succeeds without fingerprint collision
  await donorA("donate", {
    title: "dup2",
    kind: "flash",
    codes: "TEST-DUP-KEY",
    baseUrl: "https://api.example.com/v1",
    modelItems: [{ model: "4C", usage: "20次" }],
    expireLabel: "长期有效",
  });
  // Verify guest showcase carries structured tags and no sponsors field
  await admin("setting", { name: "visibility", value: "0" });
  const dupPool2 = (await donorA("list")).rows.find((r) => r.title.startsWith("dup2"));
  await donorA("approve", { id: dupPool2.id });
  const gPublic = await garden(e);
  assert.equal("sponsors" in gPublic, false);
  const sc = gPublic.showcase.find((x) => x.title.startsWith("dup2"));
  assert.equal(sc.baseTitle, "dup2");
  assert.deepEqual(sc.modelItems, [{ model: "4C", usage: "20次" }]);
  assert.equal(sc.expireLabel, "长期有效");

  // 4) Reusing the returned key (referenced by dupPool's allocations) into a new pool, then admin deleting that new pool succeeds without FK crash!
  await donorA("donate", {
    title: "reused_for_del",
    kind: "flash",
    codes: "",
    reuse: [returnedInv[0].id],
    modelItems: [{ model: "4C", usage: "20次" }],
    expireLabel: "长期有效",
  });
  const reusedPool = (await donorA("list")).rows.find((r) => r.title.startsWith("reused_for_del"));
  await q3("insert into notices values(?,'half',0,0)", "half" + reusedPool.id + "123").run();
  await admin("delete", { id: reusedPool.id });
  assert.equal(await q3("select count(*) n from pools where id=?", reusedPool.id).first("n"), 0);
  assert.equal(await q3("select count(*) n from notices where id like 'half'||?||'%'", reusedPool.id).first("n"), 0);

  // 5) delete_inventory on a key returned from a settled pool (referenced by allocations) succeeds without FK crash!
  await donorA("donate", {
    title: "del_inv_pool",
    kind: "flash",
    codes: "TEST-RET-1\nTEST-RET-2",
    baseUrl: "https://api.example.com/v1",
    modelItems: [{ model: "4C", usage: "10次" }],
    expireLabel: "长期有效",
  });
  const pRet = (await donorA("list")).rows.find((r) => r.title.startsWith("del_inv_pool"));
  await donorA("approve", { id: pRet.id });
  await admin("draw_now", { id: pRet.id }); // 0 participants -> both keys returned with winner=NULL allocations
  const invAfter = (await donorA("list")).inventory;
  assert.equal(invAfter.length, 2);
  const delInvRes = await donorA("delete_inventory", { ids: invAfter.map((x) => x.id) });
  assert.match(delInvRes.msg, /已删除 2 枚库存/);
  assert.equal((await donorA("list")).inventory.length, 0);
  await assert.rejects(donorA("delete_inventory", { ids: [invAfter[0].id] }), { status: 409 });

  // 6) Shared tea merge resets single-donor shares/rawKeyCount so UI displays real total key_count
  await donorA("donate", {
    title: "tea_s1",
    kind: "tea",
    codes: "TEST-TS1",
    shares: 3,
    baseUrl: "https://api.example.com/v1",
    modelItems: [{ model: "4C", usage: "10次" }],
    expireLabel: "长期有效",
  });
  await donorB("donate", {
    title: "tea_s2",
    kind: "tea",
    codes: "TEST-TS2\nTEST-TS3",
    shares: 1,
    baseUrl: "https://api.example.com/v1",
    modelItems: [{ model: "4N", usage: "20次" }],
    expireLabel: "长期有效",
  });
  const mergedTea = (await admin("list")).rows.find((r) => r.kind === "tea" && r.status === "scheduled");
  assert.equal(mergedTea.key_count, 5);
  assert.equal(mergedTea.shares, 1);
  assert.equal(mergedTea.rawKeyCount, 0);

  // 7) verifyKeys SSRF filter blocks IPv6 mapped/link-local, CGNAT, and self-origin
  const sA = await q3("select * from sessions where uid=?", "reg_a").first();
  for (const badUrl of [
    "https://[::ffff:127.0.0.1]/v1",
    "https://[fe80::1]/v1",
    "https://[fc00::1]/v1",
    "https://100.64.0.1/v1",
    "https://bank.invalid/v1",
  ]) {
    await assert.rejects(
      business(
        e,
        sA,
        { donor: true },
        {
          action: "donate",
          title: "ssrf",
          kind: "flash",
          codes: "sk-ssrf",
          baseUrl: badUrl,
          modelItems: [{ model: "4C", usage: "1次" }],
          expireLabel: "7天",
        },
        false,
        new Request(origin),
      ),
      { status: 400 },
    );
  }

  // 8) Private member feedback (suggest / suggest_done / suggest_del) with 10/day limit
  await assert.rejects(mem("suggest", { cat: "bug", body: "a" }), {
    status: 400,
  });
  for (let i = 0; i < 10; i++) {
    const r = await mem("suggest", {
      cat: i === 0 ? "bug" : "feature",
      body: "私密反馈内容 #" + (i + 1),
    });
    assert.match(r.msg, /管理员/);
  }
  await assert.rejects(
    mem("suggest", { cat: "other", body: "第十一条应该被限流" }),
    { status: 429 },
  );
  // Private: never leaks into public garden()
  assert.ok(!JSON.stringify(await garden(e)).includes("私密反馈内容"));
  const adminStats = (await admin("list")).stats;
  assert.equal(adminStats.openSuggestions, 10);
  const adSug = await admin("admin_data", {});
  assert.equal(adSug.overview.openSuggestions, 10);
  assert.equal(adSug.suggestions.length, 10);
  assert.ok(!adSug.logs.some((l) => l.kind === "suggest"));
  const firstSug = adSug.suggestions[0];
  await assert.rejects(mem("suggest_done", { id: firstSug.id, done: true }), {
    status: 403,
  });
  await assert.rejects(mem("suggest_del", { id: firstSug.id }), {
    status: 403,
  });
  await admin("suggest_done", { id: firstSug.id, done: true });
  assert.equal((await admin("admin_data", {})).overview.openSuggestions, 9);
  await admin("suggest_done", { id: firstSug.id, done: false });
  assert.equal((await admin("admin_data", {})).overview.openSuggestions, 10);
  await admin("suggest_del", { id: firstSug.id });
  assert.equal((await admin("admin_data", {})).suggestions.length, 9);

  // 9) Default poolMutex is off (tea + short simultaneous join) and leave works for all unsealed pools
  await q3("delete from settings where name='pool_mutex'").run();
  await q3("insert or replace into settings values('short_full_action','lock')").run();
  assert.equal((await admin("list")).rules.poolMutex, false);
  const lv1 = await user("lv1", ["active"], { member: true });
  const lv2 = await user("lv2", ["active"], { member: true });
  await donorA("donate", {
    title: "leave_lock",
    kind: "flash",
    codes: "TEST-LV-LOCK",
    baseUrl: "https://api.example.com/v1",
    modelItems: [{ model: "4C", usage: "5次" }],
    expireLabel: "长期有效",
    fixed: 1,
    question: "暗号？",
  });
  const lockPool = (await donorA("list")).rows.find((r) =>
    r.title.startsWith("leave_lock"),
  );
  await donorA("approve", { id: lockPool.id });
  // Simultaneous join on active tea + flash succeeds with default poolMutex=false
  await lv1("join", { id: mergedTea.id });
  await lv1("join", { id: lockPool.id, answer: "芝麻开门" });
  // Full-locked flash rejects lv2 until lv1 leaves
  await assert.rejects(lv2("join", { id: lockPool.id, answer: "芝麻" }), {
    status: 409,
  });
  const lvRes = await lv1("leave", { id: lockPool.id });
  assert.match(lvRes.msg, /已取消报名/);
  assert.equal(
    await q3("select current_count from pools where id=?", lockPool.id).first(
      "current_count",
    ),
    0,
  );
  assert.equal(
    await q3(
      "select count(*) n from events where kind='answer' and actor='lv1' and target=?",
      lockPool.id,
    ).first("n"),
    0,
  );
  // Slot freed -> lv2 joins and settles cleanly (proves current_count integrity)
  await lv2("join", { id: lockPool.id, answer: "新暗号" });
  await admin("draw_now", { id: lockPool.id });
  assert.ok(
    (await lv2("list")).rows.find((r) => r.id === lockPool.id)?.prize,
  );
  // Cannot leave after settled or when not joined
  await assert.rejects(lv2("leave", { id: lockPool.id }), { status: 409 });
  await assert.rejects(lv1("leave", { id: lockPool.id }), { status: 409 });
  // Leave + re-join on tea pool succeeds without signals PK conflict
  await lv1("leave", { id: mergedTea.id });
  assert.equal(
    await q3("select current_count from pools where id=?", mergedTea.id).first(
      "current_count",
    ),
    0,
  );
  await lv1("join", { id: mergedTea.id });
  assert.equal(
    await q3("select current_count from pools where id=?", mergedTea.id).first(
      "current_count",
    ),
    1,
  );
  // Frozen pool blocks leave; restoring allows leave again
  await admin("freeze", { id: mergedTea.id, reason: "check" });
  await assert.rejects(lv1("leave", { id: mergedTea.id }), { status: 409 });
  await admin("restore", { id: mergedTea.id });
  await lv1("leave", { id: mergedTea.id });
  assert.equal(
    await q3("select current_count from pools where id=?", mergedTea.id).first(
      "current_count",
    ),
    0,
  );
});
