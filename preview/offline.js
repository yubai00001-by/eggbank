import { bundle, pack, unpack } from "../worker/bundle.js";
import {
  PRESET_BANK_MAX_LEN,
  normalizePresetBankText,
  parsePresetBank,
} from "../worker/preset-copy.js";
let who = "",
  id = 0;
const rounds = [],
  messages = [],
  inventory = [],
  suggestions = [],
  auditLogs = [],
  reviews = [],
  demoSignals = [],
  bans = {},
  clearedWins = new Set(),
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
    winner_display: "list",
    preset_copy_enabled: "0",
    preset_copy_bank: "",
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
function describeCode(raw) {
  try {
    const { plain, info } = unpack(raw);
    return {
      masked: maskInv(plain),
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
function findReview(pool, u) {
  return reviews.find((r) => r.pool === pool && r.uid === u) || null;
}
const DEMO_PROFILES = {
  member: { name: "momo", username: "momo_alpha", nick: "群友甲" },
  guest2: { name: "momo", username: "momo_beta", nick: "群友乙" },
  guest3: { name: "成员C", username: "guest_three", nick: "" },
  donor: { name: "热心蛋妈", username: "egg_mama", nick: "首席投蛋员" },
  both: { name: "双组老哥", username: "dual_role", nick: "" },
  admin: { name: "管理员", username: "bank_admin", nick: "" },
};
function demoProfile(u) {
  return DEMO_PROFILES[u] || { name: u, username: u, nick: "" };
}
function matchUserSearch(u, qStr) {
  if (!qStr) return true;
  const p = demoProfile(u);
  const h = qStr.replace(/^@+/, "");
  return (
    String(u).toLowerCase().includes(qStr) ||
    p.name.toLowerCase().includes(qStr) ||
    (p.nick && p.nick.toLowerCase().includes(qStr)) ||
    (h && p.username && p.username.toLowerCase().includes(h))
  );
}
function logAudit(kind, target, detail = "") {
  const p = demoProfile(who);
  auditLogs.unshift({
    id: "e" + ++id,
    actor: who,
    actorName: p.name,
    actorUsername: p.username,
    kind,
    target: target || "",
    detail: detail || "",
    at: now(),
  });
}
function history(u, t) {
  const wins = rounds.filter(
    (x) => x.winners[u] && !clearedWins.has(x.id + ":" + u),
  );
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
    (v) =>
      v !== x &&
      v.kind === "tea" &&
      ["open", "scheduled", "paused"].includes(v.status),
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
    delete x.autoTeaAt;
    delete x.autoTeaNote;
    label(x);
  }
}
function settle() {
  for (const x of [...rounds].sort((a, b) => a.draw_at - b.draw_at)) {
    if (
      !["open", "scheduled", "paused"].includes(x.status) ||
      x.frozen ||
      now() < x.draw_at
    )
      continue;
    x.status = "settled";
    x.closed_at = x.draw_at;
    for (let i = x.codes.length - 1; i > 0; i--) {
      const k = Math.floor(Math.random() * (i + 1));
      for (const a of [x.codes, x.owners, x.names]) [a[i], a[k]] = [a[k], a[i]];
    }
    let j = 0;
    x.awarded = [];
    for (const person of Object.keys(x.tickets).sort(
      (a, b) => x.tickets[a] - x.tickets[b],
    )) {
      if (j < x.key_count && allowed(person, x.closed_at)) {
        const idx = j++;
        x.winners[person] = x.codes[idx];
        x.awarded.push({
          id: "v" + ++id,
          slot: idx + 1,
          donor: x.owners[idx],
          winner: person,
          code: x.codes[idx],
        });
      }
    }
    x.unassignedCount = Math.max(0, x.codes.length - j);
    inventory.push(
      ...x.codes
        .slice(j)
        .map((code, i) => ({
          donor: x.owners[j + i],
          id: "i" + ++id,
          code,
          reheated: Boolean(x.reheated),
        })),
    );
  }
  for (const x of [...rounds]) {
    if (
      x.status === "review" &&
      x.kind === "tea" &&
      x.autoTeaAt &&
      now() >= x.autoTeaAt
    ) {
      delete x.autoTeaAt;
      delete x.autoTeaNote;
      try {
        publish(x);
      } catch (err) {
        x.autoTeaNote = err?.message || "共享池暂不可合并，已保留在留存处";
      }
    }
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
    status: b.initStatus || (direct ? "open" : "review"),
    opens_at: start,
    draw_at: start + dur,
    hideUntilOpen: Boolean(b.hideUntilOpen),
    autoTeaAt: b.autoTeaAt || 0,
    duration_preset: b.kind === "tea" ? "slow" : b.kind || "normal",
    tickets: {},
    ticketAt: {},
    answers: {},
    winners: {},
    awarded: [],
    unassignedCount: 0,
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
      anon: m.anon ? 1 : 0,
      authorName: m.anon ? "" : demoProfile(m.by).name,
      authorAvatar: null,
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
    .filter((x) => x.honor && !x.reheated)
    .map((x) => ({
      alias: x.alias,
      eggs: x.key_count,
      rounds: 1,
      thanks: threads.filter(
        (m) =>
          (m.pool === x.id ||
            live.some(
              (rx) => rx.id === m.pool && rx.reheated && rx.fromPool === x.id && rx.screen,
            )) &&
          m.share,
      ).length,
    }));
  const {
    preset_copy_enabled,
    preset_copy_bank,
    winner_display: _wd,
    ...publicConfig
  } = settings;
  const presetCopyEnabled = preset_copy_enabled === "1";
  const presetCopies = presetCopyEnabled
    ? parsePresetBank(preset_copy_bank || "")
    : [];
  return {
    threads,
    feed,
    wall,
    config: publicConfig,
    ...(who ? { presetCopyEnabled, presetCopies } : {}),
    showcase: live.map((x) => ({
      title: x.title,
      baseTitle: x.baseTitle,
      modelItems: x.modelItems,
      expireLabel: x.expireLabel,
      kind: x.kind,
      reheated: Boolean(x.reheated),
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
          skipInventory: !path.includes("inv=1"),
        })
      : { rows: [], garden: garden() };
    return { config, me, data };
  }
  if (path === "seed_admin") {
    const t = now();
    const mkInfo = (url, models, validity, instructions = "离线演示配置") => ({
      baseUrl: url,
      models,
      validity,
      instructions,
    });
    // 1) Settled pool: donor (anon) -> member won & claimed & reported invalid (watch), guest2 won & claimed & ok + comments
    const p1Id = "r" + ++id;
    const p1c1 = pack("TEST-DEMO-4C-1001", mkInfo("https://api.alpha.example/v1", "4C 20次", "7天"));
    const p1c2 = pack("TEST-DEMO-4C-1002", mkInfo("https://api.alpha.example/v1", "4C 20次", "7天"));
    rounds.unshift({
      id: p1Id,
      author: "donor",
      title: "演示已开奖 · 4C 20次 · 7天",
      baseTitle: "演示已开奖",
      modelItems: [{ model: "4C", usage: "20次" }],
      expireLabel: "7天",
      shares: 1,
      rawKeyCount: 2,
      kind: "flash",
      duration_preset: "flash",
      codes: [p1c1, p1c2],
      owners: ["donor", "donor"],
      names: ["暖心蛋妈妈", "暖心蛋妈妈"],
      key_count: 2,
      full_action: "lock",
      max_participants: 6,
      units: "固定人数",
      status: "settled",
      opens_at: t - 900000,
      draw_at: t - 600000,
      closed_at: t - 600000,
      tickets: { member: 0.1, guest2: 0.2, guest3: 0.8 },
      ticketAt: { member: t - 850000, guest2: t - 840000, guest3: t - 830000 },
      answers: {},
      winners: { member: p1c1, guest2: p1c2 },
      awarded: [
        { id: "v" + ++id, slot: 1, donor: "donor", winner: "member", code: p1c1 },
        { id: "v" + ++id, slot: 2, donor: "donor", winner: "guest2", code: p1c2 },
      ],
      unassignedCount: 0,
      feedbacks: { member: "invalid", guest2: "ok" },
      seen: { member: true, guest2: true },
      note: "本场演示：member 反馈失效、guest2 正常可用",
      question: "",
      alias: "暖心蛋妈妈",
      comments: true,
      screen: true,
      named: false,
      honor: false,
    });
    reviews.unshift({
      uid: "member",
      pool: p1Id,
      status: "watch",
      reason: "反馈失效",
      at: t - 500000,
    });
    messages.push(
      {
        id: "m" + ++id,
        pool: p1Id,
        by: "guest2",
        body: "感谢蛋妈妈投喂，4C 丝滑可用！",
        at: t - 480000,
        likes: ["donor"],
        share: true,
        pinned: true,
        hidden: false,
      },
      {
        id: "m" + ++id,
        pool: p1Id,
        by: "guest3",
        body: "这是一条已被隐藏的测试留言，可在后台恢复显示。",
        at: t - 460000,
        likes: [],
        share: false,
        pinned: false,
        hidden: true,
      },
    );

    // 2) Active open pool with Q&A + queued members + same-IP signal cluster (member & guest2)
    const p2Id = "r" + ++id;
    const p2c1 = pack("TEST-DEMO-4N-2001", mkInfo("https://api.beta.example/v1", "4N 10次", "长期有效"));
    const p2c2 = pack("TEST-DEMO-4N-2002", mkInfo("https://api.beta.example/v1", "4N 10次", "长期有效"));
    rounds.unshift({
      id: p2Id,
      author: "both",
      title: "演示进行中 · 4N 10次 · 长期有效",
      baseTitle: "演示进行中",
      modelItems: [{ model: "4N", usage: "10次" }],
      expireLabel: "长期有效",
      shares: 1,
      rawKeyCount: 2,
      kind: "normal",
      duration_preset: "normal",
      codes: [p2c1, p2c2],
      owners: ["both", "both"],
      names: ["双组蛋妈", "双组蛋妈"],
      key_count: 2,
      full_action: "lock",
      max_participants: 6,
      units: "固定人数",
      status: "open",
      opens_at: t - 120000,
      draw_at: t + 1800000,
      tickets: { member: 0.3, guest2: 0.4, guest3: 0.5 },
      ticketAt: { member: t - 90000, guest2: t - 80000, guest3: t - 70000 },
      answers: {
        member: "最喜欢小鸡头图",
        guest2: "深色模式不错",
        guest3: "来试试踢出队列",
      },
      winners: {},
      awarded: [],
      unassignedCount: 0,
      feedbacks: {},
      seen: {},
      note: "点「详情 / 编辑」可看报名队列、同网标识、踢人、改时间与人数",
      question: "今天对站点有什么印象？",
      alias: "双组蛋妈",
      comments: true,
      screen: true,
      named: true,
      honor: true,
    });
    demoSignals.push(
      { uid: "member", pool: p1Id, net: "demo77aa11", agent: "win-chrome", at: t - 850000 },
      { uid: "guest2", pool: p1Id, net: "demo77aa11", agent: "win-chrome", at: t - 840000 },
      { uid: "member", pool: p2Id, net: "demo77aa11", agent: "win-chrome", at: t - 90000 },
      { uid: "guest2", pool: p2Id, net: "demo77aa11", agent: "win-chrome", at: t - 80000 },
    );

    // 3) Review pool waiting in 鸡蛋留存处 (test 手动放出 / 排期放出 / 编辑)
    const p3Id = "r" + ++id;
    const p3c1 = pack("TEST-DEMO-REV-3001", mkInfo("https://api.gamma.example/v1", "4C 10次", "3天"));
    rounds.unshift({
      id: p3Id,
      author: "donor",
      title: "留存待放测试 · 4C 10次 · 3天",
      baseTitle: "留存待放测试",
      modelItems: [{ model: "4C", usage: "10次" }],
      expireLabel: "3天",
      shares: 1,
      rawKeyCount: 1,
      kind: "normal",
      duration_preset: "normal",
      codes: [p3c1],
      owners: ["donor"],
      names: ["热心蛋妈"],
      key_count: 1,
      full_action: "lock",
      max_participants: 5,
      units: "5 倍",
      status: "review",
      opens_at: t,
      draw_at: t + 180000,
      tickets: {},
      ticketAt: {},
      answers: {},
      winners: {},
      awarded: [],
      unassignedCount: 0,
      feedbacks: {},
      seen: {},
      note: "可点「手动放出」或「排期放出」测试",
      question: "",
      alias: "热心蛋妈",
      comments: true,
      screen: true,
      named: true,
      honor: false,
    });

    // 4) Multi-donor shared tea pool (test roster breakdown)
    const p4Id = "r" + ++id;
    const p4c1 = pack("TEST-DEMO-TEA-4001", mkInfo("https://api.tea.example/v1", "4C 10次", "长期有效"));
    const p4c2 = pack("TEST-DEMO-TEA-4002", mkInfo("https://api.tea.example/v1", "4C 10次", "长期有效"));
    const p4c3 = pack("TEST-DEMO-TEA-4003", mkInfo("https://api.tea.example/v1", "4N 20次", "长期有效"));
    rounds.unshift({
      id: p4Id,
      author: "donor",
      title: "茶叶蛋合投池 · 4C / 4N · 长期有效",
      baseTitle: "茶叶蛋合投池",
      modelItems: [
        { model: "4C", usage: "10次" },
        { model: "4N", usage: "20次" },
      ],
      expireLabel: "长期有效",
      shares: 1,
      rawKeyCount: 0,
      kind: "tea",
      duration_preset: "slow",
      codes: [p4c1, p4c2, p4c3],
      owners: ["donor", "donor", "both"],
      names: ["暖心蛋妈妈", "暖心蛋妈妈", "双组蛋妈"],
      key_count: 3,
      full_action: "draw",
      max_participants: 100,
      units: "固定人数",
      status: "open",
      opens_at: t - 300000,
      draw_at: t + 14400000,
      tickets: { guest3: 0.42 },
      ticketAt: { guest3: t - 60000 },
      answers: {},
      winners: {},
      awarded: [],
      unassignedCount: 0,
      feedbacks: {},
      seen: {},
      note: "随机分配不同接口的 Key，点「详情 / 编辑」可看每位蛋妈贡献明细",
      question: "",
      alias: "暖心蛋妈妈 ×2 · 双组蛋妈 ×1",
      comments: false,
      screen: false,
      named: false,
      honor: false,
    });

    // Donor idle inventory
    inventory.push(
      {
        id: "i" + ++id,
        donor: "donor",
        code: pack("TEST-DEMO-INV-5001", mkInfo("https://api.inv.example/v1", "4C 10次", "7天")),
      },
      {
        id: "i" + ++id,
        donor: "donor",
        code: pack("TEST-DEMO-INV-5002", mkInfo("https://api.inv.example/v1", "4N 20次", "长期有效")),
      },
    );

    // Suggestions
    suggestions.unshift(
      {
        id: "sg" + ++id,
        uid: "member",
        authorName: demoProfile("member").name,
        authorUsername: demoProfile("member").username,
        status: "open",
        cat: "bug",
        body: "刚才那场 4C 的 Key 提示额度已用完，希望能补回冷却时间。",
        at: t - 420000,
      },
      {
        id: "sg" + ++id,
        uid: "guest2",
        authorName: demoProfile("guest2").name,
        authorUsername: demoProfile("guest2").username,
        status: "done",
        cat: "feature",
        body: "深色模式夜晚看很舒服，赞一个！",
        at: t - 720000,
      },
    );

    who = "admin";
    settings.winner_display = "list";
    settings.preset_copy_enabled = "0";
    settings.preset_copy_bank = [
      "妲己可以眩晕我1.5秒，张良可以控制我2.2秒。东皇也可以控制我2.2秒，墨子大招能眩晕我3.3秒。弈星大招可以限制我四秒。老夫子大招能困住我五秒。可是%name的魅力却困了我一辈子",
      "当年扫射恋母癖的时候只有我躲在%name怀里才逃过一劫",
    ].join("\n");
    logAudit("approve", p2Id, "演示初始化");
    logAudit("draw_now", p1Id, "演示初始化");
    return { who };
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
  if (act === "list") {
    const publicSettings = manager()
      ? settings
      : Object.fromEntries(
          Object.entries(settings).filter(
            ([k]) => !["preset_copy_enabled", "preset_copy_bank"].includes(k),
          ),
        );
    return {
      staff: manager(),
      banned: !!bans[who],
      banReason: bans[who]?.reason || "",
      settings: publicSettings,
      now: now(),
      history: history(who, now()),
      cooldown: Number(settings.cooldown),
      rules: getRules(),
      garden: g,
      reviews: manager()
        ? reviews.map((rv) => ({
            ...rv,
            title: rounds.find((y) => y.id === rv.pool)?.title || rv.pool,
            userName: demoProfile(rv.uid).name,
            userUsername: demoProfile(rv.uid).username,
            feedback: rounds.find((y) => y.id === rv.pool)?.feedbacks?.[rv.uid] || null,
          }))
        : [],
      ...(b.skipInventory
        ? { inventoryOmitted: true }
        : {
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
          }),
      stats: manager()
        ? {
            donated:
              inventory.length +
              rounds.reduce((n, y) => {
                if (y.status === "withdrawn") return n;
                if (y.status === "settled") {
                  return (
                    n +
                    Object.keys(y.winners).filter((u) => !y.reheatedMap?.[u])
                      .length
                  );
                }
                return n + y.key_count;
              }, 0),
            returned: inventory.length,
            waiting: rounds.reduce(
              (n, y) => n + (y.status === "review" ? y.key_count : 0),
              0,
            ),
            queued: rounds.reduce(
              (n, y) =>
                n +
                (["paused", "open", "scheduled"].includes(y.status)
                  ? y.key_count
                  : 0),
              0,
            ),
            awarded: rounds.reduce(
              (n, y) =>
                n +
                Object.keys(y.winners).filter((u) => !y.reheatedMap?.[u])
                  .length,
              0,
            ),
            claimed: rounds.reduce(
              (n, y) =>
                n +
                Object.keys(y.seen).filter(
                  (u) => y.seen[u] && !y.reheatedMap?.[u],
                ).length,
              0,
            ),
            warnings: reviews.filter((r) => r.status !== "released").length,
            pending: 0,
            openSuggestions: suggestions.filter((s) => s.status !== "done").length,
          }
        : null,
      rows: rounds
        .filter(
          (y) =>
            ((y.status !== "review" &&
              !y.neverOpened &&
              (!y.hideUntilOpen || y.opens_at <= now())) ||
              manager() ||
              owns(y)) &&
            (!b.mine ||
              owns(y) ||
              y.reheatedBy === who ||
              who in y.tickets),
        )
        .slice(b.page * 50, b.page * 50 + 50)
        .map((y) => {
          const isOwn = owns(y);
          const isStaff = manager();
          const reheatedMap = y.reheatedMap || {};
          const reheatedAnon = y.reheatedAnon || {};
          const winners =
            y.status === "settled"
              ? (y.awarded || []).map((a) => {
                  const prof = demoProfile(a.winner);
                  return {
                    slot: a.slot,
                    name: prof.name || a.winner,
                    avatar: null,
                    mine: a.winner === who,
                    ...(isOwn || isStaff
                      ? {
                          claimed: !!y.seen[a.winner],
                          reheated: Boolean(
                            reheatedMap[a.winner] &&
                              (isStaff || !reheatedAnon[a.winner]),
                          ),
                          feedback: y.feedbacks[a.winner] || null,
                          myEgg: a.donor === who,
                        }
                      : {}),
                    ...(isStaff
                      ? {
                          uid: a.winner,
                          username: prof.username || "",
                        }
                      : {}),
                  };
                })
              : undefined;
          const myReheat = Boolean(y.reheatedBy && y.reheatedBy === who);
          return {
            ...Object.fromEntries(
              Object.entries(y).filter(
                ([k]) =>
                  ![
                    "codes",
                    "winners",
                    "awarded",
                    "reheatedMap",
                    "reheatedAnon",
                    "reheatedTo",
                  ].includes(k),
              ),
            ),
            ...(winners !== undefined ? { winners } : {}),
            fromPool: isStaff ? y.fromPool : undefined,
            reheatedBy: isStaff ? y.reheatedBy : undefined,
            ...(myReheat ? { myReheat: true } : {}),
            own: isOwn,
            author: isStaff ? y.author : undefined,
            authorName: isStaff ? demoProfile(y.author).name : undefined,
            authorUsername: isStaff ? demoProfile(y.author).username : undefined,
            authorNick: isStaff ? demoProfile(y.author).nick : undefined,
            conflict: clash(y),
            joined: who in y.tickets,
            prize: y.winners[who] ? y.id : null,
            claimed: !!y.seen[who],
            prizeReheated: !!reheatedMap[who],
            feedback: y.feedbacks[who],
            review: findReview(y.id, who)?.status || null,
            current_count: Object.keys(y.tickets).length,
          };
        }),
    };
  }
  if (act === "admin_data") {
    if (who !== "admin") fail("仅管理员可查看后台数据");
    const qStr = String(b.query || "").trim().toLowerCase();
    const uFlt = b.userFilter || "all";
    const demoUsers = ["member", "guest2", "guest3", "donor", "both", "admin"].map(
      (u) => {
        const p = demoProfile(u);
        return {
          uid: u,
          name: p.name,
          username: p.username,
          nick: p.nick,
          avatar: null,
          online: u === who,
          banned: !!bans[u],
          banReason: bans[u]?.reason || "",
          winsTotal: rounds.filter((r) => r.winners[u]).length,
          winsToday: history(u, now()).today,
          donatedKeys:
            inventory.filter((v) => v.donor === u && !v.reheated).length +
            rounds
              .filter((r) => !r.reheated && r.status !== "withdrawn")
              .reduce(
                (n, r) =>
                  n +
                  (r.status === "settled"
                    ? (r.awarded || []).filter((a) => a.donor === u).length
                    : r.owners.filter((o) => o === u).length),
                0,
              ),
          inventoryCount: inventory.filter((v) => v.donor === u).length,
          flagged: reviews.some((rv) => rv.uid === u && rv.status !== "released"),
          createdAt: now(),
        };
      },
    );
    const invalidKeys = rounds.reduce(
      (n, r) =>
        n + Object.values(r.feedbacks).filter((v) => v === "invalid").length,
      0,
    );
    const byNet = new Map();
    for (const sg of demoSignals) {
      if (!byNet.has(sg.net)) byNet.set(sg.net, []);
      byNet.get(sg.net).push(sg);
    }
    const clusters = [...byNet.entries()]
      .map(([net, list]) => {
        const uids = [...new Set(list.map((s) => s.uid))];
        if (uids.length < 2) return null;
        const pids = [...new Set(list.map((s) => s.pool))];
        const agents = new Set(list.map((s) => s.agent));
        return {
          netTag: "#" + net.slice(0, 6),
          usersCount: uids.length,
          poolsCount: pids.length,
          sameDevice: agents.size <= 1,
          lastAt: Math.max(...list.map((s) => s.at)),
          members: uids.map((u) => ({
            uid: u,
            name: demoProfile(u).name,
            username: demoProfile(u).username,
            nick: demoProfile(u).nick,
            avatar: null,
            winsTotal: rounds.filter((r) => r.winners[u]).length,
            banned: !!bans[u],
          })),
          pools: pids
            .map((pid) => rounds.find((r) => r.id === pid))
            .filter(Boolean)
            .map((r) => ({ id: r.id, title: r.title, status: r.status })),
        };
      })
      .filter(Boolean);
    return {
      overview: {
        onlineSessions: who ? 1 : 0,
        totalUsers: demoUsers.length,
        openPools: rounds.filter(
          (r) =>
            ["open", "scheduled", "paused"].includes(r.status) && !r.frozen,
        ).length,
        unreadNotices: 0,
        openSuggestions: suggestions.filter((s) => s.status !== "done").length,
        bannedUsers: Object.keys(bans).length,
        invalidKeys,
        clustersCount: clusters.length,
      },
      users: demoUsers.filter((u) => {
        if (uFlt === "online" && !u.online) return false;
        if (uFlt === "banned" && !u.banned) return false;
        if (uFlt === "flagged" && !u.flagged) return false;
        if (!matchUserSearch(u.uid, qStr)) return false;
        return true;
      }),
      logs: auditLogs.slice(0, 50),
      suggestions: [...suggestions].sort(
        (a, b) => Number(b.status !== "done") - Number(a.status !== "done") || b.at - a.at,
      ),
      recentComments: messages
        .slice(-50)
        .reverse()
        .map((v) => ({
          id: v.id,
          pool: v.pool,
          poolTitle: rounds.find((r) => r.id === v.pool)?.title || v.pool,
          uid: v.by,
          authorName: demoProfile(v.by).name,
          authorUsername: demoProfile(v.by).username,
          body: v.body,
          share: !!v.share,
          anon: !!v.anon,
          pinned: !!v.pinned,
          hidden: !!v.hidden,
          at: v.at,
        })),
      notices: [],
      clusters,
    };
  }
  const allLedgerItems = () => {
    const items = [];
    for (const r of rounds) {
      if (r.status === "settled") {
        for (const a of r.awarded || []) {
          const rv = findReview(r.id, a.winner);
          items.push({
            id: a.id,
            pool: r.id,
            poolTitle: r.title,
            poolStatus: r.status,
            slot: a.slot,
            donor: a.donor,
            donorName: demoProfile(a.donor).name,
            donorUsername: demoProfile(a.donor).username,
            donorAvatar: null,
            winner: a.winner,
            winnerName: demoProfile(a.winner).name,
            winnerUsername: demoProfile(a.winner).username,
            winnerAvatar: null,
            firstView: r.seen[a.winner] ? r.closed_at : null,
            feedback: r.feedbacks[a.winner] || null,
            review: rv?.status || null,
            reviewReason: rv?.reason || "",
            closedAt: r.closed_at || null,
            drawAt: r.draw_at || null,
            winActive: !clearedWins.has(r.id + ":" + a.winner),
            reheated: Boolean(r.reheatedMap?.[a.winner]),
            reheatToPool:
              r.reheatedTo?.[a.winner] &&
              rounds.some((p2) => p2.id === r.reheatedTo[a.winner])
                ? r.reheatedTo[a.winner]
                : null,
            isReheatPool: Boolean(r.reheated),
            ...describeCode(a.code),
          });
        }
      } else if (r.status !== "withdrawn") {
        r.codes.forEach((code, idx) => {
          items.push({
            id: r.id + "-s" + (idx + 1),
            pool: r.id,
            poolTitle: r.title,
            poolStatus: r.status,
            slot: idx + 1,
            donor: r.owners[idx],
            donorName: demoProfile(r.owners[idx]).name,
            donorUsername: demoProfile(r.owners[idx]).username,
            donorAvatar: null,
            winner: null,
            winnerName: "",
            winnerUsername: "",
            winnerAvatar: null,
            firstView: null,
            feedback: null,
            review: null,
            reviewReason: "",
            closedAt: null,
            drawAt: r.draw_at || null,
            winActive: false,
            reheated: false,
            reheatToPool: null,
            isReheatPool: Boolean(r.reheated),
            ...describeCode(code),
          });
        });
      }
    }
    for (const v of inventory) {
      items.push({
        id: v.id,
        pool: null,
        poolTitle: null,
        poolStatus: null,
        slot: null,
        donor: v.donor,
        donorName: demoProfile(v.donor).name,
        donorUsername: demoProfile(v.donor).username,
        donorAvatar: null,
        winner: null,
        winnerName: "",
        winnerUsername: "",
        winnerAvatar: null,
        firstView: null,
        feedback: null,
        review: null,
        reviewReason: "",
        closedAt: null,
        drawAt: null,
        winActive: false,
        ...describeCode(v.code),
      });
    }
    return items;
  };
  if (act === "admin_ledger") {
    if (who !== "admin") fail("仅管理员可查看发放台账");
    const page = Number(b.page || 0);
    const side = b.side || "all";
    const st = b.status || "all";
    const qStr = String(b.query || "").trim().toLowerCase();
    const targetWho = String(b.who || "").trim();
    const filtered = allLedgerItems().filter((it) => {
      if (targetWho) {
        if (side === "winner" && it.winner !== targetWho) return false;
        if (side === "donor" && it.donor !== targetWho) return false;
        if (side === "all" && it.donor !== targetWho && it.winner !== targetWho)
          return false;
      } else if (side === "winner" && !it.winner) {
        return false;
      }
      if (qStr) {
        const poolHit = [it.poolTitle, it.pool].some((v) =>
          String(v || "").toLowerCase().includes(qStr),
        );
        const userHit =
          side === "winner"
            ? it.winner && matchUserSearch(it.winner, qStr)
            : side === "donor"
              ? it.donor && matchUserSearch(it.donor, qStr)
              : (it.donor && matchUserSearch(it.donor, qStr)) ||
                (it.winner && matchUserSearch(it.winner, qStr));
        if (!poolHit && !userHit) return false;
      }
      if (st === "unclaimed" && !(it.winner && !it.firstView && !it.reheated))
        return false;
      if (st === "claimed" && !(it.winner && it.firstView)) return false;
      if (st === "invalid" && it.feedback !== "invalid") return false;
      if (st === "held" && !["held", "appeal", "watch"].includes(it.review))
        return false;
      if (st === "queued" && !(it.pool && !it.winner)) return false;
      if (st === "returned" && !(it.pool === null && !it.winner)) return false;
      return true;
    });
    const slice = filtered.slice(page * 50, page * 50 + 50);
    return {
      total: filtered.length,
      page,
      hasMore: filtered.length > (page + 1) * 50,
      items: slice,
    };
  }
  if (act === "admin_pool") {
    if (who !== "admin") fail("仅管理员可查看场次详情");
    if (!x) fail("场次不存在或已删除");
    const rosterMap = new Map();
    if (x.kind === "tea") {
      for (const o of x.owners) rosterMap.set(o, (rosterMap.get(o) || 0) + 1);
    }
    const roster =
      x.kind === "tea"
        ? [...rosterMap.entries()].map(([u, n]) => ({
            uid: u,
            alias: demoProfile(u).name,
            realName: demoProfile(u).name,
            username: demoProfile(u).username,
            avatar: null,
            n,
          }))
        : null;
    const vault = allLedgerItems().filter((it) => it.pool === x.id);
    const poolSigs = demoSignals.filter((sg) => sg.pool === x.id);
    const netCount = new Map();
    for (const sg of poolSigs)
      netCount.set(sg.net, (netCount.get(sg.net) || 0) + 1);
    return {
      pool: {
        ...Object.fromEntries(
          Object.entries(x).filter(([k]) => !["codes", "winners"].includes(k)),
        ),
        fromPool:
          x.fromPool && rounds.some((p0) => p0.id === x.fromPool)
            ? x.fromPool
            : null,
        donor: x.author,
        donorName: demoProfile(x.author).name,
        donorUsername: demoProfile(x.author).username,
        donorAvatar: null,
        ...(x.reheatedBy
          ? {
              reheaterName: demoProfile(x.reheatedBy).name,
              reheaterUsername: demoProfile(x.reheatedBy).username,
              reheaterAvatar: null,
            }
          : {}),
        current_count: Object.keys(x.tickets).length,
        roster,
        canKick:
          ["open", "scheduled", "paused"].includes(x.status) &&
          !x.frozen &&
          now() < x.draw_at,
      },
      tickets: Object.keys(x.tickets).map((u) => {
        const rv = findReview(x.id, u);
        const sg = poolSigs.find((s) => s.uid === u);
        const sharedNetCount = sg ? netCount.get(sg.net) || 1 : 1;
        return {
          uid: u,
          name: demoProfile(u).name,
          username: demoProfile(u).username,
          nick: demoProfile(u).nick,
          avatar: null,
          joinedAt: x.ticketAt?.[u] || x.opens_at,
          answer: x.answers[u] || "",
          review: rv?.status || null,
          reviewReason: rv?.reason || "",
          banned: !!bans[u],
          won: !!x.winners[u],
          netTag: sharedNetCount >= 2 ? "#" + sg.net.slice(0, 6) : "",
          sharedNetCount,
        };
      }),
      vault,
      unassignedCount: x.unassignedCount || 0,
    };
  }
  if (act === "admin_edit_pool") {
    if (who !== "admin") fail("仅管理员可编辑场次");
    if (!x) fail("场次不存在或已删除");
    if (x.status === "withdrawn") fail("已撤回的场次不可编辑");
    const isTea = x.kind === "tea";
    const isActive = ["review", "scheduled", "open", "paused"].includes(x.status);
    if (
      b.baseTitle !== undefined ||
      b.expireLabel !== undefined ||
      b.modelItems !== undefined
    ) {
      x.baseTitle = String(b.baseTitle || x.baseTitle).trim().slice(0, 30);
      x.expireLabel = String(b.expireLabel ?? x.expireLabel).trim().slice(0, 32);
      if (Array.isArray(b.modelItems)) {
        x.modelItems = b.modelItems
          .map((m) => ({
            model: String(m?.model || "").trim().slice(0, 24),
            usage: String(m?.usage || "").trim().slice(0, 24),
          }))
          .filter((m) => m.model)
          .slice(0, 6);
      }
      const summary = (x.modelItems || [])
        .map((m) => (m.usage ? m.model + " " + m.usage : m.model))
        .join(" / ");
      x.title = [x.baseTitle, summary, x.expireLabel].filter(Boolean).join(" · ");
    }
    if (b.note !== undefined) x.note = String(b.note || "").trim().slice(0, 200);
    if (!isTea) {
      if (b.alias !== undefined) {
        const al = String(b.alias || "").trim().slice(0, 24);
        if (al && al !== (x.alias || "")) {
          x.alias = al;
          if (!["暖心蛋妈妈", "社区赠蛋"].includes(al)) x.named = true;
        }
      }
      if (b.comments !== undefined) {
        x.comments = !!b.comments;
        if (!x.comments) x.screen = false;
      }
      if (b.screen !== undefined) x.screen = !!b.screen && !!x.comments;
      if (b.honor !== undefined) x.honor = !!b.honor;
    }
    if (isActive) {
      if (!isTea && b.question !== undefined)
        x.question = String(b.question || "").trim().slice(0, 80);
      const curCount = Object.keys(x.tickets).length;
      let nextMax = x.max_participants;
      if (b.maxParticipants !== undefined && b.maxParticipants !== "") {
        const floor = Math.max(x.key_count, curCount);
        const v = Number(b.maxParticipants);
        if (!Number.isInteger(v) || v < floor || v > 5000)
          fail(`人数上限需在 ${floor}–5000 之间`);
        nextMax = v;
      }
      let nextFull = x.full_action;
      if (b.fullAction !== undefined) {
        nextFull = b.fullAction === "draw" ? "draw" : "lock";
      }
      if (nextFull === "draw" && curCount >= nextMax && x.status !== "review")
        fail("当前人数已满，请先调高人数上限或直接点「立即开奖」");
      let nextOpens = b.opensAt ? Number(b.opensAt) : x.opens_at;
      let nextDraw = b.drawAt ? Number(b.drawAt) : x.draw_at;
      if (nextOpens !== x.opens_at || nextDraw !== x.draw_at) {
        const dur = nextDraw - nextOpens;
        if (dur < 60000 || dur > 86400000)
          fail("开奖时间与开放时间间隔需在 1 分钟到 24 小时之间");
        if (x.status !== "review" && nextDraw <= now() + 5000)
          fail("开奖时间需晚于当前时间，如需立即开奖请点「立即开奖」");
      }
      x.max_participants = nextMax;
      x.full_action = nextFull;
      x.opens_at = nextOpens;
      x.draw_at = nextDraw;
      if (isTea && x.status === "review" && x.autoTeaAt && b.opensAt) {
        x.autoTeaAt = nextOpens;
      }
    }
    logAudit("edit_pool", x.id, "offline");
    return ok("场次配置已保存");
  }
  if (act === "kick_ticket") {
    if (who !== "admin") fail("仅管理员可踢出报名队列");
    const target = String(b.who || "").trim();
    if (
      !x ||
      !(target in x.tickets) ||
      !["open", "scheduled", "paused"].includes(x.status) ||
      x.frozen ||
      now() >= x.draw_at
    )
      fail("无法踢出：场次已封盘、冻结或该成员未报名");
    delete x.tickets[target];
    delete x.answers[target];
    logAudit("kick_ticket", x.id, target);
    return ok("已将该成员移出本场队列，名额已释放");
  }
  if (act === "admin_user") {
    if (who !== "admin") fail("仅管理员可查看成员画像");
    const u = String(b.who || b.id || "").trim();
    if (!u) fail("缺少成员 UID");
    const rCfg = getRules();
    const h = history(u, now());
    const cooldownEnd =
      h.last && rCfg.cooldown > 0 ? h.last + rCfg.cooldown * 60000 : 0;
    const ledger = allLedgerItems();
    const prof = demoProfile(u);
    return {
      profile: {
        uid: u,
        exists: true,
        name: prof.name,
        username: prof.username,
        nick: prof.nick,
        avatar: null,
        online: u === who,
        sessionCount: u === who ? 1 : 0,
        banned: !!bans[u],
        banReason: bans[u]?.reason || "",
        bannedAt: bans[u]?.at || null,
        createdAt: now(),
        winsTotal: rounds.filter((r) => r.winners[u]).length,
        winsToday: h.today,
        dailyLimit: rCfg.dailyLimit,
        lastWinAt: h.last,
        cooldownEnd,
        inCooldown: cooldownEnd > now(),
        donatedTotal:
          inventory.filter((v) => v.donor === u && !v.reheated).length +
          rounds
            .filter((r) => !r.reheated && r.status !== "withdrawn")
            .reduce(
              (n, r) =>
                n +
                (r.status === "settled"
                  ? (r.awarded || []).filter((a) => a.donor === u).length
                  : r.owners.filter((o) => o === u).length),
              0,
            ),
        inventoryCount: inventory.filter((v) => v.donor === u).length,
      },
      participations: rounds
        .filter((r) => u in r.tickets)
        .map((r) => ({
          pool: r.id,
          title: r.title,
          status: r.status,
          kind: r.kind,
          joinedAt: r.ticketAt?.[u] || r.opens_at,
          drawAt: r.draw_at,
          closedAt: r.closed_at || null,
          donor: r.author,
          donorName: demoProfile(r.author).name,
          donorUsername: demoProfile(r.author).username,
          answer: r.answers[u] || "",
          won: !!r.winners[u],
          claimed: !!r.seen[u],
          feedback: r.feedbacks[u] || null,
          canKick:
            ["open", "scheduled", "paused"].includes(r.status) &&
            !r.frozen &&
            now() < r.draw_at,
        })),
      wonKeys: ledger.filter((it) => it.winner === u),
      donatedFlows: ledger.filter((it) => it.donor === u && it.pool),
      inventory: inventory
        .filter((v) => v.donor === u)
        .map((v) => ({ id: v.id, ...describeCode(v.code) })),
      relatedAccounts: (() => {
        const mySigs = demoSignals.filter((sg) => sg.uid === u);
        const myNets = new Set(mySigs.map((sg) => sg.net));
        const myPools = new Set(mySigs.map((sg) => sg.pool));
        const myAgents = new Set(mySigs.map((sg) => sg.agent));
        const peers = new Map();
        for (const sg of demoSignals) {
          if (sg.uid === u || !myNets.has(sg.net)) continue;
          if (!peers.has(sg.uid)) {
            peers.set(sg.uid, {
              pools: new Set(),
              overlap: new Set(),
              nets: new Set(),
              sameDev: new Set(),
              lastAt: 0,
            });
          }
          const rec = peers.get(sg.uid);
          rec.pools.add(sg.pool);
          if (myPools.has(sg.pool)) rec.overlap.add(sg.pool);
          rec.nets.add(sg.net);
          if (myAgents.has(sg.agent)) rec.sameDev.add(sg.pool);
          rec.lastAt = Math.max(rec.lastAt, sg.at);
        }
        return [...peers.entries()].map(([peerUid, rec]) => ({
          uid: peerUid,
          name: demoProfile(peerUid).name,
          username: demoProfile(peerUid).username,
          avatar: null,
          banned: !!bans[peerUid],
          winsTotal: rounds.filter((r) => r.winners[peerUid]).length,
          sharedPools: rec.pools.size,
          overlapPools: rec.overlap.size,
          sharedNets: rec.nets.size,
          sameDeviceHits: rec.sameDev.size,
          lastAt: rec.lastAt,
          pools: [...rec.pools].map((pid) => ({
            id: pid,
            title: rounds.find((r) => r.id === pid)?.title || pid,
          })),
        }));
      })(),
      reviews: reviews
        .filter((rv) => rv.uid === u)
        .map((rv) => ({
          ...rv,
          poolTitle: rounds.find((r) => r.id === rv.pool)?.title || rv.pool,
        })),
    };
  }
  if (act === "ban_user") {
    if (who !== "admin") fail("仅管理员可拉黑成员");
    const target = String(b.who || "").trim();
    if (!target || target === "admin") fail("不能拉黑自己或管理员账号");
    const reason = String(b.reason || "").trim() || "管理员限制参与";
    bans[target] = { reason, at: now() };
    if (b.holdUnclaimed) {
      for (const r of rounds) {
        if (r.winners[target] && !r.seen[target]) {
          const ex = findReview(r.id, target);
          if (ex) {
            ex.status = "held";
            ex.reason = "封禁并暂缓：" + reason;
            ex.at = now();
          } else {
            reviews.unshift({
              uid: target,
              pool: r.id,
              status: "held",
              reason: "封禁并暂缓：" + reason,
              at: now(),
            });
          }
        }
      }
    }
    logAudit("ban_user", target, reason);
    return ok(
      b.holdUnclaimed
        ? "已拉黑该成员、强制下线并暂缓其全部未领取奖品"
        : "已拉黑该成员并强制下线",
    );
  }
  if (act === "unban_user") {
    if (who !== "admin") fail("仅管理员可解除拉黑");
    const target = String(b.who || "").trim();
    delete bans[target];
    logAudit("unban_user", target, "");
    return ok("已解除该成员的站内拉黑");
  }
  if (act === "clear_win") {
    if (who !== "admin") fail("仅管理员可撤销冷却计数");
    const scope = b.scope || "one";
    let cleared = 0;
    if (scope === "one") {
      if (x?.winners[b.who] && !clearedWins.has(x.id + ":" + b.who)) {
        clearedWins.add(x.id + ":" + b.who);
        cleared = 1;
      }
    } else if (scope === "user") {
      for (const r of rounds) {
        if (r.winners[b.who] && !clearedWins.has(r.id + ":" + b.who)) {
          clearedWins.add(r.id + ":" + b.who);
          cleared++;
        }
      }
    } else if (scope === "pool" && x) {
      for (const u of Object.keys(x.winners)) {
        if (!clearedWins.has(x.id + ":" + u)) {
          clearedWins.add(x.id + ":" + u);
          cleared++;
        }
      }
    } else if (scope === "pool_invalid" && x) {
      for (const u of Object.keys(x.winners)) {
        if (x.feedbacks[u] === "invalid" && !clearedWins.has(x.id + ":" + u)) {
          clearedWins.add(x.id + ":" + u);
          cleared++;
        }
      }
    }
    logAudit("clear_win", b.id || b.who || "", scope + ":" + cleared);
    return {
      cleared,
      msg: cleared
        ? `已撤销 ${cleared} 条中奖冷却/今日额度记录`
        : "没有需要撤销的冷却或今日计数记录",
    };
  }
  if (act === "admin_del_inv") {
    if (who !== "admin") fail("仅管理员可代清库存");
    const target = String(b.who || "").trim();
    const idSet = new Set(Array.isArray(b.ids) ? b.ids : b.id ? [b.id] : []);
    let removed = 0;
    for (let i = inventory.length - 1; i >= 0; i--) {
      if (inventory[i].donor === target && idSet.has(inventory[i].id)) {
        inventory.splice(i, 1);
        removed++;
      }
    }
    if (!removed) fail("未找到可清理的未发出库存");
    logAudit("admin_del_inv", target, "count:" + removed);
    return ok(`已代为清理 ${removed} 枚未发出库存`);
  }
  if (act === "admin_logs") {
    if (who !== "admin") fail("仅管理员可检索审计日志");
    const page = Number(b.page || 0);
    const kind = b.kind || "all";
    const qStr = String(b.query || "").trim().toLowerCase();
    const list = auditLogs.filter((l) => {
      if (kind !== "all" && l.kind !== kind) return false;
      if (
        qStr &&
        !matchUserSearch(l.actor, qStr) &&
        ![l.actorName, l.target, l.detail, l.kind].some((v) =>
          String(v || "").toLowerCase().includes(qStr),
        )
      )
        return false;
      return true;
    });
    return {
      page,
      hasMore: list.length > (page + 1) * 50,
      items: list.slice(page * 50, page * 50 + 50),
    };
  }
  if (act === "admin_comments") {
    if (who !== "admin") fail("仅管理员可检索留言");
    const page = Number(b.page || 0);
    const flt = b.filter || "all";
    const qStr = String(b.query || "").trim().toLowerCase();
    const list = [...messages]
      .reverse()
      .map((v) => ({
        id: v.id,
        pool: v.pool,
        poolTitle: rounds.find((r) => r.id === v.pool)?.title || v.pool,
        uid: v.by,
        authorName: demoProfile(v.by).name,
        authorUsername: demoProfile(v.by).username,
        body: v.body,
        share: !!v.share,
        anon: !!v.anon,
        pinned: !!v.pinned,
        hidden: !!v.hidden,
        at: v.at,
      }))
      .filter((c) => {
        if (flt === "visible" && c.hidden) return false;
        if (flt === "share" && (c.hidden || !c.share)) return false;
        if (flt === "hidden" && !c.hidden) return false;
        if (
          qStr &&
          !matchUserSearch(c.uid, qStr) &&
          ![c.body, c.poolTitle, c.authorName].some((v) =>
            String(v || "").toLowerCase().includes(qStr),
          )
        )
          return false;
        return true;
      });
    return {
      page,
      hasMore: list.length > (page + 1) * 50,
      items: list.slice(page * 50, page * 50 + 50),
    };
  }
  if (act === "hold" || act === "release" || act === "appeal") {
    const target = act === "appeal" ? who : String(b.who || "").trim();
    if (act !== "appeal" && who !== "admin") fail("仅管理员可操作");
    if (!x || !target) fail("缺少场次或成员");
    const reason = String(b.reason || "").trim() || "申请核对";
    const nextStatus = { hold: "held", appeal: "appeal", release: "released" }[
      act
    ];
    let rv = findReview(x.id, target);
    if (act === "hold") {
      if (!rv && !x.winners[target]) fail("未找到该成员在本场的中奖记录");
      if (rv) {
        rv.status = "held";
        rv.reason = reason;
        rv.at = now();
      } else {
        reviews.unshift({
          uid: target,
          pool: x.id,
          status: "held",
          reason,
          at: now(),
        });
      }
    } else {
      if (!rv) fail("无待处理复核记录");
      rv.status = nextStatus;
      rv.reason = reason;
      rv.at = now();
    }
    logAudit(act, x.id, target + " · " + reason);
    return ok("已更新复核状态");
  }
  if (act === "suggest") {
    if (!who) fail("请先切换身份");
    if (bans[who]) fail("账号已被管理员限制参与，如有疑问请联系管理员");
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
    if (!x || x.frozen || !["scheduled", "open", "paused"].includes(x.status))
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
    if (bans[who]) fail("账号已被管理员限制参与，如有疑问请联系管理员");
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

    const releaseMode = ["hold", "now", "schedule"].includes(b.releaseMode)
      ? b.releaseMode
      : b.kind === "tea"
        ? "now"
        : "hold";
    const nowTs = now();
    const rawWhen = b.when ? Number(b.when) : 0;
    if (
      rawWhen &&
      (!Number.isFinite(rawWhen) || rawWhen > nowTs + 30 * 86400000)
    )
      fail("排期时间无效，仅支持 30 天内");
    if (releaseMode === "schedule" && (!rawWhen || rawWhen <= nowTs))
      fail("定时放出时间需晚于当前时间");
    const baseStart =
      releaseMode === "schedule"
        ? rawWhen
        : releaseMode === "now"
          ? nowTs
          : Math.max(nowTs, rawWhen || 0);
    const direct = releaseMode === "now" && b.kind === "tea";
    const scheduleShort =
      b.kind !== "tea" &&
      (releaseMode === "now" || releaseMode === "schedule");
    const scheduleTea = b.kind === "tea" && releaseMode === "schedule";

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
          initStatus: scheduleShort ? "scheduled" : "review",
          hideUntilOpen:
            releaseMode === "schedule" &&
            b.kind !== "tea" &&
            Boolean(b.hideUntilOpen),
          autoTeaAt: scheduleTea ? baseStart : 0,
          when: baseStart + i * minutes * 60000,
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
        : releaseMode === "schedule"
          ? "已设好定时，到点将自动放出"
          : releaseMode === "now"
            ? "已放出并开放报名"
            : "已存入鸡蛋留存处，可随时放出或设定时",
    );
  }
  if (act === "reheat") {
    if (!who) fail("请先切换身份");
    if (bans[who]) fail("账号已被管理员限制参与，如有疑问请联系管理员");
    if (!x || x.status !== "settled" || !x.winners[who])
      fail("未找到可回锅的中奖记录");
    if (x.feedbacks[who] === "invalid") fail("已标记失效的 Key 不能回锅");
    const rv = findReview(x.id, who);
    if (rv && ["held", "appeal"].includes(rv.status))
      fail("当前奖品处于风控暂缓状态，暂不可回锅");
    x.reheatedMap ??= {};
    x.reheatedAnon ??= {};
    x.reheatedTo ??= {};
    if (x.reheatedMap[who]) fail("这枚蛋已经回锅过了");
    const awardedEntry = (x.awarded || []).find((a) => a.winner === who);
    const origDonor = awardedEntry?.donor || x.author;
    const code = awardedEntry?.code || x.winners[who];
    const kind = b.kind === "normal" ? "normal" : "flash";
    const rCfg = getRules();
    const dur = (kind === "flash" ? rCfg.flashMin : rCfg.normalMin) * 60000;
    const start = now();
    const isFromTea = x.kind === "tea";
    const baseTitle =
      x.baseTitle &&
      !["茶叶蛋共享池", "闪电池", "常规池"].includes(x.baseTitle)
        ? x.baseTitle
        : kind === "flash"
          ? "闪电池"
          : "常规池";
    const modelItems = Array.isArray(x.modelItems) ? x.modelItems : [];
    const expireLabel = x.expireLabel || "";
    const itemSummary = modelItems
      .map((m) => (m.usage ? m.model + " " + m.usage : m.model))
      .join(" / ");
    const title = [baseTitle, itemSummary, expireLabel]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 130);
    const anon = Boolean(b.anon);
    const reheatByName = anon ? "" : demoProfile(who).name;
    const reheatNote =
      String(b.note || "").trim().slice(0, 120) ||
      (!x.seen[who] ? "未拆封直接回锅" : "吃不完放回锅里");
    const donorIdx = x.owners.indexOf(origDonor);
    const origAlias =
      isFromTea && donorIdx >= 0
        ? x.names[donorIdx] || "暖心蛋妈妈"
        : x.alias || "暖心蛋妈妈";
    const newId = "r" + ++id;
    x.reheatedMap[who] = true;
    x.reheatedAnon[who] = anon;
    x.reheatedTo[who] = newId;
    rounds.unshift({
      id: newId,
      author: origDonor,
      title,
      baseTitle,
      modelItems,
      expireLabel,
      shares: 1,
      rawKeyCount: 1,
      kind,
      duration_preset: kind,
      codes: [code],
      owners: [origDonor],
      names: [origAlias],
      key_count: 1,
      full_action: rCfg.shortFullAction,
      max_participants: rCfg.shortMult,
      units: rCfg.shortMult + " 倍",
      status: "scheduled",
      opens_at: start,
      draw_at: start + dur,
      tickets: {},
      ticketAt: {},
      answers: {},
      winners: {},
      awarded: [],
      unassignedCount: 0,
      feedbacks: {},
      seen: {},
      note: reheatNote,
      question: "",
      alias: origAlias,
      comments: isFromTea ? true : !!x.comments,
      screen: isFromTea ? true : !!x.screen,
      named: isFromTea ? false : !!x.named,
      honor: isFromTea ? false : !!x.honor,
      reheated: true,
      reheatCount: (Number(x.reheatCount) || 0) + 1,
      fromPool: x.id,
      reheatedBy: who,
      reheatAnon: anon,
      reheatByName,
    });
    logAudit("reheat", x.id, newId);
    return ok(
      `已作为${kind === "flash" ? "闪电池" : "常规池"}回锅放出，原蛋妈署名保留`,
    );
  }
  if (act === "join") {
    if (bans[who]) fail("账号已被管理员限制参与，如有疑问请联系管理员");
    if (x?.reheatedBy === who) fail("不能报名自己放回的回锅池");
    if (clash(x)) fail("本轮长短池互斥");
    if (
      !rights().member ||
      owns(x) ||
      !["open", "scheduled"].includes(x.status) ||
      x.frozen ||
      x.opens_at > now() ||
      settings.stop === "1" ||
      !allowed(who, now()) ||
      Object.keys(x.tickets).length >= x.max_participants
    )
      fail("当前无法报名");
    if (x.question && !b.answer) fail("请先回答问题");
    x.status = "open";
    x.tickets[who] ??= Math.random();
    x.ticketAt[who] ??= now();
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
      !["open", "scheduled", "paused"].includes(x.status) ||
      x.frozen ||
      now() >= x.draw_at
    )
      fail("无法取消报名：场次已封盘、冻结或你未报名");
    delete x.tickets[who];
    delete x.answers[who];
    return ok("已取消报名，名额已释放");
  }
  if (act === "claim") {
    if (!x || x.status !== "settled" || !x.winners[who])
      fail("无领取权限");
    if (x.reheatedMap?.[who]) fail("这枚蛋已回锅放回奖池，无法再次查看");
    const rv = findReview(x.id, who);
    if (rv && ["held", "appeal"].includes(rv.status))
      fail("领取暂缓，可申请复核");
    x.seen[who] = true;
    return { ...unpack(x.winners[who]), msg: "演示码仅在当前页面有效" };
  }
  if (act === "feedback") {
    if (!x || !x.seen[who] || x.reheatedMap?.[who])
      fail("请先领取或该奖品已回锅");
    if (!["ok", "invalid"].includes(b.value)) fail("无效反馈");
    x.feedbacks[who] = b.value;
    if (b.value === "invalid") {
      const rv = findReview(x.id, who);
      if (!rv) {
        reviews.unshift({
          uid: who,
          pool: x.id,
          status: "watch",
          reason: "反馈失效",
          at: now(),
        });
      } else if (rv.status === "released") {
        rv.status = "watch";
        rv.reason = "反馈失效";
        rv.at = now();
      }
    }
  } else if (act === "comment") {
    if (bans[who]) fail("账号已被管理员限制参与，如有疑问请联系管理员");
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
      anon: !!b.anon,
      pinned: false,
    });
    return ok("感谢已送达");
  } else if (act === "pin") m.pinned = !m.pinned;
  else if (act === "like") {
    if (bans[who]) fail("账号已被管理员限制参与，如有疑问请联系管理员");
    if (!m.likes.includes(who)) m.likes.push(who);
  } else if (act === "hide") {
    if (b.restore === true && who === "admin") {
      m.hidden = false;
      logAudit("restore_comment", m.pool, m.id);
      return ok("留言已恢复显示");
    }
    m.hidden = true;
    m.share = false;
    if (who === "admin") logAudit("hide_comment", m.pool, m.id);
  } else if (act === "unshare") m.share = who === "admin" && b.share === true;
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
    if (x.reheated && x.fromPool) {
      const src = rounds.find((r) => r.id === x.fromPool);
      if (src?.reheatedTo) {
        for (const [wUid, toId] of Object.entries(src.reheatedTo)) {
          if (toId === x.id) {
            delete src.reheatedTo[wUid];
            if (x.status !== "settled") {
              delete src.reheatedMap?.[wUid];
              delete src.reheatedAnon?.[wUid];
            }
          }
        }
      }
    }
    rounds.splice(rounds.indexOf(x), 1);
    for (let i = messages.length - 1; i >= 0; i--)
      if (messages[i].pool === x.id) messages.splice(i, 1);
    for (let i = reviews.length - 1; i >= 0; i--)
      if (reviews[i].pool === x.id) reviews.splice(i, 1);
    for (let i = demoSignals.length - 1; i >= 0; i--)
      if (demoSignals[i].pool === x.id) demoSignals.splice(i, 1);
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
    if (!manager()) fail("仅管理员可修改站点设置");
    if (b.name === "playlist")
      fail("离线体验不连接外部音源，请在唱片机选择本地音频");
    if (b.name === "winner_display") {
      const next = b.value === "nest" ? "nest" : "list";
      settings.winner_display = next;
      logAudit("setting", b.name, next);
      return ok(next === "nest" ? "已开启鸡窝展示" : "已关闭鸡窝，使用常规列表");
    }
    if (b.name === "preset_copy_enabled") {
      const next = b.value === "1" ? "1" : "0";
      settings.preset_copy_enabled = next;
      logAudit("setting", b.name);
      return ok(next === "1" ? "留言嘴替已开启" : "留言嘴替已关闭");
    }
    if (b.name === "preset_copy_bank") {
      const cleaned = normalizePresetBankText(b.value);
      if (cleaned.length > PRESET_BANK_MAX_LEN)
        fail(`不能超过 ${PRESET_BANK_MAX_LEN} 字`);
      settings.preset_copy_bank = cleaned;
      logAudit("setting", b.name);
      const count = parsePresetBank(cleaned).length;
      return ok(count > 0 ? `已保存 ${count} 条` : "已清空");
    }
    settings[b.name] = b.value;
    logAudit("setting", b.name);
  } else if (act === "brand")
    Object.assign(settings, {
      title: b.title,
      banner: b.banner,
      notice: b.notice,
    });
  else if (act === "approve") {
    if (!x || !(who === "admin" || owns(x)))
      fail("仅管理员或投蛋人可放出");
    const curNow = now();
    const hasWhen =
      b.when !== undefined && b.when !== null && b.when !== "" && b.when !== 0;
    const reqWhen = hasWhen ? Number(b.when) : 0;
    if (hasWhen) {
      if (!Number.isFinite(reqWhen) || reqWhen <= curNow)
        fail("定时放出时间需晚于当前时间");
      if (reqWhen > curNow + 30 * 86400000)
        fail("排期时间无效，仅支持 30 天内");
    }
    if (x.kind === "tea") {
      if (x.status !== "review") fail("该场次已放出");
      if (hasWhen) {
        x.opens_at = reqWhen;
        x.draw_at = reqWhen + getRules().teaMin * 60000;
        x.autoTeaAt = reqWhen;
        delete x.autoTeaNote;
        logAudit("schedule", x.id, String(reqWhen));
        return ok("已设好定时，到点将自动放入茶叶蛋共享池");
      }
      delete x.autoTeaAt;
      delete x.autoTeaNote;
      publish(x);
      return ok("已加入共享池");
    }
    const unopened =
      x.status === "scheduled" &&
      curNow < x.opens_at &&
      Object.keys(x.tickets).length === 0;
    if (x.status !== "review" && !unopened)
      fail("场次已开放，无法重新排期");
    const d = x.draw_at - x.opens_at;
    x.opens_at = hasWhen ? reqWhen : curNow;
    x.draw_at = x.opens_at + d;
    x.neverOpened = false;
    x.hideUntilOpen = hasWhen
      ? b.hideUntilOpen !== undefined
        ? Boolean(b.hideUntilOpen)
        : Boolean(x.hideUntilOpen)
      : false;
    x.status = "scheduled";
    logAudit(x.opens_at > curNow ? "schedule" : "approve", x.id);
    return ok(
      x.opens_at > curNow ? "已设好定时，到点自动开放" : "已放出并开放报名",
    );
  } else if (act === "unschedule") {
    if (!x || !(who === "admin" || owns(x)))
      fail("仅管理员或投蛋人可取消定时");
    const curNow = now();
    const canShort =
      x.kind !== "tea" &&
      x.status === "scheduled" &&
      curNow < x.opens_at &&
      Object.keys(x.tickets).length === 0 &&
      !x.frozen;
    const canTea = x.kind === "tea" && x.status === "review" && Boolean(x.autoTeaAt);
    if (!canShort && !canTea) fail("场次已开放或无法取消定时");
    x.status = "review";
    x.hideUntilOpen = false;
    delete x.autoTeaAt;
    delete x.autoTeaNote;
    logAudit("unschedule", x.id);
    return ok("已取消定时并退回鸡蛋留存处");
  } else if (act === "pause") x.status = "paused";
  else if (act === "resume")
    x.status = x.opens_at > now() ? "scheduled" : "open";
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
    if (
      x.status === "review" ||
      (x.status === "scheduled" && x.hideUntilOpen && now() < x.opens_at)
    ) {
      x.neverOpened = true;
    }
    x.frozen = false;
    x.status = "withdrawn";
    inventory.push(
      ...x.codes.map((code, i) => ({
        id: "i" + ++id,
        donor: x.owners[i],
        code,
        reheated: Boolean(x.reheated),
      })),
    );
  } else fail("该操作需在服务端验收");
  return ok("已保存");
}
