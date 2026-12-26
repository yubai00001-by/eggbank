import http from "node:http";
import fs from "node:fs";
import { Miniflare } from "miniflare";
import { api, issue } from "./worker/api.js";
import { tick } from "./worker/rounds.js";
import { nonce } from "./worker/crypto.js";
const arg = process.env.PHONE_ORIGIN?.trim() || "http://127.0.0.1:5173";
const cnb = arg === "cnb";
let origin = cnb ? null : new URL(arg).origin;
const remote = origin !== "http://127.0.0.1:5173";
if (remote && !cnb && !origin.startsWith("https://"))
  throw Error("请使用 HTTPS 地址或 PHONE_ORIGIN=cnb");
function source(h) {
  if (h["sec-fetch-site"] && h["sec-fetch-site"] !== "same-origin") return null;
  if (h.origin) return h.origin;
  if (h.referer && h["sec-fetch-site"] === "same-origin") {
    try {
      return new URL(h.referer).origin;
    } catch {}
  }
  return null;
}
const allowedCNB = (x) =>
  typeof x === "string" &&
  /^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.cnb\.run$/.test(x);
const mf = new Miniflare({
  modules: true,
  script: "export default {fetch(){return new Response()}}",
  d1Databases: ["DB"],
  compatibilityDate: "2026-05-15",
});
const DB = await mf.getD1Database("DB");
for (const file of fs
  .readdirSync("drizzle")
  .filter((f) => f.endsWith(".sql"))
  .sort())
  await DB.batch(
    fs
      .readFileSync("drizzle/" + file, "utf8")
      .split("--> statement-breakpoint")
      .map((x) => DB.prepare(x.trim())),
  );
const e = {
  DB,
  APP_ORIGIN: origin,
  ADMIN_DISCORD_IDS: "admin",
  SPONSOR_DISCORD_IDS: "sponsor",
  DONOR_ROLE_IDS: "base",
  REQUIRED_ROLE_IDS: "active",
  KEY_VERSION: 1,
};
for (const k of [
  "OAUTH_TOKEN",
  "SESSION_SIGNING",
  "SESSION_ENCRYPTION",
  "KEY_ENCRYPTION",
  "KEY_FINGERPRINT",
  "RISK_HMAC",
])
  e[k + "_SECRET"] = nonce();
const pin = nonce(18),
  gate = nonce(),
  roles = {
    member: ["active"],
    guest2: ["active"],
    guest3: ["active"],
    both: ["base", "active"],
    donor: ["base"],
    admin: ["active"],
    sponsor: ["base"],
    denied: [],
  };
const secure = remote ? "; Secure" : "";
const page = fs.readFileSync(".phone/index.html");
const server = http.createServer(async (req, res) => {
  const send = (code, body) => {
    res.statusCode = code;
    res.end(body);
  };
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  try {
    const path = new URL(req.url, origin || "https://invalid.invalid").pathname;
    const post = req.method === "POST";
    const src = source(req.headers);
    const wrong = () => {
      const msg =
        !src || src === "null"
          ? "无法确认来源。请复制 5173 外网地址到手机系统浏览器直接打开，不要在聊天内嵌页输入。"
          : "预览地址不匹配。请使用本次启动的地址。若 CNB 网址已变化，请重启并使用 PHONE_ORIGIN=cnb npm run preview:phone，然后输入新验收码。";
      if (path.startsWith("/bank/")) {
        res.setHeader("Content-Type", "application/json");
        return send(403, JSON.stringify({ error: msg }));
      }
      return send(
        403,
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:10%;font:18px/1.7 system-ui">' +
          msg +
          '<p><a href="/">返回验收入口</a></p>',
      );
    };
    if (
      post &&
      (origin ? src !== origin : path !== "/unlock" || !allowedCNB(src))
    )
      return wrong();
    let body = "";
    if (post) {
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 150000) return send(413, "内容过长");
      }
    }
    if (
      path === "/unlock" &&
      post &&
      new URLSearchParams(body).get("pin") === pin
    ) {
      if (origin && src !== origin) return wrong();
      if (!origin) {
        if (!cnb || !allowedCNB(src)) return wrong();
        origin = src;
        e.APP_ORIGIN = src;
        console.log("本次验收已锁定", src);
      }
      res.setHeader(
        "Set-Cookie",
        "bank-gate=" +
          gate +
          "; Max-Age=7200; HttpOnly; SameSite=Strict; Path=/" +
          secure,
      );
      res.setHeader("Location", "/");
      return send(303, "");
    }
    if (!req.headers.cookie?.split(/; */).includes("bank-gate=" + gate)) {
      if (path.startsWith("/bank/"))
        return send(
          401,
          JSON.stringify({ error: "验收已过期，请刷新并重新输入验收码" }),
        );
      return send(
        200,
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#fff6dd;color:#204636;padding:10%;font:18px system-ui"><h2>激荡银行 · 手机验收</h2><p>请用系统浏览器直接打开。验收码见启动终端，重启后需使用新码。仅限测试 Key。</p><form action="/unlock" method="post"><input type="password" name="pin" style="padding:12px;font-size:16px;max-width:100%;width:100%;box-sizing:border-box" placeholder="输入终端中的验收码" required><button style="padding:12px;width:100%;margin-top:12px;background:#ffda67;border-radius:8px;font-size:16px">进入</button></form>' +
          (post ? "验收码有误，请重新输入。" : ""),
      );
    }
    if (path === "/") return send(200, page);
    if (/^\/assets\/[a-zA-Z0-9_.-]+\.js$/.test(path)) {
      res.setHeader("Content-Type", "text/javascript");
      return send(200, fs.readFileSync(".phone" + path));
    }
    if (!path.startsWith("/bank/")) return send(404, "");
    res.setHeader("Content-Type", "application/json");
    if (path === "/bank/mock" && post) {
      const role = JSON.parse(body).role;
      if (!Object.hasOwn(roles, role) || role === "denied")
        return send(
          403,
          JSON.stringify({ error: "未持有任一准入身份组，未建档" }),
        );
      res.setHeader(
        "Set-Cookie",
        (await issue(e, role, roles[role], { expires_in: 3600 }, true)) +
          secure,
      );
      return send(200, "{}");
    }
    const r = await api(
      new Request(origin + path, {
        method: req.method,
        headers: post ? { ...req.headers, origin: src } : req.headers,
        body: post ? body : undefined,
      }),
      e,
      true,
    );
    if (r.headers.has("set-cookie"))
      res.setHeader("Set-Cookie", r.headers.get("set-cookie") + secure);
    return send(r.status, await r.text());
  } catch {
    return send(500, JSON.stringify({ error: "预览服务异常，请重试" }));
  }
});
setInterval(
  () => tick(e).catch(() => console.error("巡检失败")),
  60000,
).unref();
server.listen(5173, remote ? "0.0.0.0" : "127.0.0.1", () =>
  console.log(
    "临时验收地址",
    origin || "CNB 端口 5173（首次正确验收后锁定）",
    "验收码（仅私下交给测试人）",
    pin,
  ),
);
