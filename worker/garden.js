import { nonce } from "./crypto.js";
import { fail, defaultDiscordAvatar } from "./discord.js";
import { parsePresetBank } from "./preset-copy.js";
const ready =
  "p.status in ('scheduled','open','paused','closed','settled') and p.opens_at<=unixepoch('subsec')*1000";
const enabled = ready + " and json_extract(p.rules_json,'$.comments')=1";
const shared =
  enabled +
  " and c.share=1 and c.hidden=0 and json_extract(p.rules_json,'$.screen')=1";
const safe = (s) =>
  String(s || "")
    .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|\d{12,}|@[\w.-]+/gi, "…")
    .replace(/[\x00-\x1f]/g, " ")
    .trim();

const GARDEN_CACHE_TTL_MS = 12000;
const publicGardenCache = new WeakMap();

export function invalidateGardenCache(e) {
  if (e?.DB && typeof e.DB === "object") publicGardenCache.delete(e.DB);
}

export function hasFreshPublicGardenCache(e, now = Date.now()) {
  if (!e?.DB || typeof e.DB !== "object") return false;
  const hit = publicGardenCache.get(e.DB);
  return Boolean(hit && now - hit.at < GARDEN_CACHE_TTL_MS);
}

async function loadPublicGarden(e) {
  const db = e.DB;
  const now = Date.now();
  const hit = db && typeof db === "object" ? publicGardenCache.get(db) : null;
  if (hit && now - hit.at < GARDEN_CACHE_TTL_MS) return hit;

  const [cfgRes, wall, feed, showcase] = await db.batch([
    db.prepare(
      "select name,value from settings where name in ('title','banner','notice','builders','visibility','playlist','preset_copy_enabled','preset_copy_bank')",
    ),
    db.prepare(`with pool_thanks as (
 select c.pool, count(*) cnt
 from comments c join pools pp on pp.id=c.pool
 where pp.status not in ('withdrawn','review')
   and json_extract(pp.rules_json,'$.honor')=1
   and json_extract(pp.rules_json,'$.comments')=1
   and json_extract(pp.rules_json,'$.screen')=1
   and c.share=1 and c.hidden=0
 group by c.pool
)
select json_extract(p.rules_json,'$.alias') alias,
 sum(case when coalesce(json_extract(p.rules_json,'$.reheated'),0)=1 then 0 else p.key_count end) eggs,
 sum(case when coalesce(json_extract(p.rules_json,'$.reheated'),0)=1 then 0 else 1 end) rounds,
 coalesce(sum(pt.cnt),0) thanks
from pools p
left join pool_thanks pt on pt.pool=p.id
where ${ready} and json_extract(p.rules_json,'$.honor')=1
group by p.donor,json_extract(p.rules_json,'$.alias')
having sum(case when coalesce(json_extract(p.rules_json,'$.reheated'),0)=1 then 0 else 1 end)>0
order by max(p.opens_at) desc limit 100`),
    db.prepare(`with top300 as (
 select c.id,c.uid,c.body,c.at,p.title,json_extract(p.rules_json,'$.alias') alias,json_extract(p.rules_json,'$.honor') honor
 from comments c join pools p on p.id=c.pool
 where ${shared}
 order by c.at desc limit 300
),
dedup as (
 select *,row_number() over(partition by uid order by at desc,id) n from top300
)
select body,title,alias,honor,
 (select count(distinct pool) from comments where uid=d.uid and hidden=0) rounds,
 (select count(*) from comments cc join likes l on cc.id=l.comment where cc.uid=d.uid and cc.hidden=0) hearts
from dedup d where n=1`),
    db.prepare(
      `select p.title,p.current_count total,p.key_count eggs,p.max_participants cap,coalesce(p.closed_at,p.draw_at) ends,p.status='settled' done,json_extract(p.rules_json,'$.kind') kind,json_extract(p.rules_json,'$.reheated') reheated,json_extract(p.rules_json,'$.shares') shares,json_extract(p.rules_json,'$.rawKeyCount') rawKeyCount,json_extract(p.rules_json,'$.baseTitle') baseTitle,json_extract(p.rules_json,'$.modelItems') modelItems,json_extract(p.rules_json,'$.expireLabel') expireLabel from pools p where ${ready} and json_extract(p.rules_json,'$.frozen') is null order by done,p.draw_at desc limit 12`,
    ),
  ]);
  const config = Object.fromEntries(
    cfgRes.results.map((v) => [v.name, v.value]),
  );
  const presetCopyEnabled = config.preset_copy_enabled === "1";
  const presetCopies = presetCopyEnabled
    ? parsePresetBank(config.preset_copy_bank || "")
    : [];
  delete config.preset_copy_enabled;
  delete config.preset_copy_bank;
  const entries = feed.results
    .map((x) => ({
      text: safe(x.body),
      title: safe(x.title),
      alias: x.honor ? safe(x.alias) : "",
      score:
        -Math.log(1 - Math.random()) /
        (1 +
          Math.min(3, Math.log1p(x.rounds)) +
          Math.min(3, Math.log1p(x.hearts))),
    }))
    .sort((a, b) => a.score - b.score)
    .slice(0, 16)
    .map(({ score, ...x }) => x);
  const data = {
    at: Date.now(),
    config,
    presetCopyEnabled,
    presetCopies,
    wall: wall.results.map((x) => ({ ...x, alias: safe(x.alias) })),
    feed: entries,
    showcase: showcase.results.map((x) => {
      let modelItems = [];
      try {
        const parsed =
          typeof x.modelItems === "string"
            ? JSON.parse(x.modelItems)
            : x.modelItems;
        if (Array.isArray(parsed)) {
          modelItems = parsed
            .filter((item) => item && typeof item === "object")
            .map((item) => ({
              model: safe(item.model),
              usage: safe(item.usage),
            }))
            .filter((item) => item.model);
        }
      } catch {}
      return {
        ...x,
        title: safe(x.title),
        baseTitle: safe(x.baseTitle),
        expireLabel: safe(x.expireLabel),
        modelItems,
      };
    }),
  };
  if (db && typeof db === "object") publicGardenCache.set(db, data);
  return data;
}

export async function garden(e, user = null, ids = []) {
  const pub = await loadPublicGarden(e);
  const restricted = pub.config.visibility === "1" && !user;
  if (restricted)
    return {
      restricted: true,
      config: { title: pub.config.title },
      feed: [],
      wall: [],
      showcase: [],
    };
  let threads = [];
  if (user && Array.isArray(ids) && ids.length > 0) {
    const uid = user.uid || "";
    const res = await e.DB.prepare(
      `with board as (
        select c.pool,c.id,c.body,c.at,c.pinned,c.share,c.anon,c.uid=?1 mine,
          case when c.anon=0 then ev.detail end authorIdentity,
          case when c.anon=0 then c.uid end authorUid,
          (select count(*) from likes where comment=c.id) hearts,
          exists(select 1 from likes where comment=c.id and uid=?1) liked,
          row_number() over(partition by c.pool order by c.pinned desc,c.at desc) n
        from comments c
        join pools p on p.id=c.pool
        left join events ev on ev.id='identity:'||c.uid and c.anon=0
        where c.hidden=0 and ${enabled} and c.pool in (select value from json_each(?2))
      )
      select * from board where n<=20 order by pinned desc,at desc`,
    )
      .bind(uid, JSON.stringify(ids))
      .all();
    threads = res.results.map(({ authorIdentity, authorUid, ...row }) => {
      if (row.anon) {
        return { ...row, anon: 1, authorName: "", authorAvatar: null };
      }
      let authorName = "";
      let authorAvatar = null;
      if (authorIdentity) {
        try {
          const obj = JSON.parse(authorIdentity);
          authorName = obj.name || "";
          authorAvatar = obj.avatar || null;
        } catch {}
      }
      if (!authorAvatar && authorUid) {
        authorAvatar = defaultDiscordAvatar(authorUid);
      }
      return {
        ...row,
        anon: 0,
        authorName: safe(authorName) || "社区成员",
        authorAvatar,
      };
    });
  }
  return {
    config: pub.config,
    wall: pub.wall,
    feed: pub.feed,
    threads,
    showcase: pub.showcase,
    ...(user
      ? {
          presetCopyEnabled: pub.presetCopyEnabled,
          presetCopies: pub.presetCopies,
        }
      : {}),
  };
}
export async function interact(e, s, p, b) {
  const out = await interactInner(e, s, p, b);
  invalidateGardenCache(e);
  return out;
}
async function interactInner(e, s, p, b) {
  const q = (stmt, ...args) => e.DB.prepare(stmt).bind(...args);
  const { action, id } = b,
    uid = s.uid,
    mid = b.mid || "";
  if (p.claimOnly || !(p.member || p.donor || p.admin))
    fail(403, "请先取得社区身份");
  if (["comment", "like"].includes(action)) {
    if (
      await q(
        "select 1 from events where id='ban:'||? and kind='ban'",
        uid,
      ).first()
    )
      fail(403, "账号已被管理员限制参与，如有疑问请联系管理员");
  }
  let result;
  if (action === "comment") {
    const text = String(b.text || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || text.length > 120 || text !== safe(text))
      fail(400, "请写 1–120 字，不含链接、联系方式或长号码");
    result = await q(
      `insert into comments(id,pool,uid,body,share,anon,at) select ?,p.id,?,?,?,?,? from pools p where p.id=? and ${enabled} and (select count(*) from comments where pool=p.id and uid=?)<3`,
      nonce(),
      uid,
      text,
      +!!b.share,
      +!!b.anon,
      Date.now(),
      id,
      uid,
    ).run();
  } else if (action === "like") {
    result = await q(
      `insert or ignore into likes select c.id,? from comments c join pools p on p.id=c.pool where c.id=? and c.uid<>? and c.hidden=0 and ${enabled}`,
      uid,
      mid,
      uid,
    ).run();
  } else if (action === "unshare") {
    const nextShare = p.admin && b.share === true ? 1 : 0;
    result = await q(
      "update comments set share=? where id=? and hidden=0 and (uid=? or ?=1)",
      nextShare,
      mid,
      uid,
      +!!p.admin,
    ).run();
  } else if (action === "privacy") {
    result = await q(
      "update pools set rules_json=json_set(rules_json,'$.comments',?,'$.screen',?,'$.honor',case when json_extract(rules_json,'$.named')=1 or ?=1 then ? else 0 end) where (donor=? or ?=1) and id=? and duration_preset<>'slow'",
      +!!b.comments,
      +(!!b.comments && !!b.screen),
      +!!p.admin,
      +!!b.honor,
      uid,
      +!!p.admin,
      id,
    ).run();
  } else if (action === "del_comment") {
    const canDel = await q(
      "select c.id from comments c join pools p on p.id=c.pool where c.id=? and (c.uid=? or p.donor=? or ?=1)",
      mid,
      uid,
      uid,
      +!!p.admin,
    ).first();
    if (!canDel) fail(403, "没有删除这条留言的权限");
    const ops = [
      q("delete from likes where comment=?", mid),
      q("delete from comments where id=?", mid),
    ];
    if (p.admin) {
      ops.push(
        q(
          "insert into events values(?,?,'del_comment',?,?,?)",
          nonce(),
          uid,
          id || "",
          mid,
          Date.now(),
        ),
      );
    }
    await e.DB.batch(ops);
    return { msg: "留言已删除" };
  } else if (action === "pin") {
    result = await q(
      "update comments set pinned=1-pinned where id=? and hidden=0 and pool in(select id from pools where donor=? or ?=1)",
      mid,
      uid,
      +!!p.admin,
    ).run();
  } else if (action === "hide") {
    if (b.restore === true) {
      if (!p.admin) fail(403, "仅管理员可恢复已隐藏留言");
      result = await q(
        "update comments set hidden=0 where id=? and hidden=1",
        mid,
      ).run();
      if (result.meta.changes) {
        await q(
          "insert into events values(?,?,'restore_comment',?,?,?)",
          nonce(),
          uid,
          id || "",
          mid,
          Date.now(),
        ).run();
      }
    } else {
      result = await q(
        "update comments set hidden=1,share=0 where id=? and hidden=0 and pool in(select id from pools where donor=? or ?=1)",
        mid,
        uid,
        +!!p.admin,
      ).run();
      if (result.meta.changes && p.admin) {
        await q(
          "insert into events values(?,?,'hide_comment',?,?,?)",
          nonce(),
          uid,
          id || "",
          mid,
          Date.now(),
        ).run();
      }
    }
  } else if (action === "brand" && p.admin) {
    await e.DB.batch(
      [
        ["title", 16],
        ["banner", 45],
        ["notice", 160],
      ].map(([key, n]) =>
        q(
          "insert or replace into settings values(?,?)",
          key,
          safe(b[key]).slice(0, n),
        ),
      ),
    );
    return { msg: "站点文案已更新" };
  } else fail(403, "没有操作权限");
  if (!result.meta.changes)
    fail(
      409,
      action === "comment"
        ? "每人每场最多留 3 条感谢，请检查留言区是否开放。"
        : "操作未生效，请刷新核对权限",
    );
  return {
    msg:
      action === "comment"
        ? "感谢已送达"
        : action === "hide" && b.restore === true
          ? "留言已恢复显示"
          : "已更新",
  };
}
