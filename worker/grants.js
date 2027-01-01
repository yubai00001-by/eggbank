import { fail } from "./discord.js";
import { nonce, pack } from "./crypto.js";
export const hash = async (value) =>
  pack(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
export const midnight = (now = Date.now()) =>
  Math.floor((now + 28800000) / 86400000) * 86400000 - 28800000;
const valid = (v, max) => Number.isSafeInteger(v) && v > 0 && v <= max;
// Only deployment configuration selects upstream URLs, credentials and model targets.
export function channels(e) {
  if (!e.RELAY_CHANNELS) return [];
  const items = JSON.parse(e.RELAY_CHANNELS);
  if (
    !Array.isArray(items) ||
    new Set(items.map((c) => c.id)).size !== items.length
  )
    fail(503, "渠道配置重复");
  return items.map((c) => {
    if (
      !/^[A-Za-z0-9_-]{1,32}$/.test(c.id) ||
      typeof c.owner !== "string" ||
      !c.owner ||
      !/^RELAY_KEY_[A-Z0-9_]+$/.test(c.secret) ||
      !new RegExp("^https://[a-zA-Z0-9.-]+/[a-zA-Z0-9._/-]*v1$").test(c.base) ||
      !valid(c.daily, 1000000) ||
      !valid(c.parallel, 100) ||
      !Object.keys(c.models).length ||
      !Object.entries(c.models).every(
        ([k, v]) =>
          /^[a-zA-Z0-9._-]{1,24}$/.test(k) && typeof v === "string" && v,
      )
    )
      fail(503, "请检查渠道配置");
    return { ...c, ready: !!e[c.secret] };
  });
}
export function plan(e, uid, b) {
  const { channel, model, count, daily, days } = b.relay;
  const c = channels(e).find(
    (x) => x.id === channel && x.owner === uid && x.ready,
  );
  if (
    !c ||
    typeof model !== "string" ||
    !Object.hasOwn(c.models, model) ||
    !valid(count, 100) ||
    !valid(daily, c.daily) ||
    !valid(days, 365) ||
    b.codes ||
    b.reuse?.length ||
    !["normal", "flash"].includes(b.kind)
  )
    fail(400, "中转蛋参数无效或渠道不可用");
  return { channel, model, count, daily, days };
}
export async function dashboard(e, q, uid, admin, b = {}) {
  const list = channels(e).filter((c) => admin || c.owner === uid);
  const selected = b.channel || list[0]?.id;
  const page = b.page ?? 0;
  if (!valid(page + 1, 1000000)) fail(400, "页码无效");
  const day = midnight();
  const result = list.map((c) => ({
    id: c.id,
    mine: c.owner === uid,
    admin: !!admin,
    models: Object.keys(c.models),
    ready: c.ready,
    parallel: c.parallel,
    daily: c.daily,
    grants: [],
    unknown: [],
    stock: [],
  }));
  if (!list.length) return { channels: result };
  const c = result.find((c) => c.id === selected);
  if (!c) fail(403, "没有渠道权限");
  const [summary, grants, unknown, stock] = await e.DB.batch([
    q(
      "select j.value id, coalesce((select used from relay_daily where day=?1 and scope='channel:'||j.value),0) used,coalesce(p.paused,0) paused,coalesce(p.billing,'output') billing from json_each(?2) j left join relay_pauses p on p.channel=j.value",
      day,
      JSON.stringify(list.map((x) => x.id)),
    ),
    q(
      "select asset,model,mask,expires,revoked,daily,coalesce((select used from relay_daily where day=? and scope='asset:'||g.asset),0) used from relay_grants g where channel=? and expires is not null order by expires desc,asset desc limit 21 offset ?",
      day,
      c.id,
      page * 20,
    ),
    q(
      "select r.id,r.started,r.tokens,g.mask,g.model from relay_calls r left join relay_grants g on g.asset=r.asset where r.channel=? and r.state='unknown' and ?=1 order by started limit 20",
      c.id,
      +!!admin,
    ),
    q(
      "select g.asset,g.model,g.daily,g.days from relay_grants g join vault v on v.id=g.asset where channel=? and v.donor=? and v.pool is null and v.winner is null and g.digest is null and revoked=0 order by g.asset limit 500",
      c.id,
      uid,
    ),
  ]);
  const byId = new Map(summary.results.map((row) => [row.id, row]));
  for (const item of result) Object.assign(item, byId.get(item.id));
  Object.assign(c, {
    grants: grants.results.slice(0, 20),
    more: grants.results.length > 20,
    page,
    unknown: unknown.results,
    stock: stock.results,
  });
  return { channels: result };
}
export async function manage(e, q, uid, admin, b, audit) {
  const c = channels(e).find(
    (x) => x.id === b.channel && (admin || x.owner === uid),
  );
  if (!c) fail(403, "没有渠道权限");
  let op, detail, msg;
  if (b.action === "relay_billing") {
    if (!["dispatch", "output"].includes(b.billing))
      fail(400, "请选择扣次方式");
    op = q(
      "insert into relay_pauses(channel,paused,billing) values(?,0,?) on conflict(channel) do update set billing=excluded.billing where relay_pauses.paused!=2 or ?=1",
      c.id,
      b.billing,
      +!!admin,
    );
    detail = b.billing;
    msg = "扣次方式已更新，对新请求生效";
  } else if (b.action === "relay_pause") {
    // 1 = owner pause, 2 = administrator lock. Owners cannot overwrite a lock.
    if (typeof b.paused !== "boolean") fail(400, "暂停状态无效");
    const state = b.paused ? (admin ? 2 : 1) : 0;
    op = q(
      "insert into relay_pauses(channel,paused) values(?,?) on conflict(channel) do update set paused=excluded.paused where relay_pauses.paused!=2 or ?=1",
      c.id,
      state,
      +!!admin,
    );
    detail = String(state);
    msg = state ? "渠道已暂停" : "渠道已恢复";
  } else if (b.action === "relay_resolve") {
    if (!admin) fail(403, "仅站长可核对扣次");
    if (!["ok", "refund"].includes(b.decision) || typeof b.id !== "string")
      fail(400, "核对参数无效");
    op = q(
      "update relay_calls set state=? where id=? and channel=? and state='unknown'",
      b.decision,
      b.id,
      c.id,
    );
    detail = b.id + ":" + b.decision;
    msg = b.decision === "refund" ? "已退回请求当日次数" : "已确认扣次";
  } else {
    if (typeof b.id !== "string") fail(400, "授权编号无效");
    op = q(
      "update relay_grants set revoked=1 where asset=? and channel=? and expires is not null and revoked=0",
      b.id,
      c.id,
    );
    detail = b.id;
    msg = "已撤销授权";
  }
  const [result] = await e.DB.batch([
    op,
    q(
      "insert into events select ?,?,?,?,?,? where changes()=1",
      nonce(),
      uid,
      b.action,
      c.id,
      detail,
      Date.now(),
    ),
  ]);
  if (!result.meta.changes)
    fail(
      409,
      b.action === "relay_pause" || b.action === "relay_billing"
        ? "渠道由站长锁定"
        : "记录已处理或不存在，请刷新",
    );
  return { msg };
}
// The same guarded batch owns both issuance and the bank's first-view marker.
export async function claimGrant(e, q, s, a, b) {
  const now = Date.now(),
    rotate = b.action === "relay_rotate";
  const c = channels(e).find(
    (x) =>
      x.id === a.channel &&
      x.owner === a.donor &&
      x.ready &&
      Object.hasOwn(x.models, a.model),
  );
  if (!c) fail(503, "中转渠道暂不可用，请稍后再试");
  if (rotate && !valid(b.revision, 2147483647)) fail(400, "请重新打开领取页");
  const plain = "sk-egg-" + nonce();
  const allowed = `exists(select 1 from vault v join pools p on p.id=v.pool join sessions s on s.uid=v.winner
 where v.id=?1 and s.uid=?2 and s.sid=?3 and s.until>?4 and s.idle>?4 and p.status='settled'
 and json_extract(p.rules_json,'$.frozen') is null and not exists(select 1 from reviews where pool=v.pool and uid=v.winner and status in ('held','appeal')))`;
  const params = [a.id, s.uid, s.sid, now];
  const [change, , status] = await e.DB.batch([
    q(
      `update relay_grants set digest=?5,mask=?6,expires=coalesce(expires,?4+days*86400000),revision=revision+1
 where asset=?1 and ` +
        allowed +
        ` and revision=?7 and revoked=0 and (expires is null or expires>?4)
 and not exists(select 1 from relay_pauses where channel=relay_grants.channel and paused!=0)`,
      ...params,
      await hash(plain),
      plain.slice(0, 12) + "…" + plain.slice(-4),
      rotate ? b.revision : 0,
    ),
    q(
      "update vault set first_view=coalesce(first_view,?) where id=? and changes()=1",
      now,
      a.id,
    ),
    q(
      `select mask,revision,revoked,expires,model,daily,
 (select paused from relay_pauses where channel=g.channel) paused,
 coalesce((select billing from relay_pauses where channel=g.channel),'output') billing,
 coalesce((select used from relay_daily where day=?5 and scope='asset:'||g.asset),0) used,
 coalesce((select used from relay_daily where day=?5 and scope='channel:'||g.channel),0) shared
 from relay_grants g where asset=?1 and ` + allowed,
      ...params,
      midnight(now),
    ),
  ]);
  const row = status.results[0];
  if (!row) fail(403, "领取暂缓，请检查会话或申请复核");
  if (!row.expires) fail(409, "渠道暂停或名额不可用");
  const state = row.revoked
    ? "已撤销"
    : row.expires <= now
      ? "已过期"
      : row.paused
        ? "已暂停"
        : "有效";
  return {
    relay: true,
    id: a.id,
    revision: row.revision,
    mask: row.mask,
    canRotate: state === "有效",
    plain: change.meta.changes ? plain : null,
    info: {
      baseUrl: (e.RELAY_ORIGIN || e.APP_ORIGIN) + "/v1",
      models: row.model,
      validity:
        new Date(row.expires).toLocaleString("zh-CN", {
          timeZone: "Asia/Shanghai",
        }) + " 北京时间",
      instructions:
        (row.billing === "dispatch"
          ? "转发即扣，失败或空回复也计次"
          : "出字才扣，有效正文或具名工具调用计次") +
        " · " +
        state +
        " · 今日已用 " +
        row.used +
        "/" +
        row.daily +
        " 次 · 渠道共用 " +
        row.shared +
        "/" +
        c.daily +
        " 次。每天北京时间零点重置，共享额度用完即停。",
    },
    msg: change.meta.changes
      ? "完整密钥仅本次显示，请立即保存"
      : "已读取授权状态",
  };
}
