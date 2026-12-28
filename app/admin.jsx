"use client";
import React, { useState, useEffect } from "react";

const EVENT_LABELS = {
  approve: "手动放出",
  withdraw: "撤回场次",
  delete: "删除场次",
  delete_inventory: "清理库存",
  del_comment: "删除留言",
  freeze: "异常冻结",
  restore: "解除冻结",
  void: "作废回池",
  pause: "暂停报名",
  resume: "恢复报名",
  note: "修改说明",
  draw_now: "提前开奖",
  kick: "强制下线",
  setting: "站点设置",
  rules: "玩法规则",
  hold: "暂缓领取",
  appeal: "提交复核",
  release: "风控放行",
  clear_notices: "清理告警",
  suggest_done: "处理反馈",
  suggest_del: "删除反馈",
};

const SUGGEST_CAT_LABELS = {
  bug: "Bug 反馈",
  feature: "功能建议",
  rule: "规则建议",
  other: "其他",
};

const NOTICE_LABELS = {
  blocked: "结算阻塞告警",
  half: "冻结已满 30 分钟",
  day: "冻结已满 24 小时",
};

function fmtShort(t) {
  return new Date(t).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdminOverview({
  adminData,
  loading,
  admin,
  pendingKey,
  onRefresh,
  run,
  askConfirm,
}) {
  const ov = adminData?.overview || {};
  const notices = adminData?.notices || [];
  const unread = notices.filter((n) => !n.sent);

  return (
    <article>
      <div className="row">
        <h2>全站实时概览</h2>
        <div>
          <button
            type="button"
            className="lite"
            disabled={loading}
            onClick={onRefresh}
          >
            {loading ? "刷新中…" : "刷新数据"}
          </button>
          {admin && (
            <button
              type="button"
              className="on"
              disabled={pendingKey === "settle_now"}
              onClick={() => run("settle_now", {}, "settle_now")}
            >
              {pendingKey === "settle_now" ? "结算中…" : "手动结算与清理"}
            </button>
          )}
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat-box">
          <b>{ov.onlineSessions ?? "-"}</b>
          <span>当前在线</span>
        </div>
        <div className="stat-box">
          <b>{ov.totalUsers ?? "-"}</b>
          <span>已建档成员</span>
        </div>
        <div className="stat-box">
          <b>{ov.openPools ?? "-"}</b>
          <span>进行中场次</span>
        </div>
        <div className={"stat-box" + (ov.unreadNotices ? " warn" : "")}>
          <b>{ov.unreadNotices ?? 0}</b>
          <span>未处理告警</span>
        </div>
        <div className={"stat-box" + (ov.openSuggestions ? " warn" : "")}>
          <b>{ov.openSuggestions ?? 0}</b>
          <span>待处理反馈</span>
        </div>
      </div>

      {notices.length > 0 && (
        <details open={unread.length > 0}>
          <summary>
            系统告警记录 · {notices.length} 条
            {unread.length ? `（${unread.length} 条未处理）` : ""}
          </summary>
          {admin && unread.length > 0 && (
            <p>
              <button
                type="button"
                className="lite"
                disabled={pendingKey === "clear_notices"}
                onClick={() =>
                  askConfirm({
                    title: "清除未处理告警？",
                    message: "确认已核实相关冻结或阻塞场次后，将全部标记为已处理。",
                    confirmLabel: "确认标记",
                    onConfirm: () =>
                      run("clear_notices", {}, "clear_notices"),
                  })
                }
              >
                全部标为已处理
              </button>
            </p>
          )}
          <div className="admin-list">
            {notices.map((n) => (
              <div key={n.id} className="admin-item">
                <div className="row">
                  <span
                    className={"chip " + (n.sent ? "badge-done" : "badge-err")}
                  >
                    {NOTICE_LABELS[n.kind] || n.kind} ·{" "}
                    {n.sent ? "已处理" : "待处理"}
                  </span>
                  <small>{n.id}</small>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </article>
  );
}

export function AdminSuggestions({
  suggestions = [],
  pendingKey,
  run,
  askConfirm,
  onChanged,
}) {
  const [filter, setFilter] = useState("open");
  const openCount = suggestions.filter((s) => s.status !== "done").length;
  const doneCount = suggestions.length - openCount;
  const visible =
    filter === "all"
      ? suggestions
      : suggestions.filter((s) =>
          filter === "open" ? s.status !== "done" : s.status === "done",
        );

  return (
    <article>
      <h2>成员意见反馈 · {suggestions.length}</h2>
      <div className="filters">
        {[
          ["open", `待处理 (${openCount})`],
          ["done", `已处理 (${doneCount})`],
          ["all", `全部 (${suggestions.length})`],
        ].map(([k, label]) => (
          <button
            type="button"
            key={k}
            className={filter === k ? "on" : "lite"}
            onClick={() => setFilter(k)}
          >
            {label}
          </button>
        ))}
      </div>
      {!visible.length ? (
        <p className="muted">
          {filter === "open"
            ? "当前没有待处理的意见反馈。"
            : "该筛选下暂无意见反馈。"}
        </p>
      ) : (
        <div className="admin-list">
          {visible.map((s) => {
            const isDone = s.status === "done";
            return (
              <div key={s.id} className="admin-item">
                <div className="row">
                  <small>
                    <b>{s.authorName}</b>（UID: {s.uid}）· {fmtShort(s.at)}
                  </small>
                  <div>
                    <span className="chip badge-wait">
                      {SUGGEST_CAT_LABELS[s.cat] || "其他"}
                    </span>{" "}
                    <span
                      className={
                        "chip " + (isDone ? "badge-done" : "badge-open")
                      }
                    >
                      {isDone ? "已处理" : "待处理"}
                    </span>
                  </div>
                </div>
                <p style={{ margin: "6px 0", whiteSpace: "pre-wrap" }}>
                  {s.body}
                </p>
                <div>
                  <button
                    type="button"
                    className={isDone ? "lite" : "on"}
                    style={{
                      minHeight: 32,
                      padding: "4px 10px",
                      fontSize: 13,
                    }}
                    disabled={pendingKey === "suggest_done:" + s.id}
                    onClick={async () => {
                      const ok = await run(
                        "suggest_done",
                        { id: s.id, done: !isDone },
                        "suggest_done:" + s.id,
                      );
                      if (ok) onChanged?.();
                    }}
                  >
                    {isDone ? "重新打开" : "标记已处理"}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    style={{
                      minHeight: 32,
                      padding: "4px 10px",
                      fontSize: 13,
                    }}
                    disabled={pendingKey === "suggest_del:" + s.id}
                    onClick={() =>
                      askConfirm({
                        title: "删除这条反馈？",
                        message: "删除后不可恢复。",
                        confirmLabel: "确认删除",
                        danger: true,
                        onConfirm: async () => {
                          const ok = await run(
                            "suggest_del",
                            { id: s.id },
                            "suggest_del:" + s.id,
                          );
                          if (ok) onChanged?.();
                        },
                      })
                    }
                  >
                    删除
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

export function AdminComments({
  comments = [],
  pendingKey,
  run,
  askConfirm,
  onChanged,
}) {
  return (
    <article>
      <h2>全站最新留言速审 · {comments.length}</h2>
      {!comments.length ? (
        <p className="muted">当前没有公开或可见的留言。</p>
      ) : (
        <div className="admin-list">
          {comments.map((c) => (
            <div key={c.id} className="admin-item">
              <div className="row">
                <small>
                  <b>{c.authorName}</b> · {c.poolTitle} · {fmtShort(c.at)}
                </small>
                <div>
                  {c.share && <span className="chip badge-open">飘屏</span>}{" "}
                  {c.pinned && <span className="chip badge-wait">已翻牌</span>}
                </div>
              </div>
              <p style={{ margin: "6px 0" }}>{c.body}</p>
              <button
                type="button"
                className="danger"
                style={{ minHeight: 32, padding: "4px 10px", fontSize: 13 }}
                disabled={pendingKey === "hide:" + c.id}
                onClick={() =>
                  askConfirm({
                    title: "隐藏这条留言？",
                    message: "隐藏后将同时移出飘屏与前台展示。",
                    confirmLabel: "确认隐藏",
                    danger: true,
                    onConfirm: async () => {
                      const ok = await run(
                        "hide",
                        { id: c.pool, mid: c.id },
                        "hide:" + c.id,
                      );
                      if (ok) onChanged?.();
                    },
                  })
                }
              >
                隐藏留言
              </button>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export function AdminMembersAndLogs({
  adminData,
  loading,
  admin,
  pendingKey,
  onSearch,
  run,
  askConfirm,
  onMutated,
}) {
  const [query, setQuery] = useState("");
  const users = adminData?.users || [];
  const logs = adminData?.logs || [];

  return (
    <>
      <article>
        <div className="row">
          <h2>成员列表 · {users.length}</h2>
          <button
            type="button"
            className="lite"
            disabled={loading}
            onClick={() => onSearch(query)}
          >
            {loading ? "加载中…" : "刷新"}
          </button>
        </div>

        <form
          className="inline-bar"
          onSubmit={(ev) => {
            ev.preventDefault();
            onSearch(query);
          }}
        >
          <input
            placeholder="按 Discord 昵称或数字 UID 搜索…"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
          />
          <button type="submit" className="lite" disabled={loading}>
            搜索
          </button>
        </form>

        {!users.length ? (
          <p className="muted" style={{ marginTop: 10 }}>
            {loading ? "正在加载成员列表…" : "没有匹配的已建档成员。"}
          </p>
        ) : (
          <div className="admin-list">
            {users.map((u) => (
              <div key={u.uid} className="admin-item">
                <div className="row">
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {u.avatar && (
                      <img
                        src={u.avatar}
                        width="28"
                        height="28"
                        alt=""
                        referrerPolicy="no-referrer"
                        style={{ borderRadius: "50%" }}
                        onError={(ev) => {
                          const img = ev.currentTarget;
                          if (img.dataset.fb) {
                            img.style.display = "none";
                            return;
                          }
                          img.dataset.fb = "1";
                          if (/^\d+$/.test(String(u.uid))) {
                            try {
                              img.src =
                                "https://cdn.discordapp.com/embed/avatars/" +
                                Number((BigInt(u.uid) >> 22n) % 6n) +
                                ".png";
                              return;
                            } catch {}
                          }
                          img.style.display = "none";
                        }}
                      />
                    )}
                    <div>
                      <b>{u.name}</b>{" "}
                      {u.online && (
                        <span className="chip badge-open">在线</span>
                      )}
                      <div>
                        <small>UID: {u.uid}</small>
                      </div>
                    </div>
                  </div>
                  <small>
                    中奖 {u.winsTotal}（今日 {u.winsToday}）· 投蛋{" "}
                    {u.donatedKeys} 枚
                  </small>
                </div>

                {admin && u.online && (
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="danger"
                      style={{
                        minHeight: 32,
                        padding: "4px 10px",
                        fontSize: 13,
                      }}
                      disabled={pendingKey === "kick:" + u.uid}
                      onClick={() =>
                        askConfirm({
                          title: `强制下线 ${u.name}？`,
                          message:
                            "将立即清空该成员全部登录会话，对方需重新经 Discord 与安全验证登录。",
                          confirmLabel: "强制下线",
                          danger: true,
                          onConfirm: async () => {
                            const ok = await run(
                              "kick",
                              { who: u.uid },
                              "kick:" + u.uid,
                            );
                            if (ok) onMutated?.();
                          },
                        })
                      }
                    >
                      强制下线
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </article>

      <article>
        <h2>操作审计日志 · 最近 {logs.length} 条</h2>
        {!logs.length ? (
          <p className="muted">暂无管理操作日志。</p>
        ) : (
          <div className="admin-list">
            {logs.map((l) => (
              <div key={l.id} className="admin-item">
                <div className="row">
                  <span>
                    <span className="chip badge-done">
                      {EVENT_LABELS[l.kind] || l.kind}
                    </span>{" "}
                    <b>{l.actorName}</b>
                  </span>
                  <small>{fmtShort(l.at)}</small>
                </div>
                {(l.target || l.detail) && (
                  <small style={{ display: "block", marginTop: 4 }}>
                    对象：{l.target || "-"}
                    {l.detail ? ` · 详情：${l.detail}` : ""}
                  </small>
                )}
              </div>
            ))}
          </div>
        )}
      </article>
    </>
  );
}

export function AdminRulesForm({ rules, saving, onSave }) {
  const toForm = (r) => ({
    dailyLimit: String(r?.dailyLimit ?? 2),
    cooldown: String(r?.cooldown ?? 60),
    shortFullAction: r?.shortFullAction === "draw" ? "draw" : "lock",
    poolMutex: r?.poolMutex === true,
    flashMin: String(r?.flashMin ?? 1),
    normalMin: String(r?.normalMin ?? 3),
    shortMult: String(r?.shortMult ?? 5),
    teaMin: String(r?.teaMin ?? 300),
    teaCap: String(r?.teaCap ?? 100),
  });

  const [form, setForm] = useState(() => toForm(rules));
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty && rules) setForm(toForm(rules));
  }, [rules, dirty]);

  const set = (patch) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  return (
    <article>
      <h2>核心玩法规则（实时生效）</h2>
      <p className="muted">
        无需改代码或重部署：新投出的场次按最新时长/倍数创建；每日上限、冷却与互斥即时作用于报名和开奖。
      </p>
      <form
        onSubmit={async (ev) => {
          ev.preventDefault();
          const ok = await onSave({
            dailyLimit: Number(form.dailyLimit),
            cooldown: Number(form.cooldown),
            shortFullAction: form.shortFullAction,
            poolMutex: form.poolMutex,
            flashMin: Number(form.flashMin),
            normalMin: Number(form.normalMin),
            shortMult: Number(form.shortMult),
            teaMin: Number(form.teaMin),
            teaCap: Number(form.teaCap),
          });
          if (ok) setDirty(false);
        }}
      >
        <div className="rule-grid">
          <label>
            每人每日中奖上限（1–20）
            <input
              type="number"
              min={1}
              max={20}
              required
              value={form.dailyLimit}
              onChange={(ev) => set({ dailyLimit: ev.target.value })}
            />
          </label>
          <label>
            中奖冷却分钟（0=关闭，上限 1440）
            <input
              type="number"
              min={0}
              max={1440}
              required
              value={form.cooldown}
              onChange={(ev) => set({ cooldown: ev.target.value })}
            />
          </label>
          <label>
            短池满员策略
            <select
              value={form.shortFullAction}
              onChange={(ev) => set({ shortFullAction: ev.target.value })}
            >
              <option value="lock">满员锁车（等倒计时结束开奖）</option>
              <option value="draw">满员即开（人满立刻开奖）</option>
            </select>
          </label>
          <label>
            闪电池时长（分钟，1–60）
            <input
              type="number"
              min={1}
              max={60}
              required
              value={form.flashMin}
              onChange={(ev) => set({ flashMin: ev.target.value })}
            />
          </label>
          <label>
            常规池时长（分钟，1–180）
            <input
              type="number"
              min={1}
              max={180}
              required
              value={form.normalMin}
              onChange={(ev) => set({ normalMin: ev.target.value })}
            />
          </label>
          <label>
            短池人数倍数（Key 数 × N，1–20）
            <input
              type="number"
              min={1}
              max={20}
              required
              value={form.shortMult}
              onChange={(ev) => set({ shortMult: ev.target.value })}
            />
          </label>
          <label>
            茶叶蛋时长（分钟，10–1440）
            <input
              type="number"
              min={10}
              max={1440}
              required
              value={form.teaMin}
              onChange={(ev) => set({ teaMin: ev.target.value })}
            />
          </label>
          <label>
            茶叶蛋人数与 Key 上限（10–500）
            <input
              type="number"
              min={10}
              max={500}
              required
              value={form.teaCap}
              onChange={(ev) => set({ teaCap: ev.target.value })}
            />
          </label>
        </div>

        <p style={{ margin: "6px 0 12px" }}>
          <label>
            <input
              type="checkbox"
              checked={form.poolMutex}
              onChange={(ev) => set({ poolMutex: ev.target.checked })}
            />
            开启长短池互斥（关掉后，报过闪电/常规池也能同时报茶叶蛋）
          </label>
        </p>

        <button type="submit" className="on" disabled={saving}>
          {saving ? "保存中…" : "保存核心规则"}
        </button>
        {dirty && (
          <button
            type="button"
            className="lite"
            onClick={() => {
              setForm(toForm(rules));
              setDirty(false);
            }}
          >
            撤销改动
          </button>
        )}
      </form>
    </article>
  );
}
