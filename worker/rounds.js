import { nonce, tag, wrap, unwrap } from "./crypto.js";
import { fail, defaultDiscordAvatar, Stop } from "./discord.js";
import { plan, dashboard, manage, claimGrant } from "./grants.js";
import { alert, pool as recommend } from "./policy.js";
import { invalidateGardenCache } from "./garden.js";
import {
  PRESET_BANK_MAX_LEN,
  cleanPresetVar,
  normalizePresetBankText,
  parsePresetBank,
} from "./preset-copy.js";
import {
  getBanInfo,
  adminData,
  adminLedger,
  adminPool,
  adminEditPool,
  adminKickTicket,
  adminUser,
  adminBanUser,
  adminUnbanUser,
  adminClearWin,
  adminDeleteInventory,
  adminLogs,
  adminComments,
} from "./admin.js";
const clock = "cast(unixepoch('subsec')*1000 as integer)";
const due = `select id from pools where status in ('open','scheduled','closed','paused') and json_extract(rules_json,'$.frozen') is null and coalesce(closed_at,draw_at)<=${clock} order by coalesce(closed_at,draw_at),id limit 1`;
const cd =
  "coalesce((select cast(value as integer) from settings where name='cooldown'),60)";
const dailyCap =
  "coalesce((select cast(value as integer) from settings where name='daily_limit'),2)";
const mutexOn =
  "coalesce((select value from settings where name='pool_mutex'),'0')='1'";
const eligible = (uid, t) =>
  `not exists(select 1 from wins w where w.uid=${uid} and w.at>${t}-60000*${cd}) and (select count(*) from wins w where w.uid=${uid} and w.at>=((${t}+28800000)/86400000)*86400000-28800000)<${dailyCap}`;
const RULE_KEYS = [
  "visibility",
  "stop",
  "playlist",
  "winner_display",
  "daily_limit",
  "short_full_action",
  "pool_mutex",
  "flash_min",
  "normal_min",
  "short_mult",
  "tea_min",
  "tea_cap",
];
const ADMIN_ONLY_SETTING_KEYS = ["preset_copy_enabled", "preset_copy_bank"];
async function loadSettings(e, includeAdmin = false) {
  const keys = includeAdmin
    ? [...RULE_KEYS, ...ADMIN_ONLY_SETTING_KEYS]
    : RULE_KEYS;
  const rows = (
    await e.DB.prepare(
      `select name,value from settings where name in (${keys.map(() => "?").join(",")},'cooldown')`,
    )
      .bind(...keys)
      .all()
  ).results;
  const map = Object.fromEntries(rows.map((x) => [x.name, x.value]));
  const num = (k, def, min, max) => {
    const v = Number(map[k]);
    return Number.isInteger(v) && v >= min && v <= max ? v : def;
  };
  return {
    raw: map,
    cooldown: num("cooldown", 60, 0, 1440),
    dailyLimit: num("daily_limit", 2, 1, 20),
    shortFullAction: map.short_full_action === "draw" ? "draw" : "lock",
    poolMutex: map.pool_mutex === "1",
    flashMin: num("flash_min", 1, 1, 60),
    normalMin: num("normal_min", 3, 1, 180),
    shortMult: num("short_mult", 5, 1, 20),
    teaMin: num("tea_min", 300, 10, 1440),
    teaCap: num("tea_cap", 100, 10, 500),
  };
}
const sql =
  (e) =>
  (s, ...a) =>
    e.DB.prepare(s).bind(...a);
const guard = (condition) =>
  `insert into assertions select 0 where not (${condition})`;
const audit = (q, uid, kind, target, detail = "") =>
  q(
    `insert into events values(?,?,?,?,?,${clock})`,
    nonce(),
    uid,
    kind,
    target,
    detail,
  );
export async function settle(e) {
  const q = sql(e),
    id = await e.DB.prepare(due).first("id");
  if (!id) return false;
  const op = nonce(),
    active = "id=?1 and json_extract(rules_json,'$.op')=?2 and status='closed'";
  const run = (s) => q(s, id, op);
  try {
    await e.DB.batch([
      run(
        `update pools set status='closed',closed_at=coalesce(closed_at,draw_at),rules_json=json_set(rules_json,'$.op',?2) where id=?1 and id=(${due})`,
      ),
      run(
        guard(
          `not exists(select 1 from pools p where ${active} and (current_count<>(select count(*) from tickets where pool=?1) or key_count<>(select count(*) from vault where pool=?1 and winner is null )))`,
        ),
      ),
      run(`insert into allocations(pool,slot,asset,winner)
 with target as (select * from pools where ${active}),
 ranked as (select t.uid,row_number() over(order by t.lot,t.uid) n from tickets t join target p on p.id=t.pool where t.uid<>p.donor and ${eligible("t.uid", "p.closed_at")})
 select v.pool,v.slot,v.id,r.uid from (select pool,slot,id,row_number() over(order by random(),id) n from vault where pool=?1) v join target p on p.id=v.pool left join ranked r on r.n=v.n`),
      run(
        `insert into wins select a.winner,a.pool,p.closed_at from allocations a join (select * from pools where ${active}) p on p.id=a.pool where a.winner is not null`,
      ),
      run(
        `update vault set winner=(select winner from allocations where pool=?1 and slot=vault.slot) where pool=?1 and exists(select 1 from pools where ${active})`,
      ),
      run(
        `update vault set pool=null,slot=null where pool=?1 and winner is null and exists(select 1 from pools where ${active})`,
      ),
      run(
        `update pools set status='settled',rules_json=json_remove(rules_json,'$.op') where ${active}`,
      ),
    ]);
    return true;
  } catch (err) {
    if (/SQLITE_BUSY|database is locked/i.test(err?.message || "")) {
      fail(503, "服务繁忙，请稍后重试", 2);
    }
    await q(
      "insert or ignore into notices values(?,'blocked',0,0)",
      "blocked:" + id,
    ).run();
    invalidateAdminCache(e);
    fail(503, "前序奖池待核查，暂未结算");
  }
}
const settleInflight = new WeakMap();
const ADMIN_STATS_TTL_MS = 12000;
const adminStatsCache = new WeakMap();
export function invalidateAdminCache(e) {
  if (e?.DB && typeof e.DB === "object") adminStatsCache.delete(e.DB);
}
async function loadAdminStats(e, cooldown) {
  const db = e?.DB;
  const now = Date.now();
  const hit = db && typeof db === "object" ? adminStatsCache.get(db) : null;
  if (hit && now - hit.at < ADMIN_STATS_TTL_MS) {
    return { ...hit.stats, cooldown };
  }
  const raw = await db
    .prepare(
      `select count(*) donated,count(case when v.pool is null then 1 end) returned,
 count(case when p.status='review' then 1 end) waiting,
 count(case when p.status<>'review' and v.winner is null then 1 end) queued,count(first_view) claimed,count(winner) awarded,(select count(*) from reviews where status<>'released') warnings,(select count(*) from notices where sent=0) pending,(select count(*) from events where kind='suggest' and target='open') openSuggestions from vault v left join pools p on p.id=v.pool where not exists(select 1 from events ev where ev.id='reheat:'||v.id)`,
    )
    .first();
  if (db && typeof db === "object" && raw) {
    adminStatsCache.set(db, { at: Date.now(), stats: raw });
  }
  return raw ? { ...raw, cooldown } : null;
}
async function releaseDueTea(e) {
  const q = sql(e);
  const row = await e.DB.prepare(
    `select * from pools where status='review' and duration_preset='slow' and json_extract(rules_json,'$.autoTeaAt')<=${clock} order by json_extract(rules_json,'$.autoTeaAt'),id limit 1`,
  ).first();
  if (!row) return false;
  const meta = JSON.parse(row.rules_json || "{}");
  delete meta.autoTeaAt;
  delete meta.autoTeaNote;
  const teaRow = await e.DB.prepare(
    "select cast(value as integer) v from settings where name='tea_min'",
  ).first();
  const teaMin =
    teaRow && Number.isInteger(teaRow.v) && teaRow.v >= 10 && teaRow.v <= 1440
      ? teaRow.v
      : 300;
  try {
    const ops = [];
    await publishTea(
      e,
      ops,
      row.id,
      row.donor,
      row.key_count,
      meta,
      teaMin,
      false,
    );
    await e.DB.batch(ops);
    return true;
  } catch (err) {
    if (err instanceof Stop) {
      meta.autoTeaNote =
        err.message || "共享池暂不可合并，已保留在留存处等待手动放出";
      await q(
        "update pools set rules_json=? where id=? and status='review' and rules_json=?",
        JSON.stringify(meta),
        row.id,
        row.rules_json,
      ).run();
      return true;
    }
    return false;
  }
}
async function runSettleLoop(e, max) {
  let settledAny = false;
  let drained = false;
  for (let i = 0; i < max; i++) {
    if (!(await settle(e))) {
      drained = true;
      break;
    }
    settledAny = true;
  }
  if (drained) {
    for (let i = 0; i < max; i++) {
      if (!(await releaseDueTea(e))) break;
      settledAny = true;
    }
  }
  if (settledAny) {
    invalidateAdminCache(e);
    invalidateGardenCache(e);
  }
}
export async function settleAll(e, max = 10) {
  const key = e?.DB;
  if (!key || typeof key !== "object") return runSettleLoop(e, max);
  const existing = settleInflight.get(key);
  if (existing) {
    if (!existing.tail) {
      existing.tail = existing.head
        .catch(() => {})
        .then(() => runSettleLoop(e, max))
        .finally(() => {
          if (settleInflight.get(key) === existing) {
            settleInflight.delete(key);
          }
        });
    }
    return existing.tail;
  }
  const entry = { head: null, tail: null };
  entry.head = runSettleLoop(e, max).finally(() => {
    if (!entry.tail && settleInflight.get(key) === entry) {
      settleInflight.delete(key);
    }
  });
  settleInflight.set(key, entry);
  return entry.head;
}
async function commit(e, ops, conflictMsg = "状态已变化，请刷新后重试") {
  try {
    await e.DB.batch(ops);
  } catch (err) {
    if (/must_pass|unique|constraint/i.test(err?.message || ""))
      fail(409, conflictMsg);
    throw err;
  }
}
export async function tick(e) {
  const q = sql(e);
  try {
    await settleAll(e);
  } catch {}
  for (const [kind, ms] of [
    ["half", 1800000],
    ["day", 86400000],
  ]) {
    await q(
      `insert or ignore into notices select ?||id||json_extract(rules_json,'$.frozen'),?,0,0 from pools where status in ('scheduled','open','paused','closed') and json_extract(rules_json,'$.frozen')<=${clock}-?`,
      kind,
      kind,
      ms,
    ).run();
  }
  await e.DB.batch([
    q(`delete from signals where at<${clock}-604800000`),
    q(`delete from reviews where status='released' and at<${clock}-2592000000`),
    q(
      `delete from events where kind in ('release','appeal','hold') and at<${clock}-2592000000`,
    ),
  ]);
  if (e.DISCORD_WEBHOOK_URL) {
    const { results } = await q(
      `update notices set retry=${clock}+300000 where id in (select id from notices where sent=0 and retry<=${clock} limit 5) returning id,kind`,
    ).all();
    for (const n of results)
      if (await alert(e, n.kind).catch(() => false))
        await q("update notices set sent=1 where id=?", n.id).run();
  }
  invalidateAdminCache(e);
}
// Membership and the opposing ticket must be checked in the same INSERT.
const clash = `(${mutexOn} and exists(select 1 from tickets t join pools other on other.id=t.pool
 where t.uid=?2 and other.status not in ('withdrawn','review') and (
 (p.duration_preset='slow' and other.duration_preset<>'slow' and (t.joined_at>=p.opens_at or other.status<>'settled' or coalesce(other.closed_at,other.draw_at)>p.opens_at))
 or (p.duration_preset<>'slow' and other.duration_preset='slow' and other.status<>'settled'))))`;
const conflictMsg = "本轮茶叶蛋与闪电、常规池互斥，短池未中也要等下一轮";
export async function join(e, s, id, net, agent, local = false, answer = "") {
  const q = sql(e),
    uid = s.uid,
    lot = Array.from(crypto.getRandomValues(new Uint8Array(24)), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
  const r = await e.DB.batch([
    q(
      `insert into tickets(pool,uid,lot,joined_at)
 select p.id,u.uid,?3,${clock} from pools p join users u on u.uid=?2 join sessions ss on ss.uid=u.uid and ss.sid=?4
 where p.id=?1 and p.donor<>u.uid and coalesce(json_extract(p.rules_json,'$.reheatedBy'),'')<>u.uid and not exists(select 1 from vault where pool=p.id and donor=u.uid) and not ${clash} and p.status in ('open','scheduled') and p.closed_at is null
 and json_extract(p.rules_json,'$.frozen') is null and p.opens_at<=${clock} and p.draw_at>${clock}
 and p.current_count<p.max_participants and ss.until>${clock} and ss.idle>${clock} and u.active=1
 and exists(select 1 from json_each(ss.access) a join json_each(?5) b on a.value=b.value)
 and (?6 or ss.checked+300000>${clock}) and not exists(${due}) and ${eligible("u.uid", clock)}
 and (coalesce(json_extract(p.rules_json,'$.question'),'')='' or length(?7)>0)
 and not exists(select 1 from settings where name='stop' and value='1')
 and not exists(select 1 from events where id='ban:'||u.uid and kind='ban')
 on conflict(pool,uid) do nothing`,
      id,
      uid,
      lot,
      s.sid,
      JSON.stringify(e.REQUIRED_ROLE_IDS.split(",").map((x) => x.trim())),
      +local,
      answer,
    ),
    q(
      `update pools set current_count=current_count+1,status=case when full_action='draw' and current_count+1=max_participants then 'closed' else 'open' end,
 closed_at=case when full_action='draw' and current_count+1=max_participants then (select joined_at from tickets where pool=?1 and uid=?2) end
 where id=?1 and exists(select 1 from tickets where pool=?1 and uid=?2 and lot=?3)`,
      id,
      uid,
      lot,
    ),
    q(
      `insert or replace into signals select uid,?,?,joined_at,pool from tickets where pool=? and uid=? and lot=?`,
      net,
      agent,
      id,
      uid,
      lot,
    ),
    q(
      `insert into reviews select ?1,?2,'watch','关联报名',${clock} where exists(select 1 from signals where uid=?1 and pool=?2) and (select count(distinct uid) from signals where net=?3 and agent=?4 and at>${clock}-900000)>=3 on conflict do nothing`,
      uid,
      id,
      net,
      agent,
    ),
    q(
      `insert into events select ?,uid,'answer',pool,?,joined_at from tickets where pool=? and uid=? and lot=? and ?<>''`,
      nonce(),
      answer,
      id,
      uid,
      lot,
      answer,
    ),
  ]);
  if (!r[0].meta.changes) {
    if (
      await q("select 1 from tickets where pool=? and uid=?", id, uid).first()
    )
      return { msg: "已经排队，原签号不变" };
    if (await getBanInfo(e, uid))
      fail(403, "账号已被管理员限制参与，如有疑问请联系管理员");
    if (
      await q(
        "select 1 from pools where id=? and json_extract(rules_json,'$.reheatedBy')=?",
        id,
        uid,
      ).first()
    )
      fail(409, "不能报名自己放回的回锅池");
    if (
      await q(`select 1 from pools p where id=?1 and ${clash}`, id, uid).first()
    )
      fail(409, conflictMsg);
    if (await e.DB.prepare(due).first())
      fail(409, "前序奖池正在结算，请稍后重试");
    if (!(await q(`select 1 where ${eligible("?1", clock)}`, uid).first()))
      fail(409, "尚在冷却期或已达今日中奖上限");
    fail(
      409,
      "未入队，请检查开放时间、名额、问答及报名权限。不能报名自己的池。",
    );
  }
  return { msg: "已排队，离线也能参与" };
}
const txt = (v, n = 80) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const requireOk = (ok, msg = "没有操作权限") => {
  if (!ok) fail(403, msg);
};
const bounded = (v, a, b) => {
  if (!Number.isInteger(v) || v < a || v > b) fail(400, "数值超出范围");
  return v;
};
import { bundle, pack, unpack } from "./bundle.js";
const activeTea =
  "duration_preset='slow' and status in ('scheduled','open','paused','closed')";
const present = (roster) => ({
  roster,
  alias: roster.map((r) => r.alias + " ×" + r.n).join(" · "),
  avatar: null,
  named: false,
  honor: false,
  question: "",
  note: "随机分配不同接口的 Key，每人最多一枚",
});
async function publishTea(
  e,
  ops,
  id,
  donor,
  n,
  meta,
  teaMin = 300,
  allowSettle = true,
) {
  const q = sql(e);
  let target = await e.DB.prepare(
    "select * from pools where " + activeTea + " limit 1",
  ).first();
  if (target && allowSettle) {
    const tm = JSON.parse(target.rules_json || "{}");
    if (!tm.frozen && (target.status === "closed" || target.draw_at <= Date.now())) {
      await settleAll(e).catch(() => {});
      target = await e.DB.prepare(
        "select * from pools where " + activeTea + " limit 1",
      ).first();
    }
  }
  const entry = { uid: donor, alias: meta.alias, n };
  if (!target) {
    const rules = { ...meta, ...present([entry]) };
    ops.push(
      q(
        `update pools set status='scheduled',opens_at=${clock},draw_at=${clock}+?,full_action='draw',rules_json=? where id=? and status='review' and not exists(select 1 from pools where ${activeTea})`,
        teaMin * 60000,
        JSON.stringify(rules),
        id,
      ),
      q(guard("changes()=1")),
    );
    return;
  }
  const m = JSON.parse(target.rules_json);
  if (
    !m.roster ||
    m.frozen ||
    !["scheduled", "open"].includes(target.status) ||
    target.draw_at <= Date.now()
  )
    fail(409, "茶叶蛋暂不可追加，请等待该轮结束");
  if (target.key_count + n > Math.min(500, target.max_participants))
    fail(409, "追加后超过本轮上限，请减少数量");
  if (
    await q(
      "select 1 from tickets where pool=? and uid=?",
      target.id,
      donor,
    ).first()
  )
    fail(409, "已报名本轮，不能同时投蛋");
  const rules = {
    ...m,
    ...present([...m.roster, entry]),
    shares: 1,
    rawKeyCount: 0,
  };
  ops.push(
    q(
      `update pools set key_count=key_count+?,rules_json=? where id=? and rules_json=? and status in ('scheduled','open') and draw_at>${clock} and not exists(select 1 from tickets where pool=? and uid=?)`,
      n,
      JSON.stringify(rules),
      target.id,
      target.rules_json,
      target.id,
      donor,
    ),
    q(guard("changes()=1")),
    q(
      "update pools set status='withdrawn',rules_json=json_set(rules_json,'$.merged',1) where id=? and status='review'",
      id,
    ),
    q(guard("changes()=1")),
    q(
      "with base as materialized (select coalesce(max(slot),0) off from vault where pool=?1) update vault set pool=?1,slot=slot+(select off from base) where pool=?2 and donor=?3",
      target.id,
      id,
      donor,
    ),
    q(guard("changes()=" + n)),
  );
}
// Bound per-donation key probing (default 20 keys, 6 concurrent, 5s timeout)
// to keep donation latency and upstream load controlled while staying within
// workerd outbound concurrency limits.
const VERIFY_CONCURRENCY = 6;
const VERIFY_TIMEOUT_MS = 5000;
const VERIFY_DEFAULT_LIMIT = 20;
function verifyKeyLimit(e) {
  const raw = e?.VERIFY_KEY_LIMIT;
  if (raw === undefined || raw === null || raw === "") return VERIFY_DEFAULT_LIMIT;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : VERIFY_DEFAULT_LIMIT;
}
async function verifyKeys(e, baseUrl, codes) {
  const rawUrl = txt(baseUrl, 512).replace(/\/+$/, "");
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    fail(400, "请先填写有效的 HTTPS 接口地址");
  }
  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.username ||
    parsedUrl.password
  )
    fail(400, "接口地址必须为 HTTPS 且不能包含凭据");
  const host = parsedUrl.hostname.toLowerCase().replace(/\.+$/, "");
  let selfHost = "";
  try {
    if (e?.APP_ORIGIN)
      selfHost = new URL(e.APP_ORIGIN).hostname
        .toLowerCase()
        .replace(/\.+$/, "");
  } catch {}
  const isBlockedIpv6 =
    host.startsWith("[") &&
    (/^\[(?:0*:){0,7}0*(?::[01])?\]$/.test(host) ||
      /^\[::ffff:/.test(host) ||
      /^\[f[cd][0-9a-f]{2}:/.test(host) ||
      /^\[fe[89ab][0-9a-f]:/.test(host));
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    (selfHost && host === selfHost) ||
    isBlockedIpv6 ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[?::1\]?$)/.test(
      host,
    )
  )
    fail(400, "禁止使用内网或本机接口地址");
  const hasV1 = /\/v\d+$/i.test(parsedUrl.pathname.replace(/\/+$/, ""));
  const primaryUrl = hasV1 ? rawUrl + "/models" : rawUrl + "/v1/models";
  const fallbackUrl = hasV1 ? null : rawUrl + "/models";
  const mask = (k) =>
    k.length <= 10 ? k.slice(0, 3) + "***" : k.slice(0, 6) + "..." + k.slice(-4);
  const limit = verifyKeyLimit(e);
  const checked = codes.slice(0, limit);
  if (!checked.length) return { checked: 0, skipped: codes.length };
  const probeOne = async (code, idx) => {
    const tryFetch = async (target) =>
      fetch(target, {
        method: "GET",
        headers: {
          Authorization: "Bearer " + code,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        redirect: "manual",
      });
    try {
      let res = await tryFetch(primaryUrl);
      if (res.status === 404 && fallbackUrl) {
        res = await tryFetch(fallbackUrl);
      }
      if (!res.ok) {
        return {
          index: idx,
          masked: mask(code),
          ok: false,
          error:
            res.status === 401 || res.status === 403
              ? "Key 无效或无权限 (" + res.status + ")"
              : "接口返回异常 (" + res.status + ")",
        };
      }
      const json = await res.json().catch(() => null);
      const arr = Array.isArray(json?.data)
        ? json.data
        : Array.isArray(json?.models)
          ? json.models
          : null;
      if (!arr) {
        return {
          index: idx,
          masked: mask(code),
          ok: false,
          error: "接口未返回有效模型列表",
        };
      }
      return { index: idx, masked: mask(code), ok: true };
    } catch (err) {
      return {
        index: idx,
        masked: mask(code),
        ok: false,
        error: err?.name === "TimeoutError" ? "请求超时" : "网络请求失败",
      };
    }
  };
  const results = new Array(checked.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(VERIFY_CONCURRENCY, checked.length) }, async () => {
      while (next < checked.length) {
        const i = next++;
        results[i] = await probeOne(checked[i], i);
      }
    }),
  );
  const failed = results.filter((r) => !r.ok);
  if (failed.length) {
    const detail = failed
      .slice(0, 5)
      .map((f) => "第 " + (f.index + 1) + " 枚(" + f.masked + "): " + f.error)
      .join("；");
    fail(
      400,
      "Key 自动检测未通过（" +
        failed.length +
        "/" +
        checked.length +
        " 枚不可用）：" +
        detail +
        (failed.length > 5 ? " 等" : ""),
    );
  }
  return { checked: checked.length, skipped: codes.length - checked.length };
}
async function donate(e, s, b, cfg, local = false) {
  const q = sql(e),
    uid = s.uid;
  const returned = Array.isArray(b.reuse)
    ? b.reuse.filter((x) => x.startsWith("relay."))
    : [];
  let grant = b.relay ? plan(e, uid, b) : null;
  if (returned.length) {
    requireOk(
      returned.length === b.reuse.length &&
        !b.codes &&
        !b.relay &&
        returned.length <= 100,
      "中转库存请单独投放",
    );
    const rows = (
      await q(
        "select channel,model,daily,days from relay_grants g join vault v on g.asset=v.id where v.donor=? and v.pool is null and v.winner is null and g.digest is null and g.revoked=0 and g.asset in (select value from json_each(?))",
        uid,
        JSON.stringify(returned),
      ).all()
    ).results;
    requireOk(
      rows.length === returned.length &&
        rows.every((x) => Object.keys(x).every((k) => x[k] === rows[0][k])),
      "中转库存已变更或配置不同，请分批投放",
    );
    grant = plan(e, uid, { kind: b.kind, relay: { ...rows[0], count: rows.length } });
  }
  if (grant) {
    if (
      await q("select paused from relay_pauses where channel=?", grant.channel).first(
        "paused",
      )
    )
      fail(409, "渠道已暂停");
    b = {
      kind: b.kind,
      releaseMode: b.releaseMode,
      when: b.when,
      hideUntilOpen: b.hideUntilOpen,
      reuse: returned,
      title: "中转蛋 · 共享额度",
      modelItems: [{ model: grant.model, usage: grant.daily + "次/日" }],
      expireLabel: "首次领取起" + grant.days + "天",
      note: "每天北京时间零点重置，渠道总额度用完即停。",
      privacy: "anon",
      comments: true,
    };
  }
  const rawItems = Array.isArray(b.modelItems)
    ? b.modelItems
        .map((x) => ({
          model: txt(x?.model, 24),
          usage: txt(x?.usage, 24),
        }))
        .filter((x) => x.model)
        .slice(0, 6)
    : [];
  const modelItems = rawItems.length
    ? rawItems
    : (Array.isArray(b.modelTags)
        ? b.modelTags
        : txt(b.models, 200).split(/[,，、/]+/)
      )
        .map((x) => ({ model: txt(x, 24), usage: txt(b.usageCount, 24) }))
        .filter((x) => x.model)
        .slice(0, 6);
  const expireLabel = txt(b.expireLabel, 32);
  if (!modelItems.length || modelItems.some((x) => !x.usage) || !expireLabel)
    fail(400, "请为每个已选模型填写可用次数，并选择到期时间");
  const baseTitle =
    txt(b.title, 30) ||
    { tea: "茶叶蛋共享池", flash: "闪电池", normal: "常规池" }[b.kind] ||
    "常规池";
  const itemSummary = modelItems.map((x) => x.model + " " + x.usage).join(" / ");
  const title = txt(baseTitle + " · " + itemSummary + " · " + expireLabel, 130),
    reuse = Array.isArray(b.reuse) ? b.reuse : [],
    codes = txt(b.codes, 120000)
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
  const shares = bounded(Number(b.shares) || 1, 1, 100);
  const k = grant?.count ?? reuse.length + codes.length * shares;
  if (
    !title ||
    !k ||
    k > 500 ||
    codes.some((c) => c.length > 200) ||
    new Set(reuse).size !== reuse.length
  )
    fail(400, "填写标题和 1–500 个 Key，每枚最多 200 字");
  const h = b.hours ? Number(b.hours) : null,
    kind = b.kind || recommend(h);
  if (!["flash", "normal", "tea"].includes(kind)) fail(400, "未知池型");
  if (h !== null && (!Number.isFinite(h) || h <= 0))
    fail(400, "请检查剩余时长");
  const minutes =
    kind === "tea"
      ? cfg.teaMin
      : kind === "flash"
        ? cfg.flashMin
        : cfg.normalMin;
  if (kind === "tea" && h) fail(400, "共享池请使用有效期说明");
  if (kind === "tea") {
    b.fixed = cfg.teaCap;
    b.parts = 1;
    if (k > cfg.teaCap) fail(400, `茶叶蛋每轮最多 ${cfg.teaCap} 枚`);
  }
  const mult = bounded(b.mult || cfg.shortMult, 1, 20);
  const count = b.fixed
    ? bounded(b.fixed, k, 5000)
    : Math.min(5000, k * mult);
  const releaseMode = ["hold", "now", "schedule"].includes(b.releaseMode)
    ? b.releaseMode
    : kind === "tea"
      ? "now"
      : "hold";
  const nowMs = Date.now();
  const rawWhen = b.when ? Number(b.when) : 0;
  if (
    rawWhen &&
    (!Number.isFinite(rawWhen) || rawWhen > nowMs + 30 * 86400000)
  )
    fail(400, "排期时间无效，仅支持 30 天内");
  if (releaseMode === "schedule" && (!rawWhen || rawWhen <= nowMs))
    fail(400, "定时放出时间需晚于当前时间");
  const when =
    releaseMode === "schedule"
      ? rawWhen
      : releaseMode === "now"
        ? nowMs
        : Math.max(nowMs, rawWhen || 0);
  const direct = releaseMode === "now" && kind === "tea";
  const scheduleShort =
    kind !== "tea" && (releaseMode === "now" || releaseMode === "schedule");
  const scheduleTea = kind === "tea" && releaseMode === "schedule";
  const expiry = h ? nowMs + h * 3600000 : null;
  if (expiry && expiry <= when + minutes * 60000)
    fail(400, "预计开奖晚于刷新，请调整池型或排期");
  const identity =
    b.privacy === "discord"
      ? await q(
          "select detail from events where id='identity:'||?",
          uid,
        ).first("detail")
      : null;
  const publicProfile = identity ? JSON.parse(identity) : null;
  const meta = {
    baseTitle,
    modelItems,
    expireLabel,
    shares,
    rawKeyCount: codes.length,
    named: !!(
      publicProfile?.name ||
      (b.privacy === "named" && txt(b.alias, 24))
    ),
    honor:
      !!b.honor &&
      !!(publicProfile?.name || (b.privacy === "named" && txt(b.alias, 24))),
    avatar:
      b.privacy === "discord"
        ? publicProfile?.avatar || defaultDiscordAvatar(uid)
        : null,
    note: txt(b.note, 200),
    alias:
      publicProfile?.name ||
      (b.privacy === "named"
        ? txt(b.alias, 24) || "蛋妈妈"
        : b.privacy === "hidden"
          ? "社区赠蛋"
          : "暖心蛋妈妈"),
    question: txt(b.question),
    comments: b.comments !== false,
    screen: !!b.screen && b.comments !== false,
    expiry,
    units: b.fixed ? "固定人数" : mult + " 倍",
    kind,
    ...(releaseMode === "schedule" && kind !== "tea" && b.hideUntilOpen
      ? { hideUntilOpen: true }
      : {}),
    ...(scheduleTea ? { autoTeaAt: when } : {}),
  };
  const info = bundle(b, (msg) => fail(400, msg));
  if (kind === "tea") {
    meta.comments = false;
    meta.screen = false;
    meta.honor = false;
    meta.question = "";
  }
  if (codes.length && !info.baseUrl) fail(400, "请为新 Key 填写接口地址");
  if (!codes.length && Object.keys(info).length)
    fail(400, "库存保留原配置，请清空新 Key 的说明");
  if (direct && kind === "tea") await settleAll(e).catch(() => {});
  const verify = codes.length && !local ? await verifyKeys(e, info.baseUrl, codes) : null;
  const expanded = [];
  if (grant && !returned.length) {
    for (let i = 0; i < k; i++) {
      expanded.push({
        packed: pack("relay:" + nonce(), {
          models: grant.model,
          validity: grant.days + "天",
          instructions: grant.daily + "次/日",
        }),
        salt: "",
      });
    }
  }
  for (const c of codes) {
    const packed = pack(c, info);
    for (let si = 0; si < shares; si++) {
      expanded.push({
        packed,
        salt: "share:" + si + ":" + nonce(8),
      });
    }
  }
  const all = await Promise.all(
    expanded.map((x) =>
      wrap(e, (grant ? "relay." : "") + nonce(), uid, x.packed, x.salt),
    ),
  );
  const parts = bounded(b.parts || 1, 1, Math.min(10, k));
  const ops = [];
  let cursor = 0;
  for (let j = 0; j < parts; j++) {
    const id = nonce(),
      size = Math.floor(k / parts) + (j >= parts - (k % parts) ? 1 : 0),
      lo = cursor,
      hi = cursor + size,
      start = when + j * minutes * 60000,
      end = start + minutes * 60000;
    cursor = hi;
    if (expiry && end >= expiry) fail(400, "最后一批预计超过刷新时间");
    const max = b.fixed
      ? Math.floor(count / parts) + (j >= parts - (count % parts) ? 1 : 0)
      : Math.min(5000, size * mult);
    ops.push(
      q(
        `insert into pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,full_action,duration_preset,rules_json) values(?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        uid,
        title + (parts > 1 ? " · " + (j + 1) + "/" + parts : ""),
        scheduleShort ? "scheduled" : "review",
        start,
        end,
        size,
        max,
        kind === "tea" ? "draw" : cfg.shortFullAction,
        kind === "tea" ? "slow" : kind,
        JSON.stringify(meta),
      ),
    );
    const assets = all.concat(reuse).slice(lo, hi);
    for (let offset = 0; offset < size; offset += 40) {
      const chunk = assets
        .slice(offset, offset + 40)
        .map((item, i) => ({ item, pos: i + offset + 1 }));
      ops.push(
        q(
          `insert into vault(id,donor,fingerprint,ciphertext,iv,key_version,pool,slot) select value->>'$.item.id',?,value->>'$.item.fingerprint',value->>'$.item.ciphertext',value->>'$.item.iv',value->>'$.item.key_version',?,value->>'$.pos' from json_each(?) where json_type(value,'$.item')='object'`,
          uid,
          id,
          JSON.stringify(chunk.filter((x) => typeof x.item === "object")),
        ),
      );
      if (reuse.length)
        ops.push(
          q(
            `update vault set pool=?1,slot=(select value->>'$.pos' from json_each(?2) where value->>'$.item'=vault.id) where donor=?3 and pool is null and id in(select value->>'$.item' from json_each(?2))`,
            id,
            JSON.stringify(chunk.filter((x) => typeof x.item === "string")),
            uid,
          ),
        );
    }
    ops.push(q(guard("(select count(*) from vault where pool=?)=?"), id, size));
    if (grant)
      ops.push(
        q(
          guard(
            "not exists(select 1 from relay_pauses where channel=? and paused!=0)",
          ),
          grant.channel,
        ),
      );
    if (grant && !returned.length)
      ops.push(
        q(
          "insert into relay_grants(asset,channel,model,daily,days) select id,?,?,?,? from vault where pool=?",
          grant.channel,
          grant.model,
          grant.daily,
          grant.days,
          id,
        ),
      );
    if (direct && kind === "tea")
      await publishTea(e, ops, id, uid, size, meta, cfg.teaMin);
  }
  try {
    await e.DB.batch(ops);
  } catch (err) {
    if (/unique|constraint/i.test(err.message))
      fail(409, "Key 重复、库存已用或场次有变，请刷新核对");
    throw err;
  }
  const note = verify?.skipped
    ? verify.checked
      ? `（已自动校验前 ${verify.checked} 枚，其余 ${verify.skipped} 枚未校验）`
      : `（本批 ${verify.skipped} 枚未自动校验）`
    : "";
  const baseMsg = direct
    ? "已验证通过并直接放出到茶叶蛋共享池"
    : releaseMode === "schedule"
      ? "已设好定时，到点将自动放出"
      : releaseMode === "now"
        ? "已放出并开放报名"
        : "已存入鸡蛋留存处，可随时放出或设定时";
  return {
    msg: baseMsg + note,
  };
}

function parseInfoModels(modelsStr) {
  return String(modelsStr || "")
    .split(/[,，/\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((part) => {
      const idx = part.lastIndexOf(" ");
      if (idx > 0) {
        return {
          model: txt(part.slice(0, idx), 24),
          usage: txt(part.slice(idx + 1), 24),
        };
      }
      return { model: txt(part, 24), usage: "" };
    })
    .filter((x) => x && x.model);
}

async function reheat(e, s, b, cfg) {
  const q = sql(e),
    uid = s.uid,
    prizeId = txt(b.id, 100);
  if (!prizeId) fail(400, "缺少中奖记录 ID");
  const kind = b.kind === "normal" ? "normal" : "flash";
  const anon = Boolean(b.anon);
  const rawNote = txt(b.note, 120);

  const v1 = await q(
    `select v.*, p.id poolId, p.title poolTitle, p.status poolStatus, p.rules_json poolRules
     from vault v
     join pools p on p.id=v.pool
     where v.id=? and v.winner=? and p.status='settled'`,
    prizeId,
    uid,
  ).first();
  requireOk(v1, "未找到可回锅的中奖记录");
  if (String(v1.id).startsWith("relay."))
    fail(400, "中转蛋暂不支持回锅");
  if (v1.feedback === "invalid")
    fail(400, "已标记失效的 Key 不能回锅");
  if (
    await q(
      "select 1 from reviews where pool=? and uid=? and status in ('held','appeal')",
      v1.poolId,
      uid,
    ).first()
  )
    fail(403, "当前奖品处于风控暂缓状态，暂不可回锅");
  if (await q("select 1 from events where id=?", "reheat:" + v1.id).first())
    fail(409, "这枚蛋已经回锅过了");

  const origDonor = v1.donor;
  const packed = await unwrap(e, v1);
  const { info } = unpack(packed);
  let srcMeta = {};
  try {
    srcMeta = JSON.parse(v1.poolRules || "{}");
  } catch {}

  const fromRoster = Array.isArray(srcMeta.roster)
    ? srcMeta.roster.find((r) => r.uid === origDonor)
    : null;
  const isFromTea = Array.isArray(srcMeta.roster);

  const parsedFromInfo = parseInfoModels(info?.models);
  const modelItems =
    isFromTea && parsedFromInfo.length
      ? parsedFromInfo
      : Array.isArray(srcMeta.modelItems) && srcMeta.modelItems.length
        ? srcMeta.modelItems
        : parsedFromInfo;
  const expireLabel =
    (isFromTea && txt(info?.validity, 32)) ||
    txt(srcMeta.expireLabel, 32) ||
    txt(info?.validity, 32) ||
    "";

  const baseTitle =
    srcMeta.baseTitle &&
    !["茶叶蛋共享池", "闪电池", "常规池"].includes(srcMeta.baseTitle)
      ? txt(srcMeta.baseTitle, 30)
      : kind === "flash"
        ? "闪电池"
        : "常规池";
  const itemSummary = modelItems
    .map((x) => (x.usage ? x.model + " " + x.usage : x.model))
    .join(" / ");
  const title = txt(
    [baseTitle, itemSummary, expireLabel].filter(Boolean).join(" · ") ||
      baseTitle,
    130,
  );

  let reheatByName = "";
  if (!anon) {
    const idRaw = await q(
      "select detail from events where id='identity:'||?",
      uid,
    ).first("detail");
    let rawName = "";
    if (idRaw) {
      try {
        rawName = JSON.parse(idRaw)?.name || "";
      } catch {}
    }
    reheatByName = cleanPresetVar(rawName, "社区成员").slice(0, 24);
  }
  const reheatNote =
    rawNote || (!v1.first_view ? "未拆封直接回锅" : "吃不完放回锅里");

  const minutes = kind === "flash" ? cfg.flashMin : cfg.normalMin;
  const mult = Math.max(1, Math.min(20, cfg.shortMult || 5));
  const nowMs = Date.now();
  const start = nowMs;
  const end = start + minutes * 60000;
  const newPoolId = nonce();
  const newAsset = await wrap(
    e,
    "rh_" + nonce(),
    origDonor,
    packed,
    "reheat:" + v1.id + ":" + nonce(8),
  );

  const meta = {
    baseTitle,
    modelItems,
    expireLabel,
    shares: 1,
    rawKeyCount: 1,
    named: isFromTea ? false : Boolean(srcMeta.named),
    honor: isFromTea ? false : Boolean(srcMeta.honor),
    avatar: isFromTea ? null : srcMeta.avatar || null,
    note: reheatNote,
    alias: isFromTea
      ? fromRoster?.alias || "暖心蛋妈妈"
      : srcMeta.alias || "暖心蛋妈妈",
    question: "",
    comments: isFromTea ? true : srcMeta.comments !== false,
    screen: isFromTea
      ? true
      : Boolean(srcMeta.screen) && srcMeta.comments !== false,
    ...(srcMeta.expiry && srcMeta.expiry > end
      ? { expiry: srcMeta.expiry }
      : {}),
    units: mult + " 倍",
    kind,
    reheated: true,
    reheatCount: (Number(srcMeta.reheatCount) || 0) + 1,
    fromPool: v1.poolId,
    fromAsset: v1.id,
    reheatedBy: uid,
    reheatAnon: anon,
    reheatByName,
  };

  await commit(
    e,
    [
      q(
        `insert into events(id,actor,kind,target,detail,at)
         select ?,?,'reheat',?,?,${clock}
         where exists(select 1 from vault where id=? and winner=? and coalesce(feedback,'')<>'invalid')
           and not exists(select 1 from reviews where pool=? and uid=? and status in ('held','appeal'))`,
        "reheat:" + v1.id,
        uid,
        v1.poolId,
        JSON.stringify({
          toPool: newPoolId,
          fromPool: v1.poolId,
          origDonor,
          note: reheatNote,
          anon,
        }),
        v1.id,
        uid,
        v1.poolId,
        uid,
      ),
      q(guard("changes()=1")),
      q(
        `insert into pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,full_action,duration_preset,rules_json)
         values(?,?,?,'scheduled',?,?,1,?,?,?,?)`,
        newPoolId,
        origDonor,
        title,
        start,
        end,
        Math.min(5000, mult),
        cfg.shortFullAction,
        kind,
        JSON.stringify(meta),
      ),
      q(
        `insert into vault(id,donor,fingerprint,ciphertext,iv,key_version,pool,slot)
         values(?,?,?,?,?,?,?,1)`,
        newAsset.id,
        origDonor,
        newAsset.fingerprint,
        newAsset.ciphertext,
        newAsset.iv,
        newAsset.key_version,
        newPoolId,
      ),
      q(guard("(select count(*) from vault where pool=?)=1"), newPoolId),
    ],
    "这枚蛋已经回锅或状态已变化，请刷新核对",
  );

  return {
    poolId: newPoolId,
    msg: `已作为${kind === "flash" ? "闪电池" : "常规池"}回锅放出，原蛋妈署名保留`,
  };
}
const READ_ONLY_BUSINESS = new Set([
  "list",
  "relay_admin",
  "answers",
  "admin_data",
  "admin_ledger",
  "admin_pool",
  "admin_user",
  "admin_logs",
  "admin_comments",
]);
export async function business(e, s, p, b, local, r) {
  const out = await businessInner(e, s, p, b, local, r);
  if (!READ_ONLY_BUSINESS.has(b?.action)) {
    invalidateAdminCache(e);
    invalidateGardenCache(e);
  }
  return out;
}
async function businessInner(e, s, p, b, local, r) {
  const q = sql(e),
    uid = s.uid,
    id = txt(b.id, 100),
    action = b.action;
  if (
    [
      "relay_admin",
      "relay_revoke",
      "relay_pause",
      "relay_resolve",
      "relay_billing",
    ].includes(action)
  ) {
    requireOk(!p.claimOnly && (p.donor || p.admin), "需持有投蛋身份组或管理员权限");
    return action === "relay_admin"
      ? dashboard(e, q, uid, p.admin, b)
      : manage(e, q, uid, p.admin, b, audit);
  }
  if (p.claimOnly && action !== "list") fail(403, "仅限领取与反馈");
  const staff = !!p.admin,
    observe = !!p.admin;
  const cfg = await loadSettings(e, !!p.admin);
  const cooldown = cfg.cooldown;
  if (
    [
      "list",
      "join",
      "leave",
      "claim",
      "admin_data",
      "admin_pool",
      "admin_ledger",
      "admin_user",
    ].includes(action)
  )
    await settleAll(e).catch((err) => {
      if (action === "join") throw err;
    });
  if (action === "admin_data") {
    requireOk(observe, "需要管理或观察权限");
    return adminData(e, b);
  }
  if (action === "admin_ledger") {
    requireOk(p.admin, "仅管理员可查看发放台账");
    return adminLedger(e, b);
  }
  if (action === "admin_pool") {
    requireOk(p.admin, "仅管理员可查看场次详情");
    return adminPool(e, id);
  }
  if (action === "admin_edit_pool") {
    requireOk(p.admin, "仅管理员可编辑场次");
    return adminEditPool(e, uid, b);
  }
  if (action === "kick_ticket") {
    requireOk(p.admin, "仅管理员可踢出报名队列");
    return adminKickTicket(e, uid, b);
  }
  if (action === "admin_user") {
    requireOk(p.admin, "仅管理员可查看成员画像");
    return adminUser(e, cfg, b);
  }
  if (action === "ban_user") {
    requireOk(p.admin, "仅管理员可拉黑成员");
    return adminBanUser(e, uid, b);
  }
  if (action === "unban_user") {
    requireOk(p.admin, "仅管理员可解除拉黑");
    return adminUnbanUser(e, uid, b);
  }
  if (action === "clear_win") {
    requireOk(p.admin, "仅管理员可撤销冷却计数");
    return adminClearWin(e, uid, cfg, b);
  }
  if (action === "admin_del_inv") {
    requireOk(p.admin, "仅管理员可代清库存");
    return adminDeleteInventory(e, uid, b);
  }
  if (action === "admin_logs") {
    requireOk(p.admin, "仅管理员可检索审计日志");
    return adminLogs(e, b);
  }
  if (action === "admin_comments") {
    requireOk(p.admin, "仅管理员可检索留言");
    return adminComments(e, b);
  }
  if (action === "settle_now") {
    requireOk(staff, "需要管理权限");
    await tick(e);
    return { msg: "已完成到期场次结算与过期记录清理" };
  }
  if (action === "clear_notices") {
    requireOk(p.admin, "仅管理员可清除系统告警");
    await e.DB.batch([
      q("update notices set sent=1 where sent=0"),
      audit(q, uid, "clear_notices", "notices"),
    ]);
    return { msg: "已标记全部系统告警为已处理" };
  }
  if (action === "kick") {
    requireOk(p.admin, "仅管理员可强制注销会话");
    const who = txt(b.who || b.id, 64);
    requireOk(who && who !== uid, "不能强制注销自己的当前会话");
    const del = await q("delete from sessions where uid=?", who).run();
    await audit(q, uid, "kick", who, String(del.meta.changes || 0)).run();
    return {
      msg: del.meta.changes
        ? `已强制注销该成员（清理 ${del.meta.changes} 个会话）`
        : "该成员当前无活跃会话",
    };
  }
  if (action === "rules") {
    requireOk(p.admin, "仅管理员可修改站内核心规则");
    const updates = [
      ["cooldown", String(bounded(Number(b.cooldown), 0, 1440))],
      ["daily_limit", String(bounded(Number(b.dailyLimit), 1, 20))],
      [
        "short_full_action",
        b.shortFullAction === "draw" ? "draw" : "lock",
      ],
      ["pool_mutex", b.poolMutex ? "1" : "0"],
      ["flash_min", String(bounded(Number(b.flashMin), 1, 60))],
      ["normal_min", String(bounded(Number(b.normalMin), 1, 180))],
      ["short_mult", String(bounded(Number(b.shortMult), 1, 20))],
      ["tea_min", String(bounded(Number(b.teaMin), 10, 1440))],
      ["tea_cap", String(bounded(Number(b.teaCap), 10, 500))],
    ];
    await e.DB.batch([
      ...updates.map(([k, v]) =>
        q("insert or replace into settings values(?,?)", k, v),
      ),
      audit(q, uid, "rules", "settings", JSON.stringify(Object.fromEntries(updates))),
    ]);
    return { msg: "核心玩法规则已保存并即时生效" };
  }
  if (action === "list") {
    const { results } = await q(
      `select id,title,status,opens_at,draw_at,closed_at,key_count,max_participants,current_count,full_action,rules_json,(donor=?1 or exists(select 1 from json_each(p.rules_json,'$.roster') where value->>'$.uid'=?1)) own,
 ${clash.replaceAll("?2", "?1")} conflict,
 case when ?2 then donor end author,
 case when ?2 then (select detail from events where id='identity:'||p.donor) end authorIdentity,
 exists(select 1 from tickets where pool=p.id and uid=?1) joined,
 (select id from vault where pool=p.id and winner=?1) prize,
 (select first_view is not null from vault where pool=p.id and winner=?1) claimed,
 (select exists(select 1 from events where id='reheat:'||v.id) from vault v where v.pool=p.id and v.winner=?1) prizeReheated,
 (select feedback from vault where pool=p.id and winner=?1) feedback,
 (select status from reviews where pool=p.id and uid=?1) review
 from pools p where json_extract(rules_json,'$.merged') is null and ((status<>'review' and coalesce(json_extract(rules_json,'$.neverOpened'),0)=0 and (coalesce(json_extract(rules_json,'$.hideUntilOpen'),0)=0 or opens_at<=${clock})) or donor=?1 or ?2)
 and (?3='all' or (?3='mine' and (donor=?1 or coalesce(json_extract(p.rules_json,'$.reheatedBy'),'')=?1 or exists(select 1 from json_each(p.rules_json,'$.roster') where value->>'$.uid'=?1) or exists(select 1 from tickets where pool=p.id and uid=?1))) or (?3='claim' and exists(select 1 from vault where pool=p.id and winner=?1)))
 order by case when status in ('open','scheduled') and opens_at<=${clock} then 0 when status in ('open','scheduled','paused','closed') then 1 when status='review' then 2 else 3 end, case when status in ('open','scheduled') and opens_at>${clock} then opens_at when status in ('open','scheduled','paused','closed') then draw_at else -coalesce(closed_at,draw_at) end limit 50 offset ?4`,
      uid,
      +staff,
      p.claimOnly ? "claim" : b.mine ? "mine" : "all",
      bounded(b.page || 0, 0, 10000) * 50,
    ).all();
    const omitInventory = !!b.skipInventory;
    let inventory = [];
    if (!omitInventory && !p.claimOnly && (p.donor || staff)) {
      const invRows = (
        await q(
          "select * from vault where donor=? and pool is null limit 500",
          uid,
        ).all()
      ).results;
      const maskInv = (k) =>
        k.length <= 10
          ? k.slice(0, 3) + "***"
          : k.slice(0, 6) + "..." + k.slice(-4);
      inventory = await Promise.all(
        invRows.map(async (row) => {
          try {
            const { plain, info } = unpack(await unwrap(e, row));
            return {
              id: row.id,
              masked: row.id.startsWith("relay.")
                ? "中转蛋 · " + (info?.models || "")
                : maskInv(plain),
              baseUrl: info?.baseUrl || "",
              models: info?.models || "",
              validity: info?.validity || "",
              instructions: info?.instructions || "",
            };
          } catch {
            return {
              id: row.id,
              masked: "无法解析",
              baseUrl: "",
              models: "",
              validity: "",
              instructions: "",
            };
          }
        }),
      );
    }
    const reviews = staff
      ? (
          await e.DB.prepare(
            `select r.*,p.title,v.feedback,ev.detail userIdentity from reviews r join pools p on p.id=r.pool left join vault v on v.pool=r.pool and v.winner=r.uid left join events ev on ev.id='identity:'||r.uid order by r.at desc limit 50`,
          ).all()
        ).results.map(({ userIdentity, ...rv }) => {
          let userName = rv.uid;
          let userUsername = "";
          try {
            if (userIdentity) {
              const idObj = JSON.parse(userIdentity);
              userName = idObj.name || rv.uid;
              userUsername = idObj.username || "";
            }
          } catch {}
          return { ...rv, userName, userUsername };
        })
      : [];
    const stats = observe ? await loadAdminStats(e, cooldown) : null;
    const history = await q(
      `select max(at) last,sum(at>=( (${clock}+28800000)/86400000)*86400000-28800000) today from wins where uid=?`,
      uid,
    ).first();
    const banInfo = await getBanInfo(e, uid);
    const settledIds = !p.claimOnly
      ? results.filter((x) => x.status === "settled").map((x) => x.id)
      : [];
    const winnersByPool = new Map();
    if (settledIds.length > 0) {
      const winRows = (
        await q(
          `select v.pool, v.slot, v.winner, v.donor, v.first_view, v.feedback,
             ev.detail identity, evR.detail reheatDetail
           from vault v
           left join events ev on ev.id='identity:'||v.winner
           left join events evR on evR.id='reheat:'||v.id
           where v.pool in (select value from json_each(?1)) and v.winner is not null
           order by v.pool, v.slot`,
          JSON.stringify(settledIds),
        ).all()
      ).results;
      for (const w of winRows) {
        let arr = winnersByPool.get(w.pool);
        if (!arr) {
          arr = [];
          winnersByPool.set(w.pool, arr);
        }
        arr.push(w);
      }
    }
    return {
      rows: results.map(({ rules_json, authorIdentity, ...x }) => {
        const parsed = JSON.parse(rules_json);
        let authorName = x.author || undefined;
        let authorUsername;
        let authorNick;
        if (staff && authorIdentity) {
          try {
            const idObj = JSON.parse(authorIdentity);
            authorName = idObj.name || x.author;
            authorUsername = idObj.username || undefined;
            authorNick = idObj.nick || undefined;
          } catch {}
        }
        const isOwn = Boolean(x.own);
        const rawWinners =
          x.status === "settled" && !p.claimOnly
            ? winnersByPool.get(x.id) || []
            : [];
        const winners = rawWinners.map((w) => {
          let wName = "";
          let wUsername = "";
          let wAvatar = null;
          if (w.identity) {
            try {
              const idObj = JSON.parse(w.identity);
              wName = idObj.name || "";
              wUsername = idObj.username || "";
              wAvatar = idObj.avatar || null;
            } catch {}
          }
          if (!wAvatar && w.winner) {
            wAvatar = defaultDiscordAvatar(w.winner);
          }
          let reheatAnon = false;
          if (w.reheatDetail) {
            try {
              reheatAnon = Boolean(JSON.parse(w.reheatDetail)?.anon);
            } catch {}
          }
          return {
            slot: w.slot,
            name: cleanPresetVar(wName, "社区成员").slice(0, 32),
            avatar: wAvatar,
            mine: w.winner === uid,
            ...(isOwn || staff
              ? {
                  claimed: Boolean(w.first_view),
                  reheated: Boolean(w.reheatDetail && (staff || !reheatAnon)),
                  feedback: w.feedback || null,
                  myEgg: w.donor === uid,
                }
              : {}),
            ...(staff
              ? {
                  uid: w.winner,
                  username: wUsername || "",
                }
              : {}),
          };
        });
        const myReheat = Boolean(parsed.reheatedBy && parsed.reheatedBy === uid);
        return {
          ...x,
          prizeReheated: Boolean(x.prizeReheated),
          ...(myReheat ? { myReheat: true } : {}),
          ...(staff ? { authorName, authorUsername, authorNick } : {}),
          ...(x.status === "settled" && !p.claimOnly ? { winners } : {}),
          ...parsed,
          fromPool: staff ? parsed.fromPool : undefined,
          reheatedBy: staff ? parsed.reheatedBy : undefined,
          fromAsset: staff ? parsed.fromAsset : undefined,
          roster: staff ? parsed.roster : undefined,
        };
      }),
      staff: !!staff,
      banned: !!banInfo,
      banReason: banInfo?.reason || "",
      stats,
      reviews,
      ...(omitInventory
        ? { inventoryOmitted: true }
        : { inventory: p.claimOnly ? [] : inventory }),
      now: Date.now(),
      history,
      cooldown,
      rules: {
        cooldown: cfg.cooldown,
        dailyLimit: cfg.dailyLimit,
        shortFullAction: cfg.shortFullAction,
        poolMutex: cfg.poolMutex,
        flashMin: cfg.flashMin,
        normalMin: cfg.normalMin,
        shortMult: cfg.shortMult,
        teaMin: cfg.teaMin,
        teaCap: cfg.teaCap,
      },
      settings: cfg.raw,
    };
  }
  if (action === "suggest") {
    requireOk(p.member || p.donor || p.admin, "请先取得社区身份");
    if (await getBanInfo(e, uid))
      fail(403, "账号已被管理员限制参与，如有疑问请联系管理员");
    const cat = ["bug", "feature", "rule", "other"].includes(b.cat)
      ? b.cat
      : "other";
    const body = String(b.body || "")
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, " ")
      .replace(/\r\n?/g, "\n")
      .trim();
    if (body.length < 2 || body.length > 300)
      fail(400, "请填写 2–300 字的反馈内容");
    const inserted = await q(
      `insert into events(id,actor,kind,target,detail,at)
       select ?,?,'suggest','open',?,${clock}
       where (select count(*) from events where kind='suggest' and actor=? and at>=((${clock}+28800000)/86400000)*86400000-28800000)<10`,
      nonce(),
      uid,
      JSON.stringify({ cat, body }),
      uid,
    ).run();
    if (!inserted.meta.changes)
      fail(429, "今日反馈已达上限（每日最多 10 条），明天再来吧");
    return { msg: "感谢反馈，已发送给管理员" };
  }
  if (action === "suggest_done") {
    requireOk(p.admin && id, "仅管理员可处理意见反馈");
    const nextStatus = b.done === false ? "open" : "done";
    await commit(
      e,
      [
        q(
          "update events set target=? where id=? and kind='suggest'",
          nextStatus,
          id,
        ),
        q(guard("changes()=1")),
        audit(q, uid, "suggest_done", id, nextStatus),
      ],
      "该反馈不存在或已被删除",
    );
    return {
      msg: nextStatus === "done" ? "已标记为已处理" : "已重新打开该反馈",
    };
  }
  if (action === "suggest_del") {
    requireOk(p.admin && id, "仅管理员可删除意见反馈");
    await commit(
      e,
      [
        q("delete from events where id=? and kind='suggest'", id),
        q(guard("changes()=1")),
        audit(q, uid, "suggest_del", id),
      ],
      "该反馈不存在或已被删除",
    );
    return { msg: "反馈已删除" };
  }
  if (action === "answers") {
    requireOk(
      p.admin ||
        (await q("select 1 from pools where id=? and donor=?", id, uid).first()),
    );
    const replies = (
      await q(
        "select detail from events where target=? and kind='answer' order by at desc limit 50",
        id,
      ).all()
    ).results;
    const list = replies.map((x) => x.detail);
    return {
      msg: list.join(" · ") || "暂无回答",
      answers: list,
    };
  }
  if (action === "setting") {
    requireOk(p.admin);
    const key = b.name;
    let val = String(b.value ?? "");
    if (key === "preset_copy_bank") {
      val = normalizePresetBankText(val);
    }
    requireOk(
      (key === "builders" &&
        val.length <= 600 &&
        !/https?:|\d{12}/i.test(val)) ||
        (key === "cooldown" && bounded(+val, 0, 1440) >= 0) ||
        (["visibility", "stop", "preset_copy_enabled"].includes(key) &&
          ["0", "1"].includes(val)) ||
        (key === "winner_display" && ["nest", "list"].includes(val)) ||
        (key === "preset_copy_bank" && val.length <= PRESET_BANK_MAX_LEN) ||
        (key === "playlist" &&
          val.length < 4000 &&
          val.split("\n").every((line) => {
            const x = line.trim();
            if (!x) return true;
            const pipe = x.search(/[|｜]\s*https:\/\//);
            const rawUrl = pipe >= 0 ? x.slice(pipe + 1).trim() : x;
            if (!rawUrl.startsWith("https://")) return false;
            try {
              return new URL(rawUrl).protocol === "https:";
            } catch {
              return false;
            }
          })),
    );
    await e.DB.batch([
      q("insert or replace into settings values(?,?)", key, val),
      audit(q, uid, action, key),
    ]);
    if (key === "winner_display") {
      return {
        msg: val === "nest" ? "已开启鸡窝展示" : "已关闭鸡窝，使用常规列表",
      };
    }
    if (key === "preset_copy_enabled") {
      return {
        msg: val === "1" ? "留言嘴替已开启" : "留言嘴替已关闭",
      };
    }
    if (key === "preset_copy_bank") {
      const count = parsePresetBank(val).length;
      return {
        msg: count > 0 ? `已保存 ${count} 条` : "已清空",
      };
    }
  } else if (action === "delete_inventory") {
    requireOk(p.admin || p.donor, "无权操作库存");
    const ids = [
      ...new Set(
        Array.isArray(b.ids)
          ? b.ids.map((x) => txt(x, 100)).filter(Boolean)
          : id
            ? [id]
            : [],
      ),
    ].slice(0, 500);
    requireOk(ids.length > 0, "请选择要删除的库存");
    const idsJson = JSON.stringify(ids);
    const [, delRes] = await e.DB.batch([
      q(
        "delete from allocations where winner is null and asset in (select id from vault where donor=? and pool is null and id in (select value from json_each(?)))",
        uid,
        idsJson,
      ),
      q(
        "delete from vault where donor=? and pool is null and id in (select value from json_each(?))",
        uid,
        idsJson,
      ),
    ]);
    const removed = delRes.meta.changes || 0;
    if (!removed) fail(409, "未找到可删除的库存，请刷新核对");
    await audit(
      q,
      uid,
      "delete_inventory",
      ids.length === 1 ? ids[0] : "batch:" + removed,
    ).run();
    return { msg: "已删除 " + removed + " 枚库存" };
  } else if (action === "delete") {
    requireOk(p.admin && id, "仅管理员可删除场次");
    const targetPool = await q(
      "select id, status, rules_json from pools where id=?",
      id,
    ).first();
    requireOk(targetPool, "场次不存在或已删除");
    let targetMeta = {};
    try {
      targetMeta = JSON.parse(targetPool.rules_json || "{}");
    } catch {}
    const delOps = [
      q("delete from likes where comment in (select id from comments where pool=?)", id),
      q("delete from comments where pool=?", id),
      q(
        "delete from allocations where pool=? or (winner is null and asset in (select id from vault where pool=?))",
        id,
        id,
      ),
      q("delete from reviews where pool=?", id),
      q("delete from wins where pool=?", id),
      q("delete from signals where pool=?", id),
      q("delete from vault where pool=?", id),
      q("delete from tickets where pool=?", id),
      q(
        "delete from notices where id like '%:'||? or id like 'half'||?||'%' or id like 'day'||?||'%'",
        id,
        id,
        id,
      ),
      q("delete from events where target=? and kind<>'identity'", id),
    ];
    if (targetMeta.reheated) {
      if (targetPool.status !== "settled") {
        delOps.push(
          q(
            "delete from events where kind='reheat' and json_extract(detail,'$.toPool')=?",
            id,
          ),
        );
      } else {
        delOps.push(
          q(
            "update events set detail=json_remove(detail,'$.toPool') where kind='reheat' and json_extract(detail,'$.toPool')=?",
            id,
          ),
        );
      }
    }
    delOps.push(q("delete from pools where id=?", id), audit(q, uid, "delete", id));
    await e.DB.batch(delOps);
    return { msg: "场次已彻底删除" };
  } else if (action === "donate") {
    if (
      local &&
      b.codes &&
      String(b.codes)
        .split(/\n/)
        .some((x) => x.trim() && !x.trim().startsWith("TEST-"))
    )
      fail(400, "验收只接受 TEST- 开头的测试码");
    requireOk(p.donor || p.admin, "需持有投蛋身份组或管理员权限");
    if (await getBanInfo(e, uid))
      fail(403, "账号已被管理员限制参与，如有疑问请联系管理员");
    if (
      b.reuse &&
      (!Array.isArray(b.reuse) || b.reuse.some((x) => typeof x !== "string"))
    )
      fail(400, "库存格式错误");
    return donate(e, s, b, cfg, local);
  } else if (action === "reheat") {
    requireOk(
      !p.claimOnly && (p.member || p.donor || p.admin),
      "请先取得社区身份",
    );
    if (await getBanInfo(e, uid))
      fail(403, "账号已被管理员限制参与，如有疑问请联系管理员");
    return reheat(e, s, b, cfg);
  } else if (action === "join") {
    requireOk(p.member, "需持有能工智人身份组");
    const ip = r.headers.get("cf-connecting-ip") || uid;
    const net = await tag(
      e.RISK_HMAC_SECRET,
      Math.floor(Date.now() / 86400000) + "/" + ip,
    );
    const agent = await tag(
      e.RISK_HMAC_SECRET,
      net +
        (/Android|iPhone|Windows|Macintosh|Linux/.exec(
          r.headers.get("user-agent"),
        )?.[0] || "other"),
    );
    return join(e, s, id, net, agent, local, txt(b.answer, 200));
  } else if (action === "leave") {
    requireOk(id && (p.member || p.donor || p.admin), "没有操作权限");
    await commit(
      e,
      [
        q(
          `delete from tickets where pool=?1 and uid=?2 and exists(select 1 from pools where id=?1 and status in ('open','scheduled','paused') and closed_at is null and json_extract(rules_json,'$.frozen') is null and draw_at>${clock})`,
          id,
          uid,
        ),
        q(guard("changes()=1")),
        q(
          "update pools set current_count=current_count-1 where id=?1 and current_count>0",
          id,
        ),
        q(guard("changes()=1")),
        q("delete from signals where pool=?1 and uid=?2", id, uid),
        q(
          "delete from events where kind='answer' and actor=?1 and target=?2",
          uid,
          id,
        ),
      ],
      "无法取消报名：场次已封盘、冻结或你未报名",
    );
    return { msg: "已取消报名，名额已释放" };
  } else if (action === "claim" || action === "relay_rotate") {
    const a = await q(
      `select * from vault v where v.id=? and winner=? and exists(select 1 from pools p where p.id=v.pool and status='settled')`,
      id,
      uid,
    ).first();
    requireOk(a, "无领取权限");
    if (id.startsWith("relay.")) {
      const grant = await q(
        "select channel,model from relay_grants where asset=?",
        id,
      ).first();
      requireOk(grant, "中转名额不存在");
      return claimGrant(e, q, s, { ...a, ...grant }, b);
    }
    requireOk(action === "claim");
    if (await q("select 1 from events where id=?", "reheat:" + a.id).first())
      fail(403, "这枚蛋已回锅放回奖池，无法再次查看");
    const plain = await unwrap(e, a);
    const result = await q(
      `update vault set first_view=coalesce(first_view,${clock}) where id=? and winner=? and exists(select 1 from sessions where sid=? and until>${clock} and idle>${clock}) and not exists(select 1 from reviews where pool=vault.pool and uid=vault.winner and status in ('held','appeal')) and not exists(select 1 from events where id='reheat:'||vault.id)`,
      id,
      uid,
      s.sid,
    ).run();
    requireOk(result.meta.changes, "领取暂缓，可申请复核");
    return { ...unpack(plain), msg: "请妥善保存，仅本人可查看" };
  } else if (action === "feedback") {
    requireOk(["ok", "invalid"].includes(b.value));
    requireOk(
      (
        await q(
          "update vault set feedback=? where id=? and winner=? and first_view is not null and not exists(select 1 from events ev where ev.id='reheat:'||vault.id)",
          b.value,
          id,
          uid,
        ).run()
      ).meta.changes,
    );
    if (b.value === "invalid")
      await q(
        `insert into reviews select winner,pool,'watch','反馈失效',${clock} from vault where id=? on conflict(uid,pool) do update set status='watch',reason='反馈失效',at=${clock} where status='released'`,
        id,
      ).run();
  } else if (["hold", "appeal", "release"].includes(action)) {
    const who = action === "appeal" ? uid : txt(b.who);
    requireOk(action === "appeal" || p.admin);
    const status = { hold: "held", appeal: "appeal", release: "released" }[
      action
    ];
    const reason = txt(b.reason) || "申请核对";
    if (action === "hold") {
      await commit(
        e,
        [
          q(
            `insert into reviews(uid,pool,status,reason,at)
             select ?2,?1,'held',?3,${clock}
             where exists(select 1 from reviews where pool=?1 and uid=?2 and status='watch')
                or exists(select 1 from vault where pool=?1 and winner=?2)
             on conflict(uid,pool) do update set status='held',reason=excluded.reason,at=excluded.at`,
            id,
            who,
            reason,
          ),
          q(guard("changes()=1")),
          audit(q, uid, action, id, who + " · " + reason),
        ],
        "未找到该成员在本场的中奖或待核实记录",
      );
    } else {
      await commit(
        e,
        [
          q(
            `update reviews set status=?,reason=?,at=${clock} where pool=? and uid=? and ${action === "appeal" ? "status='held'" : "status in ('held','appeal','watch')"}`,
            status,
            reason,
            id,
            who,
          ),
          q(guard("changes()=1")),
          audit(q, uid, action, id, reason),
        ],
        "复核状态已变化，请刷新核对",
      );
    }
  } else {
    const a = await q("select * from pools where id=?", id).first();
    requireOk(a);
    const roster = JSON.parse(a.rules_json).roster;
    if (roster && action === "withdraw") {
      const own = roster
        .filter((r) => r.uid === uid)
        .reduce((v, r) => v + r.n, 0);
      requireOk(own > 0, "只能撤回自己的投蛋");
      const left = roster.filter((r) => r.uid !== uid);
      const next = { ...JSON.parse(a.rules_json), ...present(left) };
      requireOk(!next.frozen);
      await commit(
        e,
        [
          q(
            `update pools set donor=?,rules_json=?,key_count=?,status=? where id=? and rules_json=? and status=? and status in ('scheduled','open','paused') and draw_at>${clock}`,
            left[0]?.uid || uid,
            JSON.stringify(left.length ? next : JSON.parse(a.rules_json)),
            left.length ? a.key_count - own : a.key_count,
            left.length ? a.status : "withdrawn",
            id,
            a.rules_json,
            a.status,
          ),
          q(guard("changes()=1")),
          q(
            "update vault set pool=null,slot=null where pool=? and donor=? and winner is null",
            id,
            uid,
          ),
          q(guard("changes()=" + own)),
          audit(q, uid, "withdraw", id),
        ],
        "共享池状态已变化或已封盘，请刷新核对",
      );
      return { msg: "自己的 Key 已退回库存" };
    }
    requireOk(staff || (!roster && a.donor === uid));
    if (
      action === "approve" &&
      a.duration_preset === "slow" &&
      a.status === "review"
    ) {
      requireOk(staff || a.donor === uid, "仅管理员或投蛋人可放出");
      const nowTea = Date.now();
      const hasWhen =
        b.when !== undefined &&
        b.when !== null &&
        b.when !== "" &&
        b.when !== 0;
      const reqWhen = hasWhen ? Number(b.when) : 0;
      if (hasWhen) {
        if (!Number.isFinite(reqWhen) || reqWhen <= nowTea)
          fail(400, "定时放出时间需晚于当前时间");
        if (reqWhen > nowTea + 30 * 86400000)
          fail(400, "排期时间无效，仅支持 30 天内");
      }
      const mTea = JSON.parse(a.rules_json);
      delete mTea.autoTeaAt;
      delete mTea.autoTeaNote;
      if (hasWhen) {
        mTea.autoTeaAt = reqWhen;
        await commit(
          e,
          [
            q(
              "update pools set opens_at=?,draw_at=?,rules_json=? where id=? and status='review' and rules_json=?",
              reqWhen,
              reqWhen + cfg.teaMin * 60000,
              JSON.stringify(mTea),
              id,
              a.rules_json,
            ),
            q(guard("changes()=1")),
            audit(q, uid, "schedule", id, String(reqWhen)),
          ],
          "场次状态已变化，请刷新后重试",
        );
        return { msg: "已设好定时，到点将自动放入茶叶蛋共享池" };
      }
      const ops = [audit(q, uid, action, id)];
      await publishTea(
        e,
        ops,
        id,
        a.donor,
        a.key_count,
        mTea,
        cfg.teaMin,
      );
      await commit(e, ops, "共享池状态已变化，请刷新后重试");
      return { msg: "已加入茶叶蛋共享池" };
    }
    if (action === "unschedule") {
      requireOk(staff || (!roster && a.donor === uid), "仅管理员或投蛋人可取消定时");
      const mUn = JSON.parse(a.rules_json);
      const nowUn = Date.now();
      const canUnscheduleShort =
        a.duration_preset !== "slow" &&
        a.status === "scheduled" &&
        a.current_count === 0 &&
        a.opens_at > nowUn &&
        !mUn.frozen;
      const canUnscheduleTea =
        a.duration_preset === "slow" &&
        a.status === "review" &&
        Boolean(mUn.autoTeaAt);
      requireOk(
        canUnscheduleShort || canUnscheduleTea,
        "场次已开放或无法取消定时",
      );
      delete mUn.hideUntilOpen;
      delete mUn.autoTeaAt;
      delete mUn.autoTeaNote;
      await commit(
        e,
        [
          q(
            `update pools set status='review',rules_json=? where id=? and status=? and rules_json=? and current_count=0 and (? or opens_at>${clock})`,
            JSON.stringify(mUn),
            id,
            a.status,
            a.rules_json,
            +canUnscheduleTea,
          ),
          q(guard("changes()=1")),
          audit(q, uid, "unschedule", id),
        ],
        "场次已开放或状态已变化，请刷新核对",
      );
      return { msg: "已取消定时并退回鸡蛋留存处" };
    }
    if (action === "draw_now") {
      requireOk(p.admin, "仅管理员可手动提前开奖");
      const mNow = JSON.parse(a.rules_json);
      requireOk(
        !mNow.frozen && ["scheduled", "open", "paused"].includes(a.status),
        "当前场次状态不可提前开奖",
      );
      await commit(
        e,
        [
          q(
            `update pools set status='closed',closed_at=${clock} where id=? and status=? and rules_json=?`,
            id,
            a.status,
            a.rules_json,
          ),
          q(guard("changes()=1")),
          audit(q, uid, "draw_now", id),
        ],
        "场次状态已变化，请刷新核对",
      );
      await settleAll(e).catch(() => {});
      return { msg: "已提前封盘并触发开奖" };
    }
    const m = JSON.parse(a.rules_json),
      now = Date.now();
    let state = a.status,
      start = a.opens_at,
      end = a.draw_at,
      closed = a.closed_at;
    const frozen = m.frozen;
    if (frozen) {
      requireOk(p.admin && ["restore", "void"].includes(action));
      delete m.frozen;
      if (action === "void") state = "withdrawn";
      else if (end <= now || closed) {
        state = "closed";
        closed = now;
      }
    } else if (action === "freeze") {
      requireOk(
        staff &&
          ["scheduled", "open", "paused", "closed"].includes(state) &&
          txt(b.reason),
        "需管理员填写冻结原因",
      );
      m.frozen = now;
    } else {
      requireOk(
        state === "review" ||
          (["scheduled", "open", "paused"].includes(state) && now < end),
        "已封盘",
      );
      if (action === "approve") {
        const unopenedScheduled =
          state === "scheduled" && now < a.opens_at && a.current_count === 0;
        requireOk(
          (staff || a.donor === uid) &&
            (state === "review" || unopenedScheduled),
          "仅管理员或投蛋人可放出或调整未开放场次",
        );
        const dur = end - start;
        const hasWhen =
          b.when !== undefined &&
          b.when !== null &&
          b.when !== "" &&
          b.when !== 0;
        const reqWhen = hasWhen ? Number(b.when) : 0;
        if (hasWhen) {
          if (!Number.isFinite(reqWhen) || reqWhen <= now)
            fail(400, "定时放出时间需晚于当前时间");
          if (reqWhen > now + 30 * 86400000)
            fail(400, "排期时间无效，仅支持 30 天内");
        }
        start = hasWhen ? reqWhen : now;
        end = start + dur;
        requireOk(!m.expiry || end < m.expiry, "超过刷新时间，需重新投蛋");
        delete m.neverOpened;
        if (hasWhen && b.hideUntilOpen !== undefined) {
          if (b.hideUntilOpen) m.hideUntilOpen = true;
          else delete m.hideUntilOpen;
        } else if (!hasWhen) {
          delete m.hideUntilOpen;
        }
        state = "scheduled";
      } else if (action === "note") m.note = txt(b.note, 200);
      else if (action === "pause" && ["scheduled", "open"].includes(state))
        state = "paused";
      else if (action === "resume" && state === "paused") state = "scheduled";
      else if (action === "withdraw") {
        if (
          a.status === "review" ||
          (a.status === "scheduled" && m.hideUntilOpen && now < a.opens_at)
        ) {
          m.neverOpened = 1;
        }
        state = "withdrawn";
      } else fail(400, "场次状态已变化");
    }
    const ops = [
      q(
        `update pools set status=?,opens_at=?,draw_at=?,closed_at=?,rules_json=? where id=? and status=? and rules_json=? and opens_at=? and draw_at=? and (? or draw_at>${clock}) and (? or (current_count=0 and opens_at>${clock}))`,
        state,
        start,
        end,
        closed,
        JSON.stringify(m),
        id,
        a.status,
        a.rules_json,
        a.opens_at,
        a.draw_at,
        +(!!frozen || action === "freeze" || a.status === "review"),
        +(action !== "approve" || a.status === "review"),
      ),
      q(guard("changes()=1")),
      audit(
        q,
        uid,
        action === "approve" && start > now ? "schedule" : action,
        id,
        action === "approve" && start > now ? String(start) : txt(b.reason),
      ),
    ];
    if (state === "withdrawn")
      ops.push(
        q(
          "update vault set pool=null,slot=null where pool=? and winner is null",
          id,
        ),
      );
    await commit(e, ops, "场次状态已变化或已封盘，请刷新核对");
    if (action === "approve") {
      return {
        msg: start > now ? "已设好定时，到点自动开放" : "已放出并开放报名",
      };
    }
  }
  return { msg: "操作已保存" };
}
