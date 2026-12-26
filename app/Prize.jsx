import React, { useState } from "react";
export default function Prize({ value, close }) {
  const [status, set] = useState("");
  const { plain, info = {} } = value;
  const rows = [
    ["接口地址", info.baseUrl],
    ["API Key", plain],
    ["可用模型", info.models],
    ["有效期", info.validity],
    ["使用说明", info.instructions],
  ].filter(([, v]) => v);
  const all = rows.map(([k, v]) => k + "：" + v).join("\n");
  async function copy(v, label) {
    try {
      await navigator.clipboard.writeText(v);
      set(label + "已复制");
    } catch {
      set("浏览器未允许复制，请长按下方内容手动复制");
    }
  }
  return (
    <dialog
      open
      style={{
        maxHeight: "85dvh",
        overflowY: "auto",
        overflowWrap: "anywhere",
      }}
    >
      <h2>你的 Key</h2>
      <p>请私下保存。复制完整配置会包含密钥。</p>
      {rows.map(([k, v]) => (
        <div key={k}>
          <strong>{k}</strong>
          <code style={{ whiteSpace: "pre-wrap" }}>{v}</code>
          {(k === "接口地址" || k === "API Key") && (
            <button onClick={() => copy(v, k)}>复制{k}</button>
          )}
        </div>
      ))}
      <button onClick={() => copy(all, "完整配置")}>复制完整配置</button>
      <button onClick={close}>关闭</button>
      <div role="status">{status}</div>
      {status.includes("长按") && (
        <textarea
          readOnly
          rows="5"
          value={all}
          onFocus={(e) => e.target.select()}
        />
      )}
    </dialog>
  );
}
