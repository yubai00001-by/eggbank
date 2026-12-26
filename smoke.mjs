import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:5173";
const dev = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1"],
  { stdio: "inherit" },
);
try {
  let config;
  for (let i = 0; i < 90; i++) {
    try {
      config = await (await fetch(origin + "/bank/config")).json();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  assert.equal(config?.local, true);
  const html = await (await fetch(origin)).text();
  assert.ok(html.includes("激荡银行"));
  const post = (p, body, cookie = "") =>
    fetch(origin + "/bank/" + p, {
      method: "POST",
      headers: {
        cookie,
        origin,
        "x-bank": "1",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const r = await post("mock", { role: "donor" });
  assert.equal(r.status, 200);
  const c = r.headers.get("set-cookie").split(";")[0];
  assert.equal((await post("probe/donor", {}, c)).status, 200);
  assert.equal((await post("probe/member", {}, c)).status, 403);
  assert.equal((await post("logout", {}, c)).status, 200);
  console.log("PASS HTTP page, local donor, member denied, logout");
} finally {
  dev.kill();
}
