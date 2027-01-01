"use client";
import React, { useState, useEffect } from "react";

export default function Prize({ value, close, pending, rotate }) {
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState(false);
  const { plain, info = {} } = value;
  const rows = [
    ["接口地址", info.baseUrl],
    ["API Key", plain],
    ["密钥标识", !plain && value.mask],
    ["可用模型", info.models],
    ["有效期", info.validity],
    ["使用说明", info.instructions],
  ].filter(([, v]) => v);
  const all = rows.map(([k, v]) => k + "：" + v).join("\n");

  useEffect(() => {
    const onKey = (ev) => {
      if (ev.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  async function copy(v, label) {
    try {
      await navigator.clipboard.writeText(v);
      setManual(false);
      setCopied(label);
      setTimeout(() => setCopied((cur) => (cur === label ? "" : cur)), 2000);
    } catch {
      setManual(true);
      setCopied("");
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) close();
      }}
    >
      <div className="modal-box prize-box">
        <div className="row">
          <h2>🎁 你的 Key</h2>
          <button
            type="button"
            className="lite"
            aria-label="关闭"
            onClick={close}
          >
            关闭
          </button>
        </div>
        <p className="muted">
          {value.relay
            ? plain
              ? "完整密钥仅显示这一次，请立即复制并私下保存。"
              : "已隐藏完整密钥。如未保存，可重置后重新配置客户端。"
            : "请私下保存。复制完整配置会包含密钥。"}
        </p>
        {rows.map(([k, v]) => (
          <div key={k} className="prize-row">
            <div className="row">
              <strong>{k}</strong>
              {(k === "接口地址" || k === "API Key") && (
                <button
                  type="button"
                  className={copied === k ? "on" : "lite"}
                  onClick={() => copy(v, k)}
                >
                  {copied === k ? "已复制 ✓" : "复制" + k}
                </button>
              )}
            </div>
            <code style={{ whiteSpace: "pre-wrap" }}>{v}</code>
          </div>
        ))}
        <div className="modal-actions">
          {value.canRotate && !plain && (
            <button
              disabled={pending}
              onClick={() => {
                if (
                  window.confirm(
                    "旧 Key 将立即失效，已用次数和到期时间保持不变。确认重置？",
                  )
                )
                  rotate();
              }}
            >
              重置 Key
            </button>
          )}
          {plain && (
            <button
              type="button"
              className={copied === "完整配置" ? "on" : ""}
              onClick={() => copy(all, "完整配置")}
            >
              {copied === "完整配置" ? "完整配置已复制 ✓" : "复制完整配置"}
            </button>
          )}
          <button type="button" className="lite" onClick={close}>
            关闭
          </button>
        </div>
        {manual && (
          <div style={{ marginTop: 10 }}>
            <small>浏览器未允许自动复制，请长按下方内容手动复制：</small>
            <textarea
              readOnly
              rows="5"
              value={all}
              onFocus={(e) => e.target.select()}
            />
          </div>
        )}
      </div>
    </div>
  );
}
