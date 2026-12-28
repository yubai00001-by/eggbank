"use client";
import React, { useEffect, useState, useRef } from "react";

export function formatDuration(totalSec) {
  const s = Math.max(0, Math.floor(totalSec || 0));
  if (s >= 86400) {
    const d = Math.floor(s / 86400);
    const hms = [
      Math.floor((s % 86400) / 3600),
      Math.floor(s / 60) % 60,
      s % 60,
    ]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
    return `${d}天 ${hms}`;
  }
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export function Countdown({
  target,
  offset = 0,
  className = "timer",
  prefix = "",
  hideWhenZero = false,
  onExpire,
}) {
  const compute = () =>
    target ? Math.max(0, Math.ceil((target - (Date.now() + offset)) / 1000)) : 0;
  const [sec, setSec] = useState(compute);
  const expiredRef = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    expiredRef.current = false;
    const initial = compute();
    setSec(initial);
    if (initial <= 0) return;
    const id = setInterval(() => {
      const next = compute();
      setSec(next);
      if (next <= 0) {
        clearInterval(id);
        if (!expiredRef.current) {
          expiredRef.current = true;
          onExpireRef.current?.();
        }
      }
    }, 1000);
    return () => clearInterval(id);
  }, [target, offset]);

  if (hideWhenZero && sec <= 0) return null;
  return (
    <span className={className}>
      {prefix}
      {formatDuration(sec)}
    </span>
  );
}

export function ToastBanner({ toast, onClose }) {
  if (!toast?.text) return null;
  return (
    <div
      className={"floating-toast " + (toast.type || "info")}
      role="status"
      aria-live="polite"
      onClick={onClose}
    >
      <span>{toast.text}</span>
      <button
        type="button"
        className="toast-x"
        aria-label="关闭提示"
        onClick={(ev) => {
          ev.stopPropagation();
          onClose();
        }}
      >
        ×
      </button>
    </div>
  );
}

function toLocalDt(ts) {
  const d = new Date(ts);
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

function quickScheduleDt(preset) {
  const base = Date.now();
  if (preset === "hour") {
    const d = new Date(base);
    d.setSeconds(0, 0);
    d.setMinutes(0);
    d.setHours(d.getHours() + 1);
    if (d.getTime() - base < 5 * 60000) d.setHours(d.getHours() + 1);
    return toLocalDt(d.getTime());
  }
  return toLocalDt(base + Number(preset) * 60000);
}

export function ActionModal({ modal, onClose }) {
  const [val, setVal] = useState("");
  const [hidePreview, setHidePreview] = useState(false);
  const [reheatKind, setReheatKind] = useState("flash");
  const [reheatAnon, setReheatAnon] = useState(false);
  const [schedErr, setSchedErr] = useState("");
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!modal) return;
    if (modal.kind === "schedule") {
      setVal(
        modal.defaultTs && modal.defaultTs > Date.now() + 60000
          ? toLocalDt(modal.defaultTs)
          : quickScheduleDt(30),
      );
      setHidePreview(Boolean(modal.defaultHide));
      setSchedErr("");
    } else if (modal.kind === "reheat") {
      setReheatKind("flash");
      setReheatAnon(false);
      setVal(modal.claimed ? "" : "一口没动，直接回锅");
    } else {
      setVal(modal.defaultValue ?? "");
    }
    setCopied(false);
    const id = requestAnimationFrame(() =>
      inputRef.current?.focus({ preventScroll: true }),
    );
    const onKey = (ev) => {
      if (ev.key === "Escape") onCloseRef.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("keydown", onKey);
    };
  }, [modal]);

  if (!modal) return null;

  const close = () => onCloseRef.current?.();

  const submitInput = (ev) => {
    ev.preventDefault();
    const trimmed = typeof val === "string" ? val.trim() : val;
    if (modal.required && !trimmed) return;
    const cb = modal.onConfirm;
    close();
    cb?.(trimmed);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) close();
      }}
    >
      <div className="modal-box">
        <h3>{modal.title}</h3>
        {modal.message && <p className="modal-desc">{modal.message}</p>}

        {modal.kind === "confirm" && (
          <div className="modal-actions">
            <button type="button" className="lite" onClick={close}>
              取消
            </button>
            <button
              type="button"
              className={modal.danger ? "danger" : "on"}
              onClick={() => {
                const cb = modal.onConfirm;
                close();
                cb?.();
              }}
            >
              {modal.confirmLabel || "确认"}
            </button>
          </div>
        )}

        {modal.kind === "input" && (
          <form onSubmit={submitInput}>
            {modal.inputType === "textarea" ? (
              <textarea
                ref={inputRef}
                rows={modal.rows || 3}
                value={val}
                maxLength={modal.maxLength}
                required={modal.required}
                placeholder={modal.placeholder}
                onChange={(ev) => setVal(ev.target.value)}
              />
            ) : (
              <input
                ref={inputRef}
                type={modal.inputType || "text"}
                value={val}
                min={modal.min}
                max={modal.max}
                maxLength={modal.maxLength}
                required={modal.required}
                placeholder={modal.placeholder}
                onChange={(ev) => setVal(ev.target.value)}
              />
            )}
            <div className="modal-actions">
              <button type="button" className="lite" onClick={close}>
                取消
              </button>
              <button type="submit" className={modal.danger ? "danger" : "on"}>
                {modal.confirmLabel || "确认"}
              </button>
            </div>
          </form>
        )}

        {modal.kind === "schedule" && (
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              const ts = val ? new Date(val).getTime() : 0;
              const now = Date.now();
              if (!Number.isFinite(ts) || ts <= now) {
                setSchedErr("请选择晚于当前的时间");
                return;
              }
              if (ts > now + 30 * 86400000) {
                setSchedErr("仅支持 30 天内的时间");
                return;
              }
              const cb = modal.onConfirm;
              close();
              cb?.({
                when: ts,
                hideUntilOpen: modal.isTea ? false : hidePreview,
              });
            }}
          >
            <div className="filters" style={{ marginTop: 8 }}>
              {[
                [10, "10分钟后"],
                [30, "30分钟后"],
                [60, "1小时后"],
                ["hour", "下个整点"],
              ].map(([p, label]) => (
                <button
                  type="button"
                  key={p}
                  className="lite"
                  onClick={() => {
                    setVal(quickScheduleDt(p));
                    setSchedErr("");
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              ref={inputRef}
              type="datetime-local"
              required
              value={val}
              onClick={(ev) => {
                try {
                  ev.currentTarget.showPicker?.();
                } catch {}
              }}
              onChange={(ev) => {
                setVal(ev.target.value);
                setSchedErr("");
              }}
            />
            {!modal.isTea && (
              <p style={{ margin: "6px 0 4px" }}>
                <label>
                  <input
                    type="checkbox"
                    checked={hidePreview}
                    onChange={(ev) => setHidePreview(ev.target.checked)}
                  />{" "}
                  到点前不在大厅展示预告
                </label>
              </p>
            )}
            {schedErr && (
              <small className="err-text" style={{ display: "block" }}>
                {schedErr}
              </small>
            )}
            <div className="modal-actions">
              <button type="button" className="lite" onClick={close}>
                取消
              </button>
              <button type="submit" className="on">
                {modal.confirmLabel || "确认定时"}
              </button>
            </div>
          </form>
        )}

        {modal.kind === "reheat" && (
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              const cb = modal.onConfirm;
              close();
              cb?.({
                kind: reheatKind,
                note: typeof val === "string" ? val.trim() : "",
                anon: reheatAnon,
              });
            }}
          >
            <div className="filters" style={{ marginTop: 8 }}>
              {[
                ["flash", `闪电池（${modal.flashMin || 1} 分钟）`],
                ["normal", `常规池（${modal.normalMin || 3} 分钟）`],
              ].map(([k, label]) => (
                <button
                  type="button"
                  key={k}
                  className={reheatKind === k ? "on" : "lite"}
                  onClick={() => setReheatKind(k)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="filters" style={{ marginTop: 4 }}>
              {["一口没动", "还剩大半", "还剩一半", "快到期抓紧吃"].map(
                (preset) => (
                  <button
                    type="button"
                    key={preset}
                    className="lite"
                    onClick={() => setVal(preset)}
                  >
                    {preset}
                  </button>
                ),
              )}
            </div>
            <input
              ref={inputRef}
              type="text"
              maxLength={120}
              placeholder="补充剩余次数或说明（如：还剩约 30 次）"
              value={val}
              onChange={(ev) => setVal(ev.target.value)}
            />
            <p style={{ margin: "4px 0 4px" }}>
              <label>
                <input
                  type="checkbox"
                  checked={reheatAnon}
                  onChange={(ev) => setReheatAnon(ev.target.checked)}
                />{" "}
                匿名回锅
              </label>
            </p>
            <div className="modal-actions">
              <button type="button" className="lite" onClick={close}>
                取消
              </button>
              <button type="submit" className="on">
                放入奖池
              </button>
            </div>
          </form>
        )}

        {modal.kind === "answers" && (
          <>
            {modal.items?.length ? (
              <ul className="answer-list">
                {modal.items.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">暂无报名回答。</p>
            )}
            <div className="modal-actions">
              {modal.items?.length > 0 && (
                <button
                  type="button"
                  className="lite"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        modal.items.join("\n"),
                      );
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    } catch {}
                  }}
                >
                  {copied ? "已复制 ✓" : "复制全部"}
                </button>
              )}
              <button type="button" className="on" onClick={close}>
                关闭
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const SUGGEST_CATS = [
  ["bug", "Bug 反馈"],
  ["feature", "功能建议"],
  ["rule", "规则建议"],
  ["other", "其他"],
];

export function SuggestModal({ open, submitting, onClose, onSubmit }) {
  const [cat, setCat] = useState("bug");
  const [body, setBody] = useState("");
  const textareaRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() =>
      textareaRef.current?.focus({ preventScroll: true }),
    );
    const onKey = (ev) => {
      if (ev.key === "Escape") onCloseRef.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!open) return null;

  const trimmed = body.trim();

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose?.();
      }}
    >
      <div className="modal-box">
        <h3>意见反馈</h3>
        <p className="modal-desc">
          仅管理员可见，请勿填写 API Key 或隐私信息。
        </p>
        <form
          onSubmit={async (ev) => {
            ev.preventDefault();
            if (trimmed.length < 2 || submitting) return;
            const ok = await onSubmit({ cat, body: trimmed });
            if (ok) {
              setBody("");
              setCat("bug");
              onClose?.();
            }
          }}
        >
          <div className="filters" style={{ marginTop: 8 }}>
            {SUGGEST_CATS.map(([k, label]) => (
              <button
                type="button"
                key={k}
                className={cat === k ? "on" : "lite"}
                onClick={() => setCat(k)}
              >
                {label}
              </button>
            ))}
          </div>
          <textarea
            ref={textareaRef}
            rows={4}
            maxLength={300}
            required
            placeholder="遇到的问题、想要的功能或改进建议（2–300 字）…"
            value={body}
            onChange={(ev) => setBody(ev.target.value)}
          />
          <div className="row">
            <span />
            <small>{trimmed.length}/300</small>
          </div>
          <div className="modal-actions">
            <button
              type="button"
              className="lite"
              disabled={submitting}
              onClick={onClose}
            >
              取消
            </button>
            <button
              type="submit"
              className="on"
              disabled={submitting || trimmed.length < 2}
            >
              {submitting ? "提交中…" : "提交反馈"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
