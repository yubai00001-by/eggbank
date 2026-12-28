import { bundle, pack, unpack } from "../worker/bundle.js";
let who = "",
  id = 0;
const rounds = [],
  messages = [],
  inventory = [],
  suggestions = [],
  auditLogs = [],
  settings = {
    cooldown: 60,
    daily_limit: 2,
    short_full_action: "lock",
    pool_mutex: "0",
    flash_min: 1,
    normal_min: 3,
    short_mult: 5,
    tea_min: 300,
    tea_cap: 100,
  };
function getRules() {
  return {
    cooldown: Number(settings.cooldown ?? 60),
    dailyLimit: Number(settings.daily_limit ?? 2),
    shortFullAction: settings.short_full_action === "draw" ? "draw" : "lock",
    poolMutex: settings.pool_mutex === "1",
    flashMin: Number(settings.flash_min ?? 1),
    normalMin: Number(settings.normal_min ?? 3),
    shortMult: Number(settings.short_mult ?? 5),
    teaMin: Number(settings.tea_min ?? 300),
    teaCap: Number(settings.tea_cap ?? 100),
  };
}
const now = () => Date.now(),
  day = (t) => Math.floor((t + 28800000) / 86400000);
const fail = (t) => {
  throw Error(t);
};
const rights = () => ({
  member: ["member", "both", "guest2", "guest3", "admin"].includes(who),
  donor: ["donor", "both", "admin"].includes(who),
  admin: who === "admin",
});
const manager = () => who === "admin";
const maskInv = (k) =>
  k.length <= 10 ? k.slice(0, 3) + "***" : k.slice(0, 6) + "..." + k.slice(-4);
function history(u, t) {
  const wins = rounds.filter((x) => x.winners[u]);
  return {
    last: Math.max(0, ...wins.map((x) => x.closed_at)),
    today: wins.filter((x) => day(x.closed_at) === day(t)).length,
  };
}
function allowed(u, t) {
  const h = history(u, t),
    r = getRules();
  return h.today < r.dailyLimit && t - h.last >= r.cooldown * 60000;
}
function owns(x) {
  return x.owners.includes(who);
}
function clash(x) {
  if (!getRules().poolMutex) return false;
  return rounds.some(
    (y) =>
      who in y.tickets &&
      y.status !== "withdrawn" &&
      (x.kind === "tea"
        ? y.kind !== "tea" &&
          (y.status !== "settled" || y.closed_at >= x.opens_at)
        : y.kind === "tea" && y.status !== "settled"),
  );
}
function label(x) {
  x.alias = x.names.join(" · ");
}
function publish(x) {
  const r = getRules();
  const y = rounds.find(
    (v) => v !== x && v.kind === "tea" && ["open", "paused"].includes(v.status),
  );
  if (y) {
    if (
      y.frozen ||
      y.status === "paused" ||
      x.author in y.tickets ||
      y.key_count + x.key_count > r.teaCap
    )
      fail("本轮暂停、已报名或追加后超过上限");
    for (const k of ["codes", "owners", "names"]) y[k].push(...x[k]);
    y.key_count = y.codes.length;
    y.shares = 1;
    y.rawKeyCount = 0;
    label(y);
    rounds.splice(rounds.indexOf(x), 1);
  } else {
    x.status = "open";
    x.opens_at = now();
    x.draw_at = x.opens_at + r.teaMin * 60000;
    label(x);
  }
}
function settle() {
  for (const x of [...rounds].sort((a, b) => a.draw_at - b.draw_at)) {
    if (!["open", "paused"].includes(x.status) || x.frozen || now() < x.draw_at)
      continue;
    x.status = "settled";
    x.closed_at = x.draw_at;
    for (let i = x.codes.length - 1; i > 0; i--) {
      const k = Math.floor(Math.random() * (i + 1));
      for (const a of [x.codes, x.owners, x.names]) [a[i], a[k]] = [a[k], a[i]];
    }
    let j = 0;
    for (const person of Object.keys(x.tickets).sort(
      (a, b) => x.tickets[a] - x.tickets[b],
    )) {
      if (j < x.key_count && allowed(person, x.closed_at))
        x.winners[person] = x.codes[j++];
    }
    inventory.push(
      ...x.codes
        .slice(j)
        .map((code, i) => ({ donor: x.owners[j + i], id: "i" + ++id, code })),
    );
  }
}
function add(b, codes, direct) {
  const author = who,
    r = getRules(),
    k = codes.length,
    dur =
      (b.kind === "tea"
        ? r.teaMin
        : b.kind === "flash"
          ? r.flashMin
          : r.normalMin) * 60000,
    start = Math.max(now(), b.when || 0);
  rounds.unshift({
    id: "r" + ++id,
    author,
    title: b.title,
    baseTitle: b.baseTitle || b.title,
    modelItems: b.modelItems || [],
    expireLabel: b.expireLabel || "",
    shares: b.shares || 1,
    rawKeyCount: b.rawKeyCount ?? codes.length,
    kind: b.kind,
    codes,
    owners: codes.map(() => author),
    names: codes.map(() =>
      b.privacy === "named" ? b.alias || "蛋妈妈" : "暖心蛋妈妈",
    ),
    key_count: k,
    full_action: b.kind === "tea" || b.quick ? "draw" : r.shortFullAction,
    max_participants: b.fixed || k * (b.mult || r.shortMult),
    units: b.fixed ? "固定人数" : (b.mult || r.shortMult) + " 倍",
    status: direct ? "open" : "review",
    opens_at: start,
    draw_at: start + dur,
    tickets: {},
    answers: {},
    winners: {},
    feedbacks: {},
    seen: {},
    note: b.note,
    question: b.kind === "tea" ? "" : b.question,
    alias: b.privacy === "named" ? b.alias || "蛋妈妈" : "暖心蛋妈妈",
    comments: b.kind === "tea" ? false : !!b.comments,
    screen: b.kind === "tea" ? false : !!b.screen,
    named: b.privacy === "named",
    honor: b.kind === "tea" ? false : !!b.honor && b.privacy === "named",
  });
  if (direct && b.kind === "tea") publish(rounds[0]);
}
function garden() {
  if (!who && settings.visibility === "1")
    return { restricted: true, config: { title: settings.title } };
  const live = rounds.filter(
    (x) => !["review", "withdrawn"].includes(x.status) && x.opens_at <= now(),
  );
  const threads = messages
    .filter((m) => !m.hidden && live.some((x) => x.id === m.pool && x.comments))
    .map((m) => ({
      ...m,
      hearts: m.likes.length,
      liked: m.likes.includes(who),
      mine: m.by === who,
    }))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at);
  const feed = threads
    .filter((m) => m.share && live.some((x) => x.id === m.pool && x.screen))
    .map((m) => {
      const x = live.find((y) => y.id === m.pool);
      return { title: x.title, text: m.body, alias: x.honor ? x.alias : "" };
    });
  const wall = live
    .filter((x) => x.honor)
    .map((x) => ({
      alias: x.alias,
      eggs: x.key_count,
      rounds: 1,
      thanks: threads.filter((m) => m.pool === x.id && m.share && x.screen)
        .length,
    }));
  return {
    threads,
    feed,
    wall,
    config: settings,
    showcase: live.map((x) => ({
      title: x.title,
      baseTitle: x.baseTitle,
      modelItems: x.modelItems,
      expireLabel: x.expireLabel,
      kind: x.kind,
      shares: x.shares,
      rawKeyCount: x.rawKeyCount,
      total: Object.keys(x.tickets).length,
      cap: x.max_participants,
      eggs: x.key_count,
      ends: x.draw_at,
      done: x.status === "settled",
    })),
  };
}
export async function simulate(path, b = {}) {
  settle();
  if (path === "config") return { local: true, offline: true, roundVerify: [] };
  if (path === "boot" || path.startsWith("boot?")) {
    const config = { local: true, offline: true, roundVerify: [] };
    const me = who ? rights() : null;
    const data = me
      ? await simulate("round", {
          action: "list",
          mine: path.includes("mine=1"),
          page: 0,
        })
      : { rows: [], garden: garden() };
    return { config, me, data };
  }
  if (path === "quick") {
    if (!["member", "guest2", "guest3", "both"].some((u) => allowed(u, now())))
      fail("体验成员都在冷却，请点重置后再试");
    who = "donor";
    add(
      {
        quick: true,
        title: "单人体验 · 幸运蛋",
        kind: "flash",
        full: "draw",
        fixed: 1,
        minutes: 2,
        comments: true,
        screen: true,
        privacy: "named",
        alias: "投蛋妈妈（演示）",
        honor: true,
      },
      [
        pack("TEST-" + ++id, {
          baseUrl: "https://api.example.com/v1",
          models: "演示模型",
          validity: "仅本页有效",
          instructions: "示例地址，请勿用于真实请求。",
        }),
      ],
      true,
    );
    who =
      ["member", "guest2", "guest3", "both"].find((u) => allowed(u, now())) ||
      "member";
    return { who };
  }
  if (path === "garden") return garden();
  if (path === "me") return who ? rights() : null;
  if (path === "logout") {
    who = "";
    return {};
  }
  if (path === "mock") {
    if (b.role === "denied") fail("未持有社区身份组，未注册");
    who = b.role;
    return {};
  }
  const g = garden(),
    act = b.action,
    x = rounds.find((y) => y.id === b.id),
    m = messages.find((v) => v.id === b.mid);
  const ok = (msg) => ({ msg });
  if (act === "list")
    return {
      staff: manager(),
      settings,
      now: now(),
      history: history(who, now()),
      cooldown: Number(settings.cooldown),
      rules: getRules(),
      garden: g,
      reviews: [],
      inventory: inventory
        .filter((v) => v.donor === who)
        .map((v) => {
          try {
            const { plain, info } = unpack(v.code);
            return {
              id: v.id,
              masked: maskInv(plain),
              baseUrl: info?.baseUrl || "",
              models: info?.models || "",
              validity: info?.validity || "",
              instructions: info?.instructions || "",
            };
          } catch {
            return {
              id: v.id,
              masked: "无法解析",
              baseUrl: "",
              models: "",
              validity: "",
              instructions: "",
            };
          }
        }),
      stats: manager()
        ? {
            donated:
              inventory.length +
              rounds.reduce(
                (n, y) =>
                  n +
                  (y.status === "withdrawn"
                    ? 0
                    : y.status === "settled"
                      ? Object.keys(y.winners).length
                      : y.key_count),
                0,
              ),
            returned: inventory.length,
            waiting: rounds.reduce(
              (n, y) => n + (y.status === "review" ? y.key_count : 0),
              0,
            ),
            queued: rounds.reduce(
              (n, y) =>
                n + (["paused", "open"].includes(y.status) ? y.key_count : 0),
              0,
            ),
            awarded: rounds.reduce(
              (n, y) => n + Object.keys(y.winners).length,
              0,
            ),
            claimed: rounds.reduce(
              (n, y) => n + Object.keys(y.seen).length,
              0,
            ),
            warnings: 0,
            pending: 0,
            openSuggestions: suggestions.filter((s) => s.status !== "done").length,
          }
        : null,
      rows: rounds
        .filter(
          (y) =>
            (y.status !== "review" || manager() || owns(y)) &&
            (!b.mine || owns(y) || who in y.tickets),
        )
        .slice(b.page * 50, b.page * 50 + 50)
        .map((y) => ({
          ...Object.fromEntries(
            Object.entries(y).filter(
              ([k]) => !["codes", "winners"].includes(k),
            ),
          ),
          own: owns(y),
          conflict: clash(y),
          joined: who in y.tickets,
          prize: y.winners[who] ? y.id : null,
          claimed: !!y.seen[who],
          feedback: y.feedbacks[who],
          current_count: Object.keys(y.tickets).length,
        })),
    };
  if (act === "admin_data") {
    const qStr = String(b.query || "").trim().toLowerCase();
    const demoUsers = ["member", "guest2", "guest3", "donor", "both", "admin"].map(
      (u) => ({
        uid: u,
        name: u,
        avatar: null,
        online: u === who,
        winsTotal: rounds.filter((r) => r.winners[u]).length,
        winsToday: history(u, now()).today,
        donatedKeys:
          inventory.filter((v) => v.donor === u).length +
          rounds.reduce((n, r) => n + r.owners.filter((o) => o === u).length, 0),
        createdAt: now(),
      }),
    );
    return {
      overview: {
        onlineSessions: who ? 1 : 0,
        totalUsers: demoUsers.length,
        openPools: rounds.filter(
          (r) => ["open", "paused"].includes(r.status) && !r.frozen,
        ).length,
        unreadNotices: 0,
        openSuggestions: suggestions.filter((s) => s.status !== "done").length,
      },
      users: demoUsers.filter(
        (u) => !qStr || u.uid.includes(qStr) || u.name.includes(qStr),
      ),
      logs: auditLogs.slice(0, 50),
      suggestions: [...suggestions].sort(
        (a, b) => Number(b.status !== "done") - Number(a.status !== "done") || b.at - a.at,
      ),
      recentComments: messages
        .filter((v) => !v.hidden)
        .slice(-30)
        .reverse()
        .map((v) => ({
          id: v.id,
          pool: v.pool,
          poolTitle: rounds.find((r) => r.id === v.pool)?.title || v.pool,
          uid: v.by,
          authorName: v.by,
          body: v.body,
          share: !!v.share,
          pinned: !!v.pinned,
          at: v.at,
        })),
      notices: [],
    };
  }
  if (act === "suggest") {
    if (!who) fail("请先切换身份");
    const cat = ["bug", "feature", "rule", "other"].includes(b.cat)
      ? b.cat
      : "other";
    const body = String(b.body || "").trim();
    if (body.length < 2 || body.length > 300)
      fail("请填写 2–300 字的反馈内容");
    const todayCount = suggestions.filter(
      (s) => s.uid === who && day(s.at) === day(now()),
    ).length;
    if (todayCount >= 10) fail("今日反馈已达上限（每日最多 10 条），明天再来吧");
    suggestions.unshift({
      id: "sg" + ++id,
      uid: who,
      authorName: who,
      status: "open",
      cat,
      body,
      at: now(),
    });
    return ok("感谢反馈，已发送给管理员");
  }
  if (act === "suggest_done") {
    if (who !== "admin") fail("仅管理员可处理意见反馈");
    const item = suggestions.find((s) => s.id === b.id);
    if (!item) fail("该反馈不存在或已被删除");
    item.status = b.done === false ? "open" : "done";
    auditLogs.unshift({
      id: "e" + ++id,
      actor: who,
      actorName: who,
      kind: "suggest_done",
      target: item.id,
      detail: item.status,
      at: now(),
    });
    return ok(item.status === "done" ? "已标记为已处理" : "已重新打开该反馈");
  }
  if (act === "suggest_del") {
    if (who !== "admin") fail("仅管理员可删除意见反馈");
    const idx = suggestions.findIndex((s) => s.id === b.id);
    if (idx < 0) fail("该反馈不存在或已被删除");
    const [removed] = suggestions.splice(idx, 1);
    auditLogs.unshift({
      id: "e" + ++id,
      actor: who,
      actorName: who,
      kind: "suggest_del",
      target: removed.id,
      detail: "",
      at: now(),
    });
    return ok("反馈已删除");
  }
  if (act === "rules") {
    Object.assign(settings, {
      cooldown: Number(b.cooldown),
      daily_limit: Number(b.dailyLimit),
      short_full_action: b.shortFullAction === "draw" ? "draw" : "lock",
      pool_mutex: b.poolMutex ? "1" : "0",
      flash_min: Number(b.flashMin),
      normal_min: Number(b.normalMin),
      short_mult: Number(b.shortMult),
      tea_min: Number(b.teaMin),
      tea_cap: Number(b.teaCap),
    });
    auditLogs.unshift({
      id: "e" + ++id,
      actor: who,
      actorName: who,
      kind: "rules",
      target: "settings",
      detail: JSON.stringify(getRules()),
      at: now(),
    });
    return ok("核心玩法规则已保存并即时生效");
  }
  if (act === "settle_now") {
    settle();
    return ok("已完成到期场次结算");
  }
  if (act === "clear_notices") return ok("已清除系统告警");
  if (act === "kick") {
    auditLogs.unshift({
      id: "e" + ++id,
      actor: who,
      actorName: who,
      kind: "kick",
      target: b.who || "",
      detail: "1",
      at: now(),
    });
    return ok("演示模式：已记录强制下线操作");
  }
  if (act === "draw_now") {
    if (!x || x.frozen || !["open", "paused"].includes(x.status))
      fail("当前场次不可提前开奖");
    x.draw_at = now();
    settle();
    auditLogs.unshift({
      id: "e" + ++id,
      actor: who,
      actorName: who,
      kind: "draw_now",
      target: x.id,
      detail: "",
      at: now(),
    });
    return ok("已提前封盘并触发开奖");
  }
  if (act === "donate") {
    if (!rights().donor && who !== "admin")
      fail("需持有投蛋身份组或管理员权限");
    const rCfg = getRules();
    const minutes =
      b.kind === "tea"
        ? rCfg.teaMin
        : b.kind === "flash"
          ? rCfg.flashMin
          : rCfg.normalMin;
    const fixed = b.kind === "tea" ? rCfg.teaCap : Number(b.fixed) || 0;
    const parts = b.kind === "tea" ? 1 : Number(b.parts) || 1;
    const shares =
      b.shares == null || b.shares === "" ? 1 : Number(b.shares);
    if (!Number.isInteger(shares) || shares < 1 || shares > 100)
      fail("每枚 Key 使用人数需在 1–100 之间");

    const rawItems = Array.isArray(b.modelItems)
      ? b.modelItems
          .map((item) => ({
            model: String(item?.model || "").trim().slice(0, 24),
            usage: String(item?.usage || "").trim().slice(0, 24),
          }))
          .filter((item) => item.model)
          .slice(0, 6)
      : [];
    const modelItems = rawItems.length
      ? rawItems
      : Array.isArray(b.modelTags)
        ? b.modelTags
            .map((item) => ({
              model: String(item || "").trim().slice(0, 24),
              usage: String(b.usageCount || "").trim().slice(0, 24),
            }))
            .filter((item) => item.model)
            .slice(0, 6)
        : [];
    const expireLabel = String(b.expireLabel || "").trim().slice(0, 32);
    const baseTitle =
      String(b.title || "").trim().slice(0, 30) ||
      { tea: "茶叶蛋共享池", flash: "闪电池", normal: "常规池" }[b.kind] ||
      "常规池";
    const itemSummary = modelItems
      .map((item) => (item.usage ? item.model + " " + item.usage : item.model))
      .join(" / ");
    const title = [baseTitle, itemSummary, expireLabel]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 130);

    const rawCodes = String(b.codes || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!rawCodes.every((c) => c.startsWith("TEST-")))
      fail("只可输入 TEST- 开头的测试码");
    const reuseIds = (Array.isArray(b.reuse) ? b.reuse : [])
      .map((v) => (typeof v === "string" ? v : v?.id))
      .filter(Boolean);
    const used = inventory.filter(
      (v) => reuseIds.includes(v.id) && v.donor === who,
    );
    const info = bundle(b, fail);
    if (rawCodes.length && !info.baseUrl) fail("请为新 Key 填写接口地址");
    if (!rawCodes.length && Object.keys(info).length)
      fail("库存保留原配置，请清空新 Key 的说明");
    const codes = [];
    for (const c of rawCodes) {
      const packed = pack(c, info);
      for (let si = 0; si < shares; si++) codes.push(packed);
    }
    codes.push(...used.map((v) => v.code));
    if (
      !codes.length ||
      codes.length > 500 ||
      !Number.isInteger(parts) ||
      parts < 1 ||
      parts > codes.length ||
      (fixed && fixed < codes.length)
    )
      fail("检查测试码数量、人数和拆池数量");
    if (b.kind === "tea" && codes.length > rCfg.teaCap)
      fail(`茶叶蛋每轮最多 ${rCfg.teaCap} 枚`);
    if (b.hours && b.hours * 60 <= minutes * parts)
      fail("预计超过刷新时间，请调整");

    const direct = b.kind === "tea";
    for (let i = 0; i < parts; i++)
      add(
        {
          ...b,
          title: title + (parts > 1 ? " · " + (i + 1) + "/" + parts : ""),
          baseTitle,
          modelItems,
          expireLabel,
          shares,
          rawKeyCount: rawCodes.length,
          when: (b.when || now()) + i * minutes * 60000,
          fixed: fixed
            ? Math.floor(fixed / parts) +
              (i >= parts - (fixed % parts) ? 1 : 0)
            : 0,
        },
        codes.slice(
          Math.floor((i * codes.length) / parts),
          Math.floor(((i + 1) * codes.length) / parts),
        ),
        false,
      );
    if (direct) {
      const z = rounds[0];
      try {
        publish(z);
      } catch (err) {
        rounds.shift();
        throw err;
      }
    }
    for (const v of used) inventory.splice(inventory.indexOf(v), 1);
    return ok(
      direct
        ? "已验证通过并直接放出到茶叶蛋共享池"
        : "已存入鸡蛋留存处，可由本人或管理员手动放出",
    );
  }
  if (act === "join") {
    if (clash(x)) fail("本轮长短池互斥");
    if (
      !rights().member ||
      owns(x) ||
      x.status !== "open" ||
      x.frozen ||
      x.opens_at > now() ||
      settings.stop === "1" ||
      !allowed(who, now()) ||
      Object.keys(x.tickets).length >= x.max_participants
    )
      fail("当前无法报名");
    if (x.question && !b.answer) fail("请先回答问题");
    x.tickets[who] ??= Math.random();
    x.answers[who] = b.answer;
    if (
      x.full_action === "draw" &&
      Object.keys(x.tickets).length === x.max_participants
    )
      x.draw_at = now();
    settle();
    return ok(x.winners[who] ? "已开奖，点击领取 Key" : "已入队");
  }
  if (act === "leave") {
    if (
      !x ||
      !(who in x.tickets) ||
      !["open", "paused"].includes(x.status) ||
      x.frozen ||
      now() >= x.draw_at
    )
      fail("无法取消报名：场次已封盘、冻结或你未报名");
    delete x.tickets[who];
    delete x.answers[who];
    return ok("已取消报名，名额已释放");
  }
  if (act === "claim" && x.winners[who]) {
    x.seen[who] = true;
    return { ...unpack(x.winners[who]), msg: "演示码仅在当前页面有效" };
  }
  if (act === "feedback") {
    if (!x.seen[who]) fail("请先领取");
    x.feedbacks[who] = b.value;
  } else if (act === "comment") {
    if (
      !x.comments ||
      !b.text.trim() ||
      messages.filter((v) => v.pool === x.id && v.by === who).length >= 3
    )
      fail("每人每场最多 3 条，请检查留言");
    messages.push({
      id: "m" + ++id,
      pool: x.id,
      by: who,
      body: b.text,
      at: now(),
      likes: [],
      share: b.share,
      pinned: false,
    });
    return ok("感谢已送达");
  } else if (act === "pin") m.pinned = !m.pinned;
  else if (act === "like" && !m.likes.includes(who)) m.likes.push(who);
  else if (act === "hide") m.hidden = true;
  else if (act === "unshare") m.share = false;
  else if (act === "del_comment") {
    if (!m) fail("留言不存在");
    const pool = rounds.find((r) => r.id === m.pool);
    if (!(m.by === who || (pool && owns(pool)) || who === "admin"))
      fail("没有删除这条留言的权限");
    const idx = messages.indexOf(m);
    if (idx >= 0) messages.splice(idx, 1);
    return ok("留言已删除");
  } else if (act === "delete") {
    if (who !== "admin") fail("仅管理员可删除场次");
    if (!x) fail("场次不存在或已删除");
    rounds.splice(rounds.indexOf(x), 1);
    for (let i = messages.length - 1; i >= 0; i--)
      if (messages[i].pool === x.id) messages.splice(i, 1);
    auditLogs.unshift({
      id: "e" + ++id,
      actor: who,
      actorName: who,
      kind: "delete",
      target: x.id,
      detail: "",
      at: now(),
    });
    return ok("场次已彻底删除");
  } else if (act === "delete_inventory") {
    if (!(rights().donor || who === "admin")) fail("无权操作库存");
    const ids = (Array.isArray(b.ids) ? b.ids : b.id ? [b.id] : [])
      .map((v) => (typeof v === "string" ? v.trim() : v?.id || ""))
      .filter(Boolean);
    if (!ids.length) fail("请选择要删除的库存");
    const idSet = new Set(ids);
    const removedIds = [];
    for (let i = inventory.length - 1; i >= 0; i--) {
      if (inventory[i].donor === who && idSet.has(inventory[i].id)) {
        removedIds.push(inventory[i].id);
        inventory.splice(i, 1);
      }
    }
    const removed = removedIds.length;
    if (!removed) fail("未找到可删除的库存");
    auditLogs.unshift({
      id: "e" + ++id,
      actor: who,
      actorName: who,
      kind: "delete_inventory",
      target: removed === 1 ? removedIds[0] : "batch:" + removed,
      detail: "",
      at: now(),
    });
    return ok("已删除 " + removed + " 枚库存");
  } else if (act === "privacy")
    Object.assign(x, {
      comments: b.comments,
      screen: b.screen,
      honor: b.honor,
    });
  else if (act === "setting") {
    if (b.name === "playlist")
      fail("离线体验不连接外部音源，请在唱片机选择本地音频");
    settings[b.name] = b.value;
  } else if (act === "brand")
    Object.assign(settings, {
      title: b.title,
      banner: b.banner,
      notice: b.notice,
    });
  else if (act === "approve") {
    if (!x || !(who === "admin" || owns(x)))
      fail("仅管理员或投蛋人可手动放出");
    if (x.kind === "tea") {
      publish(x);
      return ok("已加入共享池");
    }
    const d = x.draw_at - x.opens_at;
    x.opens_at = Math.max(b.when || x.opens_at, now());
    x.draw_at = x.opens_at + d;
    x.status = "open";
  } else if (act === "pause") x.status = "paused";
  else if (act === "resume") x.status = "open";
  else if (act === "answers") {
    const list = Object.values(x.answers).filter(Boolean);
    return { msg: list.join(" · ") || "暂无回答", answers: list };
  }
  else if (act === "note") x.note = b.note;
  else if (act === "freeze") x.frozen = true;
  else if (act === "restore") {
    x.frozen = false;
    x.draw_at = Math.max(now(), x.draw_at);
  } else if (["void", "withdraw"].includes(act)) {
    if (act === "withdraw" && x.kind === "tea" && x.status !== "review") {
      if (!owns(x) || x.frozen || x.status === "settled") fail("不能撤回");
      for (let i = x.codes.length - 1; i >= 0; i--)
        if (x.owners[i] === who) {
          inventory.push({ id: "i" + ++id, donor: who, code: x.codes[i] });
          for (const k of ["codes", "names", "owners"]) x[k].splice(i, 1);
        }
      if (x.codes.length) {
        x.author = x.owners[0];
        x.key_count = x.codes.length;
        label(x);
        return ok("已退回我的库存");
      }
    }
    x.frozen = false;
    x.status = "withdrawn";
    inventory.push(
      ...x.codes.map((code, i) => ({
        id: "i" + ++id,
        donor: x.owners[i],
        code,
      })),
    );
  } else fail("该操作需在服务端验收");
  return ok("已保存");
}
