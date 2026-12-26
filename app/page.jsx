"use client";
import Prize from "./Prize.jsx";
import Report from "./report.jsx";
import React, { useEffect, useState, useRef } from "react";
import { Farm, style } from "./farm.jsx";
import { Wall, Feed, Thread, Brand } from "./community.jsx";
const names = {
  member: "成员 A",
  guest2: "成员 B",
  guest3: "成员 C",
  donor: "投蛋妈妈",
  admin: "管理员",
  both: "双组成员",
  sponsor: "赞助妈妈",
  denied: "无组访客",
};
const fmt = (t) =>
  new Date(t).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const time = (t) =>
  [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
const kinds = { flash: "闪电池", normal: "常规池", tea: "茶叶蛋池" };
async function call(path, data) {
  if (import.meta.env.MODE === "offline" && window.bankDemo)
    return window.bankDemo(path, data);
  const res = await fetch(
    "/bank/" + path,
    data
      ? {
          method: "POST",
          headers: { "content-type": "application/json", "x-bank": "1" },
          body: JSON.stringify(data),
        }
      : {},
  );
  const x = await res.json();
  if (!res.ok) throw Error(x.error || "操作失败");
  return x;
}
export default function Page() {
  const [cfg, C] = useState({}),
    [me, U] = useState(null),
    [data, D] = useState({ rows: [] }),
    [tab, T] = useState("大厅"),
    [msg, M] = useState(""),
    [busy, B] = useState(false),
    [now, N] = useState(0),
    [role, R] = useState(""),
    [page, P] = useState(0),
    [key, K] = useState(""),
    [kind, H] = useState("normal"),
    [challenge, V] = useState(""),
    [pick, A] = useState([]),
    [ready, Y] = useState(false);
  const lock = useRef(false),
    ver = useRef(0),
    offset = useRef(0),
    widget = useRef(null);
  const mine = tab === "我的",
    local = cfg.local;
  async function load(user = me, current = page, my = mine) {
    if (!user) {
      const v = ++ver.current;
      try {
        const g = await call("garden");
        if (v === ver.current) D({ rows: [], garden: g });
      } catch (e) {
        M(e.message);
      }
      return;
    }
    const v = ++ver.current;
    try {
      const a = await call("round", {
        action: "list",
        mine: my,
        page: current,
      });
      if (v === ver.current) {
        offset.current = a.now - Date.now();
        N(a.now);
        D(a);
      }
    } catch (e) {
      if (v === ver.current) {
        M(e.message);
        if (e.message.includes("登录") || e.message.includes("会话")) {
          U(null);
          K("");
          D({ rows: [] });
        }
      }
    }
  }
  useEffect(() => {
    (async () => {
      try {
        const c = await call("config");
        C(c);
        const u = await call("me").catch(() => null);
        U(u);
        await load(u);
        if (c.local && !c.offline)
          try {
            R(sessionStorage.role || "");
          } catch {}
        M(new URLSearchParams(location.search).get("notice") || "");
        if (c.site) {
          const sc = document.createElement("script");
          sc.src =
            "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
          sc.onload = () => Y(true);
          document.head.appendChild(sc);
        }
      } catch (e) {
        M(e.message);
      }
    })();
  }, []);
  useEffect(() => {
    if (!ready) return;
    V("");
    widget.current = window.turnstile.render("#verify", {
      sitekey: cfg.site,
      action: me ? "bank" : "login",
      callback: V,
      "expired-callback": () => V(""),
    });
    return () => window.turnstile.remove(widget.current);
  }, [ready, me]);
  useEffect(() => {
    let i = setInterval(() => N(Date.now() + offset.current), 1000);
    const j = setInterval(() => {
      if (!document.hidden && !lock.current && tab !== "投蛋") load();
    }, 20000);
    return () => {
      clearInterval(i);
      clearInterval(j);
    };
  }, [me, page, tab]);
  useEffect(() => {
    if (
      !busy &&
      data.rows.some(
        (x) =>
          !x.frozen &&
          ["open", "scheduled", "paused", "closed"].includes(x.status) &&
          data.now < (x.closed_at || x.draw_at) &&
          (x.closed_at || x.draw_at) <= now,
      )
    )
      load();
  }, [now]);
  function view(t) {
    T(t);
    K("");
    P(0);
    load(me, 0, t === "我的");
  }
  async function run(action, args = {}) {
    if (lock.current) return;
    lock.current = true;
    B(true);
    M("正在处理…");
    const verify =
      !local &&
      ["join", "claim", "donate", "appeal", "comment", "login"].includes(
        action,
      );
    try {
      if (verify && !challenge) {
        document.getElementById("verify").scrollIntoView();
        throw Error("请先完成人机验证");
      }
      if (action === "quick") {
        const starter = await call("quick", {});
        const u = await call("me");
        U(u);
        R(starter.who);
        P(0);
        T("大厅");
        K("");
        await load(u, 0, false);
        M("测试池已开放，点「报名排队」即可开奖");
        return;
      }
      if (action === "reset") {
        if (confirm("清空本页演示数据？")) location.reload();
        else M("");
        return;
      }
      if (action === "login") {
        location.assign((await call("start", { challenge })).url);
        return;
      }
      if (action === "role") {
        ver.current++;
        K("");
        D({ rows: [] });
        U(null);
        A([]);
        T("大厅");
        P(0);
        R("");
        try {
          sessionStorage.removeItem("role");
        } catch {}
        await call("logout", {});
        if (!args.role) {
          M("已退出");
          await load(null);
          return;
        }
        await call("mock", args);
        const u = await call("me");
        R(args.role);
        try {
          sessionStorage.role = args.role;
        } catch {}
        U(u);
        M("已切换为" + names[args.role]);
        await load(u, 0, false);
        return;
      }
      const x = await call("round", { ...args, action, challenge });
      M(x.msg);
      K(x.plain ? x : "");
      if (action === "donate") {
        A([]);
        view("我的");
      } else await load();
      return true;
    } catch (e) {
      M(e.message || "请求未完成，请刷新检查");
    } finally {
      B(false);
      lock.current = false;
      if (verify && ready) {
        V("");
        window.turnstile.reset(widget.current);
      }
    }
  }
  function donate(ev) {
    ev.preventDefault();
    const b = Object.fromEntries(new FormData(ev.currentTarget));
    for (const k of ["minutes", "fixed", "mult", "parts"]) b[k] = Number(b[k]);
    b.when = b.when ? new Date(b.when).getTime() : 0;
    if (b.codes.trim() && !b.baseUrl.trim())
      return M("请为新 Key 填写接口地址");
    run("donate", {
      ...b,
      kind,
      parts: 1,
      minutes: kind === "tea" ? 300 : kind === "flash" ? 1 : 3,
      reuse: pick,
      comments: kind !== "tea" && !!b.comments,
    });
  }
  const g = data.garden || {};
  useEffect(() => {
    document.title =
      (g.config?.title || "激荡银行") +
      (cfg.offline ? " · 离线体验" : " · " + tab);
  }, [g.config?.title, cfg.offline, tab]);
  useEffect(() => {
    if (!msg || busy) return;
    const t = setTimeout(() => M(""), 5500);
    return () => clearTimeout(t);
  }, [msg, busy]);

  useEffect(() => {
    window.bankMusic = g.config?.playlist || "";
    window.dispatchEvent(
      new CustomEvent("bank-music", { detail: window.bankMusic }),
    );
  }, [g.config?.playlist]);
  const admin = me?.admin,
    staff = data.staff,
    history = data.history || {},
    sec = Math.ceil(((history.last || 0) + data.cooldown * 60000 - now) / 1000);
  return (
    <main>
      <style>{`
 *{box-sizing:border-box}body{margin:0;background:#fcf6df;color:#1b3a33;font:16px/1.55 system-ui}main{max-width:830px;margin:auto;padding:15px 15px 70px}
 header,article,section,dialog{background:#fffef7;border:2px solid #193b34;box-shadow:3px 4px #193b34;border-radius:14px;padding:18px;margin:15px 0;overflow-wrap:anywhere}
 header{background:#ade1d5;position:relative;overflow:hidden;padding-bottom:27px}header:after{content:'';position:absolute;bottom:0;left:0;width:100%;height:12px;background:repeating-linear-gradient(90deg,#569764 0 12px,#83ba67 12px 24px)}
 h1,h2,h3,p{margin:6px 0}h1{letter-spacing:3px}h2{font-size:21px}
 svg{float:right;width:29%;max-width:145px}small,footer{color:#476658;font-size:14px}button,input,textarea,select{font:inherit;color:inherit;border:1.6px solid;border-radius:8px;padding:8px 11px;max-width:100%}
 button{background:#ffd968;font-weight:700;cursor:pointer;margin:5px 6px 5px 0;box-shadow:1px 2px #193b34}button:disabled{opacity:.55;cursor:auto}button.lite{background:#fffdf6}button.on{color:white;background:#24654e}input:not([type=checkbox]),textarea,select{display:block;width:100%;background:#fff;margin:6px 0 13px}
 summary{cursor:pointer;font-weight:bold;margin:10px 0}nav{display:flex;flex-wrap:wrap}nav button{flex:1;white-space:nowrap}
 .toast{position:sticky;top:6px;z-index:4;background:#193b34;color:white;border-radius:9px;padding:12px;overflow-wrap:anywhere}
 .chip{background:#d8efd6;padding:4px 9px;border-radius:7px;font-size:14px;font-weight:bold}.row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}progress{width:100%;accent-color:#297b54}
 .timer{font:700 22px monospace}code{display:block;user-select:all;overflow-wrap:anywhere;padding:14px;background:#fff5c6}dialog{margin:auto;position:fixed;inset:0;z-index:10;width:min(90%,420px);height:fit-content;box-shadow:0 0 0 100vmax #17332bb0}
 `}</style>
      <style>{style}</style>
      <Farm config={g.config} />
      {!g.restricted && (
        <section
          style={{
            background: "#fff1bf",
            textAlign: "center",
            border: "3px solid #264f40",
            padding: "15px",
            boxShadow: "3px 4px #264f40",
            margin: "14px 0",
            overflowWrap: "anywhere",
          }}
        >
          <strong style={{ fontSize: 21 }}>✦ 建站妈妈特别鸣谢 ✦</strong>
          <div style={{ fontSize: 18, fontWeight: 800, color: "#864220" }}>
            {[
              ...new Set(
                [
                  ...(g.sponsors || []),
                  ...(g.config?.builders || "").split("\n"),
                ].filter(Boolean),
              ),
            ].join("　✿　")}
          </div>
          <small>感谢每一位参与建设激荡银行的妈妈，也谢谢选择匿名的你。</small>
        </section>
      )}
      <Feed items={g.feed} />
      {msg && (
        <div className="toast" role="status" onClick={() => M("")}>
          {msg}　×
        </div>
      )}
      <div id="verify" />
      {local && (
        <section className={cfg.offline && me ? "demo short" : "demo"}>
          {cfg.offline && (
            <>
              <div className="row">
                <b>离线演示 · 未联网</b>
                <button className="lite" onClick={() => run("reset")}>
                  重置
                </button>
              </div>
              {!me && (
                <>
                  <button
                    className="quick"
                    disabled={busy}
                    onClick={() => run("quick")}
                  >
                    一键体验 · 创建单人测试池
                  </button>
                  <small>
                    这是单人演示，不能多人共享。关闭即清空，正式站尚未上线。
                  </small>
                </>
              )}
            </>
          )}
          <details open={!cfg.offline}>
            <summary>切换身份 · {me ? names[role] : "访客"}</summary>
            <b>隔离验收 · {me ? names[role] || "已登录" : "请选择身份"}</b>
            <p>先选投蛋妈妈投蛋，再切管理员审核，最后用成员 A 报名。</p>
            <div className="mini">
              {Object.entries(names).map(([k, n]) => (
                <button
                  key={k}
                  disabled={busy}
                  className={role === k ? "on" : "lite"}
                  onClick={() => run("role", { role: k })}
                >
                  {n}
                </button>
              ))}
            </div>
          </details>
        </section>
      )}
      {!me ? (
        <>
          <article>
            <h2>{g.restricted ? "仅成员可见" : "社区橱窗"}</h2>
            <p>社区基础认证成员可以投蛋。有「能工智人」身份组即可报名。</p>
            {cfg.offline && (
              <small>
                手动体验可展开「切换身份」，选择投蛋妈妈、管理员或普通成员。
              </small>
            )}
            {!local && cfg.site && (
              <p>
                <small>
                  报名、投蛋、留言和查看个人抽奖记录请先完成 Discord
                  登录。未获身份组可先回社区获取。
                </small>
              </p>
            )}
            {!local && cfg.site && (
              <button onClick={() => run("login")}>Discord 登录</button>
            )}
          </article>
          {!g.restricted && (
            <>
              {g.showcase?.map((x, i) => (
                <article key={i}>
                  <b>{x.title}</b>
                  <p>
                    {x.eggs} 枚 · {x.total}/{x.cap} 人 ·{" "}
                    {x.done ? "已开奖" : fmt(x.ends) + " 开奖"}
                  </p>
                  <button
                    onClick={() =>
                      M(
                        local
                          ? "请在上方选择体验身份"
                          : "请先登录 Discord，取得能工智人身份组后报名",
                      )
                    }
                  >
                    {x.done ? "查看我的抽奖" : "报名排队"}
                  </button>
                </article>
              ))}
              <Wall g={g} />
            </>
          )}
        </>
      ) : (
        <>
          <div className="row">
            <small>
              今日已中 {history.today || 0}/2　
              {sec > 0 ? "冷却 " + time(sec) : ""}
            </small>
            <button className="lite" onClick={() => run("role")}>
              退出
            </button>
          </div>
          <nav>
            {[
              "大厅",
              "我的",
              "感谢墙",
              ...(me.donor ? ["投蛋"] : []),
              ...(admin || me.sponsor ? ["后台"] : []),
            ].map((t) => (
              <button
                className={t === tab ? "on" : "lite"}
                key={t}
                onClick={() => view(t)}
              >
                {t}
              </button>
            ))}
          </nav>
          {data.settings?.stop === "1" && (
            <p className="notice">全站暂停新报名，已入队的签仍然有效。</p>
          )}
          {tab === "感谢墙" ? (
            <Wall g={g} />
          ) : tab === "投蛋" ? (
            <article>
              <form onSubmit={donate}>
                <h2>我要投蛋</h2>
                <div>
                  {Object.entries(kinds).map(([k, v]) => (
                    <button
                      type="button"
                      className={kind === k ? "on" : "lite"}
                      key={k}
                      onClick={() => H(k)}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <p>
                  {kind === "tea"
                    ? "共享同一轮，100 个报名位，满员即开，最长 5 小时。追加不扩容、不延时。审核通过时加入当时开放的一轮。"
                    : "开放后 " +
                      (kind === "flash" ? 1 : 3) +
                      " 分钟开奖，满员锁定。"}{" "}
                </p>
                <input
                  type="hidden"
                  name="title"
                  value={kind === "tea" ? "茶叶蛋共享池" : kinds[kind]}
                />
                {data.inventory?.length > 0 && (
                  <details>
                    <summary>可续开库存 · {data.inventory.length} 枚</summary>
                    <button type="button" onClick={() => A(data.inventory)}>
                      全选
                    </button>
                    {data.inventory.map((id, i) => (
                      <label key={id}>
                        <input
                          type="checkbox"
                          checked={pick.includes(id)}
                          onChange={(ev) =>
                            A(
                              ev.target.checked
                                ? [...pick, id]
                                : pick.filter((x) => x !== id),
                            )
                          }
                        />
                        库存 {i + 1}　
                      </label>
                    ))}
                  </details>
                )}
                <label>
                  API 接口地址（Base URL）
                  <input
                    name="baseUrl"
                    required={!pick.length}
                    type="url"
                    maxLength={512}
                    placeholder="https://api.example.com/v1"
                    autoComplete="off"
                  />
                </label>
                <small>
                  本批新 Key
                  共用，只在中奖领取时显示。库存续开沿用原配置。请勿在网址中填写密钥。
                </small>
                <details>
                  <summary>可用模型、有效期和使用说明（选填）</summary>
                  <label>
                    可用模型
                    <input
                      name="models"
                      maxLength={200}
                      placeholder="多个模型用逗号分隔"
                    />
                  </label>
                  <label>
                    有效期
                    <input
                      name="validity"
                      maxLength={100}
                      placeholder="如激活后 7 天，仅作说明"
                    />
                  </label>
                  <label>
                    使用说明
                    <textarea
                      name="instructions"
                      maxLength={600}
                      rows={3}
                      placeholder="填写接入步骤或额度限制，请勿重复填写 Key"
                    />
                  </label>
                </details>
                API Key 列表 · 每行一个
                <textarea
                  rows="4"
                  name="codes"
                  required={!pick.length}
                  placeholder={local ? "TEST-001" : "最多 500 枚"}
                />
                {local && (
                  <button
                    type="button"
                    onClick={(ev) =>
                      (ev.target.form.elements.codes.value =
                        "TEST-" + (crypto.randomUUID?.() || Date.now()))
                    }
                  >
                    生成一枚测试码
                  </button>
                )}
                <details>
                  <summary>署名与偏好（选填）</summary>
                  <select name="privacy">
                    <option>温暖匿名</option>
                    {!local && (
                      <option value="discord">公开 Discord 昵称和头像</option>
                    )}
                    <option value="named">公开自选署名</option>
                    <option value="hidden">仅管理可见</option>
                  </select>
                  <input name="alias" placeholder="公开代称" />
                  {kind !== "tea" && (
                    <>
                      <textarea name="note" placeholder="寄语或须知" />
                      <input
                        name="question"
                        placeholder="可选，填写后报名需回答"
                      />
                      <label>
                        <input type="checkbox" name="comments" defaultChecked />
                        允许场内留言
                      </label>
                      <label>
                        <input type="checkbox" name="screen" />
                        允许全站飘屏
                      </label>
                      <label>
                        <input type="checkbox" name="honor" />
                        公开署名加入感谢墙
                      </label>
                    </>
                  )}
                </details>
                {data.profile?.trusted === 1 && (
                  <p>
                    <label>
                      <input type="checkbox" name="direct" />
                      白名单直接发布
                    </label>
                  </p>
                )}
                <button disabled={busy}>确认投蛋</button>
              </form>
            </article>
          ) : (
            <>
              {tab === "后台" && (
                <>
                  {admin && (
                    <article>
                      <form
                        key={g.config?.builders}
                        onSubmit={(ev) => {
                          ev.preventDefault();
                          run("setting", {
                            name: "builders",
                            value: ev.target.elements.builders.value.trim(),
                          });
                        }}
                      >
                        <h2>建站妈妈特别鸣谢</h2>
                        <p>
                          只填已同意公开的代称，每行一位。赞助妈妈的公开署名会自动显示。
                        </p>
                        <textarea
                          name="builders"
                          defaultValue={g.config?.builders}
                          maxLength={600}
                        />
                        <button>保存鸣谢名单</button>
                      </form>
                      <Brand config={g.config} run={run} />
                    </article>
                  )}
                  {me.sponsor && (
                    <article>
                      <h2>赞助妈妈的选择</h2>
                      <form
                        key={JSON.stringify(data.profile)}
                        onSubmit={(ev) => {
                          ev.preventDefault();
                          run(
                            "profile",
                            Object.fromEntries(new FormData(ev.currentTarget)),
                          );
                        }}
                      >
                        <select name="mode" defaultValue={data.profile?.mode}>
                          <option value="quiet">轻量免打扰</option>
                          <option value="read">只读观察</option>
                          <option value="co">协同管理</option>
                        </select>
                        <input
                          name="alias"
                          placeholder="首页特别鸣谢署名，留空隐身"
                          defaultValue={data.profile?.alias}
                        />
                        <button>保存选择</button>
                      </form>
                    </article>
                  )}
                  <Report data={data} offline={cfg.offline} />
                  <article>
                    <h2>报名与浏览设置</h2>
                    <p>
                      中奖后需等 <b>{data.cooldown} 分钟</b>{" "}
                      才能再次报名。每天最多中 2 次。
                    </p>
                    {admin && (
                      <button
                        onClick={() => {
                          const n = prompt(
                            "中奖后等待多少分钟才能再次报名？请输入 1 到 1440 的整数",
                            data.cooldown,
                          );
                          if (n) run("setting", { name: "cooldown", value: n });
                        }}
                      >
                        修改等待时间
                      </button>
                    )}
                    <hr />
                    <p>
                      当前
                      {data.settings?.stop === "1"
                        ? "已暂停新报名，之前的报名仍有效。"
                        : "允许符合条件的成员报名。"}
                    </p>
                    <button
                      className="lite"
                      onClick={() => {
                        const stopped = data.settings?.stop === "1";
                        if (
                          confirm(
                            stopped
                              ? "允许成员重新报名？"
                              : "暂停所有奖池的新报名？已报名的成员仍会参与开奖。",
                          )
                        )
                          run("setting", {
                            name: "stop",
                            value: stopped ? "0" : "1",
                          });
                      }}
                    >
                      {data.settings?.stop === "1"
                        ? "重新开放报名"
                        : "暂停新报名"}
                    </button>
                    <hr />
                    <p>
                      {data.settings?.visibility === "1"
                        ? "当前只有登录的成员能看奖池。"
                        : "当前游客可以预览公开奖池，不能报名。"}
                    </p>
                    <button
                      className="lite"
                      onClick={() => {
                        const restricted = data.settings?.visibility === "1";
                        if (
                          confirm(
                            restricted
                              ? "允许游客预览公开奖池和感谢墙？"
                              : "对游客隐藏奖池和感谢墙？",
                          )
                        )
                          run("setting", {
                            name: "visibility",
                            value: restricted ? "0" : "1",
                          });
                      }}
                    >
                      {data.settings?.visibility === "1"
                        ? "允许游客预览"
                        : "仅允许成员查看"}
                    </button>
                    {!cfg.offline && (
                      <details>
                        <summary>默认歌单</summary>
                        <form
                          onSubmit={(ev) => {
                            ev.preventDefault();
                            run("setting", {
                              name: "playlist",
                              value:
                                ev.currentTarget.elements.tracks.value.trim(),
                            });
                          }}
                        >
                          <label>
                            仅填写获授权的 HTTPS 音频直链，每行一个
                            <textarea
                              key={data.settings?.playlist || "-"}
                              name="tracks"
                              rows={4}
                              defaultValue={data.settings?.playlist || ""}
                            />
                          </label>
                          <button>保存歌单</button>
                        </form>
                      </details>
                    )}
                  </article>
                  {data.reviews?.map((v) => (
                    <article key={v.uid + v.pool}>
                      {v.title} ·{" "}
                      {
                        {
                          watch: "待核实",
                          held: "暂缓领取",
                          appeal: "申请复核中",
                          released: "已放行",
                        }[v.status]
                      }{" "}
                      · {v.reason}{" "}
                      {{ ok: "反馈正常", invalid: "反馈失效" }[v.feedback]}
                      <br />
                      {admin &&
                        ["hold", "release"].map((a) => (
                          <button
                            key={a}
                            onClick={() => {
                              const reason = prompt("记录处置理由");
                              if (reason)
                                run(a, { id: v.pool, who: v.uid, reason });
                            }}
                          >
                            {a === "hold" ? "暂缓本次领取" : "本次放行"}
                          </button>
                        ))}
                    </article>
                  ))}
                </>
              )}
              <div className="row">
                <h2>
                  {tab === "后台"
                    ? "场次管理"
                    : mine
                      ? "我的投蛋与报名"
                      : "奖池大厅"}
                </h2>
                <button className="lite" onClick={() => load()}>
                  刷新
                </button>
              </div>
              {!data.rows.length && (
                <article>
                  暂无场次。
                  {me.donor
                    ? "点击投蛋发起第一场。"
                    : "等蛋妈妈发布后再来看看。"}
                </article>
              )}
              <p className="chip">
                本轮二选一 ·
                报过闪电或常规池，即使未中也不能再报本轮茶叶蛋。参加茶叶蛋后，本轮不能报短池。
              </p>
              {data.rows.map((x) => {
                const id = x.id,
                  left = Math.max(0, Math.ceil((x.draw_at - now) / 1000)),
                  pending = x.status === "review",
                  settled = x.status === "settled",
                  paused = x.status === "paused",
                  waiting = x.opens_at > now,
                  full = x.current_count >= x.max_participants;
                const state = x.frozen
                  ? "异常冻结"
                  : pending
                    ? "待审核"
                    : settled
                      ? "已开奖"
                      : x.status === "withdrawn"
                        ? "已撤回"
                        : !left || x.status === "closed"
                          ? "结算中"
                          : paused
                            ? "暂停报名"
                            : waiting
                              ? "未开放"
                              : full
                                ? "已满员"
                                : "可报名";
                const shared = x.kind === "tea" && !pending;
                const change = (action, args) => run(action, { id, ...args });
                return (
                  <article key={id}>
                    <div className="row">
                      <span className="chip">
                        {kinds[x.kind]} · {state}
                      </span>
                      <small>
                        {x.avatar && (
                          <img
                            width="24"
                            height="24"
                            alt=""
                            src={x.avatar}
                            referrerPolicy="no-referrer"
                          />
                        )}{" "}
                        🥚 {x.alias}
                      </small>
                    </div>
                    <h2>{x.title}</h2>
                    <p>{x.note}</p>
                    {x.comments && g.threads?.some((v) => v.pool === x.id) ? (
                      <small>
                        来自队伍的感谢 ·{" "}
                        {g.threads.find((v) => v.pool === x.id).body}
                      </small>
                    ) : null}
                    {x.own && x.question && (
                      <button onClick={() => change("answers")}>
                        查看最近回答
                      </button>
                    )}
                    <div className="row">
                      <b>
                        {x.key_count} 枚 Key · {x.current_count}/
                        {x.max_participants} 人
                      </b>
                      {!pending &&
                        !settled &&
                        !x.frozen &&
                        x.status !== "withdrawn" && (
                          <span className="timer">{time(left)}</span>
                        )}
                    </div>
                    <progress
                      value={x.current_count}
                      max={x.max_participants}
                    />
                    <p>
                      剩 {x.max_participants - x.current_count} 位 · {x.units} ·{" "}
                      {x.full_action === "draw" ? "满员即开" : "满员锁车"}
                    </p>
                    <small>
                      {fmt(x.opens_at)} 开放 · {fmt(x.closed_at || x.draw_at)}{" "}
                      {settled ? "开奖" : "预计开奖"}
                      {!settled && x.current_count > 0
                        ? " · 当前约 " +
                          Math.min(
                            100,
                            (100 * x.key_count) / x.current_count,
                          ).toFixed(1) +
                          "%"
                        : ""}
                    </small>
                    <p>
                      {x.own
                        ? "我的投蛋"
                        : x.joined
                          ? x.prize
                            ? "恭喜中奖"
                            : settled
                              ? "本轮未中"
                              : "已入队"
                          : ""}
                    </p>
                    {state === "可报名" &&
                      !x.own &&
                      !x.joined &&
                      !!x.conflict && (
                        <p>本轮已选择另一类奖池，请等下轮茶叶蛋。</p>
                      )}
                    {state === "可报名" &&
                      !x.own &&
                      !x.joined &&
                      !x.conflict && (
                        <button
                          disabled={
                            busy ||
                            data.settings?.stop === "1" ||
                            !me.member ||
                            sec > 0 ||
                            history.today >= 2
                          }
                          onClick={() => {
                            const answer = x.question ? prompt(x.question) : "";
                            if (answer !== null) change("join", { answer });
                          }}
                        >
                          {!me.member
                            ? "需能工智人身份组"
                            : sec > 0
                              ? "冷却中"
                              : history.today >= 2
                                ? "今日已满额"
                                : "报名排队"}
                        </button>
                      )}
                    {x.prize &&
                      (["held", "appeal"].includes(x.review) ? (
                        <button
                          disabled={x.review === "appeal"}
                          onClick={() =>
                            change("appeal", {
                              reason: prompt("共享网络或其他情况（选填）"),
                            })
                          }
                        >
                          {x.review === "appeal"
                            ? "复核中"
                            : "暂缓领取 · 申请复核"}
                        </button>
                      ) : (
                        <>
                          <button onClick={() => run("claim", { id: x.prize })}>
                            领取 Key
                          </button>
                          {["ok", "invalid"].map((v) => (
                            <button
                              className="lite"
                              key={v}
                              onClick={() =>
                                run("feedback", { id: x.prize, value: v })
                              }
                            >
                              {x.feedback === v ? "✓ " : ""}
                              {v === "ok" ? "可用" : "失效"}
                            </button>
                          ))}
                        </>
                      ))}
                    {staff && pending && !x.own && (
                      <>
                        <button onClick={() => change("approve")}>
                          通过并发布
                        </button>
                        {x.kind !== "tea" && (
                          <button
                            onClick={() => {
                              const t = prompt("本地时间 YYYY-MM-DDTHH:mm");
                              if (Date.parse(t))
                                change("approve", { when: Date.parse(t) });
                            }}
                          >
                            排期审核
                          </button>
                        )}
                      </>
                    )}
                    {admin && tab === "后台" && (
                      <button
                        className="lite"
                        onClick={() =>
                          confirm(
                            x.trusted
                              ? "确认移除直发授权？"
                              : "确认加入直发白名单？",
                          ) &&
                          run("trust", {
                            id: x.author,
                            on: !x.trusted,
                          })
                        }
                      >
                        {x.trusted ? "移除直发授权" : "授予直发权限"}
                      </button>
                    )}
                    {shared &&
                      !!x.own &&
                      ["open", "scheduled", "paused"].includes(x.status) &&
                      !x.frozen &&
                      left > 0 && (
                        <button
                          onClick={() =>
                            confirm("撤回本人在本轮的全部 Key？") &&
                            change("withdraw")
                          }
                        >
                          只撤回我的投蛋
                        </button>
                      )}
                    {((x.own && !shared) || staff) &&
                      !settled &&
                      x.status !== "withdrawn" &&
                      !x.frozen && (
                        <details>
                          <summary>场次操作</summary>
                          {!pending && (
                            <button
                              onClick={() =>
                                change(paused ? "resume" : "pause")
                              }
                            >
                              {paused ? "恢复" : "暂停报名"}
                            </button>
                          )}
                          <button
                            onClick={() => {
                              const note = prompt("修改说明", x.note);
                              if (note !== null) change("note", { note });
                            }}
                          >
                            改说明
                          </button>
                          {!shared && (
                            <button
                              onClick={() =>
                                confirm("撤回并退回未分配库存？") &&
                                change("withdraw")
                              }
                            >
                              撤回
                            </button>
                          )}
                          {staff && !pending && (
                            <button
                              onClick={() => {
                                const reason = prompt("冻结原因");
                                if (reason) change("freeze", { reason });
                              }}
                            >
                              异常冻结
                            </button>
                          )}
                        </details>
                      )}
                    {admin && x.frozen && (
                      <>
                        <button onClick={() => change("restore")}>
                          解除冻结
                        </button>
                        <button
                          onClick={() =>
                            confirm("确认作废？") && change("void")
                          }
                        >
                          作废回池
                        </button>
                      </>
                    )}
                    <Thread
                      x={x}
                      g={g}
                      change={change}
                      busy={busy}
                      admin={admin}
                    />
                  </article>
                );
              })}
              {page > 0 && (
                <button
                  onClick={() => {
                    P(page - 1);
                    load(me, page - 1);
                  }}
                >
                  上一页
                </button>
              )}
              {data.rows.length === 50 && (
                <button
                  onClick={() => {
                    P(page + 1);
                    load(me, page + 1);
                  }}
                >
                  下一页
                </button>
              )}
            </>
          )}
          <footer>
            <details>
              <summary>小游戏 · 筹备中</summary>尚未开放。
            </details>
            按北京时间每日最多中奖两次，冷却跨日有效。开奖时重新核验，达到限额者顺延。
            {data.sponsors?.length ? " 感谢 " + data.sponsors.join("、") : ""}
          </footer>
        </>
      )}
      {key && <Prize value={key} close={() => K("")} />}
    </main>
  );
}
function recommend(h) {
  return !h ? "normal" : +h <= 3 ? "flash" : +h >= 20 ? "tea" : "normal";
}
