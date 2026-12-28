import React from "react";
export default function Report({ data, offline }) {
  const { stats: s, settings, cooldown } = data;
  if (!s) return null;
  const buckets = [
    ["鸡蛋留存处（待放出）", s.waiting],
    ["奖池中，等待开奖", s.queued],
    ["已中奖，尚未领取", s.awarded - s.claimed],
    ["中奖者已领取", s.claimed],
    ["退回库存，可再投", s.returned],
  ];
  const lines = [
    ["累计收到", s.donated],
    ...buckets,
    ["待处理的账号提醒", s.warnings],
    ["尚未发出的管理通知", s.pending],
    ["中奖后等待分钟数", cooldown],
    ["新报名", settings.stop === "1" ? "暂停" : "开放"],
    ["浏览权限", settings.visibility === "1" ? "仅成员" : "游客可预览"],
  ];
  return (
    <article>
      <style>
        {
          '.receipt{display:grid;grid-template-columns:1fr auto;gap:0;margin:12px 0}.receipt>*{margin:0;padding:9px 6px;border-bottom:1px dashed #b5bc9d}.receipt dd{font-weight:bold;text-align:right}.receipt .green{background:#def1d3}.receipt .yellow{background:#fff0bb}html[data-theme="dark"] .receipt>*{border-bottom-color:#3b524a}html[data-theme="dark"] .receipt .green{background:#1d3c2e}html[data-theme="dark"] .receipt .yellow{background:#3b3016}'
        }
      </style>
      <h2>Key 都去哪了？</h2>
      <p>
        {offline ? "本次演示" : "全站"}累计收到 <b>{s.donated} 枚</b>，其中{" "}
        <b>{s.awarded} 枚</b> 已抽出中奖者。
      </p>
      <dl className="receipt">
        {buckets.map(([title, value], i) => (
          <React.Fragment key={title}>
            <dt className={i === 3 ? "green" : i === 2 ? "yellow" : ""}>
              {title}
            </dt>
            <dd className={i === 3 ? "green" : i === 2 ? "yellow" : ""}>
              {value} 枚
            </dd>
          </React.Fragment>
        ))}
      </dl>
      <small>
        每枚 Key
        只计入上面一行。领取表示中奖者已点开查看，不代表已使用。重复查看或重新开池都不会重复计数。
      </small>
      <details>
        <summary>管理提醒 · {s.warnings + s.pending} 条</summary>
        <p>
          待核对的账号或反馈有 {s.warnings} 条，尚未发送到管理频道的通知有{" "}
          {s.pending} 条。
        </p>
      </details>
      <a
        download="激荡银行统计.csv"
        href={
          "data:text/csv;charset=utf-8," +
          encodeURIComponent(
            "\uFEFF项目,数值\r\n" + lines.map((x) => x.join(",")).join("\r\n"),
          )
        }
      >
        下载统计表（不含账号和 Key）
      </a>
    </article>
  );
}
