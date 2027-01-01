"use client";
import React, { useEffect, useState, useRef, useCallback, useMemo } from "react";
import Prize from "./Prize.jsx";
import Relay from "./Relay.jsx";
import Report from "./report.jsx";
import { Farm, style } from "./farm.jsx";
import { Wall, Feed, Thread, Brand, PrivacyForm } from "./community.jsx";
import { useTurnstile } from "./turnstile.jsx";
import { Countdown, ToastBanner, ActionModal, SuggestModal } from "./modals.jsx";
import { EggRain } from "./egg-rain.jsx";
import { WinnerShowcase } from "./winners.jsx";
import {
  AdminOverview,
  AdminClusters,
  AdminLedger,
  AdminSuggestions,
  AdminComments,
  AdminMembersAndLogs,
  AdminRulesForm,
  AdminWinnerDisplay,
  AdminPresetCopy,
  fmtUserLabel,
} from "./admin.jsx";
import { AdminInspectorModal } from "./admin-detail.jsx";

const ROLE_NAMES = {
  member: "成员 A",
  guest2: "成员 B",
  guest3: "成员 C",
  donor: "投蛋妈妈",
  admin: "管理员",
  both: "双组成员",
  denied: "无组访客",
};

const POOL_KINDS = {
  flash: "闪电池",
  normal: "常规池",
  tea: "茶叶蛋池",
};

const MODEL_PRESETS = [
  "4C",
  "4N",
  "4H",
  "4He",
  "3.1 Pro",
  "3.8 Flash",
];

const USAGE_PRESETS = ["10次", "20次", "30次", "50次", "100次", "无限次"];

function normalizeUsage(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  return /^\d+$/.test(s) ? s + "次" : s;
}

function next1600Date(extraDays = 0) {
  const now = new Date();
  const target = new Date(now);
  target.setHours(16, 0, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  if (extraDays > 0) target.setDate(target.getDate() + extraDays);
  return target;
}

function toLocalInputValue(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() +
    "-" +
    pad(d.getMonth() + 1) +
    "-" +
    pad(d.getDate()) +
    "T" +
    pad(d.getHours()) +
    ":" +
    pad(d.getMinutes())
  );
}

function formatExpireDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getMonth() +
    1 +
    "/" +
    d.getDate() +
    " " +
    pad(d.getHours()) +
    ":" +
    pad(d.getMinutes()) +
    "到期"
  );
}

function resolveExpireLabel(mode, customDt) {
  if (mode === "next16") return formatExpireDate(next1600Date(0));
  if (mode === "never") return "长期有效";
  if (mode === "custom" && customDt) {
    const d = new Date(customDt);
    if (!Number.isNaN(d.getTime())) return formatExpireDate(d);
  }
  return "";
}

function parsePoolTitle(title, baseTitle, modelItems, modelTags, usageCount, expireLabel) {
  if (Array.isArray(modelItems) && modelItems.length) {
    return {
      base: baseTitle || String(title || "").split(" · ")[0] || title || "",
      items: modelItems.map((x) => ({
        model: x.model || "",
        usage: x.usage || "",
      })),
      expire: expireLabel || "",
    };
  }
  if (Array.isArray(modelTags) && modelTags.length) {
    return {
      base: baseTitle || String(title || "").split(" · ")[0] || title || "",
      items: modelTags.map((m) => ({ model: m, usage: usageCount || "" })),
      expire: expireLabel || "",
    };
  }
  const parts = String(title || "").split(" · ").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 3) {
    const rawSegs = parts[1].split("/").map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 4) {
      return {
        base: parts[0],
        items: rawSegs.map((m) => ({ model: m, usage: parts[2] })),
        expire: parts.slice(3).join(" · "),
      };
    }
    const items = rawSegs.map((seg) => {
      const idx = seg.lastIndexOf(" ");
      return idx > 0
        ? { model: seg.slice(0, idx), usage: seg.slice(idx + 1) }
        : { model: seg, usage: "" };
    });
    return { base: parts[0], items, expire: parts[2] };
  }
  return { base: String(title || ""), items: [], expire: "" };
}

function PoolTitleBadge({
  title,
  baseTitle,
  modelItems,
  modelTags,
  usageCount,
  expireLabel,
}) {
  const { base, items, expire } = parsePoolTitle(
    title,
    baseTitle,
    modelItems,
    modelTags,
    usageCount,
    expireLabel,
  );
  return (
    <span className="pool-title-wrap">
      <span>{base}</span>
      {items.map((it, i) => (
        <span key={it.model + i} className="chip badge-open pool-tag">
          {it.model}
          {it.usage ? <span className="pool-tag-usage">{it.usage}</span> : null}
        </span>
      ))}
      {expire && <span className="chip badge-done pool-tag">{expire}</span>}
    </span>
  );
}

const INITIAL_DRAFT = {
  kind: "normal",
  releaseMode: "default",
  scheduleAt: "",
  hideUntilOpen: false,
  shares: 1,
  modelItems: [],
  customModel: "",
  expireMode: "next16",
  expireCustom: "",
  baseUrl: "",
  models: "",
  validity: "",
  instructions: "",
  codes: "",
  privacy: "discord",
  alias: "",
  note: "",
  question: "",
  comments: true,
  screen: true,
  honor: false,
};

function fmtTime(t) {
  return new Date(t).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function scheduleQuickValue(preset) {
  const now = Date.now();
  if (preset === "hour") {
    const d = new Date(now);
    d.setSeconds(0, 0);
    d.setMinutes(0);
    d.setHours(d.getHours() + 1);
    if (d.getTime() - now < 5 * 60000) d.setHours(d.getHours() + 1);
    return toLocalInputValue(d);
  }
  return toLocalInputValue(new Date(now + Number(preset) * 60000));
}

async function call(path, data) {
  if (import.meta.env.MODE === "offline" && window.bankDemo)
    return window.bankDemo(path, data);
  const read = !data || (path === "round" && ["list", "admin_data"].includes(data.action));
  const signal = read ? AbortSignal.timeout?.(15000) : undefined;
  let res, text;
  try {
    res = await fetch(
      "/bank/" + path,
      data
        ? {
            signal,
            method: "POST",
            headers: { "content-type": "application/json", "x-bank": "1" },
            body: JSON.stringify(data),
          }
        : { signal },
    );
    text = await res.text();
  } catch {
    if (signal?.aborted) throw new Error("加载超时，请重试");
    throw new Error("网络连接失败，请检查网络或代理后重试");
  }
  if (read && res.ok && !text) throw new Error("服务未返回数据，请重试");
  let json = {};
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      if (read || !res.ok)
        throw new Error(`服务响应异常（HTTP ${res.status}），请稍后重试`);
    }
  }
  if (!res.ok) {
    const err = new Error(json.error || `操作失败（HTTP ${res.status}）`);
    err.status = res.status;
    err.verifyRequired = !!json.verifyRequired;
    err.verifyAction = json.verifyAction || "bank";
    throw err;
  }
  return json;
}

function getPoolState(x, nowTs) {
  if (x.frozen) return { label: "异常冻结", badge: "badge-err", group: "other" };
  if (x.status === "review") {
    if (x.autoTeaAt && x.autoTeaAt > nowTs) {
      return { label: "定时待放", badge: "badge-wait", group: "review" };
    }
    return { label: "鸡蛋留存处", badge: "badge-wait", group: "review" };
  }
  if (x.status === "settled")
    return { label: "已开奖", badge: "badge-done", group: "settled" };
  if (x.status === "withdrawn")
    return { label: "已撤回", badge: "badge-done", group: "other" };
  if (x.status === "closed" || x.draw_at <= nowTs)
    return { label: "结算中", badge: "badge-wait", group: "active" };
  if (x.status === "paused")
    return { label: "暂停报名", badge: "badge-wait", group: "active" };
  if (x.opens_at > nowTs)
    return {
      label: x.hideUntilOpen ? "定时待开 · 到点公开" : "定时待开",
      badge: "badge-wait",
      group: "active",
    };
  if (x.current_count >= x.max_participants)
    return { label: "已满员", badge: "badge-wait", group: "active" };
  return { label: "可报名", badge: "badge-open", group: "joinable" };
}

function AdminTextForm({
  title,
  desc,
  value,
  maxLength,
  rows = 4,
  buttonLabel,
  saving,
  onSave,
}) {
  const [text, setText] = useState(value || "");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) setText(value || "");
  }, [value, dirty]);

  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault();
        const ok = await onSave(text.trim());
        if (ok) setDirty(false);
      }}
    >
      {title && <h2>{title}</h2>}
      {desc && <p className="muted">{desc}</p>}
      <textarea
        rows={rows}
        maxLength={maxLength}
        value={text}
        onChange={(ev) => {
          setText(ev.target.value);
          setDirty(true);
        }}
      />
      <button type="submit" disabled={saving}>
        {saving ? "保存中…" : buttonLabel}
      </button>
    </form>
  );
}

function DonateForm({
  draft,
  setDraft,
  pick,
  setPick,
  inventory,
  rules,
  local,
  submitting,
  onSubmit,
  onDeleteInventory,
  askConfirm,
}) {
  const [invOpen, setInvOpen] = useState(pick.length > 0);
  const [expandedInv, setExpandedInv] = useState({});
  const invItems = useMemo(
    () =>
      (inventory || []).map((x) =>
        typeof x === "string"
          ? { id: x, masked: x.slice(0, 8), baseUrl: "", models: "", validity: "", instructions: "" }
          : x,
      ),
    [inventory],
  );
  const invIds = useMemo(() => invItems.map((x) => x.id), [invItems]);
  const update = (patch) => setDraft((prev) => ({ ...prev, ...patch }));
  const teaCap = rules?.teaCap || 100;
  const teaMin = rules?.teaMin || 300;
  const flashMin = rules?.flashMin || 1;
  const normalMin = rules?.normalMin || 3;
  const shortFullAction = rules?.shortFullAction === "draw" ? "draw" : "lock";

  const parsed = useMemo(() => {
    const lines = draft.codes
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const unique = new Set(lines);
    const dupCount = lines.length - unique.size;
    const tooLong = lines.filter((c) => c.length > 200).length;
    const nonTest = local
      ? lines.filter((c) => !c.startsWith("TEST-")).length
      : 0;
    const maxAllowed = draft.kind === "tea" ? teaCap : 500;
    const sharesNum = Math.max(1, Math.min(100, Number(draft.shares) || 1));
    const total = lines.length * sharesNum + pick.length;
    return {
      lines,
      count: lines.length,
      sharesNum,
      dupCount,
      tooLong,
      nonTest,
      maxAllowed,
      total,
      overLimit: total > maxAllowed,
    };
  }, [draft.codes, draft.kind, draft.shares, pick.length, local, teaCap]);

  const onlyReuse = parsed.count === 0 && pick.length > 0;
  const privacy = local && draft.privacy === "discord" ? "anon" : draft.privacy;
  const canHonor = privacy === "named" || privacy === "discord";

  const modelItems = Array.isArray(draft.modelItems) ? draft.modelItems : [];
  const selectedModels = modelItems.map((x) => x.model);
  const normalizedItems = modelItems.map((x) => ({
    model: x.model,
    usage: normalizeUsage(x.usage),
  }));
  const expireMode = draft.expireMode || "next16";
  const resolvedExpire = resolveExpireLabel(expireMode, draft.expireCustom);
  const missingUsageModel = normalizedItems.find((x) => !x.usage);
  const missingSpec =
    normalizedItems.length === 0 || !!missingUsageModel || !resolvedExpire;

  const lastUsage =
    [...modelItems].reverse().find((x) => String(x.usage || "").trim())?.usage ||
    "";

  const toggleModel = (tag) => {
    const clean = String(tag || "").trim().slice(0, 24);
    if (!clean) return;
    if (selectedModels.includes(clean)) {
      update({ modelItems: modelItems.filter((x) => x.model !== clean) });
    } else if (modelItems.length < 6) {
      update({
        modelItems: [...modelItems, { model: clean, usage: lastUsage }],
      });
    }
  };

  const setModelUsage = (modelName, val) => {
    update({
      modelItems: modelItems.map((x) =>
        x.model === modelName ? { ...x, usage: val } : x,
      ),
    });
  };

  const addCustomModel = () => {
    const clean = String(draft.customModel || "").trim().slice(0, 24);
    if (!clean) return;
    const next = selectedModels.includes(clean)
      ? modelItems
      : [...modelItems, { model: clean, usage: lastUsage }].slice(0, 6);
    update({ modelItems: next, customModel: "" });
  };

  const effectiveRelease =
    draft.releaseMode === "default" || !draft.releaseMode
      ? draft.kind === "tea"
        ? "now"
        : "hold"
      : draft.releaseMode;
  const scheduledTs =
    effectiveRelease === "schedule" && draft.scheduleAt
      ? new Date(draft.scheduleAt).getTime()
      : 0;
  const nowRender = Date.now();
  const invalidSchedule =
    effectiveRelease === "schedule" &&
    (!Number.isFinite(scheduledTs) ||
      scheduledTs <= nowRender ||
      scheduledTs > nowRender + 30 * 86400000);

  const hasValidationError =
    missingSpec ||
    invalidSchedule ||
    parsed.total === 0 ||
    parsed.tooLong > 0 ||
    parsed.nonTest > 0 ||
    parsed.overLimit ||
    (!onlyReuse && !draft.baseUrl.trim());

  const previewBaseTitle =
    draft.kind === "tea" ? "茶叶蛋共享池" : POOL_KINDS[draft.kind];

  const handleSubmit = (ev) => {
    ev.preventDefault();
    const modelsSummary = normalizedItems
      .map((x) => x.model + " " + x.usage)
      .join(", ")
      .slice(0, 200);
    const payload = {
      kind: draft.kind,
      releaseMode: effectiveRelease,
      ...(effectiveRelease === "schedule"
        ? {
            when: scheduledTs,
            hideUntilOpen:
              draft.kind !== "tea" && Boolean(draft.hideUntilOpen),
          }
        : {}),
      title: previewBaseTitle,
      modelItems: normalizedItems,
      expireLabel: resolvedExpire,
      parts: 1,
      minutes:
        draft.kind === "tea"
          ? teaMin
          : draft.kind === "flash"
            ? flashMin
            : normalMin,
      reuse: pick,
      codes: draft.codes,
      shares: parsed.sharesNum,
      baseUrl: onlyReuse ? "" : draft.baseUrl.trim(),
      models: onlyReuse ? "" : modelsSummary,
      validity: onlyReuse ? "" : resolvedExpire,
      instructions: onlyReuse ? "" : draft.instructions.trim(),
      privacy,
      alias: privacy === "named" ? draft.alias.trim() : "",
      note: draft.kind === "tea" ? "" : draft.note.trim(),
      question: draft.kind === "tea" ? "" : draft.question.trim(),
      comments: draft.kind !== "tea" && draft.comments,
      screen: draft.kind !== "tea" && draft.comments && draft.screen,
      honor: draft.kind !== "tea" && canHonor && draft.honor,
    };
    onSubmit(payload);
  };

  const privacyOptions = [
    ["anon", "温暖匿名"],
    ...(!local ? [["discord", "公开 Discord 昵称和头像"]] : []),
    ["named", "公开自选署名"],
    ["hidden", "仅管理可见"],
  ];

  return (
    <article>
      <form onSubmit={handleSubmit}>
        <h2>我要投蛋</h2>
        <div className="filters">
          {Object.entries(POOL_KINDS).map(([k, v]) => (
            <button
              type="button"
              className={draft.kind === k ? "on" : "lite"}
              key={k}
              onClick={() =>
                update({
                  kind: k,
                  releaseMode:
                    draft.releaseMode === "schedule" ? "schedule" : "default",
                })
              }
            >
              {v}
            </button>
          ))}
        </div>
        <p className="muted">
          {draft.kind === "tea"
            ? `共享同一轮，${teaCap} 个报名位，满员即开，最长 ${teaMin >= 60 && teaMin % 60 === 0 ? teaMin / 60 + " 小时" : teaMin + " 分钟"}。`
            : `放出后 ${draft.kind === "flash" ? flashMin : normalMin} 分钟开奖，${shortFullAction === "draw" ? "满员立刻开奖" : "满员锁定等截止"}。`}
        </p>

        <div style={{ margin: "12px 0 8px" }}>
          <b>放出时间</b>
          <div className="filters">
            {(draft.kind === "tea"
              ? [
                  ["now", "立即放入共享池"],
                  ["schedule", "定时放入"],
                  ["hold", "先存留存处"],
                ]
              : [
                  ["hold", "先存留存处"],
                  ["schedule", "定时放出"],
                  ["now", "立即放出"],
                ]
            ).map(([val, label]) => (
              <button
                type="button"
                key={val}
                className={effectiveRelease === val ? "on" : "lite"}
                onClick={() =>
                  update({
                    releaseMode: val,
                    scheduleAt:
                      val === "schedule" && !draft.scheduleAt
                        ? scheduleQuickValue(30)
                        : draft.scheduleAt,
                  })
                }
              >
                {label}
              </button>
            ))}
          </div>
          {effectiveRelease === "schedule" && (
            <div>
              <div className="filters" style={{ alignItems: "center" }}>
                {[
                  [10, "10分钟后"],
                  [30, "30分钟后"],
                  [60, "1小时后"],
                  ["hour", "下个整点"],
                ].map(([preset, label]) => (
                  <button
                    type="button"
                    key={preset}
                    className="lite"
                    onClick={() =>
                      update({ scheduleAt: scheduleQuickValue(preset) })
                    }
                  >
                    {label}
                  </button>
                ))}
                <input
                  type="datetime-local"
                  className="compact-dt"
                  required
                  value={draft.scheduleAt}
                  onClick={(ev) => {
                    try {
                      ev.currentTarget.showPicker?.();
                    } catch {}
                  }}
                  onChange={(ev) => update({ scheduleAt: ev.target.value })}
                />
              </div>
              {draft.kind !== "tea" && (
                <p style={{ margin: "4px 0 4px" }}>
                  <label>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.hideUntilOpen)}
                      onChange={(ev) =>
                        update({ hideUntilOpen: ev.target.checked })
                      }
                    />
                    到点前不在大厅展示预告
                  </label>
                </p>
              )}
              {invalidSchedule && (
                <small className="err-text" style={{ display: "block" }}>
                  请选择晚于当前且在 30 天内的放出时间
                </small>
              )}
            </div>
          )}
        </div>

        <div style={{ margin: "12px 0 8px" }}>
          <b>署名方式</b>
          <div className="filters">
            {privacyOptions.map(([val, label]) => (
              <button
                type="button"
                key={val}
                className={privacy === val ? "on" : "lite"}
                onClick={() =>
                  update({
                    privacy: val,
                    honor:
                      val === "named" || val === "discord"
                        ? draft.honor
                        : false,
                  })
                }
              >
                {label}
              </button>
            ))}
          </div>
          {privacy === "named" && (
            <label>
              公开代称
              <input
                maxLength={24}
                placeholder="填写展示在奖池和感谢墙上的称呼"
                value={draft.alias}
                onChange={(ev) => update({ alias: ev.target.value })}
              />
            </label>
          )}
          {draft.kind !== "tea" && canHonor && (
            <p style={{ margin: "4px 0 8px" }}>
              <label>
                <input
                  type="checkbox"
                  checked={draft.honor}
                  onChange={(ev) => update({ honor: ev.target.checked })}
                />
                公开署名加入「蛋妈妈感谢墙」
              </label>
            </p>
          )}
        </div>

        <div className="spec-section">
          <label style={{ display: "block", fontWeight: 700, marginTop: 10 }}>
            包含模型（必选，可多选）
          </label>
          <div className="filters">
            {MODEL_PRESETS.map((m) => {
              const active = selectedModels.includes(m);
              return (
                <button
                  type="button"
                  key={m}
                  className={active ? "on" : "lite"}
                  onClick={() => toggleModel(m)}
                >
                  {m}
                </button>
              );
            })}
            {selectedModels
              .filter((m) => !MODEL_PRESETS.includes(m))
              .map((m) => (
                <button
                  type="button"
                  key={m}
                  className="on"
                  onClick={() => toggleModel(m)}
                  title="点击取消"
                >
                  {m} ×
                </button>
              ))}
          </div>
          <div className="inline-add">
            <input
              type="text"
              maxLength={24}
              placeholder="自定义模型名（回车或点击添加）"
              value={draft.customModel || ""}
              onChange={(ev) => update({ customModel: ev.target.value })}
              onKeyDown={(ev) => {
                if (ev.key === "Enter") {
                  ev.preventDefault();
                  addCustomModel();
                }
              }}
            />
            <button
              type="button"
              className="lite"
              onClick={addCustomModel}
              disabled={!String(draft.customModel || "").trim()}
            >
              添加
            </button>
          </div>

          {modelItems.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <label style={{ display: "block", fontWeight: 700, marginBottom: 6 }}>
                各模型可用次数（必选）
              </label>
              {modelItems.map((item) => {
                const cur = normalizeUsage(item.usage);
                return (
                  <div key={item.model} className="model-usage-row">
                    <span className="chip badge-open pool-tag" style={{ minWidth: 56, textAlign: "center" }}>
                      {item.model}
                    </span>
                    <div className="filters" style={{ margin: 0, flex: 1, alignItems: "center" }}>
                      {USAGE_PRESETS.map((u) => (
                        <button
                          type="button"
                          key={u}
                          className={cur === u ? "on" : "lite"}
                          onClick={() => setModelUsage(item.model, u)}
                        >
                          {u}
                        </button>
                      ))}
                      <input
                        type="text"
                        className="compact-usage"
                        maxLength={16}
                        placeholder="自填次数"
                        value={item.usage || ""}
                        onChange={(ev) => setModelUsage(item.model, ev.target.value)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <label style={{ display: "block", fontWeight: 700, marginTop: 12 }}>
            到期时间
          </label>
          <div className="filters" style={{ alignItems: "center" }}>
            {[
              ["next16", formatExpireDate(next1600Date(0))],
              ["never", "长期有效"],
              ["custom", "自选时间"],
            ].map(([k, label]) => (
              <button
                type="button"
                key={k}
                className={expireMode === k ? "on" : "lite"}
                onClick={() =>
                  update({
                    expireMode: k,
                    expireCustom:
                      k === "custom" && !draft.expireCustom
                        ? toLocalInputValue(next1600Date(0))
                        : draft.expireCustom,
                  })
                }
              >
                {label}
              </button>
            ))}
            {expireMode === "custom" && (
              <input
                type="datetime-local"
                className="compact-dt"
                required
                value={draft.expireCustom || ""}
                onClick={(ev) => {
                  try {
                    ev.currentTarget.showPicker?.();
                  } catch {}
                }}
                onChange={(ev) => update({ expireCustom: ev.target.value })}
              />
            )}
          </div>

          <div className="letter" style={{ marginTop: 8, padding: "10px 12px" }}>
            <small style={{ display: "block", marginBottom: 4 }}>奖池标题预览</small>
            <PoolTitleBadge
              title={previewBaseTitle}
              baseTitle={previewBaseTitle}
              modelItems={normalizedItems}
              expireLabel={resolvedExpire}
            />
            {missingSpec && (
              <small
                className="err-text"
                style={{ display: "block", marginTop: 4 }}
              >
                {normalizedItems.length === 0
                  ? "请至少选择 1 个模型"
                  : missingUsageModel
                    ? "请为「" + missingUsageModel.model + "」选择或填写次数"
                    : "请选择到期时间"}
              </small>
            )}
          </div>
        </div>

        {invItems.length > 0 && (
          <details
            open={invOpen}
            onToggle={(ev) => setInvOpen(ev.currentTarget.open)}
          >
            <summary>
              可续开库存 · {invItems.length} 枚
              {pick.length > 0 ? `（已选 ${pick.length} 枚）` : ""}
            </summary>
            <div className="filters" style={{ margin: "6px 0 8px" }}>
              <button
                type="button"
                className="lite"
                onClick={() =>
                  setPick(pick.length === invIds.length ? [] : invIds)
                }
              >
                {pick.length === invIds.length ? "取消全选" : "全选库存"}
              </button>
              {pick.length > 0 && onDeleteInventory && (
                <button
                  type="button"
                  className="danger"
                  onClick={() =>
                    askConfirm({
                      title: "删除选中的 " + pick.length + " 枚库存？",
                      message: "删除后这些未发出的库存 Key 将从仓库永久移除，无法恢复。",
                      confirmLabel: "确认删除",
                      danger: true,
                      onConfirm: async () => {
                        const ok = await onDeleteInventory(pick);
                        if (ok) setPick([]);
                      },
                    })
                  }
                >
                  删除选中 ({pick.length})
                </button>
              )}
            </div>
            <div>
              {invItems.map((item, i) => {
                const open = !!expandedInv[item.id];
                return (
                  <div
                    key={item.id}
                    className="letter"
                    style={{ margin: "6px 0", padding: "8px 10px" }}
                  >
                    <div className="row" style={{ gap: 6 }}>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={pick.includes(item.id)}
                          onChange={(ev) =>
                            setPick(
                              ev.target.checked
                                ? [...pick, item.id]
                                : pick.filter((x) => x !== item.id),
                            )
                          }
                        />
                        <b>库存 #{i + 1}</b>
                        <span>{item.masked}</span>
                        {item.models && (
                          <span className="chip badge-open pool-tag">
                            {item.models}
                          </span>
                        )}
                        {item.validity && (
                          <span className="chip badge-done pool-tag">
                            {item.validity}
                          </span>
                        )}
                      </label>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="lite"
                          style={{ margin: 0, minHeight: 30, padding: "2px 8px", fontSize: 13 }}
                          onClick={() =>
                            setExpandedInv((prev) => ({
                              ...prev,
                              [item.id]: !prev[item.id],
                            }))
                          }
                        >
                          {open ? "收起" : "详情"}
                        </button>
                        {onDeleteInventory && (
                          <button
                            type="button"
                            className="danger"
                            style={{ margin: 0, minHeight: 30, padding: "2px 8px", fontSize: 13 }}
                            onClick={() =>
                              askConfirm({
                                title: "删除库存 #" + (i + 1) + "？",
                                message:
                                  "将永久删除 " +
                                  item.masked +
                                  "（" +
                                  (item.models || "未标注模型") +
                                  "），删除后无法恢复。",
                                confirmLabel: "确认删除",
                                danger: true,
                                onConfirm: async () => {
                                  const ok = await onDeleteInventory([item.id]);
                                  if (ok) setPick((prev) => prev.filter((x) => x !== item.id));
                                },
                              })
                            }
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </div>
                    {open && (
                      <div className="inv-detail">
                        <div><b>Key 摘要：</b>{item.masked}</div>
                        {item.baseUrl && <div><b>接口地址：</b>{item.baseUrl}</div>}
                        {item.models && <div><b>可用模型：</b>{item.models}</div>}
                        {item.validity && <div><b>到期时间：</b>{item.validity}</div>}
                        {item.instructions && <div><b>使用说明：</b>{item.instructions}</div>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        )}

        <label style={{ display: "block", marginTop: 12 }}>
          API Key 列表 · 每行一个
          <textarea
            rows="4"
            value={draft.codes}
            required={!pick.length}
            placeholder={
              local
                ? "TEST-001（每行一个）"
                : `每行粘贴一个 Key，最多 ${parsed.maxAllowed} 枚`
            }
            onChange={(ev) => update({ codes: ev.target.value })}
          />
        </label>

        <div className="key-meta">
          <span className={parsed.overLimit ? "bad" : "good"}>
            共 {parsed.total} / {parsed.maxAllowed} 份
            {parsed.sharesNum > 1 && parsed.count > 0
              ? `（${parsed.count} 枚 Key × ${parsed.sharesNum} 人${pick.length > 0 ? " + 库存 " + pick.length : ""}）`
              : pick.length > 0
                ? `（新填 ${parsed.count} + 库存 ${pick.length}）`
                : ""}
          </span>
          {parsed.dupCount > 0 && (
            <span className="muted">含 {parsed.dupCount} 个重复 Key（允许重复投放）</span>
          )}
          {parsed.tooLong > 0 && (
            <span className="bad">{parsed.tooLong} 行超过 200 字</span>
          )}
          {parsed.nonTest > 0 && (
            <span className="bad">演示模式只接受 TEST- 开头</span>
          )}
          {local && (
            <button
              type="button"
              className="lite"
              style={{ minHeight: 30, padding: "2px 8px", fontSize: 13 }}
              onClick={() => {
                const code =
                  "TEST-" +
                  (crypto.randomUUID?.().slice(0, 8) || Date.now());
                update({
                  codes: draft.codes.trim()
                    ? draft.codes.trim() + "\n" + code
                    : code,
                  baseUrl: draft.baseUrl || "https://api.example.com/v1",
                });
              }}
            >
              + 生成测试码
            </button>
          )}
        </div>

        {!onlyReuse && (
          <div style={{ margin: "6px 0 12px" }}>
            <label style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
              每枚 Key 发给几人
            </label>
            <div className="filters" style={{ margin: 0, alignItems: "center" }}>
              {[
                [1, "1人独享"],
                [2, "2人"],
                [3, "3人"],
                [5, "5人"],
                [10, "10人"],
              ].map(([n, label]) => (
                <button
                  type="button"
                  key={n}
                  className={parsed.sharesNum === n ? "on" : "lite"}
                  onClick={() => update({ shares: n })}
                >
                  {label}
                </button>
              ))}
              <input
                type="number"
                className="compact-usage"
                min={1}
                max={100}
                placeholder="自填人数"
                value={draft.shares ?? 1}
                onChange={(ev) => {
                  const v = ev.target.value;
                  update({ shares: v === "" ? "" : Math.max(1, Math.min(100, Number(v) || 1)) });
                }}
              />
            </div>
          </div>
        )}

        {onlyReuse ? (
          <p className="muted">
            仅续开库存时会自动沿用原接口配置，无需重新填写接口地址和说明。
          </p>
        ) : (
          <>
            <label>
              API 接口地址（Base URL）
              <input
                required={parsed.count > 0 || !pick.length}
                type="url"
                maxLength={512}
                placeholder="https://api.example.com/v1"
                autoComplete="off"
                value={draft.baseUrl}
                onChange={(ev) => update({ baseUrl: ev.target.value })}
              />
            </label>
            <small>
              本批新 Key 共用此地址，仅中奖者领取时可见。提交时将自动拉取模型验证 Key 可用性，无效 Key 将被拦截。
            </small>
            <details>
              <summary>使用说明（选填）</summary>
              <label>
                使用说明
                <textarea
                  maxLength={600}
                  rows={3}
                  placeholder="填写接入步骤或注意事项，请勿重复填写 Key"
                  value={draft.instructions}
                  onChange={(ev) => update({ instructions: ev.target.value })}
                />
              </label>
            </details>
          </>
        )}

        {draft.kind !== "tea" && (
          <details>
            <summary>寄语、提问与互动设置（选填）</summary>
            <label>
              寄语或须知
              <textarea
                maxLength={200}
                rows={2}
                placeholder="可选，展示在奖池卡片上"
                value={draft.note}
                onChange={(ev) => update({ note: ev.target.value })}
              />
            </label>
            <label>
              报名提问（选填）
              <input
                maxLength={80}
                placeholder="填写后成员报名时需回答此问题"
                value={draft.question}
                onChange={(ev) => update({ question: ev.target.value })}
              />
            </label>
            <div className="check-row">
              <label>
                <input
                  type="checkbox"
                  checked={draft.comments}
                  onChange={(ev) => {
                    const v = ev.target.checked;
                    update({ comments: v, screen: v ? draft.screen : false });
                  }}
                />
                允许场内留言
              </label>
              <label className={!draft.comments ? "muted" : undefined}>
                <input
                  type="checkbox"
                  checked={draft.comments && draft.screen}
                  disabled={!draft.comments}
                  onChange={(ev) => update({ screen: ev.target.checked })}
                />
                允许全站飘屏
              </label>
            </div>
          </details>
        )}

        <div style={{ marginTop: 14 }}>
          <button
            type="submit"
            className="on"
            disabled={submitting || hasValidationError}
          >
            {submitting
              ? "正在验证 Key 并提交…"
              : effectiveRelease === "schedule"
                ? "确认定时投蛋"
                : effectiveRelease === "now"
                  ? "确认并立即放出"
                  : "确认投蛋"}
          </button>
          {(draft.codes || draft.baseUrl || pick.length > 0) && (
            <button
              type="button"
              className="lite"
              disabled={submitting}
              onClick={() => {
                setDraft(INITIAL_DRAFT);
                setPick([]);
              }}
            >
              清空草稿
            </button>
          )}
        </div>
      </form>
    </article>
  );
}

export default function Page() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState("");
  const [cfg, setCfg] = useState({});
  const [me, setMe] = useState(null);
  const [data, setData] = useState({ rows: [] });
  const [tab, setTab] = useState("大厅");
  const [adminSub, setAdminSub] = useState("pools");
  const [adminData, setAdminData] = useState(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [filter, setFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState("all");
  const [modelFilter, setModelFilter] = useState("");
  const [poolQuery, setPoolQuery] = useState("");
  const [toast, setToast] = useState(null);
  const [eggBurst, setEggBurst] = useState(0);
  const prevPoolStatusRef = useRef(new Map());
  const [pendingKey, setPendingKey] = useState("");
  const [listLoading, setListLoading] = useState(false);
  const [loadedMine, setLoadedMine] = useState(false);
  const [offset, setOffset] = useState(0);
  const [role, setRole] = useState("");
  const [page, setPage] = useState(0);
  const [prizeModal, setPrizeModal] = useState(null);
  const [modal, setModal] = useState(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [drawerStack, setDrawerStack] = useState([]);
  const [ledgerInitStatus, setLedgerInitStatus] = useState("all");
  const [memberInitFilter, setMemberInitFilter] = useState("all");
  const [adminRefreshTick, setAdminRefreshTick] = useState(0);
  const [pick, setPick] = useState([]);
  const [donateDraft, setDonateDraft] = useState(INITIAL_DRAFT);
  const [clockTick, setClockTick] = useState(0);

  const pendingRef = useRef(false);
  const verRef = useRef(0);
  const busyRef = useRef(false);
  const lastLoadRef = useRef(-Infinity);
  const adminVersion = useRef(0);
  const offsetRef = useRef(0);
  const loadedMineRef = useRef(false);
  const memberSearchRef = useRef({ query: "", filter: "all" });
  const triggeredRef = useRef(new Set());
  const refreshTimersRef = useRef(new Set());
  const viewStateRef = useRef({ me: null, page: 0, mine: false });
  const toastTimerRef = useRef(null);
  const demoRef = useRef(null);
  const mainRef = useRef(null);
  const navRef = useRef(null);
  const listTopRef = useRef(null);

  const mine = tab === "我的";
  const local = !!cfg.local;
  viewStateRef.current = { me, page, mine, tab };

  const { requestToken, turnstileModal, verifying, turnstileVisible } =
    useTurnstile(local ? "" : cfg.site);

  const closeModal = useCallback(() => setModal(null), []);
  const closePrize = useCallback(() => setPrizeModal(null), []);
  const openPoolDetail = useCallback((id) => {
    if (!id) return;
    setDrawerStack((prev) => {
      const top = prev[prev.length - 1];
      if (top?.kind === "pool" && top.id === id) return prev;
      return [...prev.slice(-14), { kind: "pool", id }];
    });
  }, []);
  const openUserDetail = useCallback((who) => {
    if (!who) return;
    setDrawerStack((prev) => {
      const top = prev[prev.length - 1];
      if (top?.kind === "user" && top.who === who) return prev;
      return [...prev.slice(-14), { kind: "user", who }];
    });
  }, []);
  const popDrawer = useCallback(
    () => setDrawerStack((prev) => prev.slice(0, -1)),
    [],
  );
  const closeDrawer = useCallback(() => setDrawerStack([]), []);
  const fetchRound = useCallback(
    (action, args = {}) => call("round", { action, ...args }),
    [],
  );

  const clearScheduledRefreshes = useCallback(() => {
    for (const id of refreshTimersRef.current) clearTimeout(id);
    refreshTimersRef.current.clear();
  }, []);

  // Lock body scroll whenever any modal / prize dialog / visible Turnstile overlay is open
  const overlayOpen = Boolean(
    modal || prizeModal || suggestOpen || drawerStack.length || turnstileVisible,
  );
  useEffect(() => {
    if (!overlayOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [overlayOpen]);

  // Auto-scroll newly opened <details> panels into view so bottom options aren't cut off
  useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    const onToggle = (ev) => {
      const el = ev.target;
      if (!el || el.tagName !== "DETAILS" || !el.open) return;
      requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        const safeBottom = window.innerHeight - 82; // leave clearance above fixed Player
        if (rect.bottom > safeBottom) {
          const need = rect.bottom - safeBottom;
          const maxUp = Math.max(0, rect.top - 68); // keep <summary> below floating toast
          const delta = Math.min(need, maxUp);
          if (delta > 6) window.scrollBy({ top: delta, behavior: "smooth" });
        }
      });
    };
    root.addEventListener("toggle", onToggle, true);
    return () => root.removeEventListener("toggle", onToggle, true);
  }, []);

  // Prune stale inventory selections when inventory shrinks
  useEffect(() => {
    if (!Array.isArray(data.inventory)) return;
    const valid = new Set(
      data.inventory.map((x) => (typeof x === "string" ? x : x.id)),
    );
    setPick((prev) => {
      const next = prev.filter((id) => valid.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [data.inventory]);

  const showToast = useCallback((text, type = "info") => {
    clearTimeout(toastTimerRef.current);
    if (!text) {
      setToast(null);
      return;
    }
    setToast({ text, type });
    toastTimerRef.current = setTimeout(() => setToast(null), 4500);
  }, []);

  const askConfirm = useCallback((opts) => {
    setModal({ kind: "confirm", ...opts });
  }, []);

  const askInput = useCallback((opts) => {
    setModal({ kind: "input", ...opts });
  }, []);

  const askSchedule = useCallback((opts) => {
    setModal({ kind: "schedule", ...opts });
  }, []);

  const askReheat = useCallback((opts) => {
    setModal({
      kind: "reheat",
      title: "回锅放回奖池",
      message: "原蛋妈署名保持不变；放回后你将无法再次查看这枚 Key。",
      ...opts,
    });
  }, []);

  const load = useCallback(
    async (
      user = me,
      currentPage = page,
      isMine = mine,
      quiet = false,
      passive = false,
      wantInventory = undefined,
    ) => {
      const now = performance.now();
      if (passive && (busyRef.current || now - lastLoadRef.current < 800)) return;
      lastLoadRef.current = now;
      busyRef.current = true;
      const v = ++verRef.current;
      if (!quiet) setListLoading(true);
      try {
        if (!user) {
          const g = await call("garden");
          if (v === verRef.current) setData({ rows: [], garden: g });
          return;
        }
        const needInventory =
          wantInventory !== undefined
            ? Boolean(wantInventory)
            : !passive && viewStateRef.current.tab === "投蛋";
        const a = await call("round", {
          action: "list",
          mine: isMine,
          page: currentPage,
          skipInventory: !needInventory,
        });
        if (v === verRef.current) {
          // Keep the visible page and its rows together until navigation succeeds.
          if (currentPage > page && a.rows?.length === 0) {
            showToast("已经是最后一页了", "info");
            return;
          }
          setPage(currentPage);
          loadedMineRef.current = isMine;
          setLoadedMine(isMine);
          offsetRef.current = a.now - Date.now();
          setOffset(offsetRef.current);
          setData((prev) =>
            a.inventory === undefined && prev?.inventory !== undefined
              ? { ...a, inventory: prev.inventory }
              : a,
          );
        }
      } catch (e) {
        if (v === verRef.current) {
          const authLost =
            e.status === 401 ||
            e.message?.includes("登录") ||
            e.message?.includes("会话");
          if (authLost) {
            clearScheduledRefreshes();
            triggeredRef.current.clear();
            setMe(null);
            setPrizeModal(null);
            setDrawerStack([]);
            setSuggestOpen(false);
            setModal(null);
            showToast(e.message || "会话已过期，请重新登录", "err");
            try {
              const g = await call("garden");
              if (v === verRef.current) setData({ rows: [], garden: g });
            } catch {
              if (v === verRef.current) setData({ rows: [] });
            }
          } else if (!quiet) {
            showToast(e.message, "err");
          }
        }
      } finally {
        if (v === verRef.current) {
          busyRef.current = false;
          setListLoading(false);
        }
      }
    },
    [me, page, mine, showToast, clearScheduledRefreshes],
  );

  const bootstrap = useCallback(async () => {
    setBooting(true);
    setBootError("");
    let savedTab = "大厅";
    try {
      const t = sessionStorage.getItem("bank-tab");
      if (["大厅", "我的", "感谢墙", "投蛋", "后台"].includes(t)) savedTab = t;
    } catch {}
    const wantMine = savedTab === "我的";
    const wantInv = savedTab === "投蛋";
    const bootQs = new URLSearchParams();
    if (wantMine) bootQs.set("mine", "1");
    if (wantInv) bootQs.set("inv", "1");
    try {
      const boot = await call(
        "boot" + (bootQs.size ? "?" + bootQs.toString() : ""),
      );
      const c = boot.config || {};
      const u = boot.me || null;
      const d = boot.data || { rows: [] };
      let nextTab = "大厅";
      if (u && !u.claimOnly) {
        if (
          savedTab === "我的" ||
          savedTab === "感谢墙" ||
          (savedTab === "投蛋" && u.donor) ||
          (savedTab === "后台" && u.admin)
        ) {
          nextTab = savedTab;
        }
      }
      if (u && d.now) {
        offsetRef.current = d.now - Date.now();
        setOffset(offsetRef.current);
      }
      const resolvedMine = !!u && !u.claimOnly && wantMine;
      loadedMineRef.current = resolvedMine;
      setLoadedMine(resolvedMine);
      setCfg(c);
      setMe(u);
      setData(d);
      setTab(nextTab);
      if (c.local && !c.offline) {
        try {
          setRole(sessionStorage.role || "");
        } catch {}
      }
      const notice = new URLSearchParams(location.search).get("notice");
      if (notice) {
        showToast(notice, "info");
        try {
          history.replaceState(null, "", location.pathname);
        } catch {}
      }
      // Edge case: user had savedTab === "我的" (so we fetched mine=1), but ended up redirected to 大厅
      if (u && !u.claimOnly && wantMine && nextTab !== "我的") {
        load(u, 0, false, true);
      }
    } catch (e) {
      setBootError(e?.message || "加载失败，请重试");
      showToast(e?.message || "加载失败，请重试", "err");
    } finally {
      setBooting(false);
    }
  }, [showToast, load]);

  const loadAdminData = useCallback(
    async (query = "", userFilter = "all") => {
      const version = ++adminVersion.current;
      setAdminLoading(true);
      try {
        const res = await call("round", {
          action: "admin_data",
          query,
          userFilter,
        });
        if (version === adminVersion.current) setAdminData(res);
      } catch (e) {
        if (version === adminVersion.current)
          showToast(e?.message || "加载后台数据失败", "err");
      } finally {
        if (version === adminVersion.current) setAdminLoading(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    adminVersion.current++;
    setAdminData(null);
    setAdminLoading(false);
  }, [me]);

  // Lazily fetch admin overview/users/logs/comments when entering stats or members sub-tabs
  useEffect(() => {
    if (
      tab === "后台" &&
      (adminSub === "stats" || adminSub === "members") &&
      me?.admin
    ) {
      const cur =
        adminSub === "members"
          ? memberSearchRef.current
          : { query: "", filter: "all" };
      loadAdminData(cur.query, cur.filter);
    }
  }, [tab, adminSub, me, loadAdminData]);

  // Initial atomic bootstrap (1 round trip, 1 paint — no login-page flash)
  useEffect(() => {
    bootstrap();
  }, []);

  // Guest polling follows the server garden cache lifetime.
  useEffect(() => {
    if (booting || bootError) return;
    const canSync = () => {
      if (
        document.hidden ||
        pendingRef.current ||
        verifying ||
        modal ||
        prizeModal ||
        suggestOpen
      )
        return false;
      if (me && (tab === "投蛋" || tab === "感谢墙")) return false;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT")
        return false;
      return true;
    };
    const syncNow = () => {
      if (!canSync()) return;
      load(me, page, mine, true, true);
    };
    const id = setInterval(syncNow, me ? 15000 : 10000);
    const onVisible = () => {
      if (!document.hidden) syncNow();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", syncNow);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", syncNow);
    };
  }, [booting, bootError, me, page, mine, tab, modal, prizeModal, suggestOpen, verifying, load]);

  // Single-shot guarded refresh using live viewStateRef; randomized jitter avoids 00:00 thundering herd
  const schedulePoolRefresh = useCallback(
    (key) => {
      if (triggeredRef.current.has(key)) return;
      setClockTick((c) => c + 1);
      triggeredRef.current.add(key);
      const jitterMs = 800 + Math.floor(Math.random() * 2401);
      const timerId = setTimeout(() => {
        refreshTimersRef.current.delete(timerId);
        const cur = viewStateRef.current;
        if (!cur.me || document.hidden) return;
        if (pendingRef.current) {
          triggeredRef.current.delete(key);
          const retryJitter = 1200 + Math.floor(Math.random() * 1601);
          const retryId = setTimeout(() => {
            refreshTimersRef.current.delete(retryId);
            schedulePoolRefresh(key);
          }, retryJitter);
          refreshTimersRef.current.add(retryId);
          return;
        }
        load(cur.me, cur.page, cur.mine, true, true);
      }, jitterMs);
      refreshTimersRef.current.add(timerId);
    },
    [load],
  );

  useEffect(() => {
    return () => clearScheduledRefreshes();
  }, [clearScheduledRefreshes]);

  useEffect(() => {
    if (!me || !data.rows?.length) return;
    const nowTs = Date.now() + offsetRef.current;
    let soonest = Infinity;
    let soonestKey = "";
    for (const x of data.rows) {
      if (x.frozen || x.status === "settled" || x.status === "withdrawn")
        continue;
      if (x.status === "review") {
        if (!x.autoTeaAt) continue;
        const k = x.id + ":" + x.autoTeaAt + ":autotea";
        if (x.autoTeaAt <= nowTs) {
          schedulePoolRefresh(k);
        } else if (x.autoTeaAt < soonest) {
          soonest = x.autoTeaAt;
          soonestKey = k;
        }
        continue;
      }
      const target = x.opens_at > nowTs ? x.opens_at : x.closed_at || x.draw_at;
      const k = x.id + ":" + target + ":" + x.status;
      if (target <= nowTs) {
        schedulePoolRefresh(k);
      } else if (target < soonest) {
        soonest = target;
        soonestKey = k;
      }
    }
    if (!Number.isFinite(soonest)) return;
    const delay = Math.min(soonest - nowTs, 2147483647);
    const t = setTimeout(() => schedulePoolRefresh(soonestKey), delay);
    return () => clearTimeout(t);
  }, [data.rows, me, schedulePoolRefresh]);

  const g = data.garden || {};

  useEffect(() => {
    document.title =
      (g.config?.title || "激荡银行") +
      (cfg.offline ? " · 离线体验" : " · " + tab);
  }, [g.config?.title, cfg.offline, tab]);

  useEffect(() => {
    window.bankMusic = g.config?.playlist || "";
    window.dispatchEvent(
      new CustomEvent("bank-music", { detail: window.bankMusic }),
    );
  }, [g.config?.playlist]);

  function view(nextTab) {
    if (nextTab === tab) return;
    clearScheduledRefreshes();
    const nextMine = nextTab === "我的";
    setTab(nextTab);
    try {
      sessionStorage.setItem("bank-tab", nextTab);
    } catch {}
    setPrizeModal(null);
    if (nextTab === "大厅" || nextTab === "我的" || nextTab === "后台") {
      setFilter("all");
      setKindFilter("all");
      setModelFilter("");
      setPoolQuery("");
      if (loadedMineRef.current !== nextMine || page !== 0 || busyRef.current) {
        setPage(0);
        load(me, 0, nextMine, false);
      }
    } else if (nextTab === "投蛋") {
      load(me, page, mine, true, false, true);
    }
  }

  async function run(action, args = {}, keyHint = "") {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPendingKey(keyHint || action);
    try {
      let challenge = "";
      const needsLoginVerify = action === "login" && !local && !!cfg.site;
      const needsRoundVerify =
        action !== "login" &&
        !["quick", "seed_admin", "reset", "role"].includes(action) &&
        !local &&
        !!cfg.site &&
        (cfg.roundVerify || []).includes(action);

      if (needsLoginVerify) {
        challenge = await requestToken("login");
      } else if (needsRoundVerify) {
        challenge = await requestToken("bank");
      }

      if (action === "seed_admin") {
        clearScheduledRefreshes();
        triggeredRef.current.clear();
        const starter = await call("seed_admin", {});
        const u = await call("me");
        setMe(u);
        setRole(starter.who);
        setPage(0);
        setTab("后台");
        setAdminSub("pools");
        setDrawerStack([]);
        try {
          sessionStorage.setItem("bank-tab", "后台");
        } catch {}
        setFilter("all");
        setKindFilter("all");
        setModelFilter("");
        setPoolQuery("");
        setPrizeModal(null);
        await load(u, 0, false, false);
        loadAdminData();
        showToast("已生成全套演示数据并进入「后台」，可体验台账/详情/编辑/拉黑/聚类", "ok");
        return true;
      }

      if (action === "quick") {
        clearScheduledRefreshes();
        triggeredRef.current.clear();
        const starter = await call("quick", {});
        const u = await call("me");
        setMe(u);
        setRole(starter.who);
        setPage(0);
        setTab("大厅");
        try {
          sessionStorage.removeItem("bank-tab");
        } catch {}
        setFilter("all");
        setKindFilter("all");
        setModelFilter("");
        setPoolQuery("");
        setPrizeModal(null);
        await load(u, 0, false, false);
        showToast("测试池已开放，点「报名排队」即可体验开奖", "ok");
        return true;
      }

      if (action === "login") {
        const res = await call("start", { challenge });
        location.assign(res.url);
        return true;
      }

      if (action === "role") {
        verRef.current++;
        busyRef.current = false;
        setListLoading(false);
        setData({ rows: [] });
        clearScheduledRefreshes();
        triggeredRef.current.clear();
        setPrizeModal(null);
        setDrawerStack([]);
        setAdminData(null);
        setAdminSub("pools");
        setLedgerInitStatus("all");
        setMemberInitFilter("all");
        memberSearchRef.current = { query: "", filter: "all" };
        setMe(null);
        setPick([]);
        setDonateDraft(INITIAL_DRAFT);
        setTab("大厅");
        setFilter("all");
        setKindFilter("all");
        setModelFilter("");
        setPoolQuery("");
        setPage(0);
        setRole("");
        try {
          sessionStorage.removeItem("role");
          sessionStorage.removeItem("bank-tab");
        } catch {}
        await call("logout", {});
        if (!args.role) {
          showToast("已退出登录", "info");
          await load(null, 0, false, false);
          return true;
        }
        try {
          await call("mock", args);
        } catch (mockErr) {
          await load(null, 0, false, true);
          throw mockErr;
        }
        const u = await call("me");
        setRole(args.role);
        try {
          sessionStorage.role = args.role;
        } catch {}
        setMe(u);
        showToast("已切换为 " + ROLE_NAMES[args.role], "ok");
        await load(u, 0, false, false);
        return true;
      }

      const { _title, ...wireArgs } = args;
      const postRound = (tok) =>
        call("round", tok ? { ...wireArgs, action, challenge: tok } : { ...wireArgs, action });

      let res;
      try {
        res = await postRound(challenge);
      } catch (firstErr) {
        // Transparent challenge-retry when backend enforces smart join Turnstile (>1h or risk)
        if (firstErr?.verifyRequired && !local && cfg.site && !challenge) {
          const freshToken = await requestToken(firstErr.verifyAction || "bank");
          res = await postRound(freshToken);
        } else {
          throw firstErr;
        }
      }

      if (action === "answers") {
        const list =
          res.answers ||
          (res.msg && res.msg !== "暂无回答" ? res.msg.split(" · ") : []);
        setModal({
          kind: "answers",
          title: (_title || "报名") + " · 最近回答",
          items: list,
        });
        return true;
      }

      if (res.plain || res.relay) {
        setPrizeModal(res);
        setData((prev) => ({
          ...prev,
          rows: (prev.rows || []).map((row) =>
            row.prize === args.id ? { ...row, claimed: 1 } : row,
          ),
        }));
      }

      if (res.msg) showToast(res.msg, "ok");

      if (
        [
          "settle_now",
          "clear_notices",
          "kick",
          "ban_user",
          "unban_user",
          "clear_win",
          "kick_ticket",
          "admin_edit_pool",
          "admin_del_inv",
          "hold",
          "release",
          "rules",
          "suggest_done",
          "suggest_del",
        ].includes(action) &&
        tab === "后台"
      ) {
        setAdminRefreshTick((n) => n + 1);
        if (adminSub === "stats" || adminSub === "members") {
          const cur =
            adminSub === "members"
              ? memberSearchRef.current
              : { query: "", filter: "all" };
          loadAdminData(cur.query, cur.filter);
        }
      }
      if (action === "donate") {
        clearScheduledRefreshes();
        setPick([]);
        setDonateDraft(INITIAL_DRAFT);
        setTab("我的");
        try {
          sessionStorage.setItem("bank-tab", "我的");
        } catch {}
        setPage(0);
        setFilter("all");
        setKindFilter("all");
        setModelFilter("");
        setPoolQuery("");
        await load(me, 0, true, false);
        navRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        const cur = viewStateRef.current;
        const needInv =
          cur.tab === "投蛋" ||
          ["delete_inventory", "withdraw", "void", "admin_del_inv"].includes(
            action,
          );
        if (cur.me === me)
          await load(cur.me, cur.page, cur.mine, true, false, needInv);
      }
      return true;
    } catch (e) {
      if (!e?.cancelled) {
        if (e?.status === 401) {
          clearScheduledRefreshes();
          triggeredRef.current.clear();
          setMe(null);
          setPrizeModal(null);
          setDrawerStack([]);
          setSuggestOpen(false);
          setModal(null);
          showToast(e.message || "会话已过期，请重新登录", "err");
          await load(null, 0, false, true);
        } else {
          showToast(e?.message || "请求未完成，请刷新检查", "err");
        }
      }
      return false;
    } finally {
      pendingRef.current = false;
      setPendingKey("");
    }
  }

  useEffect(() => {
    const prev = prevPoolStatusRef.current;
    let newlySettled = false;
    for (const row of data.rows || []) {
      const oldStatus = prev.get(row.id);
      if (oldStatus && oldStatus !== "settled" && row.status === "settled") {
        newlySettled = true;
      }
      prev.set(row.id, row.status);
    }
    if (newlySettled) setEggBurst((n) => n + 1);
  }, [data.rows]);

    const nowTs = Date.now() + offset;
  const admin = me?.admin;
  const staff = data.staff;
  const history = data.history || {};
  const rules = data.rules || {
    cooldown: data.cooldown ?? 60,
    dailyLimit: 2,
    shortFullAction: "lock",
    poolMutex: false,
    flashMin: 1,
    normalMin: 3,
    shortMult: 5,
    teaMin: 300,
    teaCap: 100,
  };
  const cooldownEnd =
    history.last && rules.cooldown > 0
      ? history.last + rules.cooldown * 60000
      : 0;
  const inCooldown = cooldownEnd > nowTs;

  const specialNames = useMemo(
    () => [
      ...new Set(
        (g.config?.builders || "")
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ],
    [g.config?.builders],
  );

  const unclaimedPrizes = useMemo(
    () =>
      (data.rows || []).filter(
        (x) =>
          x.prize &&
          !x.claimed &&
          !x.prizeReheated &&
          !["held", "appeal"].includes(x.review),
      ),
    [data.rows],
  );

  const categorizedRows = useMemo(() => {
    const t = Date.now() + offset;
    return (data.rows || []).map((x) => ({
      row: x,
      meta: getPoolState(x, t),
    }));
  }, [data.rows, offset, clockTick]);

  const filterCounts = useMemo(() => {
    const c = {
      all: 0,
      joinable: 0,
      active: 0,
      review: 0,
      settled: 0,
      other: 0,
      won: 0,
      own: 0,
      flash: 0,
      normal: 0,
      tea: 0,
    };
    for (const item of categorizedRows) {
      const x = item.row;
      c.all++;
      if (x.prize) c.won++;
      if (x.own) c.own++;
      if (x.kind === "flash") c.flash++;
      else if (x.kind === "tea") c.tea++;
      else c.normal++;
      if (item.meta.group === "joinable") {
        c.joinable++;
        c.active++;
      } else if (item.meta.group === "active") {
        c.active++;
      } else if (item.meta.group === "review") {
        c.review++;
      } else if (item.meta.group === "settled") {
        c.settled++;
      } else {
        c.other++;
      }
    }
    return c;
  }, [categorizedRows]);

  const popularModels = useMemo(() => {
    const counts = new Map();
    for (const { row: x } of categorizedRows) {
      const list = Array.isArray(x.modelItems)
        ? x.modelItems.map((m) => m?.model)
        : Array.isArray(x.modelTags)
          ? x.modelTags
          : [];
      for (const raw of list) {
        const m = String(raw || "").trim();
        if (m) counts.set(m, (counts.get(m) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([m, n]) => [m, n]);
  }, [categorizedRows]);

  const visibleRows = useMemo(() => {
    const q = poolQuery.trim().toLowerCase();
    const list = categorizedRows.filter(({ row: x, meta }) => {
      if (filter === "active") {
        if (meta.group !== "joinable" && meta.group !== "active") return false;
      } else if (filter === "won") {
        if (!x.prize) return false;
      } else if (filter === "own") {
        if (!x.own) return false;
      } else if (filter !== "all" && meta.group !== filter) {
        return false;
      }
      if (kindFilter !== "all" && (x.kind || "normal") !== kindFilter)
        return false;
      if (modelFilter) {
        const models = Array.isArray(x.modelItems)
          ? x.modelItems.map((m) => m?.model)
          : Array.isArray(x.modelTags)
            ? x.modelTags
            : [];
        if (
          !models.includes(modelFilter) &&
          !String(x.title || "").includes(modelFilter)
        )
          return false;
      }
      if (q) {
        const modelStr = Array.isArray(x.modelItems)
          ? x.modelItems.map((m) => `${m?.model || ""} ${m?.usage || ""}`).join(" ")
          : "";
        const winnerStr = Array.isArray(x.winners)
          ? x.winners
              .map(
                (w) =>
                  `${w?.name || ""} ${w?.username ? "@" + w.username + " " + w.username : ""}`,
              )
              .join(" ")
          : "";
        const hay = [
          x.title,
          x.baseTitle,
          x.alias,
          x.authorName,
          x.authorUsername,
          x.authorUsername ? "@" + x.authorUsername : "",
          x.authorNick,
          x.author,
          x.note,
          x.expireLabel,
          modelStr,
          winnerStr,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Natural display order:
    // 1)可报名 (soonest draw_at first so 1-min flash pools aren't buried under 5h tea pool)
    // 2)其他进行中 (unopened/full/paused/closing, soonest draw_at first)
    // 3)留存待放 (newest first)
    // 4)冻结/已撤回/已开奖 (most recently closed/drawn first)
    const rankOf = (group) =>
      group === "joinable"
        ? 0
        : group === "active"
          ? 1
          : group === "review"
            ? 2
            : group === "other"
              ? 3
              : 4;
    return [...list].sort((a, b) => {
      const ra = rankOf(a.meta.group);
      const rb = rankOf(b.meta.group);
      if (ra !== rb) return ra - rb;
      if (ra <= 1) {
        return (a.row.draw_at || 0) - (b.row.draw_at || 0);
      }
      return (
        (b.row.closed_at || b.row.draw_at || 0) -
        (a.row.closed_at || a.row.draw_at || 0)
      );
    });
  }, [categorizedRows, filter, kindFilter, modelFilter, poolQuery]);

  const hasExtraFilter =
    kindFilter !== "all" ||
    Boolean(modelFilter) ||
    Boolean(poolQuery.trim());
  const resetPoolFilters = () => {
    setFilter("all");
    setKindFilter("all");
    setModelFilter("");
    setPoolQuery("");
  };

  const claimOnly = !!me?.claimOnly;
  const winnerDisplay =
    data.settings?.winner_display === "nest" ? "nest" : "list";
  const scopeSwitching = !claimOnly && loadedMine !== mine;
  const showPoolList =
    claimOnly ||
    tab === "大厅" ||
    tab === "我的" ||
    (admin && tab === "后台" && adminSub === "pools");

  return (
    <main ref={mainRef}>
      <style>{`
 *{box-sizing:border-box}body{margin:0;background:#fcf6df;color:#1b3a33;font:16px/1.55 system-ui}main{max-width:830px;margin:auto;padding:15px 15px 70px}
 header,article,section,dialog{background:#fffef7;border:2px solid #193b34;box-shadow:3px 4px #193b34;border-radius:14px;padding:18px;margin:15px 0;overflow-wrap:anywhere}
 header{background:#ade1d5;position:relative;overflow:hidden;padding-bottom:27px}
 h1,h2,h3,p{margin:6px 0}h1{letter-spacing:3px}h2{font-size:21px}
 small,footer{color:#476658;font-size:14px}button,input,textarea,select{font:inherit;color:inherit;border:1.6px solid #193b34;border-radius:8px;padding:8px 11px;max-width:100%}
 button{background:#ffd968;font-weight:700;cursor:pointer;margin:5px 6px 5px 0;box-shadow:1px 2px #193b34}button:disabled{opacity:.55;cursor:auto}button.lite{background:#fffdf6}button.on{color:white;background:#24654e}input:not([type=checkbox]):not([type=range]),textarea,select{display:block;width:100%;background:#fff;margin:6px 0 13px}
 summary{cursor:pointer;font-weight:bold;margin:10px 0}nav{display:flex;flex-wrap:wrap}nav button{flex:1;white-space:nowrap}
 .chip{background:#d8efd6;padding:4px 9px;border-radius:7px;font-size:14px;font-weight:bold}.row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}progress{width:100%;accent-color:#297b54}
 .timer{font:700 20px monospace}code{display:block;user-select:all;overflow-wrap:anywhere;padding:12px;background:#fff5c6;border-radius:8px;margin-top:4px}
 .pool-title-wrap{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;line-height:1.4;vertical-align:middle}
 .pool-tag{font-size:13px;padding:2px 8px;line-height:1.4;vertical-align:middle}
 .pool-tag-usage{margin-left:5px;padding:1px 6px;border-radius:5px;background:#ffe9b3;color:#7a4b0b;font-size:12px}
 .spec-section{margin:10px 0 14px;padding-top:8px;border-top:1px dashed #acb19c}
 .inline-add{display:flex;gap:8px;align-items:center;margin:4px 0 8px}
 .inline-add input{margin:0;flex:1}
 .inline-add button{margin:0;white-space:nowrap;min-height:38px}
 input.compact-dt{display:inline-block!important;width:auto!important;min-width:195px;max-width:230px;margin:0!important;padding:5px 10px;min-height:34px;font-size:14px;cursor:pointer}
 .model-usage-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 0;border-bottom:1px dashed #d7d6be}
 .model-usage-row:last-child{border-bottom:none}
 input.compact-usage{display:inline-block!important;width:92px!important;margin:0!important;padding:4px 8px;min-height:34px;font-size:13px}
 `}</style>
      <style>{style}</style>

      <ToastBanner toast={toast} onClose={() => setToast(null)} />
      <EggRain burstKey={eggBurst} />
      {turnstileModal}
      <AdminInspectorModal
        stack={drawerStack}
        winnerDisplay={winnerDisplay}
        paused={!!modal}
        onBack={popDrawer}
        onClose={closeDrawer}
        onOpenPool={openPoolDetail}
        onOpenUser={openUserDetail}
        fetchRound={fetchRound}
        run={run}
        pendingKey={pendingKey}
        askConfirm={askConfirm}
        askInput={askInput}
        onMutated={() => {
          setAdminRefreshTick((n) => n + 1);
          if (tab === "后台" && (adminSub === "stats" || adminSub === "members")) {
            const cur =
              adminSub === "members"
                ? memberSearchRef.current
                : { query: "", filter: "all" };
            loadAdminData(cur.query, cur.filter);
          }
        }}
      />
      <ActionModal modal={modal} onClose={closeModal} />
      <SuggestModal
        open={suggestOpen}
        submitting={pendingKey === "suggest"}
        onClose={() => setSuggestOpen(false)}
        onSubmit={(payload) => run("suggest", payload, "suggest")}
      />

      <Farm config={g.config} booting={booting} />

      {!booting && !g.restricted && specialNames.length > 0 && (
        <section className="thanks-card">
          <details style={{ margin: 0, borderTop: "none" }}>
            <summary className="thanks-title">
              ✦ 建站妈妈特别鸣谢 ✦
            </summary>
            <div className="thanks-names">
              {specialNames.join("　✿　")}
            </div>
            <small style={{ display: "block", marginTop: 4 }}>
              感谢每一位参与建设{g.config?.title || "激荡银行"}的妈妈，也谢谢选择匿名的你。
            </small>
          </details>
        </section>
      )}

      {!booting && <Feed items={g.feed} />}

      {!booting && local && (
        <section
          ref={demoRef}
          className={cfg.offline && me ? "demo short" : "demo"}
        >
          {cfg.offline && (
            <>
              <div className="row">
                <b>离线演示 · 未联网</b>
                <div className="tag-row">
                  {me && (
                    <button
                      type="button"
                      className="on btn-sm"
                      disabled={!!pendingKey}
                      onClick={() => run("seed_admin")}
                    >
                      {pendingKey === "seed_admin" ? "生成中…" : "一键后台数据"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="lite btn-sm"
                    onClick={() =>
                      askConfirm({
                        title: "重置离线演示？",
                        message: "将清空当前页面的所有演示数据并刷新。",
                        confirmLabel: "确认重置",
                        danger: true,
                        onConfirm: () => location.reload(),
                      })
                    }
                  >
                    重置
                  </button>
                </div>
              </div>
              {!me && (
                <>
                  <div className="demo-grid">
                    <button
                      type="button"
                      className="quick"
                      disabled={!!pendingKey}
                      onClick={() => run("quick")}
                    >
                      {pendingKey === "quick"
                        ? "正在创建…"
                        : "一键体验 · 成员抽奖视角"}
                    </button>
                    <button
                      type="button"
                      className="on"
                      disabled={!!pendingKey}
                      onClick={() => run("seed_admin")}
                    >
                      {pendingKey === "seed_admin"
                        ? "生成中…"
                        : "一键体验 · 管理员后台（含测试数据）"}
                    </button>
                  </div>
                  <small>
                    单人离线演示，关闭即清空；点右侧按钮可直接生成全套场次、台账、同网聚类与反馈数据并进入后台。
                  </small>
                </>
              )}
            </>
          )}
          <details open={!cfg.offline}>
            <summary>切换身份 · {me ? ROLE_NAMES[role] : "访客"}</summary>
            <b>
              隔离验收 · {me ? ROLE_NAMES[role] || "已登录" : "请选择身份"}
            </b>
            <p>
              选「投蛋妈妈」投蛋并在留存处手动放出（茶叶蛋自动开轮），切「成员」报名或取消报名，切「管理员」体验全链路台账与画像。
            </p>
            <div className="mini">
              {Object.entries(ROLE_NAMES).map(([k, n]) => (
                <button
                  type="button"
                  key={k}
                  disabled={!!pendingKey}
                  className={role === k ? "on" : "lite"}
                  onClick={() => run("role", { role: k }, "role:" + k)}
                >
                  {n}
                </button>
              ))}
            </div>
          </details>
        </section>
      )}

      {booting ? (
        <article className="boot-card" aria-busy="true">
          <div className="skel-line" style={{ width: "36%", height: 22 }} />
          <div className="skel-line" style={{ width: "82%" }} />
          <div className="skel-line" style={{ width: "64%" }} />
          <small className="muted">正在进入激荡银行…</small>
        </article>
      ) : bootError && !me && !local && !cfg.site ? (
        <article>
          <h2>暂时无法连接服务器</h2>
          <p className="muted">{bootError}</p>
          <button type="button" className="on" onClick={bootstrap}>
            重新加载
          </button>
        </article>
      ) : !me ? (
        <>
          <article>
            <h2>{g.restricted ? "仅成员可见" : "社区橱窗"}</h2>
            <p>持有「能工智人」身份组即可登录参与社区抽奖。</p>
            {cfg.offline && (
              <small>
                手动体验可展开上方「切换身份」，选择投蛋妈妈、管理员或普通成员。
              </small>
            )}
            {!local && cfg.site && (
              <>
                <p className="muted">
                  登录后可报名、留言和领奖；首次登录需经一次安全验证，登录后 1 小时内正常报名免验证。
                </p>
                <button
                  type="button"
                  className="on"
                  disabled={pendingKey === "login"}
                  onClick={() => run("login", {}, "login")}
                >
                  {pendingKey === "login"
                    ? "正在安全验证并跳转…"
                    : "Discord 登录"}
                </button>
              </>
            )}
          </article>
          {!g.restricted && (
            <>
              {g.showcase?.map((x, i) => (
                <article key={i}>
                  <div className="row">
                    <b>
                      <PoolTitleBadge
                        title={x.title}
                        baseTitle={x.baseTitle}
                        modelItems={x.modelItems}
                        expireLabel={x.expireLabel}
                      />
                    </b>
                    <div className="tag-row">
                      {Boolean(x.reheated) && (
                        <span className="chip badge-wait">回锅蛋</span>
                      )}
                      <span className={"chip " + (x.done ? "badge-done" : "badge-open")}>
                        {x.done ? "已开奖" : "进行中"}
                      </span>
                    </div>
                  </div>
                  <p>
                    {x.shares > 1 && x.rawKeyCount > 0
                      ? x.rawKeyCount * x.shares === x.eggs
                        ? `${x.rawKeyCount} 枚 Key，每枚 Key ${x.shares} 人使用`
                        : `${x.eggs} 份 Key（含 ${x.rawKeyCount} 枚 × ${x.shares} 人）`
                      : `${x.eggs} 枚 Key`}
                    {" · "}
                    {x.total}/{x.cap} 人 ·{" "}
                    {x.done ? "已开奖" : fmtTime(x.ends) + " 开奖"}
                  </p>
                  <button
                    type="button"
                    disabled={pendingKey === "login"}
                    onClick={() => {
                      if (local) {
                        demoRef.current?.scrollIntoView({ behavior: "smooth" });
                        showToast("请在上方「切换身份」中选择体验账号", "info");
                      } else {
                        run("login", {}, "login");
                      }
                    }}
                  >
                    {local
                      ? x.done
                        ? "选择身份查看"
                        : "选择身份报名"
                      : x.done
                        ? "登录查看我的抽奖"
                        : "登录并报名排队"}
                  </button>
                </article>
              ))}
              <Wall g={g} />
            </>
          )}
        </>
      ) : (
        <>
          <div className="status-bar">
            <small>
              {claimOnly ? (
                <b>仅限领奖模式</b>
              ) : (
                <>
                  今日已中 <b>{history.today || 0}/{rules.dailyLimit}</b>
                  {inCooldown && (
                    <>
                      {" · 冷却剩余 "}
                      <Countdown
                        target={cooldownEnd}
                        offset={offset}
                        className=""
                        onExpire={() => setClockTick((c) => c + 1)}
                      />
                    </>
                  )}
                </>
              )}
            </small>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {!claimOnly && (
                <button
                  type="button"
                  className="lite"
                  style={{ margin: 0, minHeight: 32, padding: "4px 10px" }}
                  onClick={() => setSuggestOpen(true)}
                >
                  意见反馈
                </button>
              )}
              <button
                type="button"
                className="lite"
                style={{ margin: 0, minHeight: 32, padding: "4px 10px" }}
                disabled={pendingKey === "logout"}
                onClick={() => run("role", {}, "logout")}
              >
                退出
              </button>
            </div>
          </div>

          {claimOnly ? (
            <p className="notice">
              当前账号未持有社区身份组，仅可查看并领取已中奖的 Key 与反馈可用性。
            </p>
          ) : (
            <nav ref={navRef}>
              {[
                "大厅",
                "我的",
                "感谢墙",
                ...(me.donor || admin ? ["投蛋"] : []),
                ...(admin ? ["后台"] : []),
              ].map((t) => (
                <button
                  type="button"
                  className={t === tab ? "on" : "lite"}
                  key={t}
                  onClick={() => view(t)}
                >
                  {t}
                </button>
              ))}
            </nav>
          )}

          {unclaimedPrizes.length > 0 && (
            <div className="prize-banner">
              <div>
                <b>🎉 你有 {unclaimedPrizes.length} 枚已中奖的 Key 待领取！</b>
                <div className="muted">
                  点击右侧按钮立即查看并保存，避免遗忘。
                </div>
              </div>
              <button
                type="button"
                className="on"
                disabled={pendingKey === "claim:" + unclaimedPrizes[0].prize}
                onClick={() =>
                  run(
                    "claim",
                    { id: unclaimedPrizes[0].prize },
                    "claim:" + unclaimedPrizes[0].prize,
                  )
                }
              >
                {pendingKey === "claim:" + unclaimedPrizes[0].prize
                  ? "读取中…"
                  : "🎁 立即领取"}
              </button>
            </div>
          )}

          {data.banned && (
            <p className="notice">
              你的账号当前已被管理员限制参与新报名、投蛋与互动
              {data.banReason ? `（原因：${data.banReason}）` : ""}
              。之前已中奖且未冻结的 Key 仍可在「我的」查看领取。
            </p>
          )}

          {data.settings?.stop === "1" && (
            <p className="notice">全站暂停新报名，已入队的签仍然有效。</p>
          )}

          {!claimOnly && tab === "感谢墙" && <Wall g={g} />}

          {!claimOnly && (me.donor || admin) && tab === "投蛋" && (
            <Relay
              key={me.uid || role}
              call={call}
              run={run}
              pending={!!pendingKey}
              offline={cfg.offline}
            >
              <DonateForm
                draft={donateDraft}
                setDraft={setDonateDraft}
                pick={pick}
                setPick={setPick}
                inventory={(data.inventory || []).filter(
                  (x) => !String(x.id ?? x).startsWith("relay."),
                )}
                rules={rules}
                local={local}
                submitting={pendingKey === "donate"}
                onSubmit={(payload) => run("donate", payload, "donate")}
                onDeleteInventory={(ids) =>
                  run("delete_inventory", { ids }, "delete_inventory")
                }
                askConfirm={askConfirm}
              />
            </Relay>
          )}

          {!claimOnly && admin && tab === "后台" && (
            <div className="subnav">
              {[
                ["pools", "场次管理"],
                ["ledger", "发放台账"],
                [
                  "stats",
                  `总览与风控${(data.stats?.warnings || 0) + (data.stats?.openSuggestions || 0) ? ` (${(data.stats?.warnings || 0) + (data.stats?.openSuggestions || 0)})` : ""}`,
                ],
                ["members", "成员与日志"],
                ["settings", "规则与站点"],
              ].map(([k, label]) => (
                <button
                  type="button"
                  key={k}
                  className={adminSub === k ? "on" : "lite"}
                  onClick={() => {
                    if (k === "ledger") setLedgerInitStatus("all");
                    setAdminSub(k);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {!claimOnly && admin && tab === "后台" && adminSub === "ledger" && (
            <AdminLedger
              initialStatus={ledgerInitStatus}
              refreshTick={adminRefreshTick}
              fetchRound={fetchRound}
              run={run}
              pendingKey={pendingKey}
              askInput={askInput}
              onOpenUser={openUserDetail}
              onOpenPool={openPoolDetail}
              onMutated={() => {
                setAdminRefreshTick((n) => n + 1);
                loadAdminData();
              }}
            />
          )}

          {!claimOnly && admin && tab === "后台" && adminSub === "stats" && (
            <>
              <AdminOverview
                adminData={adminData}
                loading={adminLoading}
                admin={admin}
                pendingKey={pendingKey}
                onRefresh={() => {
                  loadAdminData();
                  load(me, page, mine, true);
                  setAdminRefreshTick((n) => n + 1);
                }}
                run={run}
                askConfirm={askConfirm}
                onJumpLedger={(st) => {
                  setLedgerInitStatus(st || "all");
                  setAdminSub("ledger");
                }}
                onJumpMembers={(flt) => {
                  const nextFilter = flt || "all";
                  memberSearchRef.current = { query: "", filter: nextFilter };
                  setMemberInitFilter(nextFilter);
                  setAdminSub("members");
                }}
              />
              <Report data={data} offline={cfg.offline} />
              <AdminClusters
                clusters={adminData?.clusters || []}
                onOpenUser={openUserDetail}
                onOpenPool={openPoolDetail}
              />
              {data.reviews?.length > 0 ? (
                data.reviews.map((v) => (
                  <article key={v.uid + v.pool}>
                    <div className="row">
                      <div className="tag-row">
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => openPoolDetail(v.pool)}
                        >
                          {v.title}
                        </button>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => openUserDetail(v.uid)}
                        >
                          {fmtUserLabel(v.userName, v.userUsername, v.uid)} ({v.uid})
                        </button>
                      </div>
                      <span className="chip badge-wait">
                        {
                          {
                            watch: "待核实",
                            held: "暂缓领取",
                            appeal: "申请复核中",
                            released: "已放行",
                          }[v.status]
                        }
                      </span>
                    </div>
                    <p className="muted">
                      Discord ID：{v.uid} · 原因：{v.reason}
                      {v.feedback
                        ? " · " +
                          { ok: "反馈正常", invalid: "反馈失效" }[v.feedback]
                        : ""}
                    </p>
                    {admin && (
                      <div>
                        {v.status !== "held" && (
                          <button
                            type="button"
                            disabled={pendingKey === "hold:" + v.pool + v.uid}
                            onClick={() =>
                              askInput({
                                title: "暂缓本次领取",
                                message:
                                  "记录暂缓原因后，中奖者可提交复核说明。",
                                placeholder: "请输入处置理由",
                                required: true,
                                confirmLabel: "确认暂缓",
                                danger: true,
                                onConfirm: (reason) =>
                                  run(
                                    "hold",
                                    { id: v.pool, who: v.uid, reason },
                                    "hold:" + v.pool + v.uid,
                                  ),
                              })
                            }
                          >
                            暂缓本次领取
                          </button>
                        )}
                        {v.status !== "released" && (
                          <button
                            type="button"
                            className="on"
                            disabled={
                              pendingKey === "release:" + v.pool + v.uid
                            }
                            onClick={() =>
                              askInput({
                                title: "放行本次领取",
                                message: "填写核验通过说明。",
                                placeholder: "例如：核实正常",
                                defaultValue: "核实放行",
                                required: true,
                                confirmLabel: "确认放行",
                                onConfirm: (reason) =>
                                  run(
                                    "release",
                                    { id: v.pool, who: v.uid, reason },
                                    "release:" + v.pool + v.uid,
                                  ),
                              })
                            }
                          >
                            本次放行
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                ))
              ) : (
                <article>
                  <p className="muted">当前没有待处理的风控复核记录。</p>
                </article>
              )}
              <AdminSuggestions
                suggestions={adminData?.suggestions || []}
                pendingKey={pendingKey}
                run={run}
                askConfirm={askConfirm}
                onChanged={() => loadAdminData()}
                onOpenUser={openUserDetail}
              />
              <AdminComments
                comments={adminData?.recentComments || []}
                refreshTick={adminRefreshTick}
                fetchRound={fetchRound}
                pendingKey={pendingKey}
                run={run}
                askConfirm={askConfirm}
                onChanged={() => loadAdminData()}
                onOpenUser={openUserDetail}
                onOpenPool={openPoolDetail}
              />
            </>
          )}

          {!claimOnly && admin && tab === "后台" && adminSub === "members" && (
            <AdminMembersAndLogs
              adminData={adminData}
              initialFilter={memberInitFilter}
              initialQuery={memberSearchRef.current.query}
              refreshTick={adminRefreshTick}
              loading={adminLoading}
              admin={admin}
              pendingKey={pendingKey}
              onSearch={(q, flt) => {
                const next = { query: q || "", filter: flt || "all" };
                memberSearchRef.current = next;
                setMemberInitFilter(next.filter);
                loadAdminData(next.query, next.filter);
              }}
              fetchRound={fetchRound}
              run={run}
              askConfirm={askConfirm}
              onMutated={() => {
                setAdminRefreshTick((n) => n + 1);
                const cur = memberSearchRef.current;
                loadAdminData(cur.query, cur.filter);
              }}
              onOpenUser={openUserDetail}
            />
          )}

          {!claimOnly && admin && tab === "后台" && adminSub === "settings" && (
            <>
              <AdminRulesForm
                rules={rules}
                saving={pendingKey === "rules"}
                onSave={(payload) => run("rules", payload, "rules")}
              />
              <AdminWinnerDisplay
                mode={winnerDisplay}
                saving={pendingKey === "setting:winner_display"}
                onChange={(val) =>
                  run(
                    "setting",
                    { name: "winner_display", value: val },
                    "setting:winner_display",
                  )
                }
              />
              <AdminPresetCopy
                enabled={data.settings?.preset_copy_enabled === "1"}
                bank={data.settings?.preset_copy_bank || ""}
                savingToggle={pendingKey === "setting:preset_copy_enabled"}
                savingBank={pendingKey === "setting:preset_copy_bank"}
                onToggle={(nextEnabled) =>
                  run(
                    "setting",
                    {
                      name: "preset_copy_enabled",
                      value: nextEnabled ? "1" : "0",
                    },
                    "setting:preset_copy_enabled",
                  )
                }
                onSaveBank={(value) =>
                  run(
                    "setting",
                    { name: "preset_copy_bank", value },
                    "setting:preset_copy_bank",
                  )
                }
              />
              <article>
                <AdminTextForm
                  title="建站妈妈特别鸣谢"
                  desc="只填已同意公开的建设者代称，每行一位。"
                  value={g.config?.builders || ""}
                  maxLength={600}
                  buttonLabel="保存鸣谢名单"
                  saving={pendingKey === "setting:builders"}
                  onSave={(value) =>
                    run(
                      "setting",
                      { name: "builders", value },
                      "setting:builders",
                    )
                  }
                />
                <Brand config={g.config} run={run} pendingKey={pendingKey} />
              </article>

              <article>
                <h2>报名与浏览开关</h2>
                <p>
                  当前
                  {data.settings?.stop === "1"
                    ? "已暂停新报名，之前的报名仍有效。"
                    : "允许符合条件的成员报名。"}
                </p>
                <button
                  type="button"
                  className="lite"
                  disabled={pendingKey === "setting:stop"}
                  onClick={() => {
                    const stopped = data.settings?.stop === "1";
                    askConfirm({
                      title: stopped ? "重新开放报名？" : "暂停全站新报名？",
                      message: stopped
                        ? "开放后，符合条件的成员可立即报名当前奖池。"
                        : "暂停后不可新增报名，已报名的成员仍会正常参与开奖。",
                      confirmLabel: stopped ? "确认开放" : "确认暂停",
                      danger: !stopped,
                      onConfirm: () =>
                        run(
                          "setting",
                          { name: "stop", value: stopped ? "0" : "1" },
                          "setting:stop",
                        ),
                    });
                  }}
                >
                  {data.settings?.stop === "1" ? "重新开放报名" : "暂停新报名"}
                </button>
                <hr />
                <p>
                  {data.settings?.visibility === "1"
                    ? "当前只有登录的成员能看奖池。"
                    : "当前游客可以预览公开奖池，不能报名。"}
                </p>
                <button
                  type="button"
                  className="lite"
                  disabled={pendingKey === "setting:visibility"}
                  onClick={() => {
                    const restricted = data.settings?.visibility === "1";
                    askConfirm({
                      title: restricted ? "允许游客预览？" : "设为仅成员可见？",
                      message: restricted
                        ? "允许未登录访客查看公开橱窗与感谢墙。"
                        : "开启后，未登录访客无法查看奖池橱窗和感谢墙。",
                      confirmLabel: "确认修改",
                      onConfirm: () =>
                        run(
                          "setting",
                          { name: "visibility", value: restricted ? "0" : "1" },
                          "setting:visibility",
                        ),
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
                    <AdminTextForm
                      desc="每行一首：直接填 HTTPS 音频直链（自动从文件名提取歌名），或填「歌名 | https://直链」自定义歌名。"
                      value={data.settings?.playlist || ""}
                      maxLength={3999}
                      buttonLabel="保存歌单"
                      saving={pendingKey === "setting:playlist"}
                      onSave={(value) =>
                        run(
                          "setting",
                          { name: "playlist", value },
                          "setting:playlist",
                        )
                      }
                    />
                  </details>
                )}
              </article>
            </>
          )}

          {showPoolList && (
            <>
              <div className="row list-head" ref={listTopRef}>
                <h2>
                  {claimOnly
                    ? "我的中奖记录"
                    : tab === "后台"
                      ? "场次管理"
                      : mine
                        ? "我的投蛋与报名"
                        : "奖池大厅"}
                </h2>
                <div className="tag-row">
                  {tab === "后台" && staff && (
                    <button
                      type="button"
                      className="lite btn-sm"
                      disabled={pendingKey === "settle_now"}
                      onClick={() => run("settle_now", {}, "settle_now")}
                    >
                      {pendingKey === "settle_now" ? "结算中…" : "手动结算"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="lite btn-sm"
                    disabled={listLoading}
                    onClick={() => load(me, page, mine, false)}
                  >
                    {listLoading ? "刷新中…" : "刷新"}
                  </button>
                </div>
              </div>

              {!claimOnly && (
                <>
                  <div className="pool-toolbar">
                    <div className="toolbar-row">
                      <div className="filters">
                        {(mine
                          ? [
                              ["all", `全部 (${filterCounts.all})`],
                              ["active", `进行中 (${filterCounts.active})`],
                              ...(filterCounts.won > 0
                                ? [["won", `已中奖 (${filterCounts.won})`]]
                                : []),
                              ...(filterCounts.own > 0
                                ? [["own", `我的投蛋 (${filterCounts.own})`]]
                                : []),
                              ...(filterCounts.review > 0
                                ? [["review", `留存 (${filterCounts.review})`]]
                                : []),
                              ["settled", `已开奖 (${filterCounts.settled})`],
                            ]
                          : [
                              ["all", `全部 (${filterCounts.all})`],
                              ["joinable", `可报名 (${filterCounts.joinable})`],
                              ["active", `进行中 (${filterCounts.active})`],
                              ...(tab === "后台" || filterCounts.review > 0
                                ? [["review", `留存处 (${filterCounts.review})`]]
                                : []),
                              ...(tab === "后台" && filterCounts.other > 0
                                ? [["other", `冻结/已撤 (${filterCounts.other})`]]
                                : []),
                              ["settled", `已开奖 (${filterCounts.settled})`],
                            ]
                        ).map(([k, label]) => (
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

                      <div className="toolbar-search">
                        <input
                          type="search"
                          placeholder="搜标题 / 模型 / 蛋妈 / 中奖人…"
                          value={poolQuery}
                          onChange={(ev) => setPoolQuery(ev.target.value)}
                        />
                        {poolQuery && (
                          <button
                            type="button"
                            className="toolbar-clear"
                            aria-label="清空搜索"
                            onClick={() => setPoolQuery("")}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="toolbar-row">
                      <div className="filters">
                        <span className="toolbar-label">池型</span>
                        {[
                          ["all", "全部"],
                          ["flash", `⚡ 闪电 (${filterCounts.flash})`],
                          ["normal", `🥚 常规 (${filterCounts.normal})`],
                          ["tea", `🍵 茶叶蛋 (${filterCounts.tea})`],
                        ].map(([k, label]) => (
                          <button
                            type="button"
                            key={k}
                            className={kindFilter === k ? "on" : "lite"}
                            onClick={() => setKindFilter(k)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {(hasExtraFilter || filter !== "all") && (
                        <div className="tag-row">
                          <small className="muted">
                            显示 {visibleRows.length}/{categorizedRows.length} 场
                          </small>
                          <button
                            type="button"
                            className="link-btn"
                            onClick={resetPoolFilters}
                          >
                            重置筛选
                          </button>
                        </div>
                      )}
                    </div>

                    {popularModels.length > 0 && (
                      <div className="toolbar-row toolbar-models">
                        <div className="filters">
                          <span className="toolbar-label">模型</span>
                          <button
                            type="button"
                            className={!modelFilter ? "on" : "lite"}
                            onClick={() => setModelFilter("")}
                          >
                            全部
                          </button>
                          {popularModels.map(([m, n]) => (
                            <button
                              type="button"
                              key={"mdl:" + m}
                              className={modelFilter === m ? "on" : "lite"}
                              onClick={() =>
                                setModelFilter((cur) => (cur === m ? "" : m))
                              }
                            >
                              {m} ({n})
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <details className="rule-tip">
                    <summary>当前站内规则说明（点击展开）</summary>
                    <p>
                      {rules.poolMutex
                        ? "本轮长短池二选一：报过闪电或常规池，即使未中也不能再报本轮茶叶蛋；参加茶叶蛋后，本轮不能报短池。"
                        : "当前已关闭长短池互斥，可自由同时报名短池与茶叶蛋。"}{" "}
                      未封盘前可随时取消报名。每人每日按北京时间最多中奖 {rules.dailyLimit} 次
                      {rules.cooldown > 0
                        ? `，中奖冷却 ${rules.cooldown} 分钟（跨日有效）。`
                        : "，当前无冷却时间。"}
                    </p>
                  </details>
                </>
              )}

              {scopeSwitching && !listLoading ? (
                <article role="status">
                  暂时无法加载当前列表。{" "}
                  <button onClick={() => load(me, page, mine)}>重新加载</button>
                </article>
              ) : scopeSwitching ? (
                <article className="boot-card" aria-busy="true">
                  <div className="skel-line" style={{ width: "32%", height: 20 }} />
                  <div className="skel-line" style={{ width: "78%" }} />
                  <div className="skel-line" style={{ width: "54%" }} />
                </article>
              ) : (
                <>
                  {!visibleRows.length && (
                    <article>
                      {listLoading
                        ? "正在加载场次…"
                        : filter !== "all" || hasExtraFilter
                          ? (
                              <>
                                当前筛选条件下暂无场次。{" "}
                                <button
                                  type="button"
                                  className="lite btn-sm"
                                  onClick={resetPoolFilters}
                                >
                                  清空筛选条件
                                </button>
                              </>
                            )
                          : me.donor || admin
                            ? "暂无场次，点击上方「投蛋」发起第一场。"
                            : "暂无场次，等蛋妈妈发布后再来看看。"}
                    </article>
                  )}

                  {visibleRows.map(({ row: x, meta }) => {
                const id = x.id;
                const state = meta.label;
                const pending = x.status === "review";
                const scheduledTea = Boolean(
                  pending && x.autoTeaAt && x.autoTeaAt > nowTs,
                );
                const settled = x.status === "settled";
                const paused = x.status === "paused";
                const waiting = x.opens_at > nowTs;
                const shared = x.kind === "tea" && !pending;
                const timerTarget = scheduledTea
                  ? x.autoTeaAt
                  : waiting
                    ? x.opens_at
                    : x.closed_at || x.draw_at;
                const showTimer =
                  (!pending || scheduledTea) &&
                  !settled &&
                  !x.frozen &&
                  x.status !== "closed" &&
                  x.status !== "withdrawn" &&
                  timerTarget > nowTs;
                const compactSettled =
                  settled && !x.prize && tab !== "后台";

                const canLeave =
                  Boolean(x.joined) &&
                  !x.own &&
                  ["open", "scheduled", "paused"].includes(x.status) &&
                  !x.closed_at &&
                  !x.frozen &&
                  x.draw_at > nowTs;

                const canManageActive =
                  Boolean((x.own && !shared) || staff) &&
                  !settled &&
                  x.status !== "withdrawn" &&
                  !x.frozen;
                const showPrivacyInline =
                  !claimOnly &&
                  Boolean(x.own) &&
                  x.kind !== "tea" &&
                  !["review", "withdrawn"].includes(x.status) &&
                  x.opens_at <= nowTs;
                const showAdminDelete = Boolean(admin && tab === "后台");
                const hasManageDrawer =
                  canManageActive || showPrivacyInline || showAdminDelete;

                const change = (action, args, keyHint) =>
                  run(action, { id, ...args }, keyHint || action + ":" + id);

                const cardClass =
                  "pool-card" +
                  (x.prize ? " won" : state === "可报名" ? " open" : "") +
                  (compactSettled ? " settled-compact" : "");

                const keySummaryText =
                  x.shares > 1 && x.rawKeyCount > 0
                    ? x.rawKeyCount * x.shares === x.key_count
                      ? `${x.rawKeyCount} 枚 Key × ${x.shares} 人`
                      : `${x.key_count} 份 Key（含 ${x.rawKeyCount} 枚 × ${x.shares} 人）`
                    : `${x.key_count} 枚 Key`;

                return (
                  <article key={id} className={cardClass}>
                    <div className="row">
                      <div className="tag-row">
                        <span className={"chip " + meta.badge}>
                          {POOL_KINDS[x.kind]} · {state}
                        </span>
                        {Boolean(x.reheated) && (
                          <span className="chip badge-wait">回锅蛋</span>
                        )}
                        {admin && tab === "后台" && x.author && (
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => openUserDetail(x.author)}
                            title={`查看真实发蛋人画像 (Discord ID: ${x.author})`}
                          >
                            真实：{fmtUserLabel(x.authorName, x.authorUsername, x.author)}
                          </button>
                        )}
                      </div>
                      <small>
                        {x.avatar && (
                          <img
                            width="22"
                            height="22"
                            alt=""
                            src={x.avatar}
                            referrerPolicy="no-referrer"
                            style={{
                              borderRadius: "50%",
                              verticalAlign: "middle",
                              marginRight: 4,
                            }}
                            onError={(ev) => {
                              ev.currentTarget.style.display = "none";
                            }}
                          />
                        )}
                        🥚 {x.alias}
                      </small>
                    </div>

                    <h2>
                      <PoolTitleBadge
                        title={x.title}
                        baseTitle={x.baseTitle}
                        modelItems={x.modelItems}
                        modelTags={x.modelTags}
                        usageCount={x.usageCount}
                        expireLabel={x.expireLabel}
                      />
                    </h2>
                    {x.reheated ? (
                      <p style={{ fontSize: 14.5 }}>
                        {x.note || "吃不完放回锅里"}{" "}
                        <small className="muted">
                          （
                          {x.reheatByName
                            ? `由 ${x.reheatByName} 回锅`
                            : "群友回锅"}
                          ）
                        </small>
                      </p>
                    ) : (
                      x.note && <p style={{ fontSize: 14.5 }}>{x.note}</p>
                    )}
                    {pending && x.autoTeaNote && (
                      <small className="err-text" style={{ display: "block", marginBottom: 4 }}>
                        定时未能自动合入：{x.autoTeaNote}
                      </small>
                    )}

                    {(() => {
                      const firstMsg = Boolean(x.comments)
                        ? g.threads?.find((v) => v.pool === x.id)
                        : null;
                      if (!firstMsg) return null;
                      const whoLabel = firstMsg.anon
                        ? "匿名"
                        : firstMsg.authorName || "成员";
                      return (
                        <small>
                          {whoLabel}：{firstMsg.body}
                        </small>
                      );
                    })()}

                    {compactSettled ? (
                      <small style={{ display: "block", marginTop: 4 }}>
                        {keySummaryText} · {x.current_count}/{x.max_participants} 人参与 ·{" "}
                        {fmtTime(x.closed_at || x.draw_at)} 已开奖
                        {x.own
                          ? " · 我的投蛋"
                          : x.myReheat
                            ? " · 我放回的回锅蛋"
                            : x.joined
                              ? " · 本轮未中"
                              : ""}
                      </small>
                    ) : (
                      <>
                        <div className="row" style={{ marginTop: 6 }}>
                          <b>
                            {keySummaryText} · {x.current_count}/{x.max_participants} 人
                          </b>
                          {showTimer && (
                            <Countdown
                              target={timerTarget}
                              offset={offset}
                              prefix={
                                scheduledTea
                                  ? "距放出 "
                                  : waiting
                                    ? "距开放 "
                                    : ""
                              }
                              onExpire={() =>
                                schedulePoolRefresh(
                                  id +
                                    ":" +
                                    timerTarget +
                                    ":" +
                                    (scheduledTea ? "autotea" : x.status),
                                )
                              }
                            />
                          )}
                        </div>

                        <progress
                          value={x.current_count}
                          max={x.max_participants}
                        />
                        <small style={{ display: "block", margin: "2px 0 4px" }}>
                          剩 {Math.max(0, x.max_participants - x.current_count)} 位 ·{" "}
                          {x.units} ·{" "}
                          {x.full_action === "draw" ? "满员即开" : "满员锁车"} ·{" "}
                          {fmtTime(x.opens_at)} 开放 ·{" "}
                          {fmtTime(x.closed_at || x.draw_at)}{" "}
                          {settled ? "开奖" : "预计开奖"}
                          {!settled && x.current_count > 0
                            ? " · 中奖率约 " +
                              Math.min(
                                100,
                                (100 * x.key_count) / x.current_count,
                              ).toFixed(1) +
                              "%"
                            : ""}
                        </small>
                      </>
                    )}

                    {!claimOnly && settled && (
                      <WinnerShowcase
                        winners={x.winners || []}
                        mode={winnerDisplay}
                        own={Boolean(x.own)}
                        isTea={x.kind === "tea"}
                        staff={Boolean(staff)}
                        keyCount={x.key_count}
                        onOpenUser={admin ? openUserDetail : null}
                      />
                    )}

                    {state === "可报名" &&
                      !x.own &&
                      !x.myReheat &&
                      !x.joined &&
                      !!x.conflict && (
                        <small className="muted" style={{ display: "block", marginTop: 6 }}>
                          本轮已选择另一类奖池，请等下一轮再报名。
                        </small>
                      )}

                    {(!compactSettled || admin || (x.own && x.question)) && (
                      <div className="card-actions">
                        <div className="card-actions-left">
                          {state === "可报名" &&
                            !x.own &&
                            !x.myReheat &&
                            !x.joined &&
                            !x.conflict && (
                              <button
                                type="button"
                                className="on"
                                disabled={
                                  pendingKey === "join:" + id ||
                                  data.banned ||
                                  data.settings?.stop === "1" ||
                                  !me.member ||
                                  inCooldown ||
                                  (history.today || 0) >= rules.dailyLimit
                                }
                                onClick={() => {
                                  if (x.question) {
                                    askInput({
                                      title: "报名回答",
                                      message: x.question,
                                      placeholder: "请填写你的回答",
                                      maxLength: 200,
                                      required: true,
                                      confirmLabel: "提交并报名",
                                      onConfirm: (answer) =>
                                        change("join", { answer }, "join:" + id),
                                    });
                                  } else {
                                    change("join", { answer: "" }, "join:" + id);
                                  }
                                }}
                              >
                                {pendingKey === "join:" + id
                                  ? "报名中…"
                                  : data.banned
                                    ? "已被限制参与"
                                    : !me.member
                                      ? "需能工智人身份组"
                                      : inCooldown
                                        ? "冷却中"
                                        : (history.today || 0) >= rules.dailyLimit
                                          ? "今日已满额"
                                          : "报名排队"}
                              </button>
                            )}

                          {Boolean(x.own || x.myReheat || x.joined) &&
                            !compactSettled && (
                              <>
                                <b>
                                  {x.own
                                    ? "我的投蛋"
                                    : x.myReheat
                                      ? "我放回的回锅蛋"
                                      : x.prize
                                        ? x.prizeReheated
                                          ? "已回锅放回"
                                          : x.claimed
                                            ? "🎉 已中奖（已领）"
                                            : "🎉 恭喜中奖"
                                        : settled
                                          ? "本轮未中"
                                          : x.status === "withdrawn"
                                            ? "场次已撤回"
                                            : "✓ 已入队"}
                                </b>
                              {canLeave && (
                                <button
                                  type="button"
                                  className="lite btn-sm"
                                  disabled={pendingKey === "leave:" + id}
                                  onClick={() =>
                                    askConfirm({
                                      title: "取消本场报名？",
                                      message:
                                        "取消后将释放当前名额；封盘前如果还有空位仍可重新报名。",
                                      confirmLabel: "确认取消报名",
                                      onConfirm: () =>
                                        change("leave", {}, "leave:" + id),
                                    })
                                  }
                                >
                                  {pendingKey === "leave:" + id
                                    ? "取消中…"
                                    : "取消报名"}
                                </button>
                              )}
                            </>
                          )}

                          {Boolean(x.prize) &&
                            (x.prizeReheated ? null : ["held", "appeal"].includes(
                                x.review,
                              ) ? (
                              <button
                                type="button"
                                className="btn-sm"
                                disabled={
                                  x.review === "appeal" ||
                                  pendingKey === "appeal:" + id
                                }
                                onClick={() =>
                                  askInput({
                                    title: "申请复核",
                                    message:
                                      "若因共享网络或校园网触发暂缓，可说明情况供管理员复核。",
                                    inputType: "textarea",
                                    placeholder: "选填说明",
                                    maxLength: 200,
                                    confirmLabel: "提交复核",
                                    onConfirm: (reason) =>
                                      change("appeal", { reason }, "appeal:" + id),
                                  })
                                }
                              >
                                {x.review === "appeal"
                                  ? "复核中"
                                  : "暂缓领取 · 申请复核"}
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className={x.claimed ? "lite btn-sm" : "on"}
                                  disabled={pendingKey === "claim:" + x.prize}
                                  onClick={() =>
                                    run("claim", { id: x.prize }, "claim:" + x.prize)
                                  }
                                >
                                  {pendingKey === "claim:" + x.prize
                                    ? "读取中…"
                                    : x.claimed
                                      ? "查看 Key"
                                      : "🎁 领取 Key"}
                                </button>
                                {!!x.claimed && (
                                  <div className="filters" style={{ margin: 0 }}>
                                    {["ok", "invalid"].map((v) => (
                                      <button
                                        type="button"
                                        className={x.feedback === v ? "on" : "lite"}
                                        key={v}
                                        disabled={
                                          pendingKey === "feedback:" + x.prize + v
                                        }
                                        onClick={() =>
                                          run(
                                            "feedback",
                                            { id: x.prize, value: v },
                                            "feedback:" + x.prize + v,
                                          )
                                        }
                                      >
                                        {x.feedback === v ? "✓ " : ""}
                                        {v === "ok" ? "可用" : "失效"}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {!claimOnly &&
                                  !data.banned &&
                                  x.feedback !== "invalid" && (
                                    <button
                                      type="button"
                                      className="lite btn-sm"
                                      disabled={pendingKey === "reheat:" + x.prize}
                                    onClick={() =>
                                      askReheat({
                                        claimed: Boolean(x.claimed),
                                        flashMin: rules.flashMin,
                                        normalMin: rules.normalMin,
                                        onConfirm: (payload) =>
                                          run(
                                            "reheat",
                                            { id: x.prize, ...payload },
                                            "reheat:" + x.prize,
                                          ),
                                      })
                                    }
                                  >
                                    {pendingKey === "reheat:" + x.prize
                                      ? "回锅中…"
                                      : "回锅"}
                                  </button>
                                )}
                              </>
                            ))}

                          {(staff || Boolean(x.own)) && pending && (
                            <>
                              <button
                                type="button"
                                className="on btn-sm"
                                disabled={pendingKey === "approve:" + id}
                                onClick={() => change("approve", {}, "approve:" + id)}
                              >
                                {pendingKey === "approve:" + id
                                  ? "放出中…"
                                  : "立即放出"}
                              </button>
                              <button
                                type="button"
                                className="lite btn-sm"
                                disabled={pendingKey === "approve:" + id}
                                onClick={() =>
                                  askSchedule({
                                    title: scheduledTea
                                      ? "修改定时放入时间"
                                      : "定时放出场次",
                                    message:
                                      x.kind === "tea"
                                        ? "到点将自动合入当时的茶叶蛋共享池（无活跃轮则自动开新轮）。"
                                        : "到点将自动开放报名并开始倒计时。",
                                    isTea: x.kind === "tea",
                                    defaultTs: scheduledTea ? x.autoTeaAt : 0,
                                    defaultHide: Boolean(x.hideUntilOpen),
                                    confirmLabel: "确认定时",
                                    onConfirm: ({ when, hideUntilOpen }) =>
                                      change(
                                        "approve",
                                        { when, hideUntilOpen },
                                        "approve:" + id,
                                      ),
                                  })
                                }
                              >
                                {scheduledTea ? "改定时" : "定时放出"}
                              </button>
                              {scheduledTea && (
                                <button
                                  type="button"
                                  className="lite btn-sm"
                                  disabled={pendingKey === "unschedule:" + id}
                                  onClick={() =>
                                    change("unschedule", {}, "unschedule:" + id)
                                  }
                                >
                                  {pendingKey === "unschedule:" + id
                                    ? "取消中…"
                                    : "取消定时"}
                                </button>
                              )}
                            </>
                          )}

                          {(staff || Boolean(x.own)) &&
                            !pending &&
                            !shared &&
                            waiting &&
                            !settled &&
                            !x.frozen &&
                            x.status === "scheduled" &&
                            x.current_count === 0 && (
                              <>
                                <button
                                  type="button"
                                  className="on btn-sm"
                                  disabled={pendingKey === "approve:" + id}
                                  onClick={() =>
                                    change("approve", {}, "approve:" + id)
                                  }
                                >
                                  {pendingKey === "approve:" + id
                                    ? "放出中…"
                                    : "立即放出"}
                                </button>
                                <button
                                  type="button"
                                  className="lite btn-sm"
                                  disabled={pendingKey === "approve:" + id}
                                  onClick={() =>
                                    askSchedule({
                                      title: "修改定时开放时间",
                                      message: "场次尚未开放报名，可随时调整开放时间。",
                                      isTea: false,
                                      defaultTs: x.opens_at,
                                      defaultHide: Boolean(x.hideUntilOpen),
                                      confirmLabel: "保存时间",
                                      onConfirm: ({ when, hideUntilOpen }) =>
                                        change(
                                          "approve",
                                          { when, hideUntilOpen },
                                          "approve:" + id,
                                        ),
                                    })
                                  }
                                >
                                  改定时
                                </button>
                                <button
                                  type="button"
                                  className="lite btn-sm"
                                  disabled={pendingKey === "unschedule:" + id}
                                  onClick={() =>
                                    change("unschedule", {}, "unschedule:" + id)
                                  }
                                >
                                  {pendingKey === "unschedule:" + id
                                    ? "退回中…"
                                    : "取消定时"}
                                </button>
                              </>
                            )}

                          {Boolean(shared) &&
                            !!x.own &&
                            ["open", "scheduled", "paused"].includes(x.status) &&
                            !x.frozen &&
                            x.draw_at > nowTs && (
                              <button
                                type="button"
                                className="lite btn-sm"
                                disabled={pendingKey === "withdraw:" + id}
                                onClick={() =>
                                  askConfirm({
                                    title: "撤回我的投蛋？",
                                    message:
                                      "将撤回你投进本轮共享池的全部 Key 并退回个人库存。",
                                    confirmLabel: "确认撤回",
                                    danger: true,
                                    onConfirm: () =>
                                      change("withdraw", {}, "withdraw:" + id),
                                  })
                                }
                              >
                                撤回我的投蛋
                              </button>
                            )}

                          {admin && x.frozen && (
                            <>
                              <button
                                type="button"
                                className="on btn-sm"
                                disabled={pendingKey === "restore:" + id}
                                onClick={() =>
                                  change("restore", {}, "restore:" + id)
                                }
                              >
                                解除冻结
                              </button>
                              <button
                                type="button"
                                className="danger btn-sm"
                                disabled={pendingKey === "void:" + id}
                                onClick={() =>
                                  askConfirm({
                                    title: "作废本场并回池？",
                                    message: "作废后场次取消，未分配 Key 退回库存。",
                                    confirmLabel: "确认作废",
                                    danger: true,
                                    onConfirm: () => change("void", {}, "void:" + id),
                                  })
                                }
                              >
                                作废回池
                              </button>
                            </>
                          )}
                        </div>

                        <div className="card-actions-right">
                          {Boolean((x.own || admin) && x.question) && (
                            <button
                              type="button"
                              className="lite btn-sm"
                              disabled={pendingKey === "answers:" + id}
                              onClick={() =>
                                change("answers", { _title: x.title }, "answers:" + id)
                              }
                            >
                              {pendingKey === "answers:" + id
                                ? "加载中…"
                                : "查看回答"}
                            </button>
                          )}
                          {admin && (
                            <button
                              type="button"
                              className="lite btn-sm"
                              onClick={() => openPoolDetail(id)}
                            >
                              详情 / 编辑
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {hasManageDrawer && (
                      <details className="card-manage">
                        <summary>⚙️ 场次操作与设置</summary>
                        {(canManageActive || showAdminDelete) && (
                          <div className="manage-bar">
                            <div className="manage-group">
                              {canManageActive && !pending && (!waiting || paused) && (
                                <button
                                  type="button"
                                  className="lite"
                                  disabled={
                                    pendingKey ===
                                    (paused ? "resume:" : "pause:") + id
                                  }
                                  onClick={() =>
                                    change(
                                      paused ? "resume" : "pause",
                                      {},
                                      (paused ? "resume:" : "pause:") + id,
                                    )
                                  }
                                >
                                  {paused ? "恢复报名" : "暂停报名"}
                                </button>
                              )}
                              {canManageActive && (
                                <button
                                  type="button"
                                  className="lite"
                                  disabled={pendingKey === "note:" + id}
                                  onClick={() =>
                                    askInput({
                                      title: "修改场次说明",
                                      inputType: "textarea",
                                      defaultValue: x.note || "",
                                      maxLength: 200,
                                      placeholder: "输入说明内容（留空清除）",
                                      confirmLabel: "保存说明",
                                      onConfirm: (note) =>
                                        change("note", { note }, "note:" + id),
                                    })
                                  }
                                >
                                  改说明
                                </button>
                              )}
                              {canManageActive && admin && !pending && !waiting && (
                                <button
                                  type="button"
                                  className="on"
                                  disabled={pendingKey === "draw_now:" + id}
                                  onClick={() =>
                                    askConfirm({
                                      title: "立即提前开奖？",
                                      message: `将立刻封盘并按当前 ${x.current_count} 名报名者抽签发放 Key（未发出的退回库存）。`,
                                      confirmLabel: "立即开奖",
                                      onConfirm: () =>
                                        change("draw_now", {}, "draw_now:" + id),
                                    })
                                  }
                                >
                                  ⚡ 立即开奖
                                </button>
                              )}
                            </div>

                            <div className="manage-group">
                              {canManageActive && !shared && (
                                <button
                                  type="button"
                                  className="lite"
                                  disabled={pendingKey === "withdraw:" + id}
                                  onClick={() =>
                                    askConfirm({
                                      title: "撤回整场并退回库存？",
                                      message:
                                        "撤回后本场取消，所有未分配 Key 退回投蛋人库存。",
                                      confirmLabel: "确认撤回",
                                      danger: true,
                                      onConfirm: () =>
                                        change("withdraw", {}, "withdraw:" + id),
                                    })
                                  }
                                >
                                  撤回回库
                                </button>
                              )}
                              {canManageActive && staff && !pending && (
                                <button
                                  type="button"
                                  className="danger"
                                  disabled={pendingKey === "freeze:" + id}
                                  onClick={() =>
                                    askInput({
                                      title: "异常冻结场次",
                                      message: "冻结后暂停开奖，待管理员裁决。",
                                      placeholder: "请填写冻结原因",
                                      required: true,
                                      confirmLabel: "确认冻结",
                                      danger: true,
                                      onConfirm: (reason) =>
                                        change("freeze", { reason }, "freeze:" + id),
                                    })
                                  }
                                >
                                  异常冻结
                                </button>
                              )}
                              {showAdminDelete && (
                                <button
                                  type="button"
                                  className="danger"
                                  disabled={pendingKey === "delete:" + id}
                                  onClick={() =>
                                    askConfirm({
                                      title: "彻底删除该场次？",
                                      message:
                                        "将永久删除「" +
                                        x.title +
                                        "」及其关联的报名、中奖、Key 与留言记录，删除后无法恢复。",
                                      confirmLabel: "确认删除",
                                      danger: true,
                                      onConfirm: () =>
                                        change("delete", {}, "delete:" + id),
                                    })
                                  }
                                >
                                  {pendingKey === "delete:" + id
                                    ? "删除中…"
                                    : "彻底删除"}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                        {showPrivacyInline && (
                          <PrivacyForm
                            x={x}
                            change={change}
                            saving={pendingKey === "privacy:" + id}
                            inline
                          />
                        )}
                      </details>
                    )}

                    <Thread
                      x={x}
                      g={g}
                      change={change}
                      pendingKey={pendingKey}
                      admin={admin}
                      serverNow={nowTs}
                      askConfirm={askConfirm}
                      claimOnly={claimOnly}
                      hidePrivacy
                    />
                  </article>
                );
              })}
                </>
              )}

              <div className="row" style={{ marginTop: 12 }}>
                {page > 0 ? (
                  <button
                    type="button"
                    className="lite"
                    disabled={listLoading}
                    onClick={() => {
                      const next = page - 1;
                      clearScheduledRefreshes();
                      load(me, next, mine, false);
                      listTopRef.current?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                      });
                    }}
                  >
                    上一页
                  </button>
                ) : (
                  <span />
                )}
                {data.rows.length === 50 && (
                  <button
                    type="button"
                    className="lite"
                    disabled={listLoading}
                    onClick={() => {
                      const next = page + 1;
                      clearScheduledRefreshes();
                      load(me, next, mine, false);
                      listTopRef.current?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                      });
                    }}
                  >
                    下一页
                  </button>
                )}
              </div>
            </>
          )}

          <footer>
            <details>
              <summary>小游戏 · 筹备中</summary>尚未开放。
            </details>
            按北京时间每日最多中奖 {rules.dailyLimit} 次
            {rules.cooldown > 0 ? `，冷却 ${rules.cooldown} 分钟且跨日有效` : ""}
            。开奖时重新核验，达到限额者顺延。
          </footer>
        </>
      )}

      {prizeModal && (
        <Prize
          key={prizeModal.revision}
          value={prizeModal}
          close={closePrize}
          pending={!!pendingKey}
          rotate={() =>
            run("relay_rotate", {
              id: prizeModal.id,
              revision: prizeModal.revision,
            })
          }
        />
      )}
    </main>
  );
}
