import { issueCaptcha, verifyCaptcha, consumeCaptchaToken } from "./captcha.js";
import {
  garden,
  interact,
  hasFreshPublicGardenCache,
  invalidateGardenCache,
} from "./garden.js";
import { business, tick, settleAll, invalidateAdminCache } from "./rounds.js";
import { nonce, tag, verifyTag, seal, open, sign, verify } from "./crypto.js";
import { permissions } from "./policy.js";
import {
  discord,
  discordAvatar,
  extractDiscordIdentity,
  member,
  headers,
  token,
  fail,
  Stop,
} from "./discord.js";

const q = (e, s, ...b) => e.DB.prepare(s).bind(...b);
const reply = (data, status = 200, h = {}) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private,no-store",
      "Referrer-Policy": "no-referrer",
      ...h,
    },
  });
const read = (r, k) =>
  r.headers
    .get("cookie")
    ?.split(/; */)
    .find((x) => x.startsWith(k + "="))
    ?.slice(k.length + 1) || "";
const name = (local) => (local ? "local-bank" : "__Host-bank");
const set = (key, v, max, local) =>
  key +
  "=" +
  v +
  "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
  max +
  (local ? "" : "; Secure");

const SESSION_TTL_MS = 432000 * 1000;
const IDLE_TTL_MS = 86400 * 1000;
const HUMAN_WINDOW_MS = 3600 * 1000;

const PRIVILEGED_ACTIONS = new Set([
  "approve",
  "unschedule",
  "freeze",
  "restore",
  "void",
  "pause",
  "resume",
  "withdraw",
  "note",
  "setting",
  "rules",
  "draw_now",
  "settle_now",
  "kick",
  "admin_data",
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
  "clear_notices",
  "delete",
  "delete_inventory",
  "hold",
  "release",
  "brand",
  "suggest_done",
  "suggest_del",
  "relay_pause",
  "relay_revoke",
  "relay_admin",
  "relay_resolve",
  "relay_billing",
]);

const ADMIN_READ_ACTIONS = new Set([
  "admin_data",
  "admin_ledger",
  "admin_pool",
  "admin_user",
  "admin_logs",
  "admin_comments",
]);

const ALLOWED_ROUND_VERIFY = new Set([
  "join",
  "donate",
  "reheat",
  "claim",
  "appeal",
  "comment",
]);

function roundVerifyActions(e) {
  return String(e.TURNSTILE_ROUND_ACTIONS || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => ALLOWED_ROUND_VERIFY.has(x));
}

const CRON_WINDOW_MS = 60000;
const usedCronNonces = new Map();
const cronInflight = new WeakMap();

export async function runCronJob(e, { now = Date.now(), mode = "auto" } = {}) {
  const key = e?.DB;
  if (key && typeof key === "object") {
    const running = cronInflight.get(key);
    if (running) {
      return { ok: true, skipped: true, reason: "running" };
    }
  }
  const exec = (async () => {
    const runCleanup =
      mode === "cleanup"
        ? true
        : mode === "settle"
          ? false
          : new Date(now).getUTCMinutes() % 10 === 0;
    if (runCleanup) {
      if (e.RELAY_CHANNELS) {
        await e.DB.batch([
          e.DB.prepare(
            "update relay_calls set state='unknown' where state='active' and started<?",
          ).bind(now - 130000),
          e.DB.prepare(
            "delete from relay_calls where id in (select id from relay_calls where started<? and state in ('ok','refund','charged_error') limit 1000)",
          ).bind(now - 30 * 86400000),
          e.DB.prepare(
            "delete from relay_daily where day<? and day not in (select ((started+28800000)/86400000)*86400000-28800000 from relay_calls where state='unknown')",
          ).bind(now - 32 * 86400000),
        ]);
      }
      await e.DB.batch(
        ["sessions", "oauth_states", "rates", "captcha_state"].map((table) =>
          e.DB.prepare(
            "DELETE FROM " +
              table +
              " WHERE rowid IN (SELECT rowid FROM " +
              table +
              " WHERE until<=? LIMIT 1000)",
          ).bind(now),
        ),
      );
      await tick(e);
      return { ok: true, kind: "full_tick", at: now };
    }
    await settleAll(e);
    return { ok: true, kind: "settle", at: now };
  })();
  if (key && typeof key === "object") {
    cronInflight.set(key, exec);
    try {
      return await exec;
    } finally {
      if (cronInflight.get(key) === exec) cronInflight.delete(key);
    }
  }
  return exec;
}

async function readJson(r) {
  let b;
  try {
    b = await r.json();
  } catch {
    fail(400, "请求格式错误");
  }
  if (!b || typeof b !== "object" || Array.isArray(b)) fail(400, "请求格式错误");
  return b;
}

async function verifyTurnstile(e, challenge, subject) {
  return consumeCaptchaToken(e, subject || "global", challenge);
}

async function needsSmartJoinVerify(e, s, r) {
  const now = Date.now();
  // Require fresh human proof every 1 hour to defeat unattended AFK join scripts
  const validUntil = Math.max(
    Number(s.human_until) || 0,
    s.until - (SESSION_TTL_MS - HUMAN_WINDOW_MS),
  );
  if (now > validUntil) return true;
  // Require Turnstile if user has an unresolved watch/held/appeal review
  const flagged = await q(
    e,
    "SELECT 1 FROM reviews WHERE uid=? AND status<>'released' LIMIT 1",
    s.uid,
  ).first();
  if (flagged) return true;
  // Require Turnstile if the current IP already saw >=2 other UIDs joining in the last 15m
  const ip = r.headers.get("cf-connecting-ip");
  if (ip) {
    const net = await tag(
      e.RISK_HMAC_SECRET,
      Math.floor(now / 86400000) + "/" + ip,
    );
    const peers = await q(
      e,
      "SELECT count(distinct uid) n FROM signals WHERE net=? AND uid<>? AND at>?",
      net,
      s.uid,
      now - 900000,
    ).first("n");
    if ((peers || 0) >= 2) return true;
  }
  return false;
}

const canClaim = (e, id) =>
  q(
    e,
    "SELECT 1 FROM vault v JOIN pools p ON p.id=v.pool WHERE winner=? AND p.status=? LIMIT 1",
    id,
    "settled",
  ).first();

export async function issue(e, id, roles, t, local = false) {
  const p = permissions(e, id, roles),
    allowed = p.donor || p.member;
  if (!allowed && !(await canClaim(e, id)))
    fail(403, "请先在社区取得基础认证后投蛋，或获得「能工智人」后参加抽奖。");
  const sid = nonce(),
    now = Date.now(),
    ttl = allowed ? 432000 : 600;
  const signed = await sign(e, sid);
  const ops = [];
  if (allowed)
    ops.push(
      q(
        e,
        "INSERT INTO users(uid,verified_until,created_at) VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET active=1,verified_until=excluded.verified_until",
        id,
        now + 300000,
        now,
      ),
    );
  ops.push(
    q(
      e,
      "INSERT INTO sessions(sid,uid,access,token,expires,checked,idle,until,human_until) VALUES(?,?,?,?,?,?,?,?,?)",
      sid,
      id,
      JSON.stringify(allowed ? roles : null),
      allowed ? await seal(e.OAUTH_TOKEN_SECRET, JSON.stringify(t), sid) : "",
      now + t.expires_in * 1000,
      now,
      now + IDLE_TTL_MS,
      now + ttl * 1000,
      now + HUMAN_WINDOW_MS,
    ),
  );
  await e.DB.batch(ops);
  return set(name(local), signed, ttl, local);
}

async function session(e, r, local, touchIdle = true) {
  let sid;
  try {
    sid = await verify(e, read(r, name(local)));
  } catch {
    fail(401, "请登录");
  }
  const now = Date.now();
  const s = await q(
    e,
    "SELECT * FROM sessions WHERE sid=? AND until>? AND idle>?",
    sid,
    now,
    now,
  ).first();
  if (!s) fail(401, "会话已过期");
  if (touchIdle && s.idle - now < IDLE_TTL_MS - 300000)
    await q(
      e,
      "UPDATE sessions SET idle=? WHERE sid=?",
      now + IDLE_TTL_MS,
      sid,
    ).run();
  return s;
}

export async function claimCheck(e, r, id, local = false) {
  const s = await session(e, r, local, false);
  const a = await q(
    e,
    "SELECT v.id FROM vault v JOIN pools p ON p.id=v.pool WHERE v.id=? AND winner=? AND p.status='settled' AND NOT EXISTS(SELECT 1 FROM events WHERE id='reheat:'||v.id)",
    id,
    s.uid,
  ).first();
  if (!a) fail(403, "无领取权限");
  return true;
}

async function check(e, s, local, manage, send) {
  let roles = JSON.parse(s.access);
  const now = Date.now();
  // Refresh slightly before the 300s join boundary (270s) to avoid race/skew false rejections
  if (
    roles !== null &&
    !local &&
    now - s.checked >= (manage ? 60000 : 270000)
  ) {
    const lock = await q(
      e,
      "UPDATE sessions SET lease=? WHERE sid=? AND lease<? AND checked=?",
      now + 60000,
      s.sid,
      now,
      s.checked,
    ).run();
    if (!lock.meta.changes) fail(429, "正在复核，请稍候", 2);
    try {
      let t = JSON.parse(await open(e.OAUTH_TOKEN_SECRET, s.token, s.sid));
      const refresh = async () => {
        const n = await token(
          e,
          { grant_type: "refresh_token", refresh_token: t.refresh_token },
          send,
        );
        t = { ...n, refresh_token: n.refresh_token || t.refresh_token };
        await q(
          e,
          "UPDATE sessions SET token=?,expires=? WHERE sid=?",
          await seal(e.OAUTH_TOKEN_SECRET, JSON.stringify(t), s.sid),
          Date.now() + n.expires_in * 1000,
          s.sid,
        ).run();
      };
      const expired = s.expires <= now + 30000;
      if (expired) await refresh();
      try {
        roles = await member(e, s.uid, t, send);
      } catch (err) {
        if (err.status !== 401 || expired) throw err;
        await refresh();
        roles = await member(e, s.uid, t, send);
      }
      const checkedAt = Date.now();
      const p = permissions(e, s.uid, roles);
      const keep = p.donor || p.member;
      const syncOps = [
        q(
          e,
          "UPDATE sessions SET access=?,checked=?,lease=0 WHERE sid=?",
          JSON.stringify(keep ? roles : null),
          checkedAt,
          s.sid,
        ),
        q(
          e,
          "UPDATE users SET verified_until=?,active=? WHERE uid=?",
          keep ? checkedAt + 300000 : 0,
          +keep,
          s.uid,
        ),
      ];
      if (roles?.profile) {
        syncOps.push(
          q(
            e,
            "INSERT OR REPLACE INTO events VALUES(?,?,'identity','',?,?)",
            "identity:" + s.uid,
            s.uid,
            JSON.stringify(roles.profile),
            checkedAt,
          ),
        );
      }
      await e.DB.batch(syncOps);
      if (!keep) {
        roles = null;
        await q(
          e,
          "UPDATE sessions SET access='null',token='',until=min(until,?) WHERE uid=?",
          checkedAt + 600000,
          s.uid,
        ).run();
      }
    } catch (err) {
      await q(e, "UPDATE sessions SET lease=0 WHERE sid=?", s.sid).run();
      if (err.status === 401)
        await q(e, "DELETE FROM sessions WHERE sid=?", s.sid).run();
      throw err;
    }
  }
  return { ...permissions(e, s.uid, roles || []), claimOnly: roles === null };
}

async function rate(e, r, action) {
  const now = Date.now(),
    bucket = await tag(
      e.RISK_HMAC_SECRET,
      action +
        ":" +
        (r.headers.get("CF-Connecting-IP") || "dev") +
        ":" +
        Math.floor(now / 60000),
    );
  const a = await q(
    e,
    "INSERT INTO rates VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET n=n+1 WHERE n<120 RETURNING n",
    bucket,
    now + 120000,
  ).first();
  if (!a) fail(429, "请稍候再试", 60);
}

export async function api(r, e, local = false, send = fetch) {
  const u = new URL(r.url),
    path = u.pathname.slice(6),
    post = r.method === "POST";
  try {
    if (
      !local &&
      (e.LOCAL_MOCK === "true" ||
        !e.APP_ORIGIN?.startsWith("https://") ||
        ![
          "DISCORD_CLIENT_ID",
          "DISCORD_CLIENT_SECRET",
          "REQUIRED_GUILD_ID",
          "REQUIRED_ROLE_IDS",
          "DONOR_ROLE_IDS",
          "RISK_HMAC_SECRET",
          "SESSION_SIGNING_SECRET",
          "SESSION_ENCRYPTION_SECRET",
          "OAUTH_TOKEN_SECRET",
          "KEY_ENCRYPTION_SECRET",
          "KEY_FINGERPRINT_SECRET",
          "KEY_VERSION",
        ].every((k) => e[k]))
    )
      fail(503, "请完成独立环境配置");
    if (path === "cron" && post) {
      if (!e.SESSION_SIGNING_SECRET) fail(503, "请完成独立环境配置");
      const sig = r.headers.get("x-bank-cron-sig") || "";
      if (!sig) fail(401, "缺少定时签名");
      const body = await readJson(r);
      const ts = Number(body.ts);
      const cronNonce =
        typeof body.nonce === "string" ? body.nonce.trim() : "";
      const mode = ["auto", "cleanup", "settle"].includes(body.mode)
        ? body.mode
        : "auto";
      const now = Date.now();
      if (
        !Number.isSafeInteger(ts) ||
        Math.abs(now - ts) > CRON_WINDOW_MS ||
        cronNonce.length < 16 ||
        cronNonce.length > 128
      )
        fail(401, "定时签名无效或已过期");
      const canonical = `bank-cron:${ts}:${cronNonce}:${mode}`;
      if (!(await verifyTag(e.SESSION_SIGNING_SECRET, canonical, sig)))
        fail(401, "定时签名校验失败");
      for (const [k, exp] of usedCronNonces) {
        if (exp <= now) usedCronNonces.delete(k);
      }
      if (usedCronNonces.has(cronNonce)) fail(409, "重复的定时请求");
      const replayBucket =
        "cron:" + (await tag(e.SESSION_SIGNING_SECRET, canonical));
      const claimed = await q(
        e,
        "INSERT INTO rates VALUES(?,1,?) ON CONFLICT(bucket) DO NOTHING RETURNING n",
        replayBucket,
        now + CRON_WINDOW_MS * 2,
      ).first();
      if (!claimed) fail(409, "重复的定时请求");
      if (usedCronNonces.size >= 4096) usedCronNonces.clear();
      usedCronNonces.set(cronNonce, now + CRON_WINDOW_MS * 2);
      return reply(await runCronJob(e, { now, mode }));
    }
    if (
      u.origin !== e.APP_ORIGIN ||
      (post &&
        (r.headers.get("origin") !== u.origin ||
          r.headers.get("x-bank") !== "1" ||
          !r.headers.get("content-type")?.startsWith("application/json")))
    )
      fail(403, "请求来源不符");
    if (path === "garden" && r.method === "GET") {
      if (!local) {
        if (hasFreshPublicGardenCache(e)) return reply(await garden(e));
        await rate(e, r, "garden");
      }
      return reply(await garden(e));
    }
    if (path === "captcha" && r.method === "GET") {
      if (!local) await rate(e, r, "captcha");
      const subject = r.headers.get("CF-Connecting-IP") || "dev";
      return reply(await issueCaptcha(e, subject));
    }
    if (path === "captcha/verify" && post) {
      if (!local) await rate(e, r, "captcha_v");
      const subject = r.headers.get("CF-Connecting-IP") || "dev";
      return reply(await verifyCaptcha(e, subject, await readJson(r)));
    }
    if (path === "config")
      return reply({
        local,
        site: local ? "" : "spirit",
        roundVerify: local ? [] : roundVerifyActions(e),
      });
    if (path === "boot" && r.method === "GET") {
      const config = {
        local,
        site: local ? "" : "spirit",
        roundVerify: local ? [] : roundVerifyActions(e),
      };
      let s = null;
      try {
        s = await session(e, r, local, false);
      } catch (err) {
        if (!(err instanceof Stop) || err.status !== 401) throw err;
      }
      if (!s) {
        if (!local && !hasFreshPublicGardenCache(e)) {
          await rate(e, r, "garden");
        }
        return reply({
          config,
          me: null,
          data: { rows: [], garden: await garden(e) },
        });
      }
      let p;
      try {
        p = await check(e, s, local, false, send);
      } catch (err) {
        if (err instanceof Stop && err.status === 401) {
          const g = await garden(e);
          return reply({ config, me: null, data: { rows: [], garden: g } });
        }
        throw err;
      }
      const bucket = await tag(
        e.RISK_HMAC_SECRET,
        [s.uid, "list", Math.floor(Date.now() / 60000)].join(":"),
      );
      if (
        !(await q(
          e,
          "insert into rates values(?,1,?) on conflict(bucket) do update set n=n+1 where n<? returning n",
          bucket,
          Date.now() + 120000,
          30,
        ).first())
      )
        fail(429, "操作频繁，请稍后重试", 60);
      const wantMine = u.searchParams.get("mine") === "1";
      const wantInv = u.searchParams.get("inv") === "1";
      const result = await business(
        e,
        s,
        p,
        { action: "list", mine: wantMine, page: 0, skipInventory: !wantInv },
        local,
        r,
      );
      if (!p.claimOnly)
        result.garden = await garden(
          e,
          s,
          result.rows.map((x) => x.id),
        );
      return reply({ config, me: p, data: result });
    }
    if (import.meta.env?.DEV && path === "mock" && local && post) {
      const { role } = await readJson(r);
      const map = {
        member: ["active"],
        guest2: ["active"],
        guest3: ["active"],
        donor: ["base"],
        both: ["base", "active"],
        admin: ["active"],
        denied: [],
      };
      if (!Object.hasOwn(map, role)) fail(400, "未知角色");
      return reply({ ok: true }, 200, {
        "Set-Cookie": await issue(
          e,
          role,
          map[role],
          { expires_in: 3600 },
          true,
        ),
      });
    }
    const redirect_uri = e.APP_ORIGIN + "/bank/callback";
    if (path === "start" && post && !local) {
      await rate(e, r, "start");
      const { challenge } = await readJson(r);
      if (!(await verifyTurnstile(e, challenge, r.headers.get("CF-Connecting-IP") || "dev")))
        fail(403, "请重新完成人机验证");
      const state = nonce(),
        binding = nonce();
      await q(
        e,
        "INSERT INTO oauth_states VALUES(?,?)",
        await tag(e.SESSION_SIGNING_SECRET, state + ":" + binding),
        Date.now() + 300000,
      ).run();
      return reply(
        {
          url:
            "https://discord.com/oauth2/authorize?" +
            new URLSearchParams({
              state,
              redirect_uri,
              scope: "identify guilds.members.read",
              response_type: "code",
              client_id: e.DISCORD_CLIENT_ID,
            }),
        },
        200,
        { "Set-Cookie": set("__Host-flow", binding, 300, false) },
      );
    }
    if (path === "callback" && !local && r.method === "GET") {
      await rate(e, r, "callback");
      const state = u.searchParams.get("state"),
        code = u.searchParams.get("code");
      if (
        !state ||
        !code ||
        !(await q(
          e,
          "DELETE FROM oauth_states WHERE digest=? AND until>? RETURNING digest",
          await tag(
            e.SESSION_SIGNING_SECRET,
            state + ":" + read(r, "__Host-flow"),
          ),
          Date.now(),
        ).first())
      )
        fail(400, "授权过期或取消，请重新登录");
      const t = await token(
        e,
        { grant_type: "authorization_code", code, redirect_uri },
        send,
      );
      const user = await discord("users/@me", headers(t), send);
      const roles = await member(e, user.id, t, send);
      const cookie = await issue(e, user.id, roles, t);
      const identity = extractDiscordIdentity(user, roles?.profile?.nick);
      if (identity) {
        await q(
          e,
          "insert or replace into events values(?,?,'identity','',?,?)",
          "identity:" + user.id,
          user.id,
          JSON.stringify(identity),
          Date.now(),
        ).run();
      }
      return reply({}, 303, {
        Location: "/",
        "Set-Cookie": cookie,
      });
    }
    if (path === "round" && post) {
      const b = await readJson(r);
      const action = b.action;
      if (typeof action !== "string" || action.length > 24)
        fail(400, "请求错误");
      // Passive list polls do NOT extend idle TTL, stopping infinite AFK loops
      const s = await session(e, r, local, action !== "list");
      const exempt = ["claim", "relay_rotate", "feedback", "appeal"].includes(action);
      const p = exempt
        ? {}
        : await check(e, s, local, PRIVILEGED_ACTIONS.has(action), send);
      const bucket = await tag(
        e.RISK_HMAC_SECRET,
        [s.uid, action, Math.floor(Date.now() / 60000)].join(":"),
      );
      const limit =
        action === "donate"
          ? 6
          : ["join", "leave"].includes(action)
            ? 10
            : ADMIN_READ_ACTIONS.has(action)
              ? 120
              : 40;
      if (
        !(await q(
          e,
          "insert into rates values(?,1,?) on conflict(bucket) do update set n=n+1 where n<? returning n",
          bucket,
          Date.now() + 120000,
          limit,
        ).first())
      )
        fail(429, "操作频繁，请稍后重试", 60);

      if (!local) {
        const forced = roundVerifyActions(e).includes(
          action === "relay_rotate" ? "claim" : action,
        );
        const smartJoin =
          action === "join" && !forced && (await needsSmartJoinVerify(e, s, r));
        if (forced || smartJoin) {
          if (!b.challenge) {
            return reply(
              {
                error: "请完成安全验证后继续",
                verifyRequired: true,
                verifyAction: "bank",
              },
              403,
            );
          }
          if (!(await verifyTurnstile(e, b.challenge, r.headers.get("CF-Connecting-IP") || "dev")))
            fail(403, "请重新完成人机验证");
          if (action === "join") {
            await q(
              e,
              "UPDATE sessions SET human_until=? WHERE sid=?",
              Date.now() + HUMAN_WINDOW_MS,
              s.sid,
            ).run();
          }
        }
      }

      if (
        [
          "comment",
          "like",
          "unshare",
          "pin",
          "hide",
          "privacy",
          "brand",
          "del_comment",
        ].includes(action)
      ) {
        const out = await interact(e, s, p, b);
        invalidateGardenCache(e);
        return reply(out);
      }
      const result = await business(e, s, p, b, local, r);
      if (action !== "list" && !ADMIN_READ_ACTIONS.has(action)) {
        invalidateGardenCache(e);
        invalidateAdminCache(e);
      }
      if (action === "list" && !p.claimOnly)
        result.garden = await garden(
          e,
          s,
          result.rows.map((x) => x.id),
        );
      return reply(result);
    }
    if (path === "logout" && post) {
      const s = await session(e, r, local, false).catch(() => null);
      if (s) await q(e, "DELETE FROM sessions WHERE sid=?", s.sid).run();
      return reply({}, 200, { "Set-Cookie": set(name(local), "", 0, local) });
    }
    if (path === "me" || (path.startsWith("probe/") && post)) {
      const s = await session(e, r, local, false);
      const p = await check(
        e,
        s,
        local,
        path === "probe/admin",
        send,
      );
      if (path === "me") return reply(p);
      const key = path.slice(6);
      if (!["admin", "member", "donor"].includes(key) || !p[key])
        fail(403, "当前账号没有这项权限");
      return reply({ ok: true });
    }
    fail(404, "未开放");
  } catch (err) {
    const known = err instanceof Stop,
      status = known ? err.status : 503,
      error = known ? err.message : "服务暂不可用，请稍后重试";
    if (!known) console.error("[bank api error]", path, err);
    if (path === "callback")
      return reply({}, 303, {
        Location: "/?notice=" + encodeURIComponent(error),
      });
    return reply(
      { error },
      status,
      err.retry ? { "Retry-After": String(err.retry) } : {},
    );
  }
}
