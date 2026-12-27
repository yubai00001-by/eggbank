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
