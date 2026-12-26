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
  await act("donate", { ...form, codes: "", reuse });
  const id = (await act("list", { page: 0 })).rows[0].id;
  await role("admin");
  await act("approve", { id });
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
