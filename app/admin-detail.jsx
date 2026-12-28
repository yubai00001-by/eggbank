"use client";
import React, { useEffect, useState, useCallback } from "react";
import { WinnerShowcase } from "./winners.jsx";

const POOL_STATUS_LABELS = {
  review: "留存待放",
  scheduled: "待开放",
  open: "进行中",
  paused: "已暂停",
  closed: "已封盘",
  settled: "已开奖",
  withdrawn: "已撤回",
};

const POOL_KIND_LABELS = {
  flash: "闪电池",
  normal: "常规池",
  tea: "茶叶蛋",
};

const REVIEW_LABELS = {
  watch: "待核实",
  held: "已暂缓",
  appeal: "复核中",
  released: "已放行",
};

function fmtFull(t) {
  if (!t) return "-";
  return new Date(t).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function fmtUserLabel(name, username, uid = "") {
  const n = String(name || uid || "").trim();
  const u = String(username || "").trim();
  if (!u) return n;
  if (!n || n.toLowerCase() === u.toLowerCase()) return "@" + u;
  return `${n} (@${u})`;
}

function toDatetimeLocal(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

function Avatar({ src, uid, size = 24 }) {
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

function formatModelItemsText(items) {
  if (!Array.isArray(items) || !items.length) return "";
  return items
    .map((m) => (m?.usage ? `${m.model} ${m.usage}` : m?.model || ""))
    .filter(Boolean)
    .join(", ");
}

function parseModelItemsText(raw) {
  return String(raw || "")
    .split(/[,，/\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((part) => {
      const idx = part.lastIndexOf(" ");
      if (idx > 0) {
        return {
          model: part.slice(0, idx).trim().slice(0, 24),
          usage: part.slice(idx + 1).trim().slice(0, 24),
        };
      }
      return { model: part.slice(0, 24), usage: "" };
    })
    .filter((x) => x && x.model);
}

function PoolEditForm({ pool, pendingKey, run, onSaved }) {
  const isTea = pool.duration_preset === "slow";
  const isEditableActive = ["review", "scheduled", "open", "paused"].includes(
    pool.status,
  );
  const [baseTitle, setBaseTitle] = useState(
    pool.baseTitle || pool.title || "",
  );
  const [modelsText, setModelsText] = useState(
    formatModelItemsText(pool.modelItems),
  );
  const [modelsTouched, setModelsTouched] = useState(false);
  const [expireLabel, setExpireLabel] = useState(pool.expireLabel || "");
  const [note, setNote] = useState(pool.note || "");
  const [alias, setAlias] = useState(pool.alias || "");
  const [question, setQuestion] = useState(pool.question || "");
  const [maxParticipants, setMaxParticipants] = useState(
    String(pool.max_participants || pool.key_count || 1),
  );
  const [fullAction, setFullAction] = useState(
    pool.full_action === "draw" ? "draw" : "lock",
  );
  const [opensStr, setOpensStr] = useState(toDatetimeLocal(pool.opens_at));
  const [drawStr, setDrawStr] = useState(toDatetimeLocal(pool.draw_at));
  const [opensTouched, setOpensTouched] = useState(false);
  const [drawTouched, setDrawTouched] = useState(false);
  const [comments, setComments] = useState(!!pool.comments);
  const [screen, setScreen] = useState(!!pool.screen);
  const [honor, setHonor] = useState(!!pool.honor);

  useEffect(() => {
    setBaseTitle(pool.baseTitle || pool.title || "");
    setModelsText(formatModelItemsText(pool.modelItems));
    setModelsTouched(false);
    setExpireLabel(pool.expireLabel || "");
    setNote(pool.note || "");
    setAlias(pool.alias || "");
    setQuestion(pool.question || "");
    setMaxParticipants(String(pool.max_participants || pool.key_count || 1));
    setFullAction(pool.full_action === "draw" ? "draw" : "lock");
    setOpensStr(toDatetimeLocal(pool.opens_at));
    setDrawStr(toDatetimeLocal(pool.draw_at));
    setOpensTouched(false);
    setDrawTouched(false);
    setComments(!!pool.comments);
    setScreen(!!pool.screen);
    setHonor(!!pool.honor);
  }, [pool]);

  const extendDraw = (addMin) => {
    const cur = drawTouched && drawStr ? new Date(drawStr).getTime() : pool.draw_at;
    const base = Number.isFinite(cur) ? Math.max(cur, Date.now()) : Date.now();
    setDrawStr(toDatetimeLocal(base + addMin * 60000));
    setDrawTouched(true);
  };

  const floor = Math.max(pool.key_count || 1, pool.current_count || 0);

  if (pool.status === "withdrawn") {
    return <p className="muted">已撤回的场次不可编辑。</p>;
  }

  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault();
        const payload = {
          id: pool.id,
          baseTitle,
          ...(modelsTouched
            ? { modelItems: parseModelItemsText(modelsText) }
            : {}),
          expireLabel,
          note,
        };
        if (!isTea) {
          payload.alias = alias;
          payload.comments = comments;
          payload.screen = comments && screen;
          payload.honor = honor;
        }
        if (isEditableActive) {
          if (!isTea) payload.question = question;
          payload.maxParticipants = Number(maxParticipants);
          payload.fullAction = fullAction;
          if (opensTouched && opensStr)
            payload.opensAt = new Date(opensStr).getTime();
          if (drawTouched && drawStr)
            payload.drawAt = new Date(drawStr).getTime();
        }
        const ok = await run("admin_edit_pool", payload, "admin_edit_pool:" + pool.id);
        if (ok) onSaved?.();
      }}
    >
      {!isEditableActive && (
        <p className="muted">
          当前场次已封盘/开奖，仅可调整展示文案与留言/飘屏/荣誉墙开关。
        </p>
      )}
      <div className="rule-grid">
        <label>
          场次主题名（≤30字）
          <input
            value={baseTitle}
            maxLength={30}
            required
            onChange={(ev) => setBaseTitle(ev.target.value)}
          />
        </label>
        <label>
          模型与次数（逗号分隔，如 4C 10次, 4N 20次）
          <input
            value={modelsText}
            maxLength={120}
            placeholder="选填，例如：4C 10次, 4N 20次"
            onChange={(ev) => {
              setModelsText(ev.target.value);
              setModelsTouched(true);
            }}
          />
        </label>
        <label>
          到期标签（选填）
          <input
            value={expireLabel}
            maxLength={32}
            placeholder="例如：7天有效 / 长期有效"
            onChange={(ev) => setExpireLabel(ev.target.value)}
          />
        </label>
        {!isTea && (
          <label>
            前台显示别名（≤24字）
            <input
              value={alias}
              maxLength={24}
              onChange={(ev) => setAlias(ev.target.value)}
            />
          </label>
        )}
        {isEditableActive && (
          <>
            <label>
              人数上限（{floor}–5000）
              <input
                type="number"
                min={floor}
                max={5000}
                required
                value={maxParticipants}
                onChange={(ev) => setMaxParticipants(ev.target.value)}
              />
            </label>
            <label>
              满员策略
              <select
                value={fullAction}
                onChange={(ev) => setFullAction(ev.target.value)}
              >
                <option value="lock">满员锁车（等到点开奖）</option>
                <option value="draw">满员即开（人满立刻开）</option>
              </select>
            </label>
            <label>
              开放时间
              <input
                type="datetime-local"
                value={opensStr}
                onChange={(ev) => {
                  setOpensStr(ev.target.value);
                  setOpensTouched(true);
                }}
              />
            </label>
            <label>
              开奖时间（与开放间隔 1分–24小时）
              <input
                type="datetime-local"
                value={drawStr}
                onChange={(ev) => {
                  setDrawStr(ev.target.value);
                  setDrawTouched(true);
                }}
              />
            </label>
          </>
        )}
      </div>

      {isEditableActive && (
        <div className="filters" style={{ marginTop: 0 }}>
          <small className="muted" style={{ alignSelf: "center" }}>
            快捷延时开奖：
          </small>
          {[5, 15, 30, 60].map((m) => (
            <button
              key={m}
              type="button"
              className="lite"
              onClick={() => extendDraw(m)}
            >
              +{m >= 60 ? "1小时" : m + "分钟"}
            </button>
          ))}
        </div>
      )}

      {isEditableActive && !isTea && (
        <label>
          报名问答题目（留空表示无需回答）
          <input
            value={question}
            maxLength={80}
            placeholder="例如：说出今天最开心的一件事"
            onChange={(ev) => setQuestion(ev.target.value)}
          />
        </label>
      )}

      <label>
        场次说明（≤200字）
        <textarea
          rows={2}
          value={note}
          maxLength={200}
          onChange={(ev) => setNote(ev.target.value)}
        />
      </label>

      {!isTea && (
        <div className="check-row">
          <label>
            <input
              type="checkbox"
              checked={comments}
              onChange={(ev) => {
                setComments(ev.target.checked);
                if (!ev.target.checked) setScreen(false);
              }}
            />{" "}
            开放留言区
          </label>
          <label>
            <input
              type="checkbox"
              checked={screen}
              disabled={!comments}
              onChange={(ev) => setScreen(ev.target.checked)}
            />{" "}
            允许上飘屏
          </label>
          <label>
            <input
              type="checkbox"
              checked={honor}
              onChange={(ev) => setHonor(ev.target.checked)}
            />{" "}
            展示在荣誉墙
          </label>
        </div>
      )}

      <div className="modal-actions">
        <button
          type="submit"
          className="on"
          disabled={pendingKey === "admin_edit_pool:" + pool.id}
        >
          {pendingKey === "admin_edit_pool:" + pool.id
            ? "保存中…"
            : "保存场次修改"}
        </button>
      </div>
    </form>
  );
}

function PoolInspector({
  id,
  winnerDisplay = "list",
  fetchRound,
  run,
  pendingKey,
  askConfirm,
  askInput,
  onOpenPool,
  onOpenUser,
  onMutated,
}) {
  const [sub, setSub] = useState("tickets");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [detail, setDetail] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await fetchRound("admin_pool", { id });
      setDetail(res);
    } catch (e) {
      setErr(e?.message || "加载场次详情失败");
    } finally {
      setLoading(false);
    }
  }, [fetchRound, id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !detail) return <p className="muted">正在加载场次全透视…</p>;
  if (err && !detail) {
    return (
      <div>
        <p className="err-text">{err}</p>
        <button type="button" className="lite" onClick={load}>
          重试
        </button>
      </div>
    );
  }
  if (!detail) return null;

  const { pool, tickets = [], vault = [], unassignedCount = 0 } = detail;
  const invalidCount = vault.filter((v) => v.feedback === "invalid").length;
  const activeWinsCount = vault.filter((v) => v.winner && v.winActive).length;
  const poolWinners =
    pool.status === "settled"
      ? vault
          .filter((v) => v.winner)
          .map((v) => ({
            slot: v.slot,
            uid: v.winner,
            name: v.winnerName || v.winner,
            username: v.winnerUsername || "",
            avatar: v.winnerAvatar || null,
            claimed: Boolean(v.firstView),
            reheated: Boolean(v.reheated),
            feedback: v.feedback || null,
          }))
      : [];

  const exportCsv = () => {
    const rows = vault.map((v) => [
      pool.id,
      pool.title,
      v.slot ?? "",
      v.masked,
      v.models,
      v.baseUrl,
      v.donorName,
      v.donorUsername ? "@" + v.donorUsername : "",
      v.donor,
      v.winnerName || "未分配",
      v.winnerUsername ? "@" + v.winnerUsername : "",
      v.winner || "",
      v.firstView ? fmtFull(v.firstView) : v.winner ? "未领取" : "-",
      v.feedback === "ok" ? "可用" : v.feedback === "invalid" ? "失效" : "",
      v.review ? REVIEW_LABELS[v.review] || v.review : "",
    ]);
    downloadCsv(
      `场次明细_${pool.id.slice(0, 8)}.csv`,
      [
        "场次ID",
        "场次标题",
        "槽位",
        "脱敏Key",
        "模型",
        "接口地址",
        "真实投蛋昵称",
        "投蛋Username",
        "投蛋DiscordID",
        "中奖昵称",
        "中奖Username",
        "中奖DiscordID",
        "领取状态",
        "反馈",
        "风控",
      ],
      rows,
    );
  };

  return (
    <div>
      <div className="admin-item" style={{ marginBottom: 10 }}>
        <div className="row">
          <div>
            <span className="chip badge-open">
              {POOL_KIND_LABELS[pool.kind] || pool.duration_preset} ·{" "}
              {POOL_STATUS_LABELS[pool.status] || pool.status}
            </span>{" "}
            {pool.reheated && <span className="chip badge-wait">回锅池</span>}{" "}
            {pool.frozen && <span className="chip badge-err">已冻结</span>}
          </div>
          <small>ID: {pool.id}</small>
        </div>
        <h3 style={{ margin: "8px 0 4px" }}>{pool.title}</h3>
        <div className="tag-row">
          <small>真实发蛋人：</small>
          <button
            type="button"
            className="link-btn"
            onClick={() => onOpenUser(pool.donor)}
          >
            <Avatar src={pool.donorAvatar} uid={pool.donor} size={18} />
            {fmtUserLabel(pool.donorName, pool.donorUsername, pool.donor)} ({pool.donor})
          </button>
          <small>· 前台显示：{pool.alias}</small>
        </div>
        {pool.reheated && (
          <div className="tag-row" style={{ marginTop: 4 }}>
            <small>回锅经手人：</small>
            {pool.reheatedBy ? (
              <button
                type="button"
                className="link-btn"
                onClick={() => onOpenUser(pool.reheatedBy)}
              >
                <Avatar src={pool.reheaterAvatar} uid={pool.reheatedBy} size={16} />
                {fmtUserLabel(
                  pool.reheaterName,
                  pool.reheaterUsername,
                  pool.reheatedBy,
                )}{" "}
                ({pool.reheatedBy})
              </button>
            ) : (
              <small>-</small>
            )}
            <small>
              · 前台：{pool.reheatAnon ? "匿名" : pool.reheatByName || "成员"}
            </small>
            {pool.fromPool && onOpenPool && (
              <button
                type="button"
                className="link-btn"
                onClick={() => onOpenPool(pool.fromPool)}
              >
                查看原场次 →
              </button>
            )}
          </div>
        )}
        {Array.isArray(pool.roster) && pool.roster.length > 0 && (
          <div className="tag-row" style={{ marginTop: 4 }}>
            <small>共享池明细：</small>
            {pool.roster.map((r, i) => (
              <button
                key={r.uid + "-" + i}
                type="button"
                className="link-btn"
                title={`Discord ID: ${r.uid}`}
                onClick={() => onOpenUser(r.uid)}
              >
                <Avatar src={r.avatar} uid={r.uid} size={16} />
                {fmtUserLabel(r.realName, r.username, r.uid)} ×{r.n}
              </button>
            ))}
          </div>
        )}
        <small style={{ display: "block", marginTop: 6 }}>
          名额：{pool.current_count}/{pool.max_participants} · Key：{pool.key_count} 枚
          {unassignedCount > 0 ? `（含 ${unassignedCount} 枚未中出已退回库存）` : ""}
          {" · "}策略：{pool.full_action === "draw" ? "满员即开" : "满员锁车"}
          <br />
          开放：{fmtFull(pool.opens_at)} · 开奖：{fmtFull(pool.closed_at || pool.draw_at)}
        </small>
        {pool.status === "settled" && (
          <WinnerShowcase
            winners={poolWinners}
            mode={winnerDisplay}
            staff
            keyCount={pool.key_count}
            onOpenUser={onOpenUser}
          />
        )}
        <div className="filters" style={{ marginTop: 8, marginBottom: 0 }}>
          <button type="button" className="lite" onClick={load} disabled={loading}>
            {loading ? "刷新中…" : "刷新详情"}
          </button>
          <button type="button" className="lite" onClick={exportCsv}>
            导出本场 CSV
          </button>
          {invalidCount > 0 && (
            <button
              type="button"
              className="on"
              disabled={pendingKey === "clear_win:" + pool.id}
              onClick={() =>
                askConfirm({
                  title: "撤销失效 Key 中奖者冷却？",
                  message: `将为本场反馈「失效」的 ${invalidCount} 位中奖者撤销冷却与今日中奖计数（历史中奖记录保留）。`,
                  confirmLabel: "确认撤销冷却",
                  onConfirm: async () => {
                    const ok = await run(
                      "clear_win",
                      { scope: "pool_invalid", id: pool.id, reason: "失效Key补偿" },
                      "clear_win:" + pool.id,
                    );
                    if (ok) {
                      load();
                      onMutated?.();
                    }
                  },
                })
              }
            >
              撤销失效中奖人冷却 ({invalidCount})
            </button>
          )}
          {activeWinsCount > 0 && (
            <button
              type="button"
              className="lite"
              disabled={pendingKey === "clear_win_all:" + pool.id}
              onClick={() =>
                askConfirm({
                  title: "撤销本场全部中奖人冷却？",
                  message: `将为本场全部 ${activeWinsCount} 位计入冷却的中奖人撤销冷却与今日额度。`,
                  confirmLabel: "确认撤销全场冷却",
                  danger: true,
                  onConfirm: async () => {
                    const ok = await run(
                      "clear_win",
                      { scope: "pool", id: pool.id, reason: "全场冷却撤销" },
                      "clear_win_all:" + pool.id,
                    );
                    if (ok) {
                      load();
                      onMutated?.();
                    }
                  },
                })
              }
            >
              撤销全场冷却 ({activeWinsCount})
            </button>
          )}
        </div>
      </div>

      <div className="subnav" style={{ margin: "8px 0 10px" }}>
        {[
          ["tickets", `报名队列 (${tickets.length})`],
          ["vault", `Key 与中奖 (${vault.length})`],
          ["edit", "编辑场次"],
        ].map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={sub === k ? "on" : "lite"}
            onClick={() => setSub(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {sub === "tickets" && (
        <div className="admin-list">
          {!tickets.length ? (
            <p className="muted">当前还没有成员报名。</p>
          ) : (
            tickets.map((t, idx) => (
              <div key={t.uid} className="admin-item">
                <div className="row">
                  <div className="tag-row">
                    <small>#{idx + 1}</small>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onOpenUser(t.uid)}
                    >
                      <Avatar src={t.avatar} uid={t.uid} size={20} />
                      {fmtUserLabel(t.name, t.username, t.uid)} ({t.uid})
                    </button>
                    {t.won && <span className="chip badge-open">已中奖</span>}
                    {t.banned && <span className="chip badge-err">已拉黑</span>}
                    {t.netTag && (
                      <span className="chip badge-wait">
                        同网 {t.netTag} ({t.sharedNetCount}人)
                      </span>
                    )}
                    {t.review && (
                      <span className="chip badge-err">
                        {REVIEW_LABELS[t.review] || t.review}
                      </span>
                    )}
                  </div>
                  <div className="tag-row">
                    <small>{fmtFull(t.joinedAt)}</small>
                    {pool.canKick && (
                      <button
                        type="button"
                        className="danger"
                        style={{ margin: 0, minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                        disabled={pendingKey === "kick_ticket:" + t.uid}
                        onClick={() =>
                          askInput({
                            title: `将 ${t.name} 踢出本场队列？`,
                            message: "移出后名额立即释放，操作记入审计日志。",
                            placeholder: "选填踢出原因",
                            maxLength: 100,
                            confirmLabel: "确认踢出",
                            danger: true,
                            onConfirm: async (reason) => {
                              const ok = await run(
                                "kick_ticket",
                                { id: pool.id, who: t.uid, reason },
                                "kick_ticket:" + t.uid,
                              );
                              if (ok) {
                                load();
                                onMutated?.();
                              }
                            },
                          })
                        }
                      >
                        踢出队列
                      </button>
                    )}
                  </div>
                </div>
                {t.answer && (
                  <small style={{ display: "block", marginTop: 4 }}>
                    问答回答：{t.answer}
                  </small>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {sub === "vault" && (
        <div className="admin-list">
          {!vault.length ? (
            <p className="muted">
              本场当前没有挂在池里的 Key（若已开奖且无人报名，未分配 Key 已退回原投蛋人库存）。
            </p>
          ) : (
            vault.map((v) => (
              <div key={v.id} className="admin-item">
                <div className="row">
                  <div className="tag-row">
                    <b>#{v.slot ?? "-"}</b>
                    <code>{v.masked}</code>
                    {v.models && (
                      <span className="chip badge-done">{v.models}</span>
                    )}
                    {v.validity && (
                      <span className="chip badge-done">{v.validity}</span>
                    )}
                  </div>
                  <div className="tag-row">
                    {v.winner ? (
                      <>
                        <span
                          className={
                            "chip " + (v.firstView ? "badge-open" : "badge-wait")
                          }
                        >
                          {v.firstView ? "已领取" : "已中未领"}
                        </span>
                        {v.feedback && (
                          <span
                            className={
                              "chip " +
                              (v.feedback === "ok" ? "badge-open" : "badge-err")
                            }
                          >
                            {v.feedback === "ok" ? "反馈可用" : "反馈失效"}
                          </span>
                        )}
                        {v.reheated &&
                          (v.reheatToPool && onOpenPool ? (
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => onOpenPool(v.reheatToPool)}
                            >
                              已回锅 →
                            </button>
                          ) : (
                            <span className="chip badge-wait">已回锅</span>
                          ))}
                        {v.review && (
                          <span className="chip badge-err">
                            {REVIEW_LABELS[v.review] || v.review}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="chip badge-done">待抽 / 未分配</span>
                    )}
                  </div>
                </div>
                <div className="tag-row" style={{ marginTop: 6 }}>
                  <small>出蛋：</small>
                  <button
                    type="button"
                    className="link-btn"
                    title={`Discord ID: ${v.donor}`}
                    onClick={() => onOpenUser(v.donor)}
                  >
                    <Avatar src={v.donorAvatar} uid={v.donor} size={16} />
                    {fmtUserLabel(v.donorName, v.donorUsername, v.donor)}
                  </button>
                  {v.winner && (
                    <>
                      <small>→ 中奖：</small>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onOpenUser(v.winner)}
                      >
                        <Avatar src={v.winnerAvatar} uid={v.winner} size={16} />
                        {fmtUserLabel(v.winnerName, v.winnerUsername, v.winner)} ({v.winner})
                      </button>
                    </>
                  )}
                </div>
                {v.baseUrl && (
                  <small style={{ display: "block", marginTop: 4 }}>
                    接口：{v.baseUrl}
                    {v.firstView ? ` · 领取时间：${fmtFull(v.firstView)}` : ""}
                  </small>
                )}
                {v.winner && (
                  <div className="filters" style={{ marginTop: 6, marginBottom: 0 }}>
                    {v.review !== "held" && !v.reheated && (
                      <button
                        type="button"
                        className="danger"
                        style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                        disabled={pendingKey === "hold:" + pool.id + v.winner}
                        onClick={() =>
                          askInput({
                            title: `暂缓 ${v.winnerName} 领取本场 Key？`,
                            placeholder: "请输入暂缓原因",
                            required: true,
                            confirmLabel: "确认暂缓",
                            danger: true,
                            onConfirm: async (reason) => {
                              const ok = await run(
                                "hold",
                                { id: pool.id, who: v.winner, reason },
                                "hold:" + pool.id + v.winner,
                              );
                              if (ok) {
                                load();
                                onMutated?.();
                              }
                            },
                          })
                        }
                      >
                        暂缓领取
                      </button>
                    )}
                    {["held", "appeal", "watch"].includes(v.review) && (
                      <button
                        type="button"
                        className="on"
                        style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                        disabled={pendingKey === "release:" + pool.id + v.winner}
                        onClick={async () => {
                          const ok = await run(
                            "release",
                            { id: pool.id, who: v.winner, reason: "管理员放行" },
                            "release:" + pool.id + v.winner,
                          );
                          if (ok) {
                            load();
                            onMutated?.();
                          }
                        }}
                      >
                        放行领取
                      </button>
                    )}
                    {v.winActive && (
                      <button
                        type="button"
                        className="lite"
                        style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                        disabled={pendingKey === "cw:" + pool.id + v.winner}
                        onClick={async () => {
                          const ok = await run(
                            "clear_win",
                            { scope: "one", id: pool.id, who: v.winner, reason: "单条撤销冷却" },
                            "cw:" + pool.id + v.winner,
                          );
                          if (ok) {
                            load();
                            onMutated?.();
                          }
                        }}
                      >
                        撤销该条冷却
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {sub === "edit" && (
        <PoolEditForm
          pool={pool}
          pendingKey={pendingKey}
          run={run}
          onSaved={() => {
            load();
            onMutated?.();
          }}
        />
      )}
    </div>
  );
}

function UserInspector({
  who,
  fetchRound,
  run,
  pendingKey,
  askConfirm,
  askInput,
  onOpenPool,
  onOpenUser,
  onMutated,
}) {
  const [sub, setSub] = useState("won");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [data, setData] = useState(null);
  const [banOpen, setBanOpen] = useState(false);
  const [banReason, setBanReason] = useState("");
  const [holdUnclaimed, setHoldUnclaimed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await fetchRound("admin_user", { who });
      setData(res);
    } catch (e) {
      setErr(e?.message || "加载成员画像失败");
    } finally {
      setLoading(false);
    }
  }, [fetchRound, who]);

  useEffect(() => {
    setBanOpen(false);
    setBanReason("");
    setHoldUnclaimed(false);
    load();
  }, [load]);

  if (loading && !data) return <p className="muted">正在加载成员全链路画像…</p>;
  if (err && !data) {
    return (
      <div>
        <p className="err-text">{err}</p>
        <button type="button" className="lite" onClick={load}>
          重试
        </button>
      </div>
    );
  }
  if (!data) return null;

  const {
    profile: p,
    participations = [],
    wonKeys = [],
    donatedFlows = [],
    inventory = [],
    relatedAccounts = [],
    reviews = [],
  } = data;

  return (
    <div>
      <div className="admin-item" style={{ marginBottom: 10 }}>
        <div className="row">
          <div className="tag-row">
            <Avatar src={p.avatar} uid={p.uid} size={36} />
            <div>
              <div>
                <b>{p.name}</b>{" "}
                {p.username && (
                  <code style={{ fontSize: 13 }}>@{p.username}</code>
                )}{" "}
                {p.nick && p.nick !== p.name && p.nick !== p.username && (
                  <small className="muted">（群名片：{p.nick}）</small>
                )}{" "}
                {p.online && (
                  <span className="chip badge-open">
                    在线 ({p.sessionCount} 会话)
                  </span>
                )}{" "}
                {p.banned && <span className="chip badge-err">已拉黑</span>}{" "}
                {p.inCooldown && (
                  <span className="chip badge-wait">
                    冷却至 {fmtFull(p.cooldownEnd)}
                  </span>
                )}
              </div>
              <small>
                Discord ID: {p.uid}
                {p.createdAt ? ` · 建档：${fmtFull(p.createdAt)}` : ""}
              </small>
            </div>
          </div>
          <button type="button" className="lite" onClick={load} disabled={loading}>
            {loading ? "刷新中…" : "刷新"}
          </button>
        </div>

        {p.banned && (
          <p className="err-text" style={{ margin: "6px 0 2px", fontSize: 13 }}>
            拉黑原因：{p.banReason || "管理员限制参与"}
            {p.bannedAt ? `（${fmtFull(p.bannedAt)}）` : ""}
          </p>
        )}

        <div className="stat-grid" style={{ margin: "10px 0 6px" }}>
          <div className="stat-box">
            <b>{p.winsTotal}</b>
            <span>累计拿 Key</span>
          </div>
          <div className="stat-box">
            <b>
              {p.winsToday}/{p.dailyLimit}
            </b>
            <span>今日中奖计数</span>
          </div>
          <div className="stat-box">
            <b>{p.donatedTotal}</b>
            <span>累计投蛋</span>
          </div>
          <div className="stat-box">
            <b>{p.inventoryCount}</b>
            <span>未发库存</span>
          </div>
        </div>

        <div className="filters" style={{ margin: "6px 0 0" }}>
          {!p.banned ? (
            <button
              type="button"
              className="danger"
              onClick={() => setBanOpen((v) => !v)}
            >
              {banOpen ? "收起拉黑表单" : "站内拉黑"}
            </button>
          ) : (
            <button
              type="button"
              className="on"
              disabled={pendingKey === "unban:" + p.uid}
              onClick={() =>
                askConfirm({
                  title: `解除 ${p.name} 的拉黑？`,
                  message: "解除后该成员可重新参与报名、投蛋与互动。",
                  confirmLabel: "确认解封",
                  onConfirm: async () => {
                    const ok = await run(
                      "unban_user",
                      { who: p.uid },
                      "unban:" + p.uid,
                    );
                    if (ok) {
                      load();
                      onMutated?.();
                    }
                  },
                })
              }
            >
              解除拉黑
            </button>
          )}
          {p.online && (
            <button
              type="button"
              className="lite"
              disabled={pendingKey === "kick:" + p.uid}
              onClick={async () => {
                const ok = await run("kick", { who: p.uid }, "kick:" + p.uid);
                if (ok) {
                  load();
                  onMutated?.();
                }
              }}
            >
              强制下线
            </button>
          )}
          {(p.winsToday > 0 || p.inCooldown) && (
            <button
              type="button"
              className="lite"
              disabled={pendingKey === "cw_u:" + p.uid}
              onClick={() =>
                askConfirm({
                  title: `清空 ${p.name} 当前冷却与今日额度？`,
                  message: "仅清除冷却与今日计数，不删除其历史中奖与 Key 归属。",
                  confirmLabel: "确认清冷却",
                  onConfirm: async () => {
                    const ok = await run(
                      "clear_win",
                      { scope: "user", who: p.uid, reason: "管理员清冷却" },
                      "cw_u:" + p.uid,
                    );
                    if (ok) {
                      load();
                      onMutated?.();
                    }
                  },
                })
              }
            >
              一键清冷却 / 今日计数
            </button>
          )}
        </div>

        {banOpen && !p.banned && (
          <form
            className="inline-panel"
            onSubmit={async (ev) => {
              ev.preventDefault();
              const ok = await run(
                "ban_user",
                { who: p.uid, reason: banReason, holdUnclaimed },
                "ban:" + p.uid,
              );
              if (ok) {
                setBanOpen(false);
                load();
                onMutated?.();
              }
            }}
          >
            <label>
              拉黑原因（对方前台可见，选填）
              <input
                value={banReason}
                maxLength={120}
                placeholder="例如：多号违规刷池 / 投放恶意内容"
                onChange={(ev) => setBanReason(ev.target.value)}
              />
            </label>
            <label style={{ display: "block", marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={holdUnclaimed}
                onChange={(ev) => setHoldUnclaimed(ev.target.checked)}
              />{" "}
              同时暂缓其全部尚未领取的奖品
            </label>
            <button
              type="submit"
              className="danger"
              disabled={pendingKey === "ban:" + p.uid}
            >
              {pendingKey === "ban:" + p.uid ? "处理中…" : "确认拉黑并强制下线"}
            </button>
          </form>
        )}
      </div>

      <div className="filters" style={{ margin: "6px 0 10px" }}>
        {[
          ["won", `拿到的 Key (${wonKeys.length})`],
          ["donated", `投出的去向 (${donatedFlows.length})`],
          ["parts", `参与场次 (${participations.length})`],
          ["rel", `同网关联 (${relatedAccounts.length})`],
          ["inv", `仓库库存 (${inventory.length})`],
          ...(reviews.length ? [["rev", `风控记录 (${reviews.length})`]] : []),
        ].map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={sub === k ? "on" : "lite"}
            onClick={() => setSub(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {sub === "won" && (
        <div className="admin-list">
          {!wonKeys.length ? (
            <p className="muted">该成员暂无中奖记录。</p>
          ) : (
            wonKeys.map((w) => (
              <div key={w.id} className="admin-item">
                <div className="row">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => w.pool && onOpenPool(w.pool)}
                  >
                    🎯 {w.poolTitle}
                  </button>
                  <div className="tag-row">
                    <span
                      className={
                        "chip " + (w.firstView ? "badge-open" : "badge-wait")
                      }
                    >
                      {w.firstView ? "已领取" : "未领取"}
                    </span>
                    {w.feedback && (
                      <span
                        className={
                          "chip " +
                          (w.feedback === "ok" ? "badge-open" : "badge-err")
                        }
                      >
                        {w.feedback === "ok" ? "可用" : "失效"}
                      </span>
                    )}
                    {w.review && (
                      <span className="chip badge-err">
                        {REVIEW_LABELS[w.review] || w.review}
                      </span>
                    )}
                  </div>
                </div>
                <div className="tag-row" style={{ marginTop: 6 }}>
                  <small>来自蛋妈：</small>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => onOpenUser(w.donor)}
                  >
                    <Avatar src={w.donorAvatar} uid={w.donor} size={16} />
                    {fmtUserLabel(w.donorName, w.donorUsername, w.donor)} ({w.donor})
                  </button>
                  <code>{w.masked}</code>
                  {w.models && <span className="chip badge-done">{w.models}</span>}
                </div>
                <small style={{ display: "block", marginTop: 4 }}>
                  {w.baseUrl ? `接口：${w.baseUrl} · ` : ""}
                  开奖：{fmtFull(w.closedAt)}
                  {w.firstView ? ` · 领取：${fmtFull(w.firstView)}` : ""}
                </small>
                <div className="filters" style={{ marginTop: 6, marginBottom: 0 }}>
                  {w.pool && w.review !== "held" && (
                    <button
                      type="button"
                      className="danger"
                      style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                      onClick={() =>
                        askInput({
                          title: "暂缓该笔奖品领取？",
                          placeholder: "请输入暂缓原因",
                          required: true,
                          confirmLabel: "确认暂缓",
                          danger: true,
                          onConfirm: async (reason) => {
                            const ok = await run(
                              "hold",
                              { id: w.pool, who: p.uid, reason },
                              "hold:" + w.pool + p.uid,
                            );
                            if (ok) {
                              load();
                              onMutated?.();
                            }
                          },
                        })
                      }
                    >
                      暂缓领取
                    </button>
                  )}
                  {w.pool && ["held", "appeal", "watch"].includes(w.review) && (
                    <button
                      type="button"
                      className="on"
                      style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                      onClick={async () => {
                        const ok = await run(
                          "release",
                          { id: w.pool, who: p.uid, reason: "管理员放行" },
                          "rel:" + w.pool + p.uid,
                        );
                        if (ok) {
                          load();
                          onMutated?.();
                        }
                      }}
                    >
                      放行领取
                    </button>
                  )}
                  {w.pool && w.winActive && (
                    <button
                      type="button"
                      className="lite"
                      style={{ minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                      onClick={async () => {
                        const ok = await run(
                          "clear_win",
                          { scope: "one", id: w.pool, who: p.uid, reason: "撤销冷却" },
                          "cw:" + w.pool + p.uid,
                        );
                        if (ok) {
                          load();
                          onMutated?.();
                        }
                      }}
                    >
                      撤销此条冷却
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {sub === "donated" && (
        <div className="admin-list">
          {!donatedFlows.length ? (
            <p className="muted">该成员暂无已进入场次的投蛋去向。</p>
          ) : (
            donatedFlows.map((d) => (
              <div key={d.id} className="admin-item">
                <div className="row">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => onOpenPool(d.pool)}
                  >
                    🥚 {d.poolTitle} (#{d.slot ?? "-"})
                  </button>
                  <div className="tag-row">
                    {d.winner ? (
                      <span
                        className={
                          "chip " + (d.firstView ? "badge-open" : "badge-wait")
                        }
                      >
                        {d.firstView ? "对方已领" : "已中未领"}
                      </span>
                    ) : (
                      <span className="chip badge-done">
                        {POOL_STATUS_LABELS[d.poolStatus] || "待抽"}
                      </span>
                    )}
                    {d.feedback && (
                      <span
                        className={
                          "chip " +
                          (d.feedback === "ok" ? "badge-open" : "badge-err")
                        }
                      >
                        {d.feedback === "ok" ? "反馈可用" : "反馈失效"}
                      </span>
                    )}
                  </div>
                </div>
                <div className="tag-row" style={{ marginTop: 6 }}>
                  <code>{d.masked}</code>
                  {d.models && <span className="chip badge-done">{d.models}</span>}
                  {d.winner ? (
                    <>
                      <small>→ 抽中者：</small>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onOpenUser(d.winner)}
                      >
                        <Avatar src={d.winnerAvatar} uid={d.winner} size={16} />
                        {fmtUserLabel(d.winnerName, d.winnerUsername, d.winner)} ({d.winner})
                      </button>
                    </>
                  ) : (
                    <small className="muted">尚未分配</small>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {sub === "parts" && (
        <div className="admin-list">
          {!participations.length ? (
            <p className="muted">该成员暂无场次报名记录。</p>
          ) : (
            participations.map((x) => (
              <div key={x.pool} className="admin-item">
                <div className="row">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => onOpenPool(x.pool)}
                  >
                    {x.title}
                  </button>
                  <div className="tag-row">
                    <span className="chip badge-done">
                      {POOL_STATUS_LABELS[x.status] || x.status}
                    </span>
                    {x.won && <span className="chip badge-open">中奖</span>}
                    {x.canKick && (
                      <button
                        type="button"
                        className="danger"
                        style={{ margin: 0, minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                        onClick={() =>
                          askConfirm({
                            title: `将 ${p.name} 踢出「${x.title}」？`,
                            message: "移出后名额立即释放。",
                            confirmLabel: "确认踢出",
                            danger: true,
                            onConfirm: async () => {
                              const ok = await run(
                                "kick_ticket",
                                { id: x.pool, who: p.uid, reason: "成员画像踢出" },
                                "kick_ticket:" + x.pool,
                              );
                              if (ok) {
                                load();
                                onMutated?.();
                              }
                            },
                          })
                        }
                      >
                        踢出队列
                      </button>
                    )}
                  </div>
                </div>
                <div className="tag-row" style={{ marginTop: 4 }}>
                  <small>蛋妈：</small>
                  <button
                    type="button"
                    className="link-btn"
                    title={`Discord ID: ${x.donor}`}
                    onClick={() => onOpenUser(x.donor)}
                  >
                    {fmtUserLabel(x.donorName, x.donorUsername, x.donor)}
                  </button>
                  <small>· 报名于 {fmtFull(x.joinedAt)}</small>
                </div>
                {x.answer && (
                  <small style={{ display: "block", marginTop: 2 }}>
                    问答：{x.answer}
                  </small>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {sub === "rel" && (
        <div className="admin-list">
          {!relatedAccounts.length ? (
            <p className="muted">
              近 7 天报名信号里未发现与该成员共用同日同 IP 的其他账号。
            </p>
          ) : (
            relatedAccounts.map((r) => (
              <div key={r.uid} className="admin-item">
                <div className="row">
                  <div className="tag-row">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onOpenUser(r.uid)}
                    >
                      <Avatar src={r.avatar} uid={r.uid} size={20} />
                      {fmtUserLabel(r.name, r.username, r.uid)} ({r.uid})
                    </button>
                    {r.banned && <span className="chip badge-err">已拉黑</span>}
                    {r.sameDeviceHits > 0 && (
                      <span className="chip badge-err">
                        同设备关联 {r.sameDeviceHits} 场
                      </span>
                    )}
                  </div>
                  <small>
                    对方累计拿 {r.winsTotal} 枚 · 同网 {r.sharedPools} 场
                    {r.overlapPools > 0 ? `（同场重合 ${r.overlapPools} 场）` : ""}
                    {" · "}
                    {fmtFull(r.lastAt)}
                  </small>
                </div>
                {r.pools?.length > 0 && (
                  <div className="tag-row" style={{ marginTop: 6 }}>
                    <small>重合场次：</small>
                    {r.pools.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        className="link-btn"
                        onClick={() => onOpenPool(pl.id)}
                      >
                        {pl.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {sub === "inv" && (
        <div>
          {inventory.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <button
                type="button"
                className="danger"
                style={{ minHeight: 32, padding: "4px 10px", fontSize: 13 }}
                disabled={pendingKey === "del_inv_all:" + p.uid}
                onClick={() =>
                  askConfirm({
                    title: `清空 ${p.name} 的全部 ${inventory.length} 枚未发出库存？`,
                    message: "删除后不可恢复，仅清理尚未分配到场次的库存 Key。",
                    confirmLabel: "确认清空",
                    danger: true,
                    onConfirm: async () => {
                      const ok = await run(
                        "admin_del_inv",
                        { who: p.uid, ids: inventory.map((x) => x.id) },
                        "del_inv_all:" + p.uid,
                      );
                      if (ok) {
                        load();
                        onMutated?.();
                      }
                    },
                  })
                }
              >
                一键清空该成员全部库存 ({inventory.length})
              </button>
            </div>
          )}
          <div className="admin-list">
            {!inventory.length ? (
              <p className="muted">该成员仓库当前没有未发出的库存 Key。</p>
            ) : (
              inventory.map((item) => (
                <div key={item.id} className="admin-item">
                  <div className="row">
                    <div className="tag-row">
                      <code>{item.masked}</code>
                      {item.models && (
                        <span className="chip badge-done">{item.models}</span>
                      )}
                      {item.validity && (
                        <span className="chip badge-done">{item.validity}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="danger"
                      style={{ margin: 0, minHeight: 28, padding: "2px 8px", fontSize: 12 }}
                      onClick={() =>
                        askConfirm({
                          title: "清理这枚未发出库存？",
                          message: `将永久移除 ${item.masked}。`,
                          confirmLabel: "确认清理",
                          danger: true,
                          onConfirm: async () => {
                            const ok = await run(
                              "admin_del_inv",
                              { who: p.uid, ids: [item.id] },
                              "del_inv:" + item.id,
                            );
                            if (ok) {
                              load();
                              onMutated?.();
                            }
                          },
                        })
                      }
                    >
                      清理
                    </button>
                  </div>
                  {item.baseUrl && (
                    <small style={{ display: "block", marginTop: 4 }}>
                      接口：{item.baseUrl}
                    </small>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {sub === "rev" && (
        <div className="admin-list">
          {reviews.map((r) => (
            <div key={r.pool + r.at} className="admin-item">
              <div className="row">
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => onOpenPool(r.pool)}
                >
                  {r.poolTitle || r.pool}
                </button>
                <span className="chip badge-wait">
                  {REVIEW_LABELS[r.status] || r.status}
                </span>
              </div>
              <small>
                原因：{r.reason} · {fmtFull(r.at)}
              </small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AdminInspectorModal({
  stack,
  winnerDisplay = "list",
  paused = false,
  onBack,
  onClose,
  onOpenPool,
  onOpenUser,
  fetchRound,
  run,
  pendingKey,
  askConfirm,
  askInput,
  onMutated,
}) {
  const current = stack?.[stack.length - 1] || null;

  useEffect(() => {
    if (!current || paused) return;
    const onKey = (ev) => {
      if (ev.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, paused, onClose]);

  if (!current) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose?.();
      }}
    >
      <div className="modal-box admin-modal">
        <div className="modal-head">
          <div className="tag-row">
            {stack.length > 1 && (
              <button
                type="button"
                className="lite"
                style={{ margin: 0, minHeight: 32, padding: "4px 10px", fontSize: 13 }}
                onClick={onBack}
              >
                ← 返回 ({stack.length - 1})
              </button>
            )}
            <h3 style={{ margin: 0 }}>
              {current.kind === "pool" ? "场次全透视与编辑" : "成员全链路画像"}
            </h3>
          </div>
          <button
            type="button"
            className="lite"
            style={{ margin: 0, minHeight: 32, padding: "4px 10px", fontSize: 13 }}
            onClick={onClose}
          >
            关闭
          </button>
        </div>

        {current.kind === "pool" ? (
          <PoolInspector
            key={"pool:" + current.id}
            id={current.id}
            winnerDisplay={winnerDisplay}
            fetchRound={fetchRound}
            run={run}
            pendingKey={pendingKey}
            askConfirm={askConfirm}
            askInput={askInput}
            onOpenPool={onOpenPool}
            onOpenUser={onOpenUser}
            onMutated={onMutated}
          />
        ) : (
          <UserInspector
            key={"user:" + current.who}
            who={current.who}
            fetchRound={fetchRound}
            run={run}
            pendingKey={pendingKey}
            askConfirm={askConfirm}
            askInput={askInput}
            onOpenPool={onOpenPool}
            onOpenUser={onOpenUser}
            onMutated={onMutated}
          />
        )}
      </div>
    </div>
  );
}
