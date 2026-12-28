import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../preview/offline.js";
import { bundle, unpack } from "../worker/bundle.js";
test("private batch configuration survives withdrawal and reuse", async () => {
  const role = (role) => simulate("mock", { role });
  const act = (action, b = {}) => simulate("round", { action, ...b });
  await role("donor");
  const info = {
    baseUrl: "https://api.example.org/v1",
    models: "a,b",
    validity: "7天",
    instructions: "A\nB",
  };
  const form = {
    title: "batch",
    codes: "TEST-A\nTEST-B",
    parts: 1,
    full: "draw",
    fixed: 2,
    kind: "tea",
    minutes: 1,
    reuse: [],
  };
  await act("donate", { ...form, ...info });
  const list = await act("list", { page: 0 });
  assert(!JSON.stringify(list).includes(info.baseUrl));
  await act("withdraw", { id: list.rows[0].id });
  const reuse = (await act("list", { page: 0 })).inventory;
  assert.equal(reuse.length, 2);
  await act("donate", {
    ...form,
    codes: "",
    reuse: reuse.map((x) => x.id),
  });
  const row = (await act("list", { page: 0 })).rows[0];
  const id = row.id;
  if (row.status === "review") {
    await role("admin");
    await act("approve", { id });
  }
  const real = Date.now;
  Date.now = () => real() + 1000;
  const users = ["member", "guest2"];
  for (const u of users) {
    await role(u);
    await act("join", { id });
  }
  Date.now = () => real() + 18001000;
  await act("list", { page: 0 });
  Date.now = real;
  const got = [];
  for (const u of users) {
    await role(u);
    const r = await act("claim", { id });
    assert.deepEqual(r.info, info);
    got.push(r.plain);
  }
  assert.deepEqual(got.sort(), ["TEST-A", "TEST-B"]);
});
test("offline simulator supports shares, del_comment, delete_inventory and admin delete", async () => {
  const role = (r) => simulate("mock", { role: r });
  const act = (action, b = {}) => simulate("round", { action, ...b });
  await role("donor");
  await act("donate", {
    title: "shared-demo",
    kind: "flash",
    codes: "TEST-SHARE1",
    shares: 3,
    baseUrl: "https://api.example.org/v1",
    modelItems: [{ model: "4C", usage: "10次" }],
    expireLabel: "长期有效",
    comments: true,
    screen: true,
    parts: 1,
    reuse: [],
  });
  const pool = (await act("list", { page: 0 })).rows[0];
  assert.equal(pool.status, "review");
  assert.equal(pool.key_count, 3);
  assert.equal(pool.rawKeyCount, 1);
  assert.equal(pool.shares, 3);
  // Donor can release from 鸡蛋留存处
  await act("approve", { id: pool.id });
  await role("member");
  await act("comment", { id: pool.id, text: "谢谢蛋妈", share: true });
  const mid = (await act("list", { page: 0 })).garden.threads.find(
    (m) => m.pool === pool.id,
  ).id;
  await act("del_comment", { id: pool.id, mid });
  assert.equal(
    (await act("list", { page: 0 })).garden.threads.filter(
      (m) => m.pool === pool.id,
    ).length,
    0,
  );
  // Withdraw -> inventory has 3 shares -> delete 1 share
  await role("donor");
  await act("withdraw", { id: pool.id });
  const invBefore = (await act("list", { page: 0 })).inventory;
  assert.equal(invBefore.length, 3);
  await act("delete_inventory", { ids: [invBefore[0].id] });
  assert.equal((await act("list", { page: 0 })).inventory.length, 2);
  // Admin deletes pool cleanly
  await role("admin");
  await act("delete", { id: pool.id });
  assert.ok(
    !(await act("list", { page: 0 })).rows.some((r) => r.id === pool.id),
  );
  // Private member suggestions -> admin review / resolve / delete
  await role("member");
  await act("suggest", { cat: "feature", body: "希望音乐列表支持搜索" });
  await role("admin");
  const ad = await act("admin_data", {});
  assert.equal(ad.overview.openSuggestions, 1);
  assert.equal(ad.suggestions.length, 1);
  const sgId = ad.suggestions[0].id;
  await act("suggest_done", { id: sgId, done: true });
  assert.equal((await act("admin_data", {})).overview.openSuggestions, 0);
  await act("suggest_del", { id: sgId });
  assert.equal((await act("admin_data", {})).suggestions.length, 0);

  // Default poolMutex off + leave & re-join on both tea and short pools
  assert.equal((await act("list", { page: 0 })).rules.poolMutex, false);
  await role("donor");
  await act("donate", {
    title: "offline-tea",
    kind: "tea",
    codes: "TEST-OTEA",
    baseUrl: "https://api.example.org/v1",
    modelItems: [{ model: "4C", usage: "5次" }],
    expireLabel: "长期有效",
    parts: 1,
    reuse: [],
  });
  await act("donate", {
    title: "offline-flash",
    kind: "flash",
    codes: "TEST-OFLASH",
    baseUrl: "https://api.example.org/v1",
    modelItems: [{ model: "4C", usage: "5次" }],
    expireLabel: "长期有效",
    fixed: 1,
    parts: 1,
    reuse: [],
  });
  const oRows = (await act("list", { page: 0 })).rows;
  const oTea = oRows.find((r) => r.title.startsWith("offline-tea"));
  const oFlash = oRows.find((r) => r.title.startsWith("offline-flash"));
  await act("approve", { id: oFlash.id });
  await role("guest3");
  await act("join", { id: oTea.id });
  await act("join", { id: oFlash.id });
  await act("leave", { id: oFlash.id });
  await act("leave", { id: oTea.id });
  await act("join", { id: oTea.id });
  const afterLeave = (await act("list", { page: 0 })).rows;
  assert.equal(afterLeave.find((r) => r.id === oFlash.id).current_count, 0);
  assert.equal(afterLeave.find((r) => r.id === oTea.id).current_count, 1);
  await role("admin");
  await act("freeze", { id: oTea.id, reason: "test" });
  await role("guest3");
  await assert.rejects(act("leave", { id: oTea.id }));

  // Offline super-admin relational ledger, pool edit, kick_ticket, ban/unban, clear_win, comment restore
  await role("admin");
  await act("restore", { id: oTea.id });
  await act("kick_ticket", { id: oTea.id, who: "guest3" });
  assert.equal((await act("admin_pool", { id: oTea.id })).tickets.length, 0);
  await act("admin_edit_pool", {
    id: oFlash.id,
    baseTitle: "edited-flash",
    maxParticipants: 3,
  });
  assert.match(
    (await act("admin_pool", { id: oFlash.id })).pool.title,
    /^edited-flash/,
  );
  await act("ban_user", { who: "guest3", reason: "offline test" });
  await role("guest3");
  assert.equal((await act("list", { page: 0 })).banned, true);
  await assert.rejects(act("join", { id: oFlash.id }));
  await role("admin");
  await act("unban_user", { who: "guest3" });
  await role("guest3");
  await act("join", { id: oFlash.id });
  await role("admin");
  await act("draw_now", { id: oFlash.id });
  const offLedger = await act("admin_ledger", { who: "guest3", side: "winner" });
  assert.equal(offLedger.total, 1);
  assert.equal(offLedger.items[0].donor, "donor");
  assert.ok(!JSON.stringify(offLedger).includes("TEST-OFLASH"));
  const offUser = await act("admin_user", { who: "guest3" });
  assert.equal(offUser.wonKeys.length, 1);
  await act("clear_win", { scope: "user", who: "guest3" });
  assert.equal((await act("admin_user", { who: "guest3" })).profile.winsToday, 0);

  // One-click admin demo seeder populates full showcase (clusters, ledger, suggestions, inventory)
  const seeded = await simulate("seed_admin", {});
  assert.equal(seeded.who, "admin");
  const adSeed = await act("admin_data", {});
  assert.ok(adSeed.clusters.length >= 1);
  assert.ok(adSeed.suggestions.length >= 2);
  const memberRel = await act("admin_user", { who: "member" });
  assert.ok(memberRel.relatedAccounts.some((r) => r.uid === "guest2"));
});
test("legacy keys and invalid endpoints", () => {
  assert.deepEqual(unpack("TEST-X"), { plain: "TEST-X", info: {} });
  for (const baseUrl of [
    "javascript:x",
    "http://example.org",
    "https://example.org/?token=test",
    "https://user:pass@example.org",
  ])
    assert.throws(() => bundle({ baseUrl }, assert.fail));
});
