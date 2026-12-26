import { nonce, tag, wrap, unwrap } from "./crypto.js";
import { fail } from "./discord.js";
import { alert, pool as recommend } from "./policy.js";
const clock = "cast(unixepoch('subsec')*1000 as integer)";
const due = `select id from pools where status in ('open','scheduled','closed','paused') and json_extract(rules_json,'$.frozen') is null and coalesce(closed_at,draw_at)<${clock} order by coalesce(closed_at,draw_at),id limit 1`;
const cd =
  "coalesce((select cast(value as integer) from settings where name='cooldown'),60)";
const eligible = (uid, t) =>
  `not exists(select 1 from wins w where w.uid=${uid} and w.at>${t}-60000*${cd}) and (select count(*) from wins w where w.uid=${uid} and w.at>=((${t}+28800000)/86400000)*86400000-28800000)<2`;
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
  } catch {
    await q(
      "insert or ignore into notices values(?,'blocked',0,0)",
      "blocked:" + id,
    ).run();
    fail(503, "前序奖池待核查，暂未结算");
  }
}
export async function settleAll(e, max = 10) {
  for (let i = 0; i < max; i++) {
    if (!(await settle(e))) break;
  }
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
    q(`delete from reviews where at<${clock}-2592000000`),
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
}
// Membership and the opposing ticket must be checked in the same INSERT.
const clash = `exists(select 1 from tickets t join pools other on other.id=t.pool
 where t.uid=?2 and other.status not in ('withdrawn','review') and (
 (p.duration_preset='slow' and other.duration_preset<>'slow' and (t.joined_at>=p.opens_at or other.status<>'settled' or coalesce(other.closed_at,other.draw_at)>p.opens_at))
 or (p.duration_preset<>'slow' and other.duration_preset='slow' and other.status<>'settled')))`;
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
 where p.id=?1 and p.donor<>u.uid and not exists(select 1 from vault where pool=p.id and donor=u.uid) and not ${clash} and p.status in ('open','scheduled') and p.closed_at is null
 and json_extract(p.rules_json,'$.frozen') is null and p.opens_at<=${clock} and p.draw_at>${clock}
 and p.current_count<p.max_participants and ss.until>${clock} and ss.idle>${clock} and u.active=1
 and exists(select 1 from json_each(ss.access) a join json_each(?5) b on a.value=b.value)
 and (?6 or ss.checked+300000>${clock}) and not exists(${due}) and ${eligible("u.uid", clock)}
 and (coalesce(json_extract(p.rules_json,'$.question'),'')='' or length(?7)>0)
 and not exists(select 1 from settings where name='stop' and value='1')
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
      `insert into signals select uid,?,?,joined_at,pool from tickets where pool=? and uid=? and lot=?`,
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
    if (
      await q(`select 1 from pools p where id=?1 and ${clash}`, id, uid).first()
    )
      fail(409, conflictMsg);
    if (await e.DB.prepare(due).first())
      fail(409, "前序奖池正在结算，请稍后重试");
    if (!(await q(`select 1 where ${eligible("?1", clock)}`, uid).first()))
      fail(409, "尚在冷却期或今日已中两次");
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
async function publishTea(e, ops, id, donor, n, meta) {
  const q = sql(e),
    target = await e.DB.prepare(
      "select * from pools where " + activeTea + " limit 1",
    ).first();
  const entry = { uid: donor, alias: meta.alias, n };
  if (!target) {
    const rules = { ...meta, ...present([entry]) };
    ops.push(
      q(
        `update pools set status='scheduled',opens_at=${clock},draw_at=${clock}+18000000,full_action='draw',rules_json=? where id=? and status='review' and not exists(select 1 from pools where ${activeTea})`,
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
  const rules = { ...m, ...present([...m.roster, entry]) };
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
async function donate(e, s, b, profile) {
  const q = sql(e),
    uid = s.uid;
  const title =
      txt(b.title, 60) ||
      { tea: "茶叶蛋共享池", flash: "闪电池", normal: "常规池" }[b.kind] ||
      "常规池",
    reuse = Array.isArray(b.reuse) ? b.reuse : [],
    codes = txt(b.codes, 120000)
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
  const k = reuse.length + codes.length;
  if (
    !title ||
    !k ||
    k > 500 ||
    codes.some((c) => c.length > 200) ||
    new Set(codes).size !== codes.length ||
    new Set(reuse).size !== reuse.length
  )
    fail(400, "填写标题和 1–500 个不重复的 Key，每枚最多 200 字");
  const h = b.hours ? Number(b.hours) : null,
    kind = b.kind || recommend(h);
  if (!["flash", "normal", "tea"].includes(kind)) fail(400, "未知池型");
  if (h !== null && (!Number.isFinite(h) || h <= 0))
    fail(400, "请检查剩余时长");
  const minutes = kind === "tea" ? 300 : kind === "flash" ? 1 : 3;
  if (kind === "tea" && h) fail(400, "共享池请使用有效期说明");
  if (kind === "tea") {
    b.fixed = 100;
    b.parts = 1;
    b.when = 0;
    if (k > 100) fail(400, "茶叶蛋每轮最多 100 枚");
  }
  const count = b.fixed
    ? bounded(b.fixed, k, 5000)
    : k * bounded(b.mult || 5, 3, 10);
  const direct = !!profile?.trusted && b.direct;
  const nowMs = Date.now();
  const rawWhen = b.when ? Number(b.when) : 0;
  if (rawWhen && (!Number.isFinite(rawWhen) || rawWhen > nowMs + 30 * 86400000))
    fail(400, "排期时间无效，仅支持 30 天内");
  const when = Math.max(nowMs, rawWhen || 0);
  if (!direct) {
    const pendingCount = await q(
      "select count(*) n from pools where donor=? and status='review'",
      uid,
    ).first("n");
    if ((pendingCount || 0) >= 5)
      fail(429, "当前待审核场次较多（上限 5 场），请待管理员审核后再投");
  }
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
    named: !!(
      publicProfile?.name ||
      (b.privacy === "named" && txt(b.alias, 24))
    ),
    honor:
      !!b.honor &&
      !!(publicProfile?.name || (b.privacy === "named" && txt(b.alias, 24))),
    avatar: publicProfile?.avatar || null,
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
    units: b.fixed ? "固定人数" : (b.mult || 5) + " 倍",
    kind,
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
  const all = await Promise.all(
    codes.map((c) => wrap(e, nonce(), uid, pack(c, info))),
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
      : size * (b.mult || 5);
    ops.push(
      q(
        `insert into pools(id,donor,title,status,opens_at,draw_at,key_count,max_participants,full_action,duration_preset,rules_json) values(?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        uid,
        title + (parts > 1 ? " · " + (j + 1) + "/" + parts : ""),
        direct && kind !== "tea" ? "scheduled" : "review",
        start,
        end,
        size,
        max,
        kind === "tea" ? "draw" : "lock",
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
    if (direct && kind === "tea") await publishTea(e, ops, id, uid, size, meta);
  }
  try {
    await e.DB.batch(ops);
  } catch (err) {
    if (/unique|constraint/i.test(err.message))
      fail(409, "Key 重复、库存已用或场次有变，请刷新核对");
    throw err;
  }
  return { msg: direct ? "已发布，按排期开放" : "已提交审核" };
}
export async function business(e, s, p, b, local, r) {
  const q = sql(e),
    uid = s.uid,
    id = txt(b.id, 100),
    action = b.action;
  if (p.claimOnly && action !== "list") fail(403, "仅限领取与反馈");
  const profile = await q("select * from profiles where uid=?", uid).first();
  const staff = p.admin || (p.sponsor && profile?.mode === "co"),
    observe = staff || (p.sponsor && profile?.mode === "read");
  const cooldown = await e.DB.prepare("select " + cd + " as n").first("n");
  if (["list", "join", "claim"].includes(action))
    await settleAll(e).catch((err) => {
      if (action === "join") throw err;
    });
  if (action === "list") {
    const { results } = await q(
      `select id,title,status,opens_at,draw_at,closed_at,key_count,max_participants,current_count,full_action,rules_json,(donor=?1 or exists(select 1 from json_each(p.rules_json,'$.roster') where value->>'$.uid'=?1)) own,
 ${clash.replaceAll("?2", "?1")} conflict,
 case when ?2 then donor end author,
 case when ?2 then coalesce((select trusted from profiles where uid=p.donor),0) end trusted,exists(select 1 from tickets where pool=p.id and uid=?1) joined,
 (select id from vault where pool=p.id and winner=?1) prize,
 (select first_view is not null from vault where pool=p.id and winner=?1) claimed,
 (select feedback from vault where pool=p.id and winner=?1) feedback,
 (select status from reviews where pool=p.id and uid=?1) review
 from pools p where json_extract(rules_json,'$.merged') is null and (status<>'review' or donor=?1 or ?2)
 and (?3='all' or (?3='mine' and (donor=?1 or exists(select 1 from json_each(p.rules_json,'$.roster') where value->>'$.uid'=?1) or exists(select 1 from tickets where pool=p.id and uid=?1))) or (?3='claim' and exists(select 1 from vault where pool=p.id and winner=?1)))
 order by status='settled',draw_at desc limit 50 offset ?4`,
      uid,
      +staff,
      p.claimOnly ? "claim" : b.mine ? "mine" : "all",
      bounded(b.page || 0, 0, 10000) * 50,
    ).all();
    const inventory = (
      await q(
        "select id from vault where donor=? and pool is null limit 500",
        uid,
      ).all()
    ).results.map((x) => x.id);
    const reviews = staff
      ? (
          await e.DB.prepare(
            `select r.*,p.title,v.feedback from reviews r join pools p on p.id=r.pool left join vault v on v.pool=r.pool and v.winner=r.uid order by r.at desc limit 50`,
          ).all()
        ).results
      : [];
    const stats = observe
      ? await e.DB.prepare(
          `select count(*) donated,count(case when v.pool is null then 1 end) returned,
 count(case when p.status='review' then 1 end) waiting,
 count(case when p.status<>'review' and v.winner is null then 1 end) queued,count(first_view) claimed,count(winner) awarded,(select count(*) from reviews where status<>'released') warnings,(select count(*) from notices where sent=0) pending,${cd} cooldown from vault v left join pools p on p.id=v.pool`,
        ).first()
      : null;
    const history = await q(
      `select max(at) last,sum(at>=( (${clock}+28800000)/86400000)*86400000-28800000) today from wins where uid=?`,
      uid,
    ).first();
    const sponsors = (
      await e.DB.prepare("select uid,alias from profiles where alias<>''").all()
    ).results
      .filter((x) =>
        (e.SPONSOR_DISCORD_IDS || "")
          .split(",")
          .map((k) => k.trim())
          .includes(x.uid),
      )
      .map((x) => x.alias);
    const settings = Object.fromEntries(
      (
        await e.DB.prepare(
          "select * from settings where name in ('visibility','stop','playlist')",
        ).all()
      ).results.map((x) => [x.name, x.value]),
    );
    return {
      rows: results.map(({ rules_json, ...x }) => ({
        ...x,
        ...JSON.parse(rules_json),
        roster: undefined,
      })),
      profile,
      staff: !!staff,
      stats,
      reviews,
      inventory: p.claimOnly ? [] : inventory,
      now: Date.now(),
      history,
      cooldown,
      settings,
      sponsors,
    };
  }
  if (action === "answers") {
    requireOk(
      await q("select 1 from pools where id=? and donor=?", id, uid).first(),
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
  if (action === "profile") {
    requireOk(p.sponsor && ["co", "quiet", "read"].includes(b.mode));
    await q(
      "insert into profiles(uid,mode,alias) values(?,?,?) on conflict(uid) do update set mode=excluded.mode,alias=excluded.alias",
      uid,
      b.mode,
      txt(b.alias, 24),
    ).run();
  } else if (action === "setting") {
    requireOk(
      p.admin ||
        (p.sponsor && ["visibility", "stop", "playlist"].includes(b.name)),
    );
    const key = b.name,
      val = String(b.value);
    requireOk(
      (key === "builders" &&
        p.admin &&
        val.length <= 600 &&
        !/https?:|@|\d{12}/i.test(val)) ||
        (key === "cooldown" && p.admin && bounded(+val, 1, 1440)) ||
        (["visibility", "stop"].includes(key) && ["0", "1"].includes(val)) ||
        (key === "playlist" &&
          val.length < 1500 &&
          val.split("\n").every((x) => !x || x.startsWith("https://"))),
    );
    await e.DB.batch([
      q("insert or replace into settings values(?,?)", key, val),
      audit(q, uid, action, key),
    ]);
  } else if (action === "trust") {
    requireOk(p.admin && id);
    await e.DB.batch([
      q(
        "insert into profiles values(?,'quiet','',?) on conflict(uid) do update set trusted=excluded.trusted",
        id,
        +!!b.on,
      ),
      audit(q, uid, "trust", id, String(!!b.on)),
    ]);
  } else if (action === "donate") {
    if (
      local &&
      b.codes &&
      String(b.codes)
        .split(/\n/)
        .some((x) => x.trim() && !x.trim().startsWith("TEST-"))
    )
      fail(400, "验收只接受 TEST- 开头的测试码");
    requireOk(p.donor);
    if (
      b.reuse &&
      (!Array.isArray(b.reuse) || b.reuse.some((x) => typeof x !== "string"))
    )
      fail(400, "库存格式错误");
    return donate(e, s, b, profile);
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
  } else if (action === "claim") {
    const a = await q(
      `select * from vault v where v.id=? and winner=? and exists(select 1 from pools p where p.id=v.pool and status='settled')`,
      id,
      uid,
    ).first();
    requireOk(a, "无领取权限");
    const plain = await unwrap(e, a);
    const result = await q(
      `update vault set first_view=coalesce(first_view,${clock}) where id=? and winner=? and exists(select 1 from sessions where sid=? and until>${clock} and idle>${clock}) and not exists(select 1 from reviews where pool=vault.pool and uid=vault.winner and status in ('held','appeal'))`,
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
          "update vault set feedback=? where id=? and winner=? and first_view is not null",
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
    await commit(
      e,
      [
        q(
          `update reviews set status=?,reason=?,at=${clock} where pool=? and uid=? and ${action === "appeal" ? "status='held'" : action === "hold" ? "status='watch'" : "status in ('held','appeal','watch')"}`,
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
      requireOk(staff && a.donor !== uid, "不能自审");
      const ops = [audit(q, uid, action, id)];
      await publishTea(
        e,
        ops,
        id,
        a.donor,
        a.key_count,
        JSON.parse(a.rules_json),
      );
      await commit(e, ops, "共享池状态已变化，请刷新后重试");
      return { msg: "已加入茶叶蛋共享池" };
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
        requireOk(staff && uid !== a.donor && state === "review", "不能自审");
        const dur = end - start;
        const reqWhen = b.when ? Number(b.when) : 0;
        if (reqWhen && (!Number.isFinite(reqWhen) || reqWhen > now + 30 * 86400000))
          fail(400, "排期时间无效，仅支持 30 天内");
        start = Math.max(now, reqWhen || start);
        end = start + dur;
        requireOk(!m.expiry || end < m.expiry, "超过刷新时间，需重新投蛋");
        state = "scheduled";
      } else if (action === "note") m.note = txt(b.note, 200);
      else if (action === "pause" && ["scheduled", "open"].includes(state))
        state = "paused";
      else if (action === "resume" && state === "paused") state = "scheduled";
      else if (action === "withdraw") state = "withdrawn";
      else fail(400, "场次状态已变化");
    }
    const ops = [
      q(
        `update pools set status=?,opens_at=?,draw_at=?,closed_at=?,rules_json=? where id=? and status=? and rules_json=? and opens_at=? and draw_at=? and ( ? or draw_at>${clock})`,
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
      ),
      q(guard("changes()=1")),
      audit(q, uid, action, id, txt(b.reason)),
    ];
    if (state === "withdrawn")
      ops.push(
        q(
          "update vault set pool=null,slot=null where pool=? and winner is null",
          id,
        ),
      );
    await commit(e, ops, "场次状态已变化或已封盘，请刷新核对");
  }
  return { msg: "操作已保存" };
}
