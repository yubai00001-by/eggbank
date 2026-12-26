"use client";
import React, { useEffect, useState, useRef } from "react";

export function formatDuration(totalSec) {
  const s = Math.max(0, Math.floor(totalSec || 0));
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

export function ActionModal({ modal, onClose }) {
  const [val, setVal] = useState("");
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!modal) return;
    setVal(modal.defaultValue ?? "");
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
