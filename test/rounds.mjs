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
import { business, settle, settleAll, tick } from "../worker/rounds.js";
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
import {
  garden,
  interact,
  hasFreshPublicGardenCache,
  invalidateGardenCache,
} from "../worker/garden.js";
import {
  PRESET_BANK_MAX_LEN,
  parsePresetBank,
  inspectPresetBank,
  renderPresetCopy,
  drawPresetCopies,
} from "../worker/preset-copy.js";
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

test("super admin relational console: ledger, pool detail/edit, kick_ticket, user profile, clusters, ban, clear_win, comments, logs, no plaintext", async () => {
  const admin = await user("sa_adm", ["active"], {
    admin: true,
    donor: true,
    member: true,
  });
  const donor = await user("sa_donor", ["base"], { donor: true });
  const u1 = await user("sa_u1", ["active"], { member: true });
  const u2 = await user("sa_u2", ["active"], { member: true });
  const u3 = await user("sa_u3", ["active"], { member: true });

  // Non-admin strictly rejected on every new admin endpoint
  for (const act of [
    "admin_ledger",
    "admin_pool",
    "admin_edit_pool",
    "kick_ticket",
    "admin_user",
    "ban_user",
    "unban_user",
    "clear_win",
    "admin_del_inv",
    "admin_logs",
    "admin_comments",
  ]) {
    await assert.rejects(u1(act, { id: "x", who: "sa_u2" }), { status: 403 });
  }

  // Ensure cooldown > 0 so cooldown clearing is verified end-to-end
  await admin("setting", { name: "cooldown", value: "60" });
  await donor("donate", {
    title: "sa_pool",
    kind: "flash",
    codes: "TEST-SA-SECRET-1111\nTEST-SA-SECRET-2222",
    baseUrl: "https://api.sa.example/v1",
    modelItems: [{ model: "4C", usage: "10次" }],
    expireLabel: "7天",
    privacy: "anon",
    question: "口令？",
    comments: true,
    screen: true,
    fixed: 3,
  });
  const pRow = (await admin("list")).rows.find((r) =>
    r.title.startsWith("sa_pool"),
  );
  assert.equal(pRow.author, "sa_donor");
  await admin("approve", { id: pRow.id });

  // Edit pool params: enforce CHECK constraint bounds & full-lock->draw safety
  const now = Date.now();
  await assert.rejects(
    admin("admin_edit_pool", {
      id: pRow.id,
      opensAt: now,
      drawAt: now + 90000000, // > 24h CHECK violation
    }),
    { status: 400 },
  );
  await assert.rejects(
    admin("admin_edit_pool", { id: pRow.id, maxParticipants: 1 }), // < key_count (2)
    { status: 400 },
  );
  await admin("admin_edit_pool", {
    id: pRow.id,
    baseTitle: "sa_pool_edited",
    modelItems: [{ model: "4N", usage: "20次" }],
    expireLabel: "30天",
    note: "管理员改过说明",
    maxParticipants: 4,
    drawAt: pRow.opens_at + 600000,
  });

  // u1, u2, u3 join from the same IP/UA -> creates signals cluster!
  const sameReq = new Request(origin, {
    headers: {
      "cf-connecting-ip": "198.51.100.77",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0)",
    },
  });
  for (const uid of ["sa_u1", "sa_u2", "sa_u3"]) {
    const s = await q3("select * from sessions where uid=?", uid).first();
    await business(
      e,
      s,
      { member: true },
      { action: "join", id: pRow.id, answer: "答:" + uid },
      true,
      sameReq,
    );
  }

  // Admin can view answers even though admin is not donor
  const ans = await admin("answers", { id: pRow.id });
  assert.equal(ans.answers.length, 3);

  // Admin pool detail reveals real donor, tickets with same-net hints, answers, masked vault (NO plaintext!)
  const detail = await admin("admin_pool", { id: pRow.id });
  assert.equal(detail.pool.donor, "sa_donor");
  assert.equal(detail.pool.title, "sa_pool_edited · 4N 20次 · 30天");
  assert.equal(detail.tickets.length, 3);
  assert.ok(detail.tickets.every((t) => t.sharedNetCount === 3 && t.netTag));
  assert.equal(detail.vault.length, 2);
  assert.ok(!JSON.stringify(detail).includes("TEST-SA-SECRET-1111"));
  assert.match(detail.vault[0].masked, /^TEST-S\.\.\.1111$|^TEST-S\.\.\.2222$/);

  // Admin kicks u3 from queue -> current_count decrements cleanly, then draw_now settles cleanly!
  await admin("kick_ticket", { id: pRow.id, who: "sa_u3", reason: "测试踢出" });
  assert.equal(
    await q3("select current_count from pools where id=?", pRow.id).first(
      "current_count",
    ),
    2,
  );
  await admin("draw_now", { id: pRow.id });

  // Both u1 & u2 won the 2 keys! u1 claims & reports invalid
  const u1Prize = (await u1("list")).rows.find((r) => r.id === pRow.id).prize;
  const u2Prize = (await u2("list")).rows.find((r) => r.id === pRow.id).prize;
  assert.ok(u1Prize && u2Prize);
  await u1("claim", { id: u1Prize });
  await u1("feedback", { id: u1Prize, value: "invalid" });

  // Proactive hold on u2 (even without prior watch review) blocks u2 claim until released
  await admin("hold", { id: pRow.id, who: "sa_u2", reason: "手动暂缓核查" });
  await assert.rejects(u2("claim", { id: u2Prize }), { status: 403 });
  await admin("release", { id: pRow.id, who: "sa_u2", reason: "核查放行" });
  assert.match((await u2("claim", { id: u2Prize })).plain, /^TEST-SA-SECRET-/);

  // Global relational ledger connects donor <-> pool <-> winner, filters by side/status, never leaks plaintext
  const ledAll = await admin("admin_ledger", { who: "sa_donor", side: "donor" });
  assert.equal(ledAll.total, 2);
  assert.ok(!JSON.stringify(ledAll).includes("TEST-SA-SECRET-"));
  const ledInvalid = await admin("admin_ledger", {
    who: "sa_u1",
    side: "winner",
    status: "invalid",
  });
  assert.equal(ledInvalid.total, 1);
  assert.equal(ledInvalid.items[0].donor, "sa_donor");
  assert.equal(ledInvalid.items[0].winner, "sa_u1");
  assert.equal(ledInvalid.items[0].winActive, true);

  // Batch clear_win for invalid feedback restores u1's cooldown while keeping u2's cooldown and vault history!
  const cw = await admin("clear_win", {
    scope: "pool_invalid",
    id: pRow.id,
    reason: "失效Key补偿",
  });
  assert.equal(cw.cleared, 1);
  const u1Profile = await admin("admin_user", { who: "sa_u1" });
  assert.equal(u1Profile.profile.winsTotal, 1); // vault history intact!
  assert.equal(u1Profile.profile.winsToday, 0); // cooldown/daily limit refunded!
  assert.equal(u1Profile.profile.inCooldown, false);
  assert.equal(u1Profile.wonKeys[0].donor, "sa_donor");
  assert.ok(u1Profile.relatedAccounts.some((r) => r.uid === "sa_u2"));

  const donorProfile = await admin("admin_user", { who: "sa_donor" });
  assert.equal(donorProfile.donatedFlows.length, 2);
  assert.ok(donorProfile.donatedFlows.some((f) => f.winner === "sa_u1"));

  // Signal cluster appears in admin_data
  const ad = await admin("admin_data", {});
  assert.ok(ad.clusters.some((c) => c.members.some((m) => m.uid === "sa_u1")));

  // Admin comment management: hide -> admin_comments(hidden) -> restore -> pin -> del_comment
  await interact(e, { uid: "sa_u1" }, { member: true }, {
    action: "comment",
    id: pRow.id,
    text: "谢谢蛋妈测试留言",
    share: true,
  });
  const cmList = await admin("admin_comments", { filter: "share", query: "谢谢蛋妈" });
  assert.equal(cmList.items.length, 1);
  const cmId = cmList.items[0].id;
  await interact(e, { uid: "sa_adm" }, { admin: true }, {
    action: "hide",
    id: pRow.id,
    mid: cmId,
  });
  assert.equal(
    (await admin("admin_comments", { filter: "hidden", query: "谢谢蛋妈" })).items.length,
    1,
  );
  await interact(e, { uid: "sa_adm" }, { admin: true }, {
    action: "hide",
    id: pRow.id,
    mid: cmId,
    restore: true,
  });
  await interact(e, { uid: "sa_adm" }, { admin: true }, {
    action: "pin",
    id: pRow.id,
    mid: cmId,
  });
  assert.equal(
    (await admin("admin_comments", { filter: "visible", query: "谢谢蛋妈" })).items[0].pinned,
    true,
  );

  // Ban user persists across re-login (issue), blocks join/comment/suggest, unban restores
  await assert.rejects(admin("ban_user", { who: "sa_adm" }), { status: 403 });
  await admin("ban_user", { who: "sa_u3", reason: "违规小号" });
  assert.equal(
    await q3("select count(*) n from sessions where uid=?", "sa_u3").first("n"),
    0,
  );
  // Re-login does NOT wipe ban!
  const u3Re = await user("sa_u3", ["active"], { member: true });
  assert.equal((await u3Re("list")).banned, true);
  await assert.rejects(u3Re("suggest", { cat: "other", body: "被拉黑不能发" }), {
    status: 403,
  });
  await assert.rejects(
    interact(e, { uid: "sa_u3" }, { member: true }, {
      action: "comment",
      id: pRow.id,
      text: "被拉黑不能评论",
      share: false,
    }),
    { status: 403 },
  );
  await admin("unban_user", { who: "sa_u3", reason: "误封解除" });
  assert.equal((await u3Re("list")).banned, false);

  // Admin can delete another donor's unassigned inventory cleanly
  await donor("donate", {
    title: "sa_inv_pool",
    kind: "flash",
    codes: "TEST-SA-INV-1",
    baseUrl: "https://api.sa.example/v1",
    modelItems: [{ model: "4C", usage: "1次" }],
    expireLabel: "7天",
  });
  const invPool = (await donor("list")).rows.find((r) =>
    r.title.startsWith("sa_inv_pool"),
  );
  await donor("withdraw", { id: invPool.id });
  const invAfterW = (await admin("admin_user", { who: "sa_donor" })).inventory;
  assert.equal(invAfterW.length, 1);
  await admin("admin_del_inv", { who: "sa_donor", ids: [invAfterW[0].id] });
  assert.equal(
    (await admin("admin_user", { who: "sa_donor" })).inventory.length,
    0,
  );

  // Filtered audit logs record all new actions
  const logsEdit = await admin("admin_logs", { kind: "edit_pool" });
  assert.ok(logsEdit.items.some((l) => l.target === pRow.id));
  const logsBan = await admin("admin_logs", { kind: "ban_user" });
  assert.ok(logsBan.items.some((l) => l.target === "sa_u3"));

  // Identity JSON search must only match $.name, never JSON keys or avatar CDN URLs
  await q3(
    "insert or replace into events values('identity:sa_u1','sa_u1','identity','',?,0)",
    JSON.stringify({ name: "小红花", avatar: "https://cdn.discordapp.com/embed/avatars/1.png" }),
  ).run();
  assert.equal((await admin("admin_data", { query: "小红花" })).users.length, 1);
  assert.equal((await admin("admin_data", { query: "discordapp" })).users.length, 0);
  assert.equal((await admin("admin_ledger", { query: "discordapp" })).total, 0);
});

test("0008 perf indexes, skipInventory lazy decryption, public garden cache, and singleflight settleAll", async () => {
  // 1) Verify 0008_perf_indexes exist and SQLite uses vault_winner index
  const idxRows = (
    await DB.prepare(
      "select name from sqlite_master where type='index' and name in ('vault_winner','vault_feedback','reviews_pool_status','reviews_status','comments_at','events_at')",
    ).all()
  ).results.map((r) => r.name);
  assert.deepEqual(
    idxRows.sort(),
    [
      "comments_at",
      "events_at",
      "reviews_pool_status",
      "reviews_status",
      "vault_feedback",
      "vault_winner",
    ],
  );
  const planRows = (
    await DB.prepare(
      "explain query plan select count(*) from vault where winner='someone'",
    ).all()
  ).results;
  assert.match(JSON.stringify(planRows), /vault_winner/);

  // 2) skipInventory omits vault decryption on passive polls, full list decrypts on demand
  const donor = await user("perf_donor", ["base", "active"], {
    donor: true,
    member: true,
  });
  const admin = await user("perf_adm", ["active"], {
    admin: true,
    donor: true,
    member: true,
  });
  await donor("donate", {
    title: "perf_inv",
    kind: "flash",
    codes: "TEST-PERF-1\nTEST-PERF-2",
    baseUrl: "https://api.perf.example/v1",
    modelItems: [{ model: "4C", usage: "5次" }],
    expireLabel: "7天",
  });
  const invPool = (await donor("list", { skipInventory: true })).rows.find((r) =>
    r.title.startsWith("perf_inv"),
  );
  await donor("withdraw", { id: invPool.id });

  const liteList = await donor("list", { skipInventory: true });
  assert.equal(liteList.inventory, undefined);
  assert.equal(liteList.inventoryOmitted, true);

  const fullList = await donor("list", { skipInventory: false });
  assert.equal(Array.isArray(fullList.inventory), true);
  assert.equal(fullList.inventory.length, 2);

  // 3) Public garden cache populates on read and invalidates immediately on write
  invalidateGardenCache(e);
  assert.equal(hasFreshPublicGardenCache(e), false);
  await garden(e, { uid: "perf_donor" }, []);
  assert.equal(hasFreshPublicGardenCache(e), true);
  await admin("setting", { name: "visibility", value: "0" });
  assert.equal(hasFreshPublicGardenCache(e), false);
  await garden(e);
  assert.equal(hasFreshPublicGardenCache(e), true);

  // 4) 25-way concurrent settleAll singleflight coalescing settles cleanly with zero false blocked notices
  const now = Date.now();
  const members = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      user("sf_u" + i, ["active"], { member: true }),
    ),
  );
  await q3(
    "insert into pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,current_count,full_action,duration_preset) values('p_sf','perf_donor','sf_pool','open',?,?,2,10,5,'lock','flash')",
    now - 120000,
    now - 500,
  ).run();
  for (let slot = 1; slot <= 2; slot++) {
    const wrapped = await wrap(
      e,
      "v_sf_" + slot,
      "perf_donor",
      "TEST-SF-" + slot,
    );
    await q3(
      "insert into vault(id,donor,fingerprint,ciphertext,iv,key_version,pool,slot) values(?,?,?,?,?,?,?,?)",
      wrapped.id,
      wrapped.donor,
      wrapped.fingerprint,
      wrapped.ciphertext,
      wrapped.iv,
      wrapped.key_version,
      "p_sf",
      slot,
    ).run();
  }
  for (let i = 0; i < 5; i++) {
    await q3(
      "insert into tickets(pool,uid,lot,joined_at) values('p_sf',?,?,?)",
      "sf_u" + i,
      String(i + 1).padStart(48, "0"),
      now - 10000,
    ).run();
  }
  await Promise.all([
    ...Array.from({ length: 15 }, () => settleAll(e)),
    ...members.map((m) => m("list", { skipInventory: true })),
  ]);
  assert.equal(
    await q3("select status from pools where id='p_sf'").first("status"),
    "settled",
  );
  assert.equal(
    await q3(
      "select count(*) n from vault where pool='p_sf' and winner is not null",
    ).first("n"),
    2,
  );
  assert.equal(
    await q3("select count(*) n from notices where id='blocked:p_sf'").first(
      "n",
    ),
    0,
  );
});

test("preset copy: placeholders, no-repeat draw, admin switch & draft isolation", async () => {
  // 1) Placeholder rendering: %name, %s, {name}, {蛋妈}, %model, %pool, %kind, Chinese adjacency & safe sanitization
  const namedPool = {
    alias: "冰糖葫芦",
    modelItems: [
      { model: "4C", usage: "20次" },
      { model: "4N", usage: "10次" },
    ],
    baseTitle: "常规池",
    kind: "normal",
  };
  assert.equal(
    renderPresetCopy(
      "当年扫射恋母癖的时候只有我躲在%name怀里才逃过一劫",
      namedPool,
    ),
    "当年扫射恋母癖的时候只有我躲在冰糖葫芦怀里才逃过一劫",
  );
  assert.equal(
    renderPresetCopy(
      "可是%s的魅力困了我一辈子，{蛋妈}投的%model真香，%pool(%kind)冲冲冲",
      namedPool,
    ),
    "可是冰糖葫芦的魅力困了我一辈子，冰糖葫芦投的4C/4N真香，常规池(常规池)冲冲冲",
  );
  // Avoid false match on "%server" and prevent double-substitution if donor alias literally contains "%s"
  assert.equal(
    renderPresetCopy("100%sure 感谢%name", { alias: "奇怪%s名字" }),
    "100%sure 感谢奇怪%s名字",
  );
  // Hidden donor ("社区赠蛋") falls back gracefully to "蛋妈妈", and unsafe @/URL in alias is sanitized
  assert.equal(
    renderPresetCopy("谢谢%name", { alias: "社区赠蛋" }),
    "谢谢蛋妈妈",
  );
  assert.equal(
    renderPresetCopy("谢谢%name", { alias: "@bad_name https://evil.test" }),
    "谢谢bad_name",
  );

  // 2) Parsing, deduplication, inspection warnings, and drawPresetCopies rotation
  const parsed = parsePresetBank("  第一条  \n\n第二条\n第一条\n第三条\n第四条\n第五条\n");
  assert.deepEqual(parsed, ["第一条", "第二条", "第三条", "第四条", "第五条"]);
  const inspected = inspectPresetBank(
    "正常文案\n" + "a".repeat(125) + "\n看 https://example.com\n正常文案",
  );
  assert.equal(inspected.lines.length, 3);
  assert.ok(inspected.warnings.length >= 3);

  const firstDraw = drawPresetCopies(parsed, 3, [], () => 0);
  assert.equal(firstDraw.items.length, 3);
  const secondDraw = drawPresetCopies(parsed, 3, firstDraw.indices, () => 0);
  assert.equal(secondDraw.items.length, 3);
  // Fresh unseen indices (the remaining 2) must appear before reusing any prior index
  const unseenFromFirst = [0, 1, 2, 3, 4].filter(
    (i) => !firstDraw.indices.includes(i),
  );
  for (const idx of unseenFromFirst) {
    assert.ok(secondDraw.indices.includes(idx));
  }
  const smallDraw = drawPresetCopies(["仅一条", "第二条"], 3, [], () => 0);
  assert.equal(smallDraw.items.length, 2);

  // 3) Backend setting permissions, draft isolation when switch is OFF, and live activation when ON
  const admin = await user("pc_adm", ["active"], {
    admin: true,
    donor: true,
    member: true,
  });
  const member = await user("pc_mem", ["active"], { member: true });

  await assert.rejects(
    member("setting", { name: "preset_copy_enabled", value: "1" }),
    { status: 403 },
  );
  await assert.rejects(
    admin("setting", { name: "preset_copy_enabled", value: "yes" }),
    { status: 403 },
  );
  await assert.rejects(
    admin("setting", {
      name: "preset_copy_bank",
      value: "x".repeat(PRESET_BANK_MAX_LEN + 1),
    }),
    { status: 403 },
  );

  // Save draft bank while master switch is still OFF
  const draftBank =
    "当年扫射恋母癖的时候只有我躲在%name怀里才逃过一劫\n可是%name的魅力却困了我一辈子\n谢谢%s的%model\n再来一条第四句";
  const saveRes = await admin("setting", {
    name: "preset_copy_bank",
    value: draftBank,
  });
  assert.match(saveRes.msg, /4 条/);

  // Draft must NOT leak to non-admin list settings or garden() when disabled
  const memListOff = await member("list", { skipInventory: true });
  assert.equal(memListOff.settings.preset_copy_bank, undefined);
  assert.equal(memListOff.settings.preset_copy_enabled, undefined);
  const admListOff = await admin("list", { skipInventory: true });
  assert.equal(admListOff.settings.preset_copy_bank, draftBank);
  assert.equal(admListOff.settings.preset_copy_enabled, undefined);

  const memGardenOff = await garden(e, { uid: "pc_mem" }, []);
  assert.equal(memGardenOff.presetCopyEnabled, false);
  assert.deepEqual(memGardenOff.presetCopies, []);
  assert.equal(memGardenOff.config.preset_copy_bank, undefined);

  // Flip master switch ON -> logged-in users immediately see presetCopies via invalidated cache; guests still don't get it
  const onRes = await admin("setting", {
    name: "preset_copy_enabled",
    value: "1",
  });
  assert.match(onRes.msg, /已开启/);

  const guestGardenOn = await garden(e, null, []);
  assert.equal(guestGardenOn.presetCopies, undefined);
  assert.equal(guestGardenOn.config.preset_copy_bank, undefined);

  const memGardenOn = await garden(e, { uid: "pc_mem" }, []);
  assert.equal(memGardenOn.presetCopyEnabled, true);
  assert.equal(memGardenOn.presetCopies.length, 4);

  // Rendered preset copy passes the real comment endpoint without errors
  const nowPc = Date.now();
  await q3(
    "insert into pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,full_action,duration_preset,rules_json) values('p_pc','pc_adm','常规池 · 4C 20次 · 长期有效','open',?,?,1,5,'lock','normal',?)",
    nowPc - 1000,
    nowPc + 600000,
    JSON.stringify({
      comments: true,
      screen: true,
      alias: "冰糖葫芦",
      modelItems: [{ model: "4C", usage: "20次" }],
      baseTitle: "常规池",
      kind: "normal",
    }),
  ).run();
  const commentText = renderPresetCopy(memGardenOn.presetCopies[0], {
    alias: "冰糖葫芦",
    modelItems: [{ model: "4C", usage: "20次" }],
    baseTitle: "常规池",
    kind: "normal",
  });
  const commentOut = await interact(
    e,
    { uid: "pc_mem" },
    { member: true },
    { action: "comment", id: "p_pc", text: commentText, share: true },
  );
  assert.equal(commentOut.msg, "感谢已送达");

  // Flip master switch OFF again -> immediately hidden while draft remains intact for admin
  await admin("setting", { name: "preset_copy_enabled", value: "0" });
  const memGardenAfterOff = await garden(e, { uid: "pc_mem" }, []);
  assert.equal(memGardenAfterOff.presetCopyEnabled, false);
  assert.deepEqual(memGardenAfterOff.presetCopies, []);
  const admListAfterOff = await admin("list", { skipInventory: true });
  assert.equal(admListAfterOff.settings.preset_copy_bank, draftBank);
  assert.equal(admListAfterOff.settings.preset_copy_enabled, "0");
});

test("scheduled release: direct/scheduled short pools, hideUntilOpen, reschedule, unschedule, and scheduled tea auto-merge", async () => {
  const donor = await user("sch_donor", ["base"], { donor: true });
  const mem = await user("sch_mem", ["active"], { member: true });
  const admin = await user("sch_adm", ["active"], {
    admin: true,
    donor: true,
    member: true,
  });

  // 1) Reject past timestamp for releaseMode="schedule"
  await assert.rejects(
    donor("donate", {
      title: "sch_past",
      kind: "flash",
      releaseMode: "schedule",
      when: Date.now() - 5000,
      codes: "TEST-SCH-PAST",
      baseUrl: "https://api.sch.example/v1",
      modelItems: [{ model: "4C", usage: "10次" }],
      expireLabel: "长期有效",
    }),
    { status: 400 },
  );

  // 2) Scheduled short pool with hideUntilOpen=true is hidden from regular members until opens_at
  const futureOpen = Date.now() + 600000;
  await donor("donate", {
    title: "sch_secret",
    kind: "normal",
    releaseMode: "schedule",
    when: futureOpen,
    hideUntilOpen: true,
    codes: "TEST-SCH-1",
    baseUrl: "https://api.sch.example/v1",
    modelItems: [{ model: "4C", usage: "20次" }],
    expireLabel: "长期有效",
  });
  const donorRow = (await donor("list", { skipInventory: true })).rows.find(
    (r) => r.title.startsWith("sch_secret"),
  );
  assert.ok(donorRow);
  assert.equal(donorRow.status, "scheduled");
  assert.equal(donorRow.opens_at, futureOpen);
  assert.equal(donorRow.hideUntilOpen, true);

  // Member cannot see it while unopened & hidden, and cannot join by ID either
  const memRowsHidden = (await mem("list", { skipInventory: true })).rows;
  assert.equal(
    memRowsHidden.some((r) => r.id === donorRow.id),
    false,
  );
  await assert.rejects(mem("join", { id: donorRow.id }), { status: 409 });

  // Donor reschedules and turns off hideUntilOpen -> member sees preview but still cannot join early
  const nextFuture = Date.now() + 900000;
  await donor("approve", {
    id: donorRow.id,
    when: nextFuture,
    hideUntilOpen: false,
  });
  const memPreviewRow = (await mem("list", { skipInventory: true })).rows.find(
    (r) => r.id === donorRow.id,
  );
  assert.ok(memPreviewRow);
  assert.equal(memPreviewRow.opens_at, nextFuture);
  await assert.rejects(mem("join", { id: donorRow.id }), { status: 409 });

  // Donor cancels schedule -> returns cleanly to 鸡蛋留存处 ("review")
  await donor("unschedule", { id: donorRow.id });
  const backInReview = (await donor("list", { skipInventory: true })).rows.find(
    (r) => r.id === donorRow.id,
  );
  assert.equal(backInReview.status, "review");
  assert.equal(
    (await mem("list", { skipInventory: true })).rows.some(
      (r) => r.id === donorRow.id,
    ),
    false,
  );

  // Donor schedules again with hideUntilOpen=true, then time arrives -> automatically visible & joinable!
  await donor("approve", {
    id: donorRow.id,
    when: Date.now() + 300000,
    hideUntilOpen: true,
  });
  await q3(
    "update pools set opens_at=?, draw_at=? where id=?",
    Date.now() - 1000,
    Date.now() + 180000,
    donorRow.id,
  ).run();
  const openedForMem = (await mem("list", { skipInventory: true })).rows.find(
    (r) => r.id === donorRow.id,
  );
  assert.ok(openedForMem);
  await mem("join", { id: donorRow.id });
  // Once open/joined, unschedule is rejected
  await assert.rejects(donor("unschedule", { id: donorRow.id }), {
    status: 403,
  });

  // 3) Direct immediate release ("now") for short pool opens immediately without extra approve step
  const mem2 = await user("sch_mem2", ["active"], { member: true });
  await donor("donate", {
    title: "sch_now",
    kind: "flash",
    releaseMode: "now",
    codes: "TEST-SCH-NOW",
    baseUrl: "https://api.sch.example/v1",
    modelItems: [{ model: "4N", usage: "10次" }],
    expireLabel: "长期有效",
  });
  const nowRow = (await mem2("list", { skipInventory: true })).rows.find((r) =>
    r.title.startsWith("sch_now"),
  );
  assert.ok(nowRow);
  await mem2("join", { id: nowRow.id });

  // 4) Scheduled tea egg stays in review until autoTeaAt, then settleAll auto-publishes into shared tea pool
  // Ensure clean tea slate first
  await q3(
    "update pools set status='withdrawn' where duration_preset='slow' and status in ('open','scheduled','paused')",
  ).run();
  const teaFuture = Date.now() + 600000;
  await donor("donate", {
    title: "sch_tea",
    kind: "tea",
    releaseMode: "schedule",
    when: teaFuture,
    codes: "TEST-SCH-TEA",
    baseUrl: "https://api.sch.example/v1",
    modelItems: [{ model: "4C", usage: "30次" }],
    expireLabel: "长期有效",
  });
  const pendingTea = (await donor("list", { skipInventory: true })).rows.find(
    (r) => r.title.startsWith("sch_tea"),
  );
  assert.equal(pendingTea.status, "review");
  assert.equal(pendingTea.autoTeaAt, teaFuture);
  // Not published prematurely
  await settleAll(e);
  assert.equal(
    await q3("select status from pools where id=?", pendingTea.id).first(
      "status",
    ),
    "review",
  );
  // Fast-forward autoTeaAt to past -> settleAll auto-publishes it!
  const updatedMeta = JSON.parse(
    await q3("select rules_json from pools where id=?", pendingTea.id).first(
      "rules_json",
    ),
  );
  updatedMeta.autoTeaAt = Date.now() - 500;
  await q3(
    "update pools set rules_json=? where id=?",
    JSON.stringify(updatedMeta),
    pendingTea.id,
  ).run();
  await settleAll(e);
  const activeTeaAfter = (
    await admin("list", { skipInventory: true })
  ).rows.find((r) => r.id === pendingTea.id);
  assert.equal(activeTeaAfter.status, "scheduled");
  assert.equal(activeTeaAfter.autoTeaAt, undefined);

  // 5) Back-to-back scheduled tea: when previous tea pool is due at the same moment, settle() finishes it FIRST so scheduled tea starts a fresh round cleanly
  await q3(
    "update pools set opens_at=?, draw_at=? where id=?",
    Date.now() - 18001000,
    Date.now() - 1000,
    pendingTea.id,
  ).run();
  await donor("donate", {
    title: "sch_tea_next",
    kind: "tea",
    releaseMode: "schedule",
    when: Date.now() + 600000,
    codes: "TEST-SCH-TEA-NEXT",
    baseUrl: "https://api.sch.example/v1",
    modelItems: [{ model: "4N", usage: "20次" }],
    expireLabel: "长期有效",
  });
  const nextTea = (await donor("list", { skipInventory: true })).rows.find((r) =>
    r.title.startsWith("sch_tea_next"),
  );
  const nextTeaMeta = JSON.parse(
    await q3("select rules_json from pools where id=?", nextTea.id).first(
      "rules_json",
    ),
  );
  nextTeaMeta.autoTeaAt = Date.now() - 500;
  await q3(
    "update pools set rules_json=? where id=?",
    JSON.stringify(nextTeaMeta),
    nextTea.id,
  ).run();
  await settleAll(e);
  assert.equal(
    await q3("select status from pools where id=?", pendingTea.id).first(
      "status",
    ),
    "settled",
  );
  assert.equal(
    await q3("select status from pools where id=?", nextTea.id).first("status"),
    "scheduled",
  );

  // 6) If active tea is paused when scheduled tea arrives, Stop error gracefully keeps it in review with Chinese autoTeaNote
  await admin("pause", { id: nextTea.id });
  await donor("donate", {
    title: "sch_tea_blocked",
    kind: "tea",
    releaseMode: "schedule",
    when: Date.now() + 600000,
    codes: "TEST-SCH-TEA-BLK",
    baseUrl: "https://api.sch.example/v1",
    modelItems: [{ model: "4C", usage: "10次" }],
    expireLabel: "长期有效",
  });
  const blkTea = (await donor("list", { skipInventory: true })).rows.find((r) =>
    r.title.startsWith("sch_tea_blocked"),
  );
  const blkMeta = JSON.parse(
    await q3("select rules_json from pools where id=?", blkTea.id).first(
      "rules_json",
    ),
  );
  blkMeta.autoTeaAt = Date.now() - 500;
  await q3(
    "update pools set rules_json=? where id=?",
    JSON.stringify(blkMeta),
    blkTea.id,
  ).run();
  await settleAll(e);
  const blkAfter = (await donor("list", { skipInventory: true })).rows.find(
    (r) => r.id === blkTea.id,
  );
  assert.equal(blkAfter.status, "review");
  assert.equal(blkAfter.autoTeaAt, undefined);
  assert.match(blkAfter.autoTeaNote, /暂不可追加/);
});

test("duplicate display names are disambiguated and searchable by @username, guild nick, and Discord ID", async () => {
  const admin = await user("dup_adm", ["active"], {
    admin: true,
    donor: true,
    member: true,
  });
  const m1 = await user("100000000000000001", ["active"], { member: true });
  const m2 = await user("100000000000000002", ["active"], { member: true });

  // Both users share the exact same display name "momo", but have unique @username and nick
  const now = Date.now();
  await DB.batch([
    q3(
      "insert or replace into events values('identity:100000000000000001','100000000000000001','identity','',?,?)",
      JSON.stringify({
        name: "momo",
        username: "momo_first",
        nick: "一号小号",
        avatar: null,
      }),
      now,
    ),
    q3(
      "insert or replace into events values('identity:100000000000000002','100000000000000002','identity','',?,?)",
      JSON.stringify({
        name: "momo",
        username: "momo_second",
        nick: "二号本尊",
        avatar: null,
      }),
      now,
    ),
  ]);

  // 1) Searching "momo" finds both, searching "@momo_second" or "momo_second" or "二号本尊" uniquely finds m2
  const bothRes = await admin("admin_data", { query: "momo" });
  assert.equal(bothRes.users.length, 2);

  const byAtHandle = await admin("admin_data", { query: "@momo_second" });
  assert.equal(byAtHandle.users.length, 1);
  assert.equal(byAtHandle.users[0].uid, "100000000000000002");
  assert.equal(byAtHandle.users[0].username, "momo_second");
  assert.equal(byAtHandle.users[0].nick, "二号本尊");

  const byNick = await admin("admin_data", { query: "一号小号" });
  assert.equal(byNick.users.length, 1);
  assert.equal(byNick.users[0].uid, "100000000000000001");

  // 2) Ledger, comments, and user profile also search & expose @username cleanly
  await admin("donate", {
    title: "uname_pool",
    kind: "flash",
    releaseMode: "now",
    codes: "TEST-UNAME-1",
    baseUrl: "https://api.uname.example/v1",
    modelItems: [{ model: "4C", usage: "10次" }],
    expireLabel: "长期有效",
  });
  const poolRow = (await admin("list", { skipInventory: true })).rows.find((r) =>
    r.title.startsWith("uname_pool"),
  );
  await m2("join", { id: poolRow.id });
  await interact(
    e,
    { uid: "100000000000000002" },
    { member: true },
    { action: "comment", id: poolRow.id, text: "重名测试感谢", share: true },
  );
  await admin("draw_now", { id: poolRow.id });

  const ledgerByHandle = await admin("admin_ledger", {
    query: "@momo_second",
    side: "winner",
  });
  assert.equal(ledgerByHandle.items.length, 1);
  assert.equal(ledgerByHandle.items[0].winner, "100000000000000002");
  assert.equal(ledgerByHandle.items[0].winnerUsername, "momo_second");

  const commentsByHandle = await admin("admin_comments", {
    query: "@momo_second",
  });
  assert.equal(commentsByHandle.items.length, 1);
  assert.equal(commentsByHandle.items[0].authorUsername, "momo_second");

  const userProfile = await admin("admin_user", {
    who: "100000000000000002",
  });
  assert.equal(userProfile.profile.name, "momo");
  assert.equal(userProfile.profile.username, "momo_second");
  assert.equal(userProfile.profile.nick, "二号本尊");

  // 3) Legacy cached identity (only $.name, no $.username yet) still matches "@name" searches
  await user("100000000000000003", ["active"], { member: true });
  await q3(
    "insert or replace into events values('identity:100000000000000003','100000000000000003','identity','',?,?)",
    JSON.stringify({ name: "legacy_handle", avatar: null }),
    now,
  ).run();
  const legacyHit = await admin("admin_data", { query: "@legacy_handle" });
  assert.equal(legacyHit.users.length, 1);
  assert.equal(legacyHit.users[0].uid, "100000000000000003");

  // 4) Comments show author name/avatar by default, and hide author completely from threads when anon=true
  await interact(
    e,
    { uid: "100000000000000001" },
    { member: true },
    { action: "comment", id: poolRow.id, text: "实名夸夸", share: false },
  );
  await interact(
    e,
    { uid: "100000000000000001" },
    { member: true },
    {
      action: "comment",
      id: poolRow.id,
      text: "害羞匿名夸",
      share: false,
      anon: true,
    },
  );
  const gViewer = await garden(e, { uid: "100000000000000002" }, [poolRow.id]);
  const namedMsg = gViewer.threads.find((t) => t.body === "实名夸夸");
  const anonMsg = gViewer.threads.find((t) => t.body === "害羞匿名夸");
  assert.equal(namedMsg.anon, 0);
  assert.equal(namedMsg.authorName, "momo");
  assert.match(namedMsg.authorAvatar, /embed\/avatars/);
  assert.equal(anonMsg.anon, 1);
  assert.equal(anonMsg.authorName, "");
  assert.equal(anonMsg.authorAvatar, null);
  assert.equal("authorUid" in anonMsg, false);
  // Admin comment console still sees true author + anon badge
  const admCms = await admin("admin_comments", { query: "害羞匿名夸" });
  assert.equal(admCms.items.length, 1);
  assert.equal(admCms.items[0].anon, true);
  assert.equal(admCms.items[0].authorUsername, "momo_first");
});

test("settled pool winners visibility for donors/members/admins, claimOnly isolation, and winner_display switch", async () => {
  const admin = await user("wn_adm", ["active"], {
    admin: true,
    donor: true,
    member: true,
  });
  const donorA = await user("wn_donor_a", ["base"], { donor: true });
  const donorB = await user("wn_donor_b", ["base"], { donor: true });
  const win1 = await user("200000000000000001", ["active"], { member: true });
  const win2 = await user("200000000000000002", ["active"], { member: true });
  const bystander = await user("200000000000000003", ["active"], {
    member: true,
  });

  const now = Date.now();
  await DB.batch([
    q3(
      "insert or replace into events values('identity:200000000000000001','200000000000000001','identity','',?,?)",
      JSON.stringify({
        name: "小鸡一号",
        username: "chick_one",
        avatar: null,
      }),
      now,
    ),
    q3(
      "insert or replace into events values('identity:200000000000000002','200000000000000002','identity','',?,?)",
      JSON.stringify({
        name: "小鸡二号",
        username: "chick_two",
        avatar: null,
      }),
      now,
    ),
  ]);

  // Clean active tea slate so donorA + donorB co-donate into one shared tea round
  await q3(
    "update pools set status='withdrawn' where duration_preset='slow' and status in ('open','scheduled','paused')",
  ).run();
  await donorA("donate", {
    title: "wn_tea_a",
    kind: "tea",
    releaseMode: "now",
    codes: "TEST-WN-A",
    baseUrl: "https://api.wn.example/v1",
    modelItems: [{ model: "4C", usage: "10次" }],
    expireLabel: "长期有效",
  });
  await donorB("donate", {
    title: "wn_tea_b",
    kind: "tea",
    releaseMode: "now",
    codes: "TEST-WN-B",
    baseUrl: "https://api.wn.example/v1",
    modelItems: [{ model: "4N", usage: "20次" }],
    expireLabel: "长期有效",
  });
  const teaPool = (await admin("list", { skipInventory: true })).rows.find(
    (r) => r.kind === "tea" && r.status === "scheduled",
  );
  assert.ok(teaPool);
  assert.equal(teaPool.winners, undefined); // Active unsettled pool never exposes winners

  await win1("join", { id: teaPool.id });
  await win2("join", { id: teaPool.id });
  await admin("draw_now", { id: teaPool.id });

  // win1 claims and marks "ok"; win2 hasn't claimed yet
  const w1Row = (await win1("list", { skipInventory: true })).rows.find(
    (r) => r.id === teaPool.id,
  );
  assert.ok(w1Row.prize);
  await win1("claim", { id: w1Row.prize });
  await win1("feedback", { id: w1Row.prize, value: "ok" });

  // 1) Regular bystander member sees winner names, default avatars, and mine flag — NO uid/claimed/feedback leak
  const byRow = (await bystander("list", { skipInventory: true })).rows.find(
    (r) => r.id === teaPool.id,
  );
  assert.equal(byRow.winners.length, 2);
  assert.deepEqual(
    byRow.winners.map((w) => w.name).sort(),
    ["小鸡一号", "小鸡二号"],
  );
  for (const w of byRow.winners) {
    assert.match(w.avatar, /embed\/avatars/);
    assert.equal(w.mine, false);
    assert.equal("uid" in w, false);
    assert.equal("username" in w, false);
    assert.equal("claimed" in w, false);
    assert.equal("feedback" in w, false);
    assert.equal("myEgg" in w, false);
  }
  const w1Self = (await win1("list", { skipInventory: true })).rows
    .find((r) => r.id === teaPool.id)
    .winners.find((w) => w.name === "小鸡一号");
  assert.equal(w1Self.mine, true);

  // 2) Both co-donors (蛋妈 A & B) see all winners + claimed + feedback + myEgg ownership, still without raw uid
  const daRow = (await donorA("list", { skipInventory: true })).rows.find(
    (r) => r.id === teaPool.id,
  );
  const dbRow = (await donorB("list", { skipInventory: true })).rows.find(
    (r) => r.id === teaPool.id,
  );
  assert.equal(daRow.own, 1);
  assert.equal(dbRow.own, 1);
  assert.equal(daRow.winners.length, 2);
  assert.equal(daRow.winners.filter((w) => w.myEgg).length, 1);
  assert.equal(dbRow.winners.filter((w) => w.myEgg).length, 1);
  const daChick1 = daRow.winners.find((w) => w.name === "小鸡一号");
  const daChick2 = daRow.winners.find((w) => w.name === "小鸡二号");
  assert.equal(daChick1.claimed, true);
  assert.equal(daChick1.feedback, "ok");
  assert.equal(daChick2.claimed, false);
  assert.equal(daChick2.feedback, null);
  assert.equal("uid" in daChick1, false);

  // 3) Admin sees uid + username for profile drill-down
  const admRow = (await admin("list", { skipInventory: true })).rows.find(
    (r) => r.id === teaPool.id,
  );
  const admChick1 = admRow.winners.find((w) => w.name === "小鸡一号");
  assert.equal(admChick1.uid, "200000000000000001");
  assert.equal(admChick1.username, "chick_one");

  // 4) claimOnly user does NOT see other winners, and public guest garden() does NOT leak winner names
  const sWin2 = await q3(
    "select * from sessions where uid='200000000000000002'",
  ).first();
  const claimOnlyList = await business(
    e,
    sWin2,
    { claimOnly: true },
    { action: "list", skipInventory: true },
    true,
    new Request(origin),
  );
  const claimOnlyRow = claimOnlyList.rows.find((r) => r.id === teaPool.id);
  assert.ok(claimOnlyRow.prize);
  assert.equal(claimOnlyRow.winners, undefined);
  const pubGarden = await garden(e);
  assert.ok(!JSON.stringify(pubGarden).includes("小鸡一号"));

  // 5) Admin winner_display two-version toggle (default OFF / unset -> enable "nest" -> disable "list")
  assert.equal(
    (await bystander("list", { skipInventory: true })).settings.winner_display,
    undefined,
  );
  await assert.rejects(
    bystander("setting", { name: "winner_display", value: "nest" }),
    { status: 403 },
  );
  await assert.rejects(
    admin("setting", { name: "winner_display", value: "grid" }),
    { status: 403 },
  );
  const toNest = await admin("setting", {
    name: "winner_display",
    value: "nest",
  });
  assert.match(toNest.msg, /开启鸡窝/);
  assert.equal(
    (await bystander("list", { skipInventory: true })).settings.winner_display,
    "nest",
  );
  const toList = await admin("setting", {
    name: "winner_display",
    value: "list",
  });
  assert.match(toList.msg, /常规列表/);
  assert.equal(
    (await bystander("list", { skipInventory: true })).settings.winner_display,
    "list",
  );
});

test("reheat egg: regular member reheats without donor role, preserves original mom attribution, locks prior claim, wall no double-count, and unassigned returns to original mom", async () => {
  const admin = await user("rh_adm", ["active"], {
    admin: true,
    donor: true,
    member: true,
  });
  await admin("setting", { name: "visibility", value: "0" });
  const mom = await user("rh_mom", ["base"], { donor: true });
  const winnerB = await user("300000000000000001", ["active"], {
    member: true,
  }); // Regular member WITHOUT donor role!
  const winnerC = await user("300000000000000002", ["active"], {
    member: true,
  });

  const now = Date.now();
  await DB.batch([
    q3(
      "insert or replace into events values('identity:300000000000000001','300000000000000001','identity','',?,?)",
      JSON.stringify({
        name: "吃饱群友B",
        username: "full_b",
        avatar: null,
      }),
      now,
    ),
    q3(
      "insert or replace into events values('identity:300000000000000002','300000000000000002','identity','',?,?)",
      JSON.stringify({
        name: "捡漏群友C",
        username: "lucky_c",
        avatar: null,
      }),
      now,
    ),
  ]);

  // 1) Mom donates 1 key with named honor wall attribution
  await mom("donate", {
    title: "封君好蛋",
    kind: "flash",
    releaseMode: "now",
    codes: "TEST-REHEAT-9999",
    baseUrl: "https://api.rh.example/v1",
    modelItems: [{ model: "4C", usage: "50次" }],
    expireLabel: "16:00到期",
    privacy: "named",
    alias: "原封君蛋妈",
    honor: true,
    comments: true,
    screen: true,
  });
  const p1 = (await mom("list", { skipInventory: true })).rows.find((r) =>
    r.title.startsWith("封君好蛋"),
  );
  assert.ok(p1);

  await winnerB("join", { id: p1.id });
  await admin("draw_now", { id: p1.id });

  // Winner B claims plaintext, eats a little, then reheats into a normal short pool
  const bRow1 = (await winnerB("list", { skipInventory: true })).rows.find(
    (r) => r.id === p1.id,
  );
  assert.ok(bRow1.prize);
  assert.equal((await winnerB("claim", { id: bRow1.prize })).plain, "TEST-REHEAT-9999");

  const rhRes = await winnerB("reheat", {
    id: bRow1.prize,
    kind: "normal",
    note: "吃了10次还剩40次",
    anon: false,
  });
  assert.ok(rhRes.poolId);
  assert.match(rhRes.msg, /原蛋妈署名保留/);

  // 2) Immediately locks B out of viewing plaintext, changing feedback, or double-reheating!
  await assert.rejects(winnerB("claim", { id: bRow1.prize }), { status: 403 });
  await assert.rejects(
    winnerB("feedback", { id: bRow1.prize, value: "invalid" }),
    { status: 403 },
  );
  await assert.rejects(
    winnerB("reheat", { id: bRow1.prize, kind: "flash" }),
    { status: 409 },
  );

  // 3) Reheated pool P2 belongs to Original Mom (own=1 for mom, own=0 & myReheat=true for B)
  const momRows = (await mom("list", { mine: true, skipInventory: true })).rows;
  const momP2 = momRows.find((r) => r.id === rhRes.poolId);
  assert.ok(momP2);
  assert.equal(momP2.own, 1);
  assert.equal(momP2.alias, "原封君蛋妈");
  assert.equal(momP2.reheated, true);
  assert.equal(momP2.reheatByName, "吃饱群友B");
  assert.equal(momP2.note, "吃了10次还剩40次");

  const bRows = (await winnerB("list", { mine: true, skipInventory: true })).rows;
  const bP1After = bRows.find((r) => r.id === p1.id);
  const bP2 = bRows.find((r) => r.id === rhRes.poolId);
  assert.equal(bP1After.prizeReheated, true);
  assert.ok(bP2);
  assert.equal(bP2.own, 0);
  assert.equal(bP2.myReheat, true);

  // Neither Mom nor Reheater B can join P2
  await assert.rejects(winnerB("join", { id: rhRes.poolId }), { status: 409 });

  // 4) Honor wall does NOT inflate eggs/rounds (still 1 egg / 1 round), while public thanks on P2 credit Original Mom!
  await interact(
    e,
    { uid: "300000000000000002" },
    { member: true },
    {
      action: "comment",
      id: rhRes.poolId,
      text: "谢谢原封君蛋妈和回锅群友",
      share: true,
    },
  );
  invalidateGardenCache(e);
  const gWall = (await garden(e)).wall.find((w) => w.alias === "原封君蛋妈");
  assert.ok(gWall);
  assert.equal(gWall.eggs, 1);
  assert.equal(gWall.rounds, 1);
  assert.equal(gWall.thanks, 1);

  // 5) Winner C joins P2, wins, claims exact same key, and can anonymously reheat again; unassigned returns to Original Mom!
  await winnerC("join", { id: rhRes.poolId });
  await admin("draw_now", { id: rhRes.poolId });
  const cRow2 = (await winnerC("list", { skipInventory: true })).rows.find(
    (r) => r.id === rhRes.poolId,
  );
  assert.ok(cRow2.prize);
  assert.equal(
    (await winnerC("claim", { id: cRow2.prize })).plain,
    "TEST-REHEAT-9999",
  );

  const rhAnon = await winnerC("reheat", {
    id: cRow2.prize,
    kind: "flash",
    note: "还剩20次",
    anon: true,
  });
  const bViewP3 = (await winnerB("list", { skipInventory: true })).rows.find(
    (r) => r.id === rhAnon.poolId,
  );
  assert.equal(bViewP3.reheatByName, "");
  assert.equal("reheatedBy" in bViewP3 && bViewP3.reheatedBy !== undefined, false);

  // Admin pool detail still sees full lineage (origDonor + reheatedBy + fromPool) without plaintext
  const p3Detail = await admin("admin_pool", { id: rhAnon.poolId });
  assert.equal(p3Detail.pool.donor, "rh_mom");
  assert.equal(p3Detail.pool.reheatedBy, "300000000000000002");
  assert.equal(p3Detail.pool.reheaterUsername, "lucky_c");
  assert.equal(p3Detail.pool.fromPool, rhRes.poolId);
  assert.ok(!JSON.stringify(p3Detail).includes("TEST-REHEAT-9999"));

  // Nobody joins P3 before draw -> unassigned key returns to Original Mom's inventory (0 in C's inventory)!
  await admin("draw_now", { id: rhAnon.poolId });
  const momInv = (await mom("list", { skipInventory: false })).inventory;
  assert.equal(momInv.length, 1);
  const admUserMom = await admin("admin_user", { who: "rh_mom" });
  assert.equal(admUserMom.profile.donatedTotal, 1); // No double-count in donatedTotal!
});

test("audit regressions: 30d hold retention, anon reheat privacy, stats/ledger reheat reconciliation, delete unlock, multi-word models, draft withdraw privacy, edit guards, strict approve when, SSRF dot/localhost, tea auto-settle", async () => {
  const admin = await user("au_adm", ["active"], {
    admin: true,
    donor: true,
    member: true,
  });
  const mom = await user("au_mom", ["base"], { donor: true });
  const m1 = await user("400000000000000001", ["active"], { member: true });
  const m2 = await user("400000000000000002", ["active"], { member: true });
  const now = Date.now();
  await DB.batch([
    q3(
      "insert or replace into events values('identity:400000000000000001','400000000000000001','identity','',?,?)",
      JSON.stringify({ name: "审计甲", username: "audit_a", avatar: null }),
      now,
    ),
    q3(
      "insert or replace into events values('identity:400000000000000002','400000000000000002','identity','',?,?)",
      JSON.stringify({ name: "审计乙", username: "audit_b", avatar: null }),
      now,
    ),
  ]);

  // 1) tick() must NEVER delete active 'held' or 'appeal' reviews > 30 days old, only 'released'
  const oldAt = now - 40 * 86400000;
  await DB.batch([
    q3(
      "insert or replace into pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,full_action,duration_preset) values('au_rev_p','au_mom','rev','settled',?,?,1,1,'lock','flash')",
      oldAt - 60000,
      oldAt,
    ),
    q3("insert or replace into reviews values('400000000000000001','au_rev_p','held','永久暂缓',?)", oldAt),
    q3("insert or replace into reviews values('400000000000000002','au_rev_p','appeal','申诉中',?)", oldAt),
    q3("insert or replace into reviews values('au_adm','au_rev_p','released','已放行',?)", oldAt),
  ]);
  await tick(e);
  const surv = (
    await q3("select uid, status from reviews where pool='au_rev_p'").all()
  ).results;
  assert.equal(surv.length, 2);
  assert.ok(surv.some((r) => r.status === "held"));
  assert.ok(surv.some((r) => r.status === "appeal"));

  // 2) Draft withdraw & unopened hideUntilOpen withdraw must NOT leak into public list()
  await mom("donate", {
    title: "au_secret_draft",
    kind: "flash",
    releaseMode: "hold",
    codes: "TEST-AU-DRAFT",
    baseUrl: "https://api.au.example/v1",
    modelItems: [{ model: "3.1 Pro", usage: "20次" }],
    expireLabel: "长期有效",
  });
  const draftRow = (await mom("list", { skipInventory: true })).rows.find((r) =>
    r.title.startsWith("au_secret_draft"),
  );
  // approve rejects past/invalid when instead of publishing immediately
  await assert.rejects(
    mom("approve", { id: draftRow.id, when: Date.now() - 1000 }),
    { status: 400 },
  );
  await assert.rejects(
    mom("approve", { id: draftRow.id, when: "not-a-timestamp" }),
    { status: 400 },
  );
  await mom("withdraw", { id: draftRow.id });
  assert.equal(
    (await m1("list", { skipInventory: true })).rows.some(
      (r) => r.id === draftRow.id,
    ),
    false,
  );

  // 3) Unopened anon reheat: privacy redaction, Report stats reconciliation, ledger unclaimed/winner filter, delete unlock
  const statsBefore = (await admin("list", { skipInventory: true })).stats;
  await mom("donate", {
    title: "au_reheat_src",
    kind: "flash",
    releaseMode: "now",
    codes: "TEST-AU-RH-1",
    baseUrl: "https://api.au.example/v1",
    modelItems: [{ model: "3.1 Pro", usage: "20次" }],
    expireLabel: "长期有效",
    privacy: "anon",
  });
  const pSrc = (await mom("list", { skipInventory: true })).rows.find((r) =>
    r.title.startsWith("au_reheat_src"),
  );
  // adminEditPool on anonymous pool without changing alias keeps named=false
  await admin("admin_edit_pool", {
    id: pSrc.id,
    alias: "暖心蛋妈妈",
    note: "仅改说明",
  });
  assert.equal((await admin("admin_pool", { id: pSrc.id })).pool.named, false);

  await m1("join", { id: pSrc.id });
  // adminEditPool rejects lowering maxParticipants to current_count on active full_action='draw' pool even if fullAction omitted
  await q3("update pools set full_action='draw' where id=?", pSrc.id).run();
  await assert.rejects(
    admin("admin_edit_pool", { id: pSrc.id, maxParticipants: 1 }),
    { status: 400 },
  );
  await admin("draw_now", { id: pSrc.id });
  const m1Src = (await m1("list", { skipInventory: true })).rows.find(
    (r) => r.id === pSrc.id,
  );
  assert.ok(m1Src.prize);

  // m1 reheats UNOPENED and ANONYMOUSLY
  const rh = await m1("reheat", {
    id: m1Src.prize,
    kind: "flash",
    note: "没拆封回锅",
    anon: true,
  });
  // Non-admin list must NOT expose fromPool, and original donor must NOT see reheated=true on anonymous reheater!
  const m2RhRow = (await m2("list", { skipInventory: true })).rows.find(
    (r) => r.id === rh.poolId,
  );
  assert.equal("fromPool" in m2RhRow && m2RhRow.fromPool !== undefined, false);
  const momSrcAfter = (await mom("list", { skipInventory: true })).rows.find(
    (r) => r.id === pSrc.id,
  );
  assert.equal(momSrcAfter.winners[0].reheated, false);
  // Admin STILL sees reheated=true
  const admSrcAfter = (await admin("list", { skipInventory: true })).rows.find(
    (r) => r.id === pSrc.id,
  );
  assert.equal(admSrcAfter.winners[0].reheated, true);

  // Report stats must NOT double-count or leave stuck unclaimed count!
  const statsDuringRh = (await admin("list", { skipInventory: true })).stats;
  assert.equal(statsDuringRh.donated, statsBefore.donated + 1);
  assert.equal(statsDuringRh.queued, statsBefore.queued + 1);
  assert.equal(statsDuringRh.awarded, statsBefore.awarded);

  // Ledger: side='winner' excludes un-awarded rows; status='unclaimed' excludes superseded reheated row
  const ledWin = await admin("admin_ledger", {
    side: "winner",
    query: "au_reheat_src",
  });
  assert.ok(ledWin.items.every((it) => Boolean(it.winner)));
  const ledUnclaimed = await admin("admin_ledger", {
    status: "unclaimed",
    query: "au_reheat_src",
  });
  assert.equal(
    ledUnclaimed.items.some((it) => it.pool === pSrc.id && it.winner === "400000000000000001"),
    false,
  );

  // Deleting UNSETTLED reheated pool unlocks v1 for m1 cleanly!
  await admin("delete", { id: rh.poolId });
  const claimUnlocked = await m1("claim", { id: m1Src.prize });
  assert.equal(claimUnlocked.plain, "TEST-AU-RH-1");

  // 4) Tea-pool reheat preserves multi-word model names ("3.1 Pro", "3.8 Flash") & immediate tea donate auto-settles expired prior tea
  await q3(
    "update pools set status='withdrawn' where duration_preset='slow' and status in ('open','scheduled','paused','closed')",
  ).run();
  await mom("donate", {
    title: "au_tea_1",
    kind: "tea",
    releaseMode: "now",
    codes: "TEST-AU-TEA-1",
    baseUrl: "https://api.au.example/v1",
    modelItems: [
      { model: "3.1 Pro", usage: "20次" },
      { model: "3.8 Flash", usage: "50次" },
    ],
    expireLabel: "7天",
  });
  const tea1 = (await admin("list", { skipInventory: true })).rows.find(
    (r) => r.kind === "tea" && r.status === "scheduled",
  );
  await m2("join", { id: tea1.id });
  // Expire tea1 WITHOUT manually settling first, then immediately donate tea2 -> must auto-settle tea1 and succeed!
  await q3(
    "update pools set opens_at=?, draw_at=? where id=?",
    now - 18001000,
    now - 500,
    tea1.id,
  ).run();
  await mom("donate", {
    title: "au_tea_2",
    kind: "tea",
    releaseMode: "now",
    codes: "TEST-AU-TEA-2",
    baseUrl: "https://api.au.example/v1",
    modelItems: [{ model: "4C", usage: "10次" }],
    expireLabel: "7天",
  });
  assert.equal(
    await q3("select status from pools where id=?", tea1.id).first("status"),
    "settled",
  );
  const m2TeaPrize = (await m2("list", { skipInventory: true })).rows.find(
    (r) => r.id === tea1.id,
  ).prize;
  const rhTea = await m2("reheat", { id: m2TeaPrize, kind: "flash" });
  const rhTeaPool = (await admin("admin_pool", { id: rhTea.poolId })).pool;
  assert.deepEqual(rhTeaPool.modelItems, [
    { model: "3.1 Pro", usage: "20次" },
    { model: "3.8 Flash", usage: "50次" },
  ]);

  // 5) verifyKeys SSRF blocks trailing-dot localhost, *.localhost, and trailing-dot self-origin
  const sMom = await q3("select * from sessions where uid='au_mom'").first();
  for (const badUrl of [
    "https://localhost./v1",
    "https://sub.localhost/v1",
    "https://bank.invalid./v1",
    "https://svc.local./v1",
  ]) {
    await assert.rejects(
      business(
        e,
        sMom,
        { donor: true },
        {
          action: "donate",
          title: "ssrf2",
          kind: "flash",
          codes: "sk-ssrf2",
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
});
