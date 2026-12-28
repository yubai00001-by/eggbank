import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Miniflare } from "miniflare";
import { nonce } from "../worker/crypto.js";
import { captchaPayload } from "./support/captcha.mjs";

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
const e = { DB, SESSION_SIGNING_SECRET: nonce() };

test("captcha challenges and pass tokens survive across worker isolates and stay single-use", async () => {
  // Two module instances model two Cloudflare Worker isolates: they share only D1.
  const A = await import("../worker/captcha.js?isolate=a");
  const B = await import("../worker/captcha.js?isolate=b");

  const issued = await A.issueCaptcha(e, "203.0.113.9");
  assert.ok(issued?.challenge_id);

  const answer = captchaPayload(issued);
  // Answer checked by a different isolate than the one that issued the challenge.
  const verified = await B.verifyCaptcha(e, "203.0.113.9", answer);
  assert.equal(verified.verified, true, verified.message);
  assert.ok(verified.pass_token);

  // Pass token minted by B is honoured by A, and can only be spent once.
  assert.equal(await A.consumeCaptchaToken(e, "203.0.113.9", verified.pass_token), true);
  assert.equal(await B.consumeCaptchaToken(e, "203.0.113.9", verified.pass_token), false);

  // The challenge itself is consumed on first attempt.
  assert.equal((await B.verifyCaptcha(e, "203.0.113.9", answer)).verified, false);
});

test("malformed captcha trail returns verified=false instead of throwing", async () => {
  const C = await import("../worker/captcha.js?isolate=c");
  for (const badTrail of [
    [null, null, null, null],
    [
      { x: "bad", t: 0 },
      { x: 10, t: 50 },
      { x: 20, t: 100 },
      { x: 30, t: 200 },
    ],
  ]) {
    const issued = await C.issueCaptcha(e, "203.0.113.10");
    const res = await C.verifyCaptcha(e, "203.0.113.10", {
      challenge_id: issued.challenge_id,
      x: 100,
      duration_ms: 300,
      trail: badTrail,
      trusted: true,
      proof: C.computeProof(issued.challenge_id, 100, 300, badTrail.length),
    });
    assert.equal(res.verified, false);
  }
});

test("issued captcha carved slots never overlap horizontally", async () => {
  const D = await import("../worker/captcha.js?isolate=d");
  for (let i = 0; i < 40; i++) {
    const issued = await D.issueCaptcha(e, "203.0.113.11");
    const svg = decodeURIComponent(issued.bg_url.split(",")[1]);
    const xs = [...svg.matchAll(/transform="translate\((\d+),(\d+)\)/g)]
      .map((m) => Number(m[1]))
      .sort((a, b) => a - b);
    assert.equal(xs.length, 3);
    assert.ok(xs[1] - xs[0] >= issued.piece_size, `overlap 0-1: ${xs}`);
    assert.ok(xs[2] - xs[1] >= issued.piece_size, `overlap 1-2: ${xs}`);
  }
});
