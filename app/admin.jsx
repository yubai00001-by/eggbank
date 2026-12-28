"use client";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  PRESET_BANK_MAX_LEN,
  inspectPresetBank,
} from "../worker/preset-copy.js";

const EVENT_LABELS = {
  approve: "手动放出",
  schedule: "定时排期",
  unschedule: "取消定时",
  reheat: "回锅放回",
  withdraw: "撤回场次",
  delete: "删除场次",
  delete_inventory: "清理库存",
  admin_del_inv: "代清库存",
  del_comment: "删除留言",
  hide_comment: "隐藏留言",
  restore_comment: "恢复留言",
  freeze: "异常冻结",
  restore: "解除冻结",
  void: "作废回池",
  pause: "暂停报名",
  resume: "恢复报名",
  note: "修改说明",
  edit_pool: "编辑场次",
  kick_ticket: "踢出队列",
  draw_now: "提前开奖",
  kick: "强制下线",
  ban_user: "站内拉黑",
  unban_user: "解除拉黑",
  clear_win: "撤销冷却",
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

const REVIEW_LABELS = {
  watch: "待核实",
  held: "已暂缓",
  appeal: "复核中",
  released: "已放行",
};

function fmtShort(t) {
  if (!t) return "-";
  return new Date(t).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtUserLabel(name, username, uid = "") {
  const n = String(name || uid || "").trim();
  const u = String(username || "").trim();
  if (!u) return n;
  if (!n || n.toLowerCase() === u.toLowerCase()) return "@" + u;
  return `${n} (@${u})`;
}

function downloadCsv(filename, headers, rows) {
  const esc = (v) => {
    const s = String(v ?? "");
    const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const content =
    "\uFEFF" +
    [headers, ...rows].map((row) => row.map(esc).join(",")).join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function AvatarImg({ src, uid, size = 24 }) {
  if (!src) return null;
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      referrerPolicy="no-referrer"
      style={{ borderRadius: "50%", flexShrink: 0 }}
      onError={(ev) => {
        const img = ev.currentTarget;
        if (img.dataset.fb) {
          img.style.display = "none";
          return;
        }
        img.dataset.fb = "1";
        if (uid && /^\d+$/.test(String(uid))) {
          try {
            img.src =
              "https://cdn.discordapp.com/embed/avatars/" +
              Number((BigInt(uid) >> 22n) % 6n) +
              ".png";
            return;
          } catch {}
        }
        img.style.display = "none";
      }}
    />
  );
}

export function AdminOverview({
  adminData,
  loading,
  admin,
  pendingKey,
  onRefresh,
  run,
  askConfirm,
  onJumpLedger,
  onJumpMembers,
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
        <div
          className={
            "stat-box clickable" + (ov.invalidKeys ? " warn" : "")
          }
          title="点击跳转发放台账查看反馈失效的 Key"
          onClick={() => onJumpLedger?.("invalid")}
        >
          <b>{ov.invalidKeys ?? 0}</b>
          <span>失效反馈 →</span>
        </div>
        <div
          className={
            "stat-box clickable" + (ov.bannedUsers ? " warn" : "")
          }
          title="点击查看已拉黑成员"
          onClick={() => onJumpMembers?.("banned")}
        >
          <b>{ov.bannedUsers ?? 0}</b>
          <span>已拉黑 →</span>
        </div>
        <div className={"stat-box" + (ov.clustersCount ? " warn" : "")}>
          <b>{ov.clustersCount ?? 0}</b>
          <span>同网多号组</span>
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

export function AdminClusters({ clusters = [], onOpenUser, onOpenPool }) {
  return (
    <article>
      <h2>同网多号聚类（近 7 天报名信号）· {clusters.length} 组</h2>
      <p className="muted">
        自动聚合同一天同一 IP 哈希下出现 ≥2 个账号的报名记录；不存储原始 IP，点击人名或场次可直接穿透核查。
      </p>
      {!clusters.length ? (
        <p className="muted">近 7 天暂无多账号同网报名记录。</p>
      ) : (
        <div className="admin-list">
          {clusters.map((c, idx) => (
            <div key={c.netTag + "-" + idx} className="admin-item">
              <div className="row">
                <div className="tag-row">
                  <span className="chip badge-wait">网段 {c.netTag}</span>
                  <span
                    className={
                      "chip " + (c.sameDevice ? "badge-err" : "badge-done")
                    }
                  >
                    {c.sameDevice ? "同设备特征" : "同网不同设备"}
                  </span>
                  <small>
                    {c.usersCount} 账号 · 涉及 {c.poolsCount} 场
                  </small>
                </div>
                <small>最近：{fmtShort(c.lastAt)}</small>
              </div>
              <div className="tag-row" style={{ marginTop: 6 }}>
                <small>账号：</small>
                {c.members.map((m) => (
                  <button
                    key={m.uid}
                    type="button"
                    className="link-btn"
                    title={m.uid ? `Discord ID: ${m.uid}` : undefined}
                    onClick={() => onOpenUser?.(m.uid)}
                  >
                    <AvatarImg src={m.avatar} uid={m.uid} size={16} />
                    {fmtUserLabel(m.name, m.username, m.uid)}
                    {m.winsTotal > 0 ? ` (中${m.winsTotal})` : ""}
                    {m.banned ? " [封]" : ""}
                  </button>
                ))}
              </div>
              {c.pools?.length > 0 && (
                <div className="tag-row" style={{ marginTop: 6 }}>
                  <small>涉及场次：</small>
                  {c.pools.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      className="link-btn"
                      onClick={() => onOpenPool?.(pl.id)}
                    >
                      {pl.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export function AdminLedger({
  initialStatus = "all",
  refreshTick = 0,
  fetchRound,
  run,
  pendingKey,
  askInput,
  onOpenUser,
  onOpenPool,
  onMutated,
}) {
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [side, setSide] = useState("all");
  const [status, setStatus] = useState(initialStatus);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [res, setRes] = useState({ total: 0, page: 0, hasMore: false, items: [] });

  useEffect(() => {
    setStatus(initialStatus || "all");
    setPage(0);
  }, [initialStatus]);

  const load = useCallback(
    async (p = page, q = appliedQuery, sd = side, st = status) => {
      setLoading(true);
      setErr("");
      try {
        const data = await fetchRound("admin_ledger", {
          page: p,
          query: q,
          side: sd,
          status: st,
        });
        setRes(data || { total: 0, page: p, hasMore: false, items: [] });
      } catch (e) {
        setErr(e?.message || "加载发放台账失败");
      } finally {
        setLoading(false);
      }
    },
    [fetchRound, page, appliedQuery, side, status],
  );

  useEffect(() => {
    load(page, appliedQuery, side, status);
  }, [load, page, appliedQuery, side, status, refreshTick]);

  const exportCsv = () => {
    const rows = (res.items || []).map((x) => [
      x.pool || "个人库存",
      x.poolTitle || "未分配库存",
      x.slot ?? "",
      x.masked,
      x.models,
      x.baseUrl,
      x.donorName,
      x.donorUsername ? "@" + x.donorUsername : "",
      x.donor,
      x.winnerName || "",
      x.winnerUsername ? "@" + x.winnerUsername : "",
      x.winner || "",
      x.firstView ? fmtShort(x.firstView) : x.winner ? "未领取" : x.pool ? "待抽" : "退回库存",
      x.feedback === "ok" ? "可用" : x.feedback === "invalid" ? "失效" : "",
      x.review ? REVIEW_LABELS[x.review] || x.review : "",
    ]);
    downloadCsv(
      `全站发放台账_第${page + 1}页.csv`,
      [
        "场次ID",
        "场次标题",
        "槽位",
        "脱敏Key",
        "模型",
        "接口地址",
        "投蛋昵称",
        "投蛋Username",
        "投蛋DiscordID",
        "中奖昵称",
        "中奖Username",
        "中奖DiscordID",
        "状态",
        "反馈",
        "风控",
      ],
      rows,
    );
  };

  return (
    <article>
      <div className="row">
        <h2>全站发放与流向台账 · 共 {res.total} 条</h2>
        <div className="tag-row">
          <button
            type="button"
            className="lite"
            disabled={loading}
            onClick={() => load(page, appliedQuery, side, status)}
          >
            {loading ? "加载中…" : "刷新"}
          </button>
          <button
            type="button"
            className="lite"
            disabled={!res.items?.length}
            onClick={exportCsv}
          >
            导出本页 CSV
          </button>
        </div>
      </div>
      <p className="muted">
        一屏追查「谁投的蛋 → 进了哪场 → 被谁领走 → 好不好用」，点击任意人名或场次直接穿透详情（仅显示脱敏摘要）。
      </p>

      <form
        className="inline-bar"
        onSubmit={(ev) => {
          ev.preventDefault();
          setPage(0);
          setAppliedQuery(query.trim());
        }}
      >
        <input
          placeholder="搜 @username / 昵称 / Discord ID / 场次标题或 ID…"
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
        />
        <select
          style={{ width: "auto", margin: 0, minHeight: 40 }}
          value={side}
          onChange={(ev) => {
            setSide(ev.target.value);
            setPage(0);
          }}
        >
          <option value="all">全部视角（投蛋+中奖）</option>
          <option value="winner">仅看中奖人（拿了谁的）</option>
          <option value="donor">仅看投蛋人（发给了谁）</option>
        </select>
        <button type="submit" className="on" disabled={loading}>
          查询
        </button>
        {(appliedQuery || status !== "all" || side !== "all") && (
          <button
            type="button"
            className="lite"
            onClick={() => {
              setQuery("");
              setAppliedQuery("");
              setSide("all");
              setStatus("all");
              setPage(0);
            }}
          >
            重置
          </button>
        )}
      </form>

      <div className="filters">
        {[
          ["all", "全部"],
          ["unclaimed", "已中未领"],
          ["claimed", "已领取"],
          ["invalid", "反馈失效"],
          ["held", "风控暂缓/核查"],
          ["queued", "池中待抽"],
          ["returned", "退回库存"],
        ].map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={status === k ? "on" : "lite"}
            onClick={() => {
              setStatus(k);
              setPage(0);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {err && <p className="err-text">{err}</p>}
      {!res.items?.length ? (
        <p className="muted" style={{ marginTop: 10 }}>
          {loading ? "正在加载台账…" : "当前筛选条件下没有记录。"}
        </p>
      ) : (
        <div className="admin-list">
          {res.items.map((x) => (
            <div key={x.id} className="admin-item">
              <div className="row">
                <div className="tag-row">
                  {x.pool ? (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onOpenPool?.(x.pool)}
                    >
                      🎯 {x.poolTitle || x.pool}
                      {x.slot ? ` #${x.slot}` : ""}
                    </button>
                  ) : (
                    <span className="chip badge-done">个人未发库存</span>
                  )}
                  {x.isReheatPool && (
                    <span className="chip badge-wait">回锅池</span>
                  )}
                  <code>{x.masked}</code>
                  {x.models && <span className="chip badge-done">{x.models}</span>}
                </div>
                <div className="tag-row">
                  {x.winner ? (
                    <span
                      className={
                        "chip " + (x.firstView ? "badge-open" : "badge-wait")
                      }
                    >
                      {x.firstView ? "已领取" : "已中未领"}
                    </span>
                  ) : x.pool ? (
                    <span className="chip badge-done">池中待抽</span>
                  ) : (
                    <span className="chip badge-done">退回库存</span>
                  )}
                  {x.feedback && (
                    <span
                      className={
                        "chip " +
                        (x.feedback === "ok" ? "badge-open" : "badge-err")
                      }
                    >
                      {x.feedback === "ok" ? "可用" : "失效"}
                    </span>
                  )}
                  {x.reheated &&
                    (x.reheatToPool ? (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onOpenPool?.(x.reheatToPool)}
                      >
                        已回锅 →
                      </button>
                    ) : (
                      <span className="chip badge-wait">已回锅</span>
                    ))}
                  {x.review && (
                    <span className="chip badge-err">
                      {REVIEW_LABELS[x.review] || x.review}
                    </span>
                  )}
                </div>
              </div>

              <div className="tag-row" style={{ marginTop: 6 }}>
                <small>出蛋：</small>
                <button
                  type="button"
                  className="link-btn"
                  title={`Discord ID: ${x.donor}`}
                  onClick={() => onOpenUser?.(x.donor)}
                >
                  <AvatarImg src={x.donorAvatar} uid={x.donor} size={16} />
                  {fmtUserLabel(x.donorName, x.donorUsername, x.donor)}
                </button>
                {x.winner && (
                  <>
                    <small>→ 拿到：</small>
                    <button
                      type="button"
                      className="link-btn"
                      title={`Discord ID: ${x.winner}`}
                      onClick={() => onOpenUser?.(x.winner)}
                    >
                      <AvatarImg src={x.winnerAvatar} uid={x.winner} size={16} />
                      {fmtUserLabel(x.winnerName, x.winnerUsername, x.winner)} ({x.winner})
                    </button>
                  </>
                )}
              </div>

              <small style={{ display: "block", marginTop: 4 }}>
                {x.baseUrl ? `接口：${x.baseUrl} · ` : ""}
                {x.closedAt ? `开奖：${fmtShort(x.closedAt)}` : ""}
                {x.firstView ? ` · 领取：${fmtShort(x.firstView)}` : ""}
              </small>

              {x.winner && x.pool && (
                <div className="filters" style={{ marginTop: 6, marginBottom: 0 }}>
                  {x.review !== "held" && !x.reheated && (
                    <button
                      type="button"
                      className="danger"
                      style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                      disabled={pendingKey === "hold:" + x.pool + x.winner}
                      onClick={() =>
                        askInput({
                          title: `暂缓 ${x.winnerName} 领取此 Key？`,
                          placeholder: "请输入暂缓理由",
                          required: true,
                          confirmLabel: "确认暂缓",
                          danger: true,
                          onConfirm: async (reason) => {
                            const ok = await run(
                              "hold",
                              { id: x.pool, who: x.winner, reason },
                              "hold:" + x.pool + x.winner,
                            );
                            if (ok) {
                              load(page, appliedQuery, side, status);
                              onMutated?.();
                            }
                          },
                        })
                      }
                    >
                      暂缓领取
                    </button>
                  )}
                  {["held", "appeal", "watch"].includes(x.review) && (
                    <button
                      type="button"
                      className="on"
                      style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                      disabled={pendingKey === "rel:" + x.pool + x.winner}
                      onClick={async () => {
                        const ok = await run(
                          "release",
                          { id: x.pool, who: x.winner, reason: "台账放行" },
                          "rel:" + x.pool + x.winner,
                        );
                        if (ok) {
                          load(page, appliedQuery, side, status);
                          onMutated?.();
                        }
                      }}
                    >
                      放行
                    </button>
                  )}
                  {x.winActive && (
                    <button
                      type="button"
                      className="lite"
                      style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                      disabled={pendingKey === "cw:" + x.pool + x.winner}
                      onClick={async () => {
                        const ok = await run(
                          "clear_win",
                          { scope: "one", id: x.pool, who: x.winner, reason: "台账撤销冷却" },
                          "cw:" + x.pool + x.winner,
                        );
                        if (ok) {
                          load(page, appliedQuery, side, status);
                          onMutated?.();
                        }
                      }}
                    >
                      撤销冷却
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="row" style={{ marginTop: 12 }}>
        <button
          type="button"
          className="lite"
          disabled={loading || page === 0}
          onClick={() => setPage((p) => Math.max(0, p - 1))}
        >
          上一页
        </button>
        <small>第 {page + 1} 页（每页最多 50 条）</small>
        <button
          type="button"
          className="lite"
          disabled={loading || !res.hasMore}
          onClick={() => setPage((p) => p + 1)}
        >
          下一页
        </button>
      </div>
    </article>
  );
}

export function AdminSuggestions({
  suggestions = [],
  pendingKey,
  run,
  askConfirm,
  onChanged,
  onOpenUser,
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
                  <div className="tag-row">
                    <button
                      type="button"
                      className="link-btn"
                      title={`Discord ID: ${s.uid}`}
                      onClick={() => onOpenUser?.(s.uid)}
                    >
                      {fmtUserLabel(s.authorName, s.authorUsername, s.uid)} ({s.uid})
                    </button>
                    <small>· {fmtShort(s.at)}</small>
                  </div>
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
  comments: initialComments = [],
  refreshTick = 0,
  fetchRound,
  pendingKey,
  run,
  askConfirm,
  onChanged,
  onOpenUser,
  onOpenPool,
}) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState({
    items: initialComments,
    hasMore: false,
  });

  const load = useCallback(
    async (f = filter, q = appliedQuery, p = page) => {
      if (!fetchRound) return;
      setLoading(true);
      try {
        const data = await fetchRound("admin_comments", {
          filter: f,
          query: q,
          page: p,
        });
        setRes(data || { items: [], hasMore: false });
      } catch {
      } finally {
        setLoading(false);
      }
    },
    [fetchRound, filter, appliedQuery, page],
  );

  useEffect(() => {
    load(filter, appliedQuery, page);
  }, [load, filter, appliedQuery, page, refreshTick]);

  const list = res.items || [];

  return (
    <article>
      <div className="row">
        <h2>全站留言与飘屏管理 · {list.length}</h2>
        <button
          type="button"
          className="lite"
          disabled={loading}
          onClick={() => load(filter, appliedQuery, page)}
        >
          {loading ? "加载中…" : "刷新"}
        </button>
      </div>
      <form
        className="inline-bar"
        onSubmit={(ev) => {
          ev.preventDefault();
          setPage(0);
          setAppliedQuery(query.trim());
        }}
      >
        <input
          placeholder="搜留言内容 / 场次 / @username / 昵称 / Discord ID…"
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
        />
        <button type="submit" className="lite" disabled={loading}>
          搜索
        </button>
      </form>
      <div className="filters">
        {[
          ["all", "全部"],
          ["visible", "前台可见"],
          ["share", "飘屏中"],
          ["hidden", "已隐藏"],
        ].map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={filter === k ? "on" : "lite"}
            onClick={() => {
              setFilter(k);
              setPage(0);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {!list.length ? (
        <p className="muted">当前筛选下没有留言。</p>
      ) : (
        <div className="admin-list">
          {list.map((c) => (
            <div key={c.id} className="admin-item">
              <div className="row">
                <div className="tag-row">
                  <button
                    type="button"
                    className="link-btn"
                    title={`Discord ID: ${c.uid}`}
                    onClick={() => onOpenUser?.(c.uid)}
                  >
                    {fmtUserLabel(c.authorName, c.authorUsername, c.uid)}
                  </button>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => onOpenPool?.(c.pool)}
                  >
                    {c.poolTitle}
                  </button>
                  <small>{fmtShort(c.at)}</small>
                </div>
                <div className="tag-row">
                  {c.anon && <span className="chip badge-done">匿名</span>}
                  {c.hidden && <span className="chip badge-err">已隐藏</span>}
                  {c.share && !c.hidden && (
                    <span className="chip badge-open">飘屏</span>
                  )}
                  {c.pinned && !c.hidden && (
                    <span className="chip badge-wait">已翻牌</span>
                  )}
                </div>
              </div>
              <p style={{ margin: "6px 0" }}>{c.body}</p>
              <div className="filters" style={{ margin: 0 }}>
                {!c.hidden ? (
                  <>
                    <button
                      type="button"
                      className="lite"
                      style={{ minHeight: 30, padding: "2px 8px", fontSize: 12 }}
                      disabled={pendingKey === "pin:" + c.id}
                      onClick={async () => {
                        const ok = await run(
                          "pin",
                          { id: c.pool, mid: c.id },
                          "pin:" + c.id,
                        );
                        if (ok) {
                          load(filter, appliedQuery, page);
                          onChanged?.();
                        }
                      }}
                    >
                      {c.pinned ? "取消翻牌" : "翻牌置顶"}
                    </button>
                    <button
                      type="button"
                      className="lite"
                      style={{ minHeight: 30, padding: "2px 8px", fontSize: 12 }}
                      disabled={pendingKey === "unshare:" + c.id}
                      onClick={async () => {
                        const ok = await run(
                          "unshare",
                          { id: c.pool, mid: c.id, share: !c.share },
                          "unshare:" + c.id,
                        );
                        if (ok) {
                          load(filter, appliedQuery, page);
                          onChanged?.();
                        }
                      }}
                    >
                      {c.share ? "移出飘屏" : "恢复飘屏"}
                    </button>
                    <button
                      type="button"
                      className="lite"
                      style={{ minHeight: 30, padding: "2px 8px", fontSize: 12 }}
                      disabled={pendingKey === "hide:" + c.id}
                      onClick={async () => {
                        const ok = await run(
                          "hide",
                          { id: c.pool, mid: c.id },
                          "hide:" + c.id,
                        );
                        if (ok) {
                          load(filter, appliedQuery, page);
                          onChanged?.();
                        }
                      }}
                    >
                      隐藏
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="on"
                    style={{ minHeight: 30, padding: "2px 8px", fontSize: 12 }}
                    disabled={pendingKey === "restore_cm:" + c.id}
                    onClick={async () => {
                      const ok = await run(
                        "hide",
                        { id: c.pool, mid: c.id, restore: true },
                        "restore_cm:" + c.id,
                      );
                      if (ok) {
                        load(filter, appliedQuery, page);
                        onChanged?.();
                      }
                    }}
                  >
                    恢复显示
                  </button>
                )}
                <button
                  type="button"
                  className="danger"
                  style={{ minHeight: 30, padding: "2px 8px", fontSize: 12 }}
                  disabled={pendingKey === "del_cm:" + c.id}
                  onClick={() =>
                    askConfirm({
                      title: "彻底删除这条留言？",
                      message: "删除后不可恢复。",
                      confirmLabel: "确认删除",
                      danger: true,
                      onConfirm: async () => {
                        const ok = await run(
                          "del_comment",
                          { id: c.pool, mid: c.id },
                          "del_cm:" + c.id,
                        );
                        if (ok) {
                          load(filter, appliedQuery, page);
                          onChanged?.();
                        }
                      },
                    })
                  }
                >
                  彻底删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {(page > 0 || res.hasMore) && (
        <div className="row" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="lite"
            disabled={loading || page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            上一页
          </button>
          <small>第 {page + 1} 页</small>
          <button
            type="button"
            className="lite"
            disabled={loading || !res.hasMore}
            onClick={() => setPage((p) => p + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </article>
  );
}

export function AdminMembersAndLogs({
  adminData,
  initialFilter = "all",
  initialQuery = "",
  refreshTick = 0,
  loading,
  admin,
  pendingKey,
  onSearch,
  fetchRound,
  run,
  askConfirm,
  onMutated,
  onOpenUser,
}) {
  const [query, setQuery] = useState(initialQuery || "");
  const [userFilter, setUserFilter] = useState(initialFilter);
  const [logKind, setLogKind] = useState("all");
  const [logQuery, setLogQuery] = useState("");
  const [appliedLogQuery, setAppliedLogQuery] = useState("");
  const [logPage, setLogPage] = useState(0);
  const [logLoading, setLogLoading] = useState(false);
  const [logRes, setLogRes] = useState({
    items: adminData?.logs || [],
    hasMore: false,
  });

  useEffect(() => {
    setUserFilter(initialFilter || "all");
  }, [initialFilter]);

  useEffect(() => {
    setQuery(initialQuery || "");
  }, [initialQuery]);

  const loadLogs = useCallback(
    async (k = logKind, q = appliedLogQuery, p = logPage) => {
      if (!fetchRound) return;
      setLogLoading(true);
      try {
        const data = await fetchRound("admin_logs", {
          kind: k,
          query: q,
          page: p,
        });
        setLogRes(data || { items: [], hasMore: false });
      } catch {
      } finally {
        setLogLoading(false);
      }
    },
    [fetchRound, logKind, appliedLogQuery, logPage],
  );

  useEffect(() => {
    loadLogs(logKind, appliedLogQuery, logPage);
  }, [loadLogs, logKind, appliedLogQuery, logPage, refreshTick]);

  const users = adminData?.users || [];
  const logs = logRes.items || [];

  return (
    <>
      <article>
        <div className="row">
          <h2>成员列表 · {users.length}</h2>
          <button
            type="button"
            className="lite"
            disabled={loading}
            onClick={() => onSearch(query, userFilter)}
          >
            {loading ? "加载中…" : "刷新"}
          </button>
        </div>

        <form
          className="inline-bar"
          onSubmit={(ev) => {
            ev.preventDefault();
            onSearch(query, userFilter);
          }}
        >
          <input
            placeholder="搜 @username / 昵称 / 群名片 / Discord ID…"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
          />
          <button type="submit" className="lite" disabled={loading}>
            搜索
          </button>
        </form>

        <div className="filters">
          {[
            ["all", "全部"],
            ["online", "在线"],
            ["banned", "已拉黑"],
            ["flagged", "有风控"],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={userFilter === k ? "on" : "lite"}
              onClick={() => {
                setUserFilter(k);
                onSearch(query, k);
              }}
            >
              {label}
            </button>
          ))}
        </div>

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
                    <AvatarImg src={u.avatar} uid={u.uid} size={28} />
                    <div>
                      <div className="tag-row">
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onOpenUser?.(u.uid)}
                        >
                          {fmtUserLabel(u.name, u.username, u.uid)}
                        </button>
                        {u.nick &&
                          u.nick !== u.name &&
                          u.nick !== u.username && (
                            <small className="muted">群名片：{u.nick}</small>
                          )}
                        {u.online && (
                          <span className="chip badge-open">在线</span>
                        )}
                        {u.banned && (
                          <span className="chip badge-err">已拉黑</span>
                        )}
                        {u.flagged && (
                          <span className="chip badge-wait">风控</span>
                        )}
                      </div>
                      <div>
                        <small>
                          Discord ID: {u.uid}
                          {u.banReason ? ` · 拉黑：${u.banReason}` : ""}
                        </small>
                      </div>
                    </div>
                  </div>
                  <small>
                    拿 Key {u.winsTotal}（今日计 {u.winsToday}）· 投蛋{" "}
                    {u.donatedKeys}
                    {u.inventoryCount > 0 ? `（库存 ${u.inventoryCount}）` : ""}
                  </small>
                </div>

                {admin && (
                  <div className="filters" style={{ marginTop: 8, marginBottom: 0 }}>
                    <button
                      type="button"
                      className="on"
                      style={{ minHeight: 30, padding: "2px 10px", fontSize: 13 }}
                      onClick={() => onOpenUser?.(u.uid)}
                    >
                      查看全链路画像
                    </button>
                    {u.online && (
                      <button
                        type="button"
                        className="danger"
                        style={{
                          minHeight: 30,
                          padding: "2px 10px",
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
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </article>

      <article>
        <div className="row">
          <h2>操作审计日志 · 本页 {logs.length} 条</h2>
          <button
            type="button"
            className="lite"
            disabled={logLoading}
            onClick={() => loadLogs(logKind, appliedLogQuery, logPage)}
          >
            {logLoading ? "加载中…" : "刷新"}
          </button>
        </div>

        <form
          className="inline-bar"
          onSubmit={(ev) => {
            ev.preventDefault();
            setLogPage(0);
            setAppliedLogQuery(logQuery.trim());
          }}
        >
          <select
            style={{ width: "auto", margin: 0, minHeight: 40 }}
            value={logKind}
            onChange={(ev) => {
              setLogKind(ev.target.value);
              setLogPage(0);
            }}
          >
            <option value="all">全部操作类型</option>
            {Object.entries(EVENT_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label} ({k})
              </option>
            ))}
          </select>
          <input
            placeholder="搜 @username / 操作人 / 目标 ID / 详情…"
            value={logQuery}
            onChange={(ev) => setLogQuery(ev.target.value)}
          />
          <button type="submit" className="lite" disabled={logLoading}>
            筛选
          </button>
        </form>

        {!logs.length ? (
          <p className="muted">暂无匹配的管理操作日志。</p>
        ) : (
          <div className="admin-list">
            {logs.map((l) => (
              <div key={l.id} className="admin-item">
                <div className="row">
                  <div className="tag-row">
                    <span className="chip badge-done">
                      {EVENT_LABELS[l.kind] || l.kind}
                    </span>
                    <button
                      type="button"
                      className="link-btn"
                      title={`Discord ID: ${l.actor}`}
                      onClick={() => onOpenUser?.(l.actor)}
                    >
                      {fmtUserLabel(l.actorName, l.actorUsername, l.actor)}
                    </button>
                  </div>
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

        {(logPage > 0 || logRes.hasMore) && (
          <div className="row" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="lite"
              disabled={logLoading || logPage === 0}
              onClick={() => setLogPage((p) => Math.max(0, p - 1))}
            >
              上一页
            </button>
            <small>第 {logPage + 1} 页</small>
            <button
              type="button"
              className="lite"
              disabled={logLoading || !logRes.hasMore}
              onClick={() => setLogPage((p) => p + 1)}
            >
              下一页
            </button>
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

export function AdminWinnerDisplay({
  mode = "list",
  saving = false,
  onChange,
}) {
  const cur = mode === "nest" ? "nest" : "list";
  const nestOn = cur === "nest";
  return (
    <article>
      <div className="row">
        <div>
          <div className="tag-row">
            <h2 style={{ margin: 0 }}>中奖鸡窝样式</h2>
            <span className={"chip " + (nestOn ? "badge-open" : "badge-done")}>
              {nestOn ? "已开启" : "已关闭 · 常规列表"}
            </span>
          </div>
          <small className="muted">
            默认关闭（显示常规列表），开启后已开奖场次的中奖头像躺在鸡窝里。
          </small>
        </div>
        <div className="filters" style={{ margin: 0 }}>
          {[
            ["list", "常规列表"],
            ["nest", "鸡窝"],
          ].map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={cur === val ? "on" : "lite"}
              disabled={saving}
              onClick={() => {
                if (cur !== val) onChange?.(val);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </article>
  );
}

export function AdminPresetCopy({
  enabled = false,
  bank = "",
  savingToggle = false,
  savingBank = false,
  onToggle,
  onSaveBank,
}) {
  const [text, setText] = useState(bank || "");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) setText(bank || "");
  }, [bank, dirty]);

  const { lines, warnings } = useMemo(() => inspectPresetBank(text), [text]);
  const savedCount = useMemo(
    () => inspectPresetBank(bank || "").lines.length,
    [bank],
  );

  return (
    <article>
      <div className="row">
        <div className="tag-row">
          <h2 style={{ margin: 0 }}>留言嘴替</h2>
          <span className={"chip " + (enabled ? "badge-open" : "badge-done")}>
            {enabled ? `已开启 · ${savedCount} 条` : "已关闭"}
          </span>
        </div>
        <button
          type="button"
          className={enabled ? "lite btn-sm" : "on btn-sm"}
          disabled={savingToggle}
          onClick={() => onToggle?.(!enabled)}
        >
          {savingToggle ? "…" : enabled ? "关闭" : "开启"}
        </button>
      </div>

      <p className="muted" style={{ margin: "6px 0 8px" }}>
        一行一条，开启后评论区随机抽 3 条供点选。支持 <code>%name</code> /{" "}
        <code>%s</code> 代指蛋妈，<code>%model</code> 代指模型。
      </p>

      {enabled && savedCount === 0 && (
        <small className="err-text" style={{ display: "block", marginBottom: 6 }}>
          库里还是空的，保存内容后评论区才会显示入口。
        </small>
      )}

      <form
        onSubmit={async (ev) => {
          ev.preventDefault();
          const ok = await onSaveBank?.(text);
          if (ok) setDirty(false);
        }}
      >
        <textarea
          rows={6}
          maxLength={PRESET_BANK_MAX_LEN}
          placeholder="当年扫射恋母癖的时候只有我躲在%name怀里才逃过一劫"
          value={text}
          onChange={(ev) => {
            setText(ev.target.value);
            setDirty(true);
          }}
        />
        {warnings.length > 0 && (
          <small className="err-text" style={{ display: "block", margin: "2px 0 6px" }}>
            {warnings.slice(0, 3).join("；")}
            {warnings.length > 3 ? ` 等 ${warnings.length} 处` : ""}
          </small>
        )}
        <div className="row" style={{ marginTop: 6 }}>
          <div className="tag-row">
            <button type="submit" disabled={savingBank}>
              {savingBank ? "保存中…" : "保存"}
            </button>
            {dirty && (
              <button
                type="button"
                className="lite"
                onClick={() => {
                  setText(bank || "");
                  setDirty(false);
                }}
              >
                还原
              </button>
            )}
          </div>
          <small className="muted">{lines.length} 条</small>
        </div>
      </form>
    </article>
  );
}
