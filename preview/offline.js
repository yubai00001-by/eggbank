import { bundle, pack, unpack } from "../worker/bundle.js";
let who = "",
  id = 0;
const rounds = [],
  messages = [],
  inventory = [],
  profiles = {},
  auditLogs = [],
  settings = {
    cooldown: 60,
    daily_limit: 2,
    short_full_action: "lock",
    pool_mutex: "1",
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
    poolMutex: settings.pool_mutex !== "0",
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
  donor: ["donor", "both", "sponsor"].includes(who),
  admin: who === "admin",
  sponsor: who === "sponsor",
});
const manager = () =>
  who === "admin" || (who === "sponsor" && profiles.sponsor?.mode === "co");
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
  const y = rounds.find(
    (v) => v !== x && v.kind === "tea" && ["open", "paused"].includes(v.status),
  );
  if (y) {
    if (
      y.frozen ||
      y.status === "paused" ||
      x.author in y.tickets ||
      y.key_count + x.key_count > 100
    )
      fail("本轮暂停、已报名或追加后超过上限");
    for (const k of ["codes", "owners", "names"]) y[k].push(...x[k]);
    y.key_count = y.codes.length;
    label(y);
    rounds.splice(rounds.indexOf(x), 1);
  } else {
    x.status = "open";
    x.opens_at = now();
    x.draw_at = x.opens_at + 18000000;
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
    question: b.question,
    alias: b.privacy === "named" ? b.alias || "蛋妈妈" : "暖心蛋妈妈",
    comments: !!b.comments,
    screen: !!b.screen,
    named: b.privacy === "named",
    honor: !!b.honor && b.privacy === "named",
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
    sponsors: profiles.sponsor?.alias ? [profiles.sponsor.alias] : [],
    config: settings,
    showcase: live.map((x) => ({
      title: x.title,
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
    profile = profiles[who] || {},
    act = b.action,
    x = rounds.find((y) => y.id === b.id),
    m = messages.find((v) => v.id === b.mid);
  const ok = (msg) => ({ msg });
  if (act === "list")
    return {
      staff: manager(),
      settings,
      profile,
      now: now(),
      history: history(who, now()),
      cooldown: Number(settings.cooldown),
      rules: getRules(),
      garden: g,
      sponsors: g.sponsors,
      reviews: [],
      inventory: inventory.filter((v) => v.donor === who).map((v) => v.id),
      stats:
        manager() || profile.mode === "read"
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
          trusted: profiles[y.author]?.trusted,
          current_count: Object.keys(y.tickets).length,
        })),
    };
  if (act === "admin_data") {
    const qStr = String(b.query || "").trim().toLowerCase();
    const demoUsers = ["member", "guest2", "guest3", "donor", "both", "admin", "sponsor"].map(
      (u) => ({
        uid: u,
        name: u,
        avatar: null,
        trusted: !!profiles[u]?.trusted,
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
      },
      users: demoUsers.filter(
        (u) => !qStr || u.uid.includes(qStr) || u.name.includes(qStr),
      ),
      logs: auditLogs.slice(0, 50),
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
    const rCfg = getRules();
    b.minutes =
      b.kind === "tea"
        ? rCfg.teaMin
        : b.kind === "flash"
          ? rCfg.flashMin
          : rCfg.normalMin;
    if (b.kind === "tea") {
      b.fixed = rCfg.teaCap;
      b.parts = 1;
    }

    const codes = b.codes
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!codes.every((c) => c.startsWith("TEST-")))
      fail("只可输入 TEST- 开头的测试码");
    const used = inventory.filter(
      (v) => b.reuse.includes(v.id) && v.donor === who,
    );
    const info = bundle(b, fail);
    if (codes.length && !info.baseUrl) fail("请为新 Key 填写接口地址");
    if (!codes.length && Object.keys(info).length)
      fail("库存保留原配置，请清空新 Key 的说明");
    codes.forEach((c, i) => (codes[i] = pack(c, info)));
    codes.push(...used.map((v) => v.code));
    if (
      !codes.length ||
      codes.length > 500 ||
      new Set(codes.map((c) => unpack(c).plain)).size !== codes.length ||
      b.parts > codes.length ||
      (b.fixed && b.fixed < codes.length)
    )
      fail("检查重复测试码、人数和拆池数量");
    if (
      b.hours &&
      b.hours * 60 <= (b.kind === "tea" ? 300 : b.minutes) * b.parts
    )
      fail("预计超过刷新时间，请调整");

    for (let i = 0; i < b.parts; i++)
      add(
        {
          ...b,
          when:
            (b.when || now()) +
            i * (b.kind === "tea" ? 300 : b.minutes) * 60000,
          fixed: b.fixed
            ? Math.floor(b.fixed / b.parts) +
              (i >= b.parts - (b.fixed % b.parts) ? 1 : 0)
            : 0,
        },
        codes.slice(
          Math.floor((i * codes.length) / b.parts),
          Math.floor(((i + 1) * codes.length) / b.parts),
        ),
        b.direct && (profile.trusted || who === "admin") && b.kind !== "tea",
      );
    if (b.direct && (profile.trusted || who === "admin") && b.kind === "tea") {
      const z = rounds[0];
      try {
        publish(z);
      } catch (err) {
        rounds.shift();
        throw err;
      }
    }
    for (const v of used) inventory.splice(inventory.indexOf(v), 1);
    return ok(b.direct ? "已发布" : "已提交，请切换管理员审批");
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
  else if (act === "privacy")
    Object.assign(x, {
      comments: b.comments,
      screen: b.screen,
      honor: b.honor,
    });
  else if (act === "profile")
    profiles[who] = { ...profile, alias: b.alias, mode: b.mode };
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
  else if (act === "trust") {
    profiles[b.id] = { ...profiles[b.id], trusted: +b.on };
    auditLogs.unshift({
      id: "e" + ++id,
      actor: who,
      actorName: who,
      kind: "trust",
      target: b.id,
      detail: String(!!b.on),
      at: now(),
    });
  }
  else if (act === "approve") {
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
