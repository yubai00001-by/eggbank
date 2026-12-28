import { nonce, unwrap } from "./crypto.js";
import { fail, defaultDiscordAvatar } from "./discord.js";
import { unpack } from "./bundle.js";

const clock = "cast(unixepoch('subsec')*1000 as integer)";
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
const txt = (v, n = 80) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const bounded = (v, a, b) => {
  if (!Number.isInteger(v) || v < a || v > b) fail(400, "数值超出范围");
  return v;
};
const parseJson = (raw, fallback = {}) => {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};
const maskKey = (k) =>
  k.length <= 10 ? k.slice(0, 3) + "***" : k.slice(0, 6) + "..." + k.slice(-4);
const dayStartUtc8 = (t) =>
  Math.floor((t + 28800000) / 86400000) * 86400000 - 28800000;

async function commit(e, ops, conflictMsg = "状态已变化，请刷新后重试") {
  try {
    await e.DB.batch(ops);
  } catch (err) {
    if (/must_pass|unique|constraint/i.test(err?.message || ""))
      fail(409, conflictMsg);
    throw err;
  }
}

export async function getBanInfo(e, uid) {
  if (!uid) return null;
  const row = await e.DB.prepare(
    "select detail, at from events where id='ban:'||? and kind='ban'",
  )
    .bind(uid)
    .first();
  if (!row) return null;
  const parsed = parseJson(row.detail, {});
  return { reason: parsed.reason || "管理员限制参与", at: row.at };
}

async function describeVaultRow(e, row) {
  try {
    const { plain, info } = unpack(await unwrap(e, row));
    return {
      masked: maskKey(plain),
      baseUrl: info?.baseUrl || "",
      models: info?.models || "",
      validity: info?.validity || "",
      instructions: info?.instructions || "",
    };
  } catch {
    return {
      masked: "无法解析",
      baseUrl: "",
      models: "",
      validity: "",
      instructions: "",
    };
  }
}

function parseIdentityObj(raw, uid) {
  const obj = parseJson(raw, {});
  return {
    name: obj.name || uid || "",
    username: obj.username || "",
    nick: obj.nick || "",
    avatar: uid ? obj.avatar || defaultDiscordAvatar(uid) : null,
  };
}

async function loadIdentityMap(e, uids) {
  const unique = [...new Set(uids.filter(Boolean))];
  const map = new Map();
  if (!unique.length) return map;
  const ids = unique.map((u) => "identity:" + u);
  const { results } = await e.DB.prepare(
    "select actor, detail from events where id in (select value from json_each(?))",
  )
    .bind(JSON.stringify(ids))
    .all();
  for (const r of results) {
    map.set(r.actor, parseIdentityObj(r.detail, r.actor));
  }
  return map;
}

function whoOf(map, uid) {
  if (!uid) return { name: "", username: "", nick: "", avatar: null };
  const hit = map.get(uid);
  if (hit) return hit;
  return {
    name: uid,
    username: "",
    nick: "",
    avatar: defaultDiscordAvatar(uid),
  };
}

async function loadSignalClusters(e) {
  const { results: rawClusters } = await e.DB.prepare(
    `select net,
      count(distinct uid) usersCount,
      count(distinct pool) poolsCount,
      count(distinct agent) agentsCount,
      group_concat(distinct uid) uids,
      group_concat(distinct pool) pools,
      max(at) lastAt
     from signals
     group by net
     having count(distinct uid) >= 2
     order by usersCount desc, lastAt desc
     limit 25`,
  ).all();
  if (!rawClusters.length) return [];

  const allUids = [];
  const allPools = [];
  for (const c of rawClusters) {
    for (const u of String(c.uids || "").split(",").filter(Boolean))
      allUids.push(u);
    for (const p of String(c.pools || "").split(",").filter(Boolean))
      allPools.push(p);
  }
  const uniqueUids = [...new Set(allUids)];
  const uniquePools = [...new Set(allPools)];
  const [idMap, winRes, banRes, poolRes] = await Promise.all([
    loadIdentityMap(e, uniqueUids),
    uniqueUids.length
      ? e.DB.prepare(
          "select winner uid, count(*) n from vault where winner in (select value from json_each(?)) group by winner",
        )
          .bind(JSON.stringify(uniqueUids))
          .all()
      : Promise.resolve({ results: [] }),
    uniqueUids.length
      ? e.DB.prepare(
          "select target uid from events where kind='ban' and target in (select value from json_each(?))",
        )
          .bind(JSON.stringify(uniqueUids))
          .all()
      : Promise.resolve({ results: [] }),
    uniquePools.length
      ? e.DB.prepare(
          "select id, title, status from pools where id in (select value from json_each(?))",
        )
          .bind(JSON.stringify(uniquePools))
          .all()
      : Promise.resolve({ results: [] }),
  ]);
  const winMap = new Map(winRes.results.map((x) => [x.uid, x.n || 0]));
  const banSet = new Set(banRes.results.map((x) => x.uid));
  const poolMap = new Map(poolRes.results.map((x) => [x.id, x]));

  return rawClusters.map((c) => {
    const uList = String(c.uids || "").split(",").filter(Boolean);
    const pList = String(c.pools || "").split(",").filter(Boolean);
    return {
      netTag: "#" + String(c.net || "").slice(0, 6),
      usersCount: c.usersCount,
      poolsCount: c.poolsCount,
      sameDevice: c.agentsCount <= 1,
      lastAt: c.lastAt,
      members: uList.map((u) => {
        const info = whoOf(idMap, u);
        return {
          uid: u,
          name: info.name,
          username: info.username,
          nick: info.nick,
          avatar: info.avatar,
          winsTotal: winMap.get(u) || 0,
          banned: banSet.has(u),
        };
      }),
      pools: pList
        .map((pid) => poolMap.get(pid))
        .filter(Boolean)
        .map((p) => ({ id: p.id, title: p.title, status: p.status })),
    };
  });
}

export async function adminData(e, b) {
  const search = txt(b.query, 40).toLowerCase();
  const userFilter = ["all", "online", "banned", "flagged"].includes(
    b.userFilter,
  )
    ? b.userFilter
    : "all";
  const nowMs = Date.now();
  const todayStart = dayStartUtc8(nowMs);
  const userConds = [];
  const userParams = [nowMs, todayStart];
  if (userFilter === "online") {
    userConds.push("oa.uid is not null");
  } else if (userFilter === "banned") {
    userConds.push("ban.id is not null");
  } else if (userFilter === "flagged") {
    userConds.push("fa.uid is not null");
  }
  if (search) {
    const like = "%" + search + "%";
    const handleSearch = search.replace(/^@+/, "");
    const handleLike = "%" + (handleSearch || search) + "%";
    const pIdx = userParams.length + 1;
    userConds.push(
      `(lower(u.uid) like ?${pIdx} or lower(coalesce(json_extract(ev.detail,'$.name'),'')) like ?${pIdx + 1} or lower(coalesce(json_extract(ev.detail,'$.nick'),'')) like ?${pIdx} or lower(coalesce(json_extract(ev.detail,'$.username'),'')) like ?${pIdx + 1})`,
    );
    userParams.push(like, handleLike);
  }
  const userWhere = userConds.length ? "where " + userConds.join(" and ") : "";
  const [
    overview,
    usersRes,
    logsRes,
    commentsRes,
    noticesRes,
    suggestionsRes,
    clusters,
  ] = await Promise.all([
    e.DB.prepare(
      `select
        (select count(distinct uid) from sessions where until>?1 and idle>?1) onlineSessions,
        (select count(*) from users) totalUsers,
        (select count(*) from pools where status in ('open','scheduled','paused') and json_extract(rules_json,'$.frozen') is null) openPools,
        (select count(*) from notices where sent=0) unreadNotices,
        (select count(*) from events where kind='suggest' and target='open') openSuggestions,
        (select count(*) from events where kind='ban') bannedUsers,
        (select count(*) from vault where feedback='invalid') invalidKeys`,
    )
      .bind(nowMs)
      .first(),
    e.DB.prepare(
      `with donor_agg as (
        select donor uid,
          sum(case when id not like 'rh_%' then 1 else 0 end) donatedKeys,
          sum(case when pool is null then 1 else 0 end) inventoryCount
        from vault
        group by donor
      ),
      winner_agg as (
        select winner uid, count(*) winsTotal
        from vault
        where winner is not null
        group by winner
      ),
      today_agg as (
        select uid, count(*) winsToday
        from wins
        where at>=?2
        group by uid
      ),
      online_agg as (
        select distinct uid
        from sessions
        where until>?1 and idle>?1
      ),
      flag_agg as (
        select distinct uid
        from reviews
        where status<>'released'
      )
      select u.uid, u.active, u.created_at,
        ev.detail identity,
        ban.detail banDetail,
        coalesce(wa.winsTotal, 0) winsTotal,
        coalesce(ta.winsToday, 0) winsToday,
        coalesce(da.donatedKeys, 0) donatedKeys,
        coalesce(da.inventoryCount, 0) inventoryCount,
        (fa.uid is not null) flagged,
        (oa.uid is not null) online
       from users u
       left join events ev on ev.id='identity:'||u.uid
       left join events ban on ban.id='ban:'||u.uid and ban.kind='ban'
       left join donor_agg da on da.uid=u.uid
       left join winner_agg wa on wa.uid=u.uid
       left join today_agg ta on ta.uid=u.uid
       left join online_agg oa on oa.uid=u.uid
       left join flag_agg fa on fa.uid=u.uid
       ${userWhere}
       order by (ban.id is not null) desc, (oa.uid is not null) desc, coalesce(da.donatedKeys, 0) desc, u.created_at desc
       limit 200`,
    )
      .bind(...userParams)
      .all(),
    e.DB.prepare(
      `select e.id, e.actor, e.kind, e.target, e.detail, e.at, ev.detail actorIdentity
       from events e
       left join events ev on ev.id='identity:'||e.actor
       where e.kind not in ('identity','answer','suggest','ban')
       order by e.at desc limit 50`,
    ).all(),
    e.DB.prepare(
      `select c.id, c.pool, c.uid, c.body, c.share, c.anon, c.pinned, c.hidden, c.at,
        p.title poolTitle, ev.detail authorIdentity
       from comments c
       join pools p on p.id=c.pool
       left join events ev on ev.id='identity:'||c.uid
       order by c.at desc limit 50`,
    ).all(),
    e.DB.prepare(
      "select id, kind, retry, sent from notices order by sent asc, retry desc limit 20",
    ).all(),
    e.DB.prepare(
      `select e.id, e.actor, e.target status, e.detail, e.at, ev.detail actorIdentity
       from events e
       left join events ev on ev.id='identity:'||e.actor
       where e.kind='suggest'
       order by (e.target='open') desc, e.at desc limit 50`,
    ).all(),
    loadSignalClusters(e),
  ]);

  const handleSearch = search.replace(/^@+/, "");
  const users = usersRes.results
    .map((u) => {
      const idObj = parseIdentityObj(u.identity, u.uid);
      const banObj = u.banDetail ? parseJson(u.banDetail, {}) : null;
      return {
        uid: u.uid,
        name: idObj.name,
        username: idObj.username,
        nick: idObj.nick,
        avatar: idObj.avatar,
        online: !!u.online,
        banned: !!banObj,
        banReason: banObj?.reason || "",
        winsTotal: u.winsTotal || 0,
        winsToday: u.winsToday || 0,
        donatedKeys: u.donatedKeys || 0,
        inventoryCount: u.inventoryCount || 0,
        flagged: !!u.flagged,
        createdAt: u.created_at,
      };
    })
    .filter((u) => {
      if (userFilter === "online" && !u.online) return false;
      if (userFilter === "banned" && !u.banned) return false;
      if (userFilter === "flagged" && !u.flagged) return false;
      if (
        search &&
        !u.uid.toLowerCase().includes(search) &&
        !u.name.toLowerCase().includes(search) &&
        !(u.nick && u.nick.toLowerCase().includes(search)) &&
        !(
          handleSearch &&
          (u.name.toLowerCase().includes(handleSearch) ||
            (u.username && u.username.toLowerCase().includes(handleSearch)))
        )
      )
        return false;
      return true;
    });

  const logs = logsRes.results.map((l) => {
    const idObj = parseIdentityObj(l.actorIdentity, l.actor);
    return {
      id: l.id,
      actor: l.actor,
      actorName: idObj.name,
      actorUsername: idObj.username,
      kind: l.kind,
      target: l.target,
      detail: l.detail,
      at: l.at,
    };
  });

  const recentComments = commentsRes.results.map((c) => {
    const idObj = parseIdentityObj(c.authorIdentity, c.uid);
    return {
      id: c.id,
      pool: c.pool,
      poolTitle: c.poolTitle,
      uid: c.uid,
      authorName: idObj.name,
      authorUsername: idObj.username,
      body: c.body,
      share: !!c.share,
      anon: !!c.anon,
      pinned: !!c.pinned,
      hidden: !!c.hidden,
      at: c.at,
    };
  });

  const suggestions = suggestionsRes.results.map((item) => {
    const idObj = parseIdentityObj(item.actorIdentity, item.actor);
    const payload = parseJson(item.detail, {});
    return {
      id: item.id,
      uid: item.actor,
      authorName: idObj.name,
      authorUsername: idObj.username,
      status: item.status === "done" ? "done" : "open",
      cat: payload.cat || "other",
      body: payload.body || "",
      at: item.at,
    };
  });

  return {
    overview: {
      ...(overview || {}),
      clustersCount: clusters.length,
    },
    users,
    logs,
    recentComments,
    suggestions,
    notices: noticesRes.results,
    clusters,
  };
}

export async function adminLedger(e, b) {
  const page = bounded(Number(b.page || 0), 0, 1000);
  const side = ["all", "winner", "donor"].includes(b.side) ? b.side : "all";
  const status = [
    "all",
    "unclaimed",
    "claimed",
    "invalid",
    "held",
    "queued",
    "returned",
  ].includes(b.status)
    ? b.status
    : "all";
  const who = txt(b.who, 64);
  const query = txt(b.query, 64).toLowerCase();
  const conds = [];
  const params = [];
  const push = (sqlFrag, ...vals) => {
    conds.push(sqlFrag);
    params.push(...vals);
  };

  if (who) {
    if (side === "winner") push("v.winner = ?", who);
    else if (side === "donor") push("v.donor = ?", who);
    else push("(v.donor = ? or v.winner = ?)", who, who);
  } else if (side === "winner") {
    push("v.winner is not null");
  }
  if (query) {
    const like = "%" + query + "%";
    const hLike = "%" + (query.replace(/^@+/, "") || query) + "%";
    if (side === "winner") {
      push(
        "(lower(coalesce(v.winner,'')) like ? or lower(coalesce(json_extract(evW.detail,'$.name'),'')) like ? or lower(coalesce(json_extract(evW.detail,'$.nick'),'')) like ? or lower(coalesce(json_extract(evW.detail,'$.username'),'')) like ? or lower(coalesce(p.title,'')) like ? or lower(coalesce(v.pool,'')) like ?)",
        like,
        hLike,
        like,
        hLike,
        like,
        like,
      );
    } else if (side === "donor") {
      push(
        "(lower(v.donor) like ? or lower(coalesce(json_extract(evD.detail,'$.name'),'')) like ? or lower(coalesce(json_extract(evD.detail,'$.nick'),'')) like ? or lower(coalesce(json_extract(evD.detail,'$.username'),'')) like ? or lower(coalesce(p.title,'')) like ? or lower(coalesce(v.pool,'')) like ?)",
        like,
        hLike,
        like,
        hLike,
        like,
        like,
      );
    } else {
      push(
        "(lower(v.donor) like ? or lower(coalesce(json_extract(evD.detail,'$.name'),'')) like ? or lower(coalesce(json_extract(evD.detail,'$.nick'),'')) like ? or lower(coalesce(json_extract(evD.detail,'$.username'),'')) like ? or lower(coalesce(v.winner,'')) like ? or lower(coalesce(json_extract(evW.detail,'$.name'),'')) like ? or lower(coalesce(json_extract(evW.detail,'$.nick'),'')) like ? or lower(coalesce(json_extract(evW.detail,'$.username'),'')) like ? or lower(coalesce(p.title,'')) like ? or lower(coalesce(v.pool,'')) like ?)",
        like,
        hLike,
        like,
        hLike,
        like,
        hLike,
        like,
        hLike,
        like,
        like,
      );
    }
  }
  if (status === "unclaimed")
    push(
      "v.winner is not null and v.first_view is null and not exists(select 1 from events evRh where evRh.id='reheat:'||v.id)",
    );
  else if (status === "claimed")
    push("v.winner is not null and v.first_view is not null");
  else if (status === "invalid") push("v.feedback = 'invalid'");
  else if (status === "held") push("r.status in ('held','appeal','watch')");
  else if (status === "queued") push("v.pool is not null and v.winner is null");
  else if (status === "returned") push("v.pool is null and v.winner is null");

  const where = conds.length ? "where " + conds.join(" and ") : "";
  const baseFrom = `from vault v
    left join pools p on p.id=v.pool
    left join reviews r on r.pool=v.pool and r.uid=v.winner
    left join events evD on evD.id='identity:'||v.donor
    left join events evW on evW.id='identity:'||v.winner`;

  const [cntRow, rowsRes] = await Promise.all([
    e.DB.prepare(`select count(*) n ${baseFrom} ${where}`)
      .bind(...params)
      .first(),
    e.DB.prepare(
      `select v.id, v.donor, v.ciphertext, v.iv, v.key_version, v.pool, v.slot, v.winner, v.first_view, v.feedback,
        p.title poolTitle, p.status poolStatus, p.closed_at, p.draw_at,
        coalesce(json_extract(p.rules_json,'$.reheated'),0) poolReheated,
        r.status reviewStatus, r.reason reviewReason,
        evD.detail donorIdentity, evW.detail winnerIdentity,
        (select detail from events where id='reheat:'||v.id) reheatDetail,
        (select p2.id from pools p2 where p2.id=(select json_extract(detail,'$.toPool') from events where id='reheat:'||v.id)) reheatToPoolId,
        exists(select 1 from wins w where w.pool=v.pool and w.uid=v.winner) winActive
       ${baseFrom} ${where}
       order by coalesce(v.first_view, p.closed_at, p.draw_at, 0) desc, v.rowid desc
       limit 51 offset ?`,
    )
      .bind(...params, page * 50)
      .all(),
  ]);

  const hasMore = rowsRes.results.length > 50;
  const slice = rowsRes.results.slice(0, 50);
  const items = await Promise.all(
    slice.map(async (row) => {
      const desc = await describeVaultRow(e, row);
      const dObj = parseIdentityObj(row.donorIdentity, row.donor);
      const wObj = row.winner
        ? parseIdentityObj(row.winnerIdentity, row.winner)
        : null;
      return {
        id: row.id,
        pool: row.pool,
        poolTitle: row.poolTitle || null,
        poolStatus: row.poolStatus || null,
        slot: row.slot,
        donor: row.donor,
        donorName: dObj.name,
        donorUsername: dObj.username,
        donorAvatar: dObj.avatar,
        winner: row.winner || null,
        winnerName: wObj ? wObj.name : "",
        winnerUsername: wObj ? wObj.username : "",
        winnerAvatar: wObj ? wObj.avatar : null,
        firstView: row.first_view || null,
        feedback: row.feedback || null,
        review: row.reviewStatus || null,
        reviewReason: row.reviewReason || "",
        closedAt: row.closed_at || null,
        drawAt: row.draw_at || null,
        winActive: !!row.winActive,
        reheated: Boolean(row.reheatDetail),
        reheatToPool: row.reheatToPoolId || null,
        isReheatPool: Boolean(row.poolReheated),
        ...desc,
      };
    }),
  );

  return {
    total: cntRow?.n || 0,
    page,
    hasMore,
    items,
  };
}

export async function adminPool(e, id) {
  if (!id) fail(400, "缺少场次 ID");
  const pool = await e.DB.prepare("select * from pools where id=?")
    .bind(id)
    .first();
  if (!pool) fail(404, "场次不存在或已删除");
  const meta = parseJson(pool.rules_json, {});

  const [
    ticketsRes,
    vaultRes,
    answersRes,
    signalsRes,
    unassignedRow,
    fromPoolRow,
  ] = await Promise.all([
    e.DB.prepare(
      `select t.uid, t.joined_at,
          r.status reviewStatus, r.reason reviewReason,
          ban.id banned,
          exists(select 1 from vault v where v.pool=t.pool and v.winner=t.uid) won
         from tickets t
         left join reviews r on r.pool=t.pool and r.uid=t.uid
         left join events ban on ban.id='ban:'||t.uid and ban.kind='ban'
         where t.pool=?
         order by t.joined_at asc
         limit 500`,
    )
      .bind(id)
      .all(),
    e.DB.prepare(
      `select v.*, r.status reviewStatus, r.reason reviewReason,
          (select detail from events where id='reheat:'||v.id) reheatDetail,
          (select p2.id from pools p2 where p2.id=(select json_extract(detail,'$.toPool') from events where id='reheat:'||v.id)) reheatToPoolId,
          exists(select 1 from wins w where w.pool=v.pool and w.uid=v.winner) winActive
         from vault v
         left join reviews r on r.pool=v.pool and r.uid=v.winner
         where v.pool=?
         order by v.slot asc
         limit 500`,
    )
      .bind(id)
      .all(),
    e.DB.prepare(
      "select actor, detail from events where target=? and kind='answer' order by at desc limit 500",
    )
      .bind(id)
      .all(),
    e.DB.prepare("select uid, net, agent from signals where pool=?")
      .bind(id)
      .all(),
    e.DB.prepare(
      "select count(*) n from allocations where pool=? and winner is null",
    )
      .bind(id)
      .first(),
    meta.fromPool
      ? e.DB.prepare("select id from pools where id=?")
          .bind(meta.fromPool)
          .first()
      : Promise.resolve(null),
  ]);

  const answerMap = new Map();
  for (const a of answersRes.results) {
    if (!answerMap.has(a.actor)) answerMap.set(a.actor, a.detail);
  }

  const netCounts = new Map();
  const uidNet = new Map();
  for (const s of signalsRes.results) {
    uidNet.set(s.uid, s.net);
    netCounts.set(s.net, (netCounts.get(s.net) || 0) + 1);
  }

  const allUids = [pool.donor];
  if (meta.reheatedBy) allUids.push(meta.reheatedBy);
  if (Array.isArray(meta.roster)) {
    for (const r of meta.roster) allUids.push(r.uid);
  }
  for (const t of ticketsRes.results) allUids.push(t.uid);
  for (const v of vaultRes.results) {
    allUids.push(v.donor);
    if (v.winner) allUids.push(v.winner);
  }
  const idMap = await loadIdentityMap(e, allUids);

  const donorInfo = whoOf(idMap, pool.donor);
  const roster = Array.isArray(meta.roster)
    ? meta.roster.map((r) => {
        const info = whoOf(idMap, r.uid);
        return {
          ...r,
          realName: info.name,
          username: info.username,
          avatar: info.avatar,
        };
      })
    : null;

  const canKick =
    ["open", "scheduled", "paused"].includes(pool.status) &&
    !pool.closed_at &&
    !meta.frozen &&
    pool.draw_at > Date.now();

  const tickets = ticketsRes.results.map((t) => {
    const info = whoOf(idMap, t.uid);
    const net = uidNet.get(t.uid);
    const sharedNetCount = net ? netCounts.get(net) || 1 : 1;
    return {
      uid: t.uid,
      name: info.name,
      username: info.username,
      nick: info.nick,
      avatar: info.avatar,
      joinedAt: t.joined_at,
      answer: answerMap.get(t.uid) || "",
      review: t.reviewStatus || null,
      reviewReason: t.reviewReason || "",
      banned: !!t.banned,
      won: !!t.won,
      netTag: sharedNetCount >= 2 ? "#" + String(net).slice(0, 6) : "",
      sharedNetCount,
    };
  });

  const vault = await Promise.all(
    vaultRes.results.map(async (v) => {
      const desc = await describeVaultRow(e, v);
      const dInfo = whoOf(idMap, v.donor);
      const wInfo = whoOf(idMap, v.winner);
      return {
        id: v.id,
        slot: v.slot,
        donor: v.donor,
        donorName: dInfo.name,
        donorUsername: dInfo.username,
        donorAvatar: dInfo.avatar,
        winner: v.winner || null,
        winnerName: v.winner ? wInfo.name : "",
        winnerUsername: v.winner ? wInfo.username : "",
        winnerAvatar: v.winner ? wInfo.avatar : null,
        firstView: v.first_view || null,
        feedback: v.feedback || null,
        review: v.reviewStatus || null,
        reviewReason: v.reviewReason || "",
        winActive: !!v.winActive,
        reheated: Boolean(v.reheatDetail),
        reheatToPool: v.reheatToPoolId || null,
        ...desc,
      };
    }),
  );

  const reheaterInfo = meta.reheatedBy ? whoOf(idMap, meta.reheatedBy) : null;

  return {
    pool: {
      id: pool.id,
      donor: pool.donor,
      donorName: donorInfo.name,
      donorUsername: donorInfo.username,
      donorAvatar: donorInfo.avatar,
      ...(reheaterInfo
        ? {
            reheaterName: reheaterInfo.name,
            reheaterUsername: reheaterInfo.username,
            reheaterAvatar: reheaterInfo.avatar,
          }
        : {}),
      title: pool.title,
      status: pool.status,
      opens_at: pool.opens_at,
      draw_at: pool.draw_at,
      closed_at: pool.closed_at,
      key_count: pool.key_count,
      max_participants: pool.max_participants,
      current_count: pool.current_count,
      full_action: pool.full_action,
      duration_preset: pool.duration_preset,
      ...meta,
      fromPool: fromPoolRow?.id || null,
      roster,
      canKick,
    },
    tickets,
    vault,
    unassignedCount: unassignedRow?.n || 0,
  };
}

export async function adminEditPool(e, uid, b) {
  const id = txt(b.id, 100);
  if (!id) fail(400, "缺少场次 ID");
  const a = await e.DB.prepare("select * from pools where id=?")
    .bind(id)
    .first();
  if (!a) fail(404, "场次不存在或已删除");
  if (a.status === "withdrawn") fail(400, "已撤回的场次不可编辑");

  const q = sql(e);
  const m = parseJson(a.rules_json, {});
  const isTea = a.duration_preset === "slow";
  const isEditableActive = ["review", "scheduled", "open", "paused"].includes(
    a.status,
  );
  const nowMs = Date.now();
  const changes = [];

  let nextTitle = a.title;
  if (b.baseTitle !== undefined || b.expireLabel !== undefined || b.modelItems !== undefined) {
    const baseTitle =
      b.baseTitle !== undefined
        ? txt(b.baseTitle, 30) || m.baseTitle || a.title.slice(0, 30)
        : m.baseTitle || a.title.slice(0, 30);
    const expireLabel =
      b.expireLabel !== undefined
        ? txt(b.expireLabel, 32)
        : m.expireLabel || "";
    const modelItems = Array.isArray(b.modelItems)
      ? b.modelItems
          .map((item) => ({
            model: txt(item?.model, 24),
            usage: txt(item?.usage, 24),
          }))
          .filter((item) => item.model)
          .slice(0, 6)
      : Array.isArray(m.modelItems)
        ? m.modelItems
        : [];
    m.baseTitle = baseTitle;
    m.expireLabel = expireLabel;
    m.modelItems = modelItems;
    const itemSummary = modelItems
      .map((item) => (item.usage ? item.model + " " + item.usage : item.model))
      .join(" / ");
    nextTitle = [baseTitle, itemSummary, expireLabel]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 130);
    changes.push("title");
  } else if (typeof b.title === "string" && b.title.trim()) {
    nextTitle = txt(b.title, 130);
    changes.push("title");
  }

  if (b.note !== undefined) {
    m.note = txt(b.note, 200);
    changes.push("note");
  }
  if (b.alias !== undefined && !isTea) {
    const al = txt(b.alias, 24);
    if (al && al !== (m.alias || "")) {
      m.alias = al;
      if (!["暖心蛋妈妈", "社区赠蛋"].includes(al)) m.named = true;
      changes.push("alias");
    }
  }
  if (!isTea) {
    if (b.comments !== undefined) {
      m.comments = !!b.comments;
      if (!m.comments) m.screen = false;
      changes.push("comments");
    }
    if (b.screen !== undefined) {
      m.screen = !!b.screen && !!m.comments;
      changes.push("screen");
    }
    if (b.honor !== undefined) {
      m.honor = !!b.honor;
      changes.push("honor");
    }
  }

  let nextOpens = a.opens_at;
  let nextDraw = a.draw_at;
  let nextMax = a.max_participants;
  let nextFull = a.full_action;

  if (isEditableActive) {
    if (b.question !== undefined && !isTea) {
      m.question = txt(b.question, 80);
      changes.push("question");
    }
    if (b.maxParticipants !== undefined && b.maxParticipants !== null && b.maxParticipants !== "") {
      const floor = Math.max(a.key_count, a.current_count);
      const val = Number(b.maxParticipants);
      if (!Number.isInteger(val) || val < floor || val > 5000)
        fail(400, `人数上限需在 ${floor}–5000 之间`);
      if (val !== nextMax) {
        nextMax = val;
        m.units = "固定人数";
        changes.push("max:" + val);
      }
    }
    if (b.fullAction !== undefined) {
      const fa = b.fullAction === "draw" ? "draw" : "lock";
      if (fa !== nextFull) {
        nextFull = fa;
        changes.push("full:" + fa);
      }
    }
    if (nextFull === "draw" && a.current_count >= nextMax && a.status !== "review")
      fail(400, "当前人数已满，请先调高人数上限或直接点「立即开奖」");
    if (b.opensAt !== undefined && b.opensAt !== null && b.opensAt !== "") {
      const ov = Number(b.opensAt);
      if (!Number.isFinite(ov) || ov <= 0) fail(400, "开放时间格式无效");
      nextOpens = Math.round(ov);
      if (isTea && a.status === "review" && m.autoTeaAt) {
        m.autoTeaAt = nextOpens;
      }
      changes.push("opens");
    }
    if (b.drawAt !== undefined && b.drawAt !== null && b.drawAt !== "") {
      const dv = Number(b.drawAt);
      if (!Number.isFinite(dv) || dv <= 0) fail(400, "开奖时间格式无效");
      nextDraw = Math.round(dv);
      changes.push("draw");
    }
    if (nextOpens !== a.opens_at || nextDraw !== a.draw_at) {
      const dur = nextDraw - nextOpens;
      if (dur < 60000 || dur > 86400000)
        fail(400, "开奖时间与开放时间间隔需在 1 分钟到 24 小时之间");
      if (a.status !== "review" && nextDraw <= nowMs + 5000)
        fail(400, "开奖时间需晚于当前时间，如需立即开奖请点「立即开奖」");
      if (m.expiry && nextDraw >= m.expiry) m.expiry = null;
    }
  }

  const enforceDrawRoom =
    isEditableActive && nextFull === "draw" && a.status !== "review";
  await commit(
    e,
    [
      q(
        `update pools set title=?,opens_at=?,draw_at=?,max_participants=?,full_action=?,rules_json=? where id=? and status=? and rules_json=? and current_count<=? and (? or current_count<?)`,
        nextTitle,
        nextOpens,
        nextDraw,
        nextMax,
        nextFull,
        JSON.stringify(m),
        id,
        a.status,
        a.rules_json,
        nextMax,
        +!enforceDrawRoom,
        nextMax,
      ),
      q(guard("changes()=1")),
      audit(q, uid, "edit_pool", id, changes.join(",") || "save"),
    ],
    "场次状态已变化，请刷新后重试",
  );
  return { msg: "场次配置已保存" };
}

export async function adminKickTicket(e, uid, b) {
  const id = txt(b.id, 100);
  const who = txt(b.who, 64);
  const reason = txt(b.reason, 100);
  if (!id || !who) fail(400, "缺少场次或成员信息");
  const q = sql(e);
  await commit(
    e,
    [
      q(
        `delete from tickets where pool=?1 and uid=?2 and exists(select 1 from pools where id=?1 and status in ('open','scheduled','paused') and closed_at is null and json_extract(rules_json,'$.frozen') is null and draw_at>${clock})`,
        id,
        who,
      ),
      q(guard("changes()=1")),
      q(
        "update pools set current_count=current_count-1 where id=?1 and current_count>0",
        id,
      ),
      q(guard("changes()=1")),
      q("delete from signals where pool=?1 and uid=?2", id, who),
      q(
        "delete from events where kind='answer' and actor=?1 and target=?2",
        who,
        id,
      ),
      audit(q, uid, "kick_ticket", id, who + (reason ? " · " + reason : "")),
    ],
    "无法踢出：场次已封盘、冻结或该成员未报名",
  );
  return { msg: "已将该成员移出本场队列，名额已释放" };
}

export async function adminUser(e, cfg, b) {
  const who = txt(b.who || b.id, 64);
  if (!who) fail(400, "缺少成员 UID");
  const nowMs = Date.now();
  const todayStart = dayStartUtc8(nowMs);

  const [
    userRow,
    idRow,
    banInfo,
    sessRow,
    winHist,
    partsRes,
    wonRes,
    donatedRes,
    invRes,
    relRes,
    revRes,
  ] = await Promise.all([
    e.DB.prepare("select uid, active, created_at from users where uid=?")
      .bind(who)
      .first(),
    e.DB.prepare("select detail from events where id='identity:'||?")
      .bind(who)
      .first(),
    getBanInfo(e, who),
    e.DB.prepare(
      "select count(*) n from sessions where uid=? and until>? and idle>?",
    )
      .bind(who, nowMs, nowMs)
      .first(),
    e.DB.prepare(
      "select max(at) lastAt, sum(case when at>=? then 1 else 0 end) today from wins where uid=?",
    )
      .bind(todayStart, who)
      .first(),
    e.DB.prepare(
      `select t.pool, t.joined_at,
        p.title, p.status, p.opens_at, p.draw_at, p.closed_at, p.donor, p.rules_json,
        (select v.id from vault v where v.pool=t.pool and v.winner=t.uid) wonId,
        (select v.first_view from vault v where v.pool=t.pool and v.winner=t.uid) firstView,
        (select v.feedback from vault v where v.pool=t.pool and v.winner=t.uid) feedback,
        (select detail from events where kind='answer' and actor=t.uid and target=t.pool order by at desc limit 1) answer
       from tickets t
       join pools p on p.id=t.pool
       where t.uid=?
       order by t.joined_at desc
       limit 50`,
    )
      .bind(who)
      .all(),
    e.DB.prepare(
      `select v.*, p.title poolTitle, p.closed_at, p.draw_at,
        r.status reviewStatus, r.reason reviewReason,
        exists(select 1 from wins w where w.pool=v.pool and w.uid=v.winner) winActive
       from vault v
       left join pools p on p.id=v.pool
       left join reviews r on r.pool=v.pool and r.uid=v.winner
       where v.winner=?
       order by coalesce(p.closed_at, p.draw_at, 0) desc, v.rowid desc
       limit 50`,
    )
      .bind(who)
      .all(),
    e.DB.prepare(
      `select v.*, p.title poolTitle, p.status poolStatus, p.closed_at, p.draw_at,
        r.status reviewStatus
       from vault v
       join pools p on p.id=v.pool
       left join reviews r on r.pool=v.pool and r.uid=v.winner
       where v.donor=? and v.pool is not null
       order by coalesce(p.closed_at, p.draw_at, 0) desc, v.rowid desc
       limit 50`,
    )
      .bind(who)
      .all(),
    e.DB.prepare(
      "select * from vault where donor=? and pool is null order by rowid desc limit 100",
    )
      .bind(who)
      .all(),
    e.DB.prepare(
      `select s2.uid,
        count(distinct s2.pool) sharedPools,
        count(distinct case when s2.pool=s1.pool then s2.pool end) overlapPools,
        count(distinct s2.net) sharedNets,
        count(distinct case when s2.agent=s1.agent then s2.pool end) sameDeviceHits,
        group_concat(distinct s2.pool) pools,
        max(s2.at) lastAt
       from signals s1
       join signals s2 on s2.net=s1.net and s2.uid<>s1.uid
       where s1.uid=?
       group by s2.uid
       order by sameDeviceHits desc, overlapPools desc, sharedPools desc, lastAt desc
       limit 20`,
    )
      .bind(who)
      .all(),
    e.DB.prepare(
      `select r.pool, r.status, r.reason, r.at, p.title poolTitle
       from reviews r
       left join pools p on p.id=r.pool
       where r.uid=?
       order by r.at desc
       limit 30`,
    )
      .bind(who)
      .all(),
  ]);

  const relUids = relRes.results.map((x) => x.uid);
  const relPoolIds = [];
  for (const r of relRes.results) {
    for (const pid of String(r.pools || "").split(",").filter(Boolean))
      relPoolIds.push(pid);
  }
  const allUids = [
    ...partsRes.results.map((x) => x.donor),
    ...wonRes.results.map((x) => x.donor),
    ...donatedRes.results.map((x) => x.winner),
    ...relUids,
  ];
  const [idMap, relWinsRes, relBansRes, relPoolsRes, totalsRow] =
    await Promise.all([
      loadIdentityMap(e, allUids),
      relUids.length
        ? e.DB.prepare(
            "select winner uid, count(*) n from vault where winner in (select value from json_each(?)) group by winner",
          )
            .bind(JSON.stringify(relUids))
            .all()
        : Promise.resolve({ results: [] }),
      relUids.length
        ? e.DB.prepare(
            "select target uid from events where kind='ban' and target in (select value from json_each(?))",
          )
            .bind(JSON.stringify(relUids))
            .all()
        : Promise.resolve({ results: [] }),
      relPoolIds.length
        ? e.DB.prepare(
            "select id, title from pools where id in (select value from json_each(?))",
          )
            .bind(JSON.stringify([...new Set(relPoolIds)]))
            .all()
        : Promise.resolve({ results: [] }),
      e.DB.prepare(
        `select
          (select count(*) from vault where winner=?1) winsTotal,
          (select count(*) from vault where donor=?1 and id not like 'rh_%') donatedTotal,
          (select count(*) from vault where donor=?1 and pool is null) invTotal`,
      )
        .bind(who)
        .first(),
    ]);

  const idObj = parseIdentityObj(idRow?.detail, who);
  const lastWinAt = winHist?.lastAt || 0;
  const cooldownEnd =
    lastWinAt && cfg.cooldown > 0 ? lastWinAt + cfg.cooldown * 60000 : 0;

  const participations = partsRes.results.map((x) => {
    const m = parseJson(x.rules_json, {});
    const dInfo = whoOf(idMap, x.donor);
    return {
      pool: x.pool,
      title: x.title,
      status: x.status,
      kind: m.kind || "normal",
      joinedAt: x.joined_at,
      drawAt: x.draw_at,
      closedAt: x.closed_at,
      donor: x.donor,
      donorName: dInfo.name,
      donorUsername: dInfo.username,
      answer: x.answer || "",
      won: !!x.wonId,
      claimed: !!x.firstView,
      feedback: x.feedback || null,
      canKick:
        ["open", "scheduled", "paused"].includes(x.status) &&
        !x.closed_at &&
        !m.frozen &&
        x.draw_at > nowMs,
    };
  });

  const wonKeys = await Promise.all(
    wonRes.results.map(async (v) => {
      const desc = await describeVaultRow(e, v);
      const dInfo = whoOf(idMap, v.donor);
      return {
        id: v.id,
        pool: v.pool,
        poolTitle: v.poolTitle || v.pool,
        closedAt: v.closed_at || v.draw_at || null,
        donor: v.donor,
        donorName: dInfo.name,
        donorUsername: dInfo.username,
        donorAvatar: dInfo.avatar,
        firstView: v.first_view || null,
        feedback: v.feedback || null,
        review: v.reviewStatus || null,
        reviewReason: v.reviewReason || "",
        winActive: !!v.winActive,
        ...desc,
      };
    }),
  );

  const donatedFlows = await Promise.all(
    donatedRes.results.map(async (v) => {
      const desc = await describeVaultRow(e, v);
      const wInfo = whoOf(idMap, v.winner);
      return {
        id: v.id,
        pool: v.pool,
        poolTitle: v.poolTitle,
        poolStatus: v.poolStatus,
        slot: v.slot,
        winner: v.winner || null,
        winnerName: v.winner ? wInfo.name : "",
        winnerUsername: v.winner ? wInfo.username : "",
        winnerAvatar: v.winner ? wInfo.avatar : null,
        firstView: v.first_view || null,
        feedback: v.feedback || null,
        review: v.reviewStatus || null,
        closedAt: v.closed_at || v.draw_at || null,
        ...desc,
      };
    }),
  );

  const inventory = await Promise.all(
    invRes.results.map(async (v) => {
      const desc = await describeVaultRow(e, v);
      return { id: v.id, ...desc };
    }),
  );

  const relWinMap = new Map(relWinsRes.results.map((x) => [x.uid, x.n || 0]));
  const relBanSet = new Set(relBansRes.results.map((x) => x.uid));
  const relPoolMap = new Map(relPoolsRes.results.map((x) => [x.id, x.title]));

  const relatedAccounts = relRes.results.map((r) => {
    const info = whoOf(idMap, r.uid);
    return {
      uid: r.uid,
      name: info.name,
      username: info.username,
      avatar: info.avatar,
      banned: relBanSet.has(r.uid),
      winsTotal: relWinMap.get(r.uid) || 0,
      sharedPools: r.sharedPools || 0,
      overlapPools: r.overlapPools || 0,
      sharedNets: r.sharedNets || 0,
      sameDeviceHits: r.sameDeviceHits || 0,
      lastAt: r.lastAt,
      pools: String(r.pools || "")
        .split(",")
        .filter(Boolean)
        .slice(0, 8)
        .map((pid) => ({ id: pid, title: relPoolMap.get(pid) || pid })),
    };
  });

  return {
    profile: {
      uid: who,
      exists: !!userRow,
      name: idObj.name,
      username: idObj.username,
      nick: idObj.nick,
      avatar: idObj.avatar,
      online: (sessRow?.n || 0) > 0,
      sessionCount: sessRow?.n || 0,
      banned: !!banInfo,
      banReason: banInfo?.reason || "",
      bannedAt: banInfo?.at || null,
      createdAt: userRow?.created_at || null,
      winsTotal: totalsRow?.winsTotal || 0,
      winsToday: winHist?.today || 0,
      dailyLimit: cfg.dailyLimit,
      lastWinAt,
      cooldownEnd,
      inCooldown: cooldownEnd > nowMs,
      donatedTotal: totalsRow?.donatedTotal || 0,
      inventoryCount: totalsRow?.invTotal || 0,
    },
    participations,
    wonKeys,
    donatedFlows,
    inventory,
    relatedAccounts,
    reviews: revRes.results,
  };
}

export async function adminBanUser(e, uid, b) {
  const who = txt(b.who || b.id, 64);
  const reason = txt(b.reason, 120) || "管理员限制参与";
  const holdUnclaimed = !!b.holdUnclaimed;
  const adminIds = String(e.ADMIN_DISCORD_IDS || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (!who || who === uid || adminIds.includes(who))
    fail(403, "不能拉黑自己或管理员账号");
  const q = sql(e);
  const ops = [
    q(
      `insert or replace into events values('ban:'||?,?, 'ban', ?, ?, ${clock})`,
      who,
      uid,
      who,
      JSON.stringify({ reason }),
    ),
    q("delete from sessions where uid=?", who),
  ];
  if (holdUnclaimed) {
    ops.push(
      q(
        `insert into reviews(uid,pool,status,reason,at)
         select winner, pool, 'held', ?, ${clock}
         from vault where winner=? and first_view is null and pool is not null
         on conflict(uid,pool) do update set status='held',reason=excluded.reason,at=excluded.at`,
        "封禁并暂缓：" + reason,
        who,
      ),
    );
  }
  ops.push(
    audit(
      q,
      uid,
      "ban_user",
      who,
      reason + (holdUnclaimed ? "（已暂缓未领奖品）" : ""),
    ),
  );
  await e.DB.batch(ops);
  return {
    msg: holdUnclaimed
      ? "已拉黑该成员、强制下线并暂缓其全部未领取奖品"
      : "已拉黑该成员并强制下线",
  };
}

export async function adminUnbanUser(e, uid, b) {
  const who = txt(b.who || b.id, 64);
  const reason = txt(b.reason, 120);
  if (!who) fail(400, "缺少成员 UID");
  const q = sql(e);
  const [delRes] = await e.DB.batch([
    q("delete from events where id='ban:'||? and kind='ban'", who),
    audit(q, uid, "unban_user", who, reason),
  ]);
  return {
    msg: delRes.meta.changes ? "已解除该成员的站内拉黑" : "该成员当前未被拉黑",
  };
}

export async function adminClearWin(e, uid, cfg, b) {
  const scope = ["one", "user", "pool", "pool_invalid"].includes(b.scope)
    ? b.scope
    : "one";
  const id = txt(b.id, 100);
  const who = txt(b.who, 64);
  const reason = txt(b.reason, 100);
  const q = sql(e);
  let delRes;
  let target = id || who;
  if (scope === "one") {
    if (!id || !who) fail(400, "缺少场次或成员信息");
    target = id + ":" + who;
    delRes = await q("delete from wins where pool=? and uid=?", id, who).run();
  } else if (scope === "user") {
    if (!who) fail(400, "缺少成员 UID");
    const nowMs = Date.now();
    const cutoff = Math.min(
      dayStartUtc8(nowMs),
      cfg.cooldown > 0 ? nowMs - cfg.cooldown * 60000 : dayStartUtc8(nowMs),
    );
    target = who;
    delRes = await q(
      "delete from wins where uid=? and at>=?",
      who,
      cutoff,
    ).run();
  } else if (scope === "pool") {
    if (!id) fail(400, "缺少场次 ID");
    target = id;
    delRes = await q("delete from wins where pool=?", id).run();
  } else {
    if (!id) fail(400, "缺少场次 ID");
    target = id;
    delRes = await q(
      "delete from wins where pool=? and uid in (select winner from vault where pool=? and feedback='invalid')",
      id,
      id,
    ).run();
  }
  const cleared = delRes.meta.changes || 0;
  await audit(
    q,
    uid,
    "clear_win",
    target,
    scope + ":" + cleared + (reason ? " · " + reason : ""),
  ).run();
  return {
    cleared,
    msg: cleared
      ? `已撤销 ${cleared} 条中奖冷却/今日额度记录`
      : "没有需要撤销的冷却或今日计数记录",
  };
}

export async function adminDeleteInventory(e, uid, b) {
  const who = txt(b.who, 64);
  const ids = [
    ...new Set(
      Array.isArray(b.ids)
        ? b.ids.map((x) => txt(x, 100)).filter(Boolean)
        : b.id
          ? [txt(b.id, 100)]
          : [],
    ),
  ].slice(0, 500);
  if (!who || !ids.length) fail(400, "缺少投蛋人或库存 ID");
  const q = sql(e);
  const idsJson = JSON.stringify(ids);
  const [, delRes] = await e.DB.batch([
    q(
      "delete from allocations where winner is null and asset in (select id from vault where donor=? and pool is null and id in (select value from json_each(?)))",
      who,
      idsJson,
    ),
    q(
      "delete from vault where donor=? and pool is null and id in (select value from json_each(?))",
      who,
      idsJson,
    ),
  ]);
  const removed = delRes.meta.changes || 0;
  if (!removed) fail(409, "未找到可清理的未发出库存");
  await audit(q, uid, "admin_del_inv", who, "count:" + removed).run();
  return { msg: `已代为清理 ${removed} 枚未发出库存` };
}

export async function adminLogs(e, b) {
  const page = bounded(Number(b.page || 0), 0, 1000);
  const kind = txt(b.kind, 32);
  const query = txt(b.query, 64).toLowerCase();
  const conds = ["e.kind not in ('identity','answer','suggest','ban')"];
  const params = [];
  if (kind && kind !== "all") {
    conds.push("e.kind = ?");
    params.push(kind);
  }
  if (query) {
    const like = "%" + query + "%";
    const hLike = "%" + (query.replace(/^@+/, "") || query) + "%";
    conds.push(
      "(lower(e.actor) like ? or lower(coalesce(json_extract(ev.detail,'$.name'),'')) like ? or lower(coalesce(json_extract(ev.detail,'$.nick'),'')) like ? or lower(coalesce(json_extract(ev.detail,'$.username'),'')) like ? or lower(e.target) like ? or lower(e.detail) like ? or lower(e.kind) like ?)",
    );
    params.push(like, hLike, like, hLike, like, like, like);
  }
  const { results } = await e.DB.prepare(
    `select e.id, e.actor, e.kind, e.target, e.detail, e.at, ev.detail actorIdentity
     from events e
     left join events ev on ev.id='identity:'||e.actor
     where ${conds.join(" and ")}
     order by e.at desc
     limit 51 offset ?`,
  )
    .bind(...params, page * 50)
    .all();
  const hasMore = results.length > 50;
  const items = results.slice(0, 50).map((l) => {
    const idObj = parseIdentityObj(l.actorIdentity, l.actor);
    return {
      id: l.id,
      actor: l.actor,
      actorName: idObj.name,
      actorUsername: idObj.username,
      kind: l.kind,
      target: l.target,
      detail: l.detail,
      at: l.at,
    };
  });
  return { page, hasMore, items };
}

export async function adminComments(e, b) {
  const page = bounded(Number(b.page || 0), 0, 1000);
  const filter = ["all", "visible", "share", "hidden"].includes(b.filter)
    ? b.filter
    : "all";
  const query = txt(b.query, 64).toLowerCase();
  const conds = [];
  const params = [];
  if (filter === "visible") conds.push("c.hidden = 0");
  else if (filter === "share") conds.push("c.hidden = 0 and c.share = 1");
  else if (filter === "hidden") conds.push("c.hidden = 1");
  if (query) {
    const like = "%" + query + "%";
    const hLike = "%" + (query.replace(/^@+/, "") || query) + "%";
    conds.push(
      "(lower(c.body) like ? or lower(p.title) like ? or lower(c.uid) like ? or lower(coalesce(json_extract(ev.detail,'$.name'),'')) like ? or lower(coalesce(json_extract(ev.detail,'$.nick'),'')) like ? or lower(coalesce(json_extract(ev.detail,'$.username'),'')) like ?)",
    );
    params.push(like, like, like, hLike, like, hLike);
  }
  const where = conds.length ? "where " + conds.join(" and ") : "";
  const { results } = await e.DB.prepare(
    `select c.id, c.pool, c.uid, c.body, c.share, c.anon, c.pinned, c.hidden, c.at,
      p.title poolTitle, ev.detail authorIdentity
     from comments c
     join pools p on p.id=c.pool
     left join events ev on ev.id='identity:'||c.uid
     ${where}
     order by c.at desc
     limit 51 offset ?`,
  )
    .bind(...params, page * 50)
    .all();
  const hasMore = results.length > 50;
  const items = results.slice(0, 50).map((c) => {
    const idObj = parseIdentityObj(c.authorIdentity, c.uid);
    return {
      id: c.id,
      pool: c.pool,
      poolTitle: c.poolTitle,
      uid: c.uid,
      authorName: idObj.name,
      authorUsername: idObj.username,
      body: c.body,
      share: !!c.share,
      anon: !!c.anon,
      pinned: !!c.pinned,
      hidden: !!c.hidden,
      at: c.at,
    };
  });
  return { page, hasMore, items };
}
