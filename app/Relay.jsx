"use client";
import React, { useEffect, useState } from "react";
export default function Relay({ call, run, pending, children, offline }) {
  const [list, setList] = useState([]),
    [error, setError] = useState(""),
    [rev, reload] = useState(0),
    [page, setPage] = useState(0),
    [loading, setLoading] = useState(false),
    [selected, setSelected] = useState("");
  useEffect(() => {
    if (offline) return;
    let live = true;
    setError("");
    setLoading(true);
    call("round", { action: "relay_admin", channel: selected, page })
      .then((r) => {
        if (live) setList(r.channels);
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [rev, call, offline, selected, page]);
  const c = list.find((x) => x.id === selected) || list[0];
  const [mode, setMode] = useState(false);
  if (!c && !error) return children;
  const refresh = () => reload((v) => v + 1);
  const change = async (action, args) => {
    if (await run(action, { channel: c.id, ...args })) refresh();
  };
  return (
    <>
      <div className="filters">
        <button className={mode ? "lite" : "on"} onClick={() => setMode(false)}>
          普通投蛋
        </button>
        <button className={mode ? "on" : "lite"} onClick={() => setMode(true)}>
          中转蛋与渠道
        </button>
      </div>
      {!mode ? (
        children
      ) : (
        <article>
          <div className="row">
            <h2>中转蛋</h2>
            <button className="lite" onClick={refresh}>
              刷新用量
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          {loading && <p role="status">正在更新渠道信息…</p>}
          {c && !loading && !error && (
            <>
              <label>
                服务渠道
                <select
                  value={c.id}
                  onChange={(e) => {
                    setSelected(e.target.value);
                    setPage(0);
                  }}
                >
                  {list.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.id} ·{" "}
                      {!x.ready ? "未配置" : x.paused ? "已暂停" : "运行中"}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row">
                <strong>
                  今日剩余 {Math.max(0, c.daily - c.used)} / {c.daily} 次
                </strong>
                <span>并发上限 {c.parallel}</span>
                <button
                  className="lite"
                  disabled={pending || (c.paused === 2 && !c.admin)}
                  onClick={() => {
                    if (
                      c.paused ||
                      window.confirm(
                        "暂停后，该渠道下所有虚拟 Key 将暂时无法使用。确认暂停？",
                      )
                    )
                      change("relay_pause", { paused: !c.paused });
                  }}
                >
                  {c.paused === 2
                    ? c.admin
                      ? "解除站长锁定"
                      : "站长已锁定"
                    : c.paused
                      ? "恢复渠道"
                      : c.admin
                        ? "强制暂停"
                        : "暂停渠道"}
                </button>
                {c.admin && c.paused === 1 && (
                  <button
                    disabled={pending}
                    onClick={() => change("relay_pause", { paused: true })}
                  >
                    站长锁定
                  </button>
                )}
              </div>
              <progress
                style={{ width: "100%", accentColor: "#a96834" }}
                aria-label="渠道已用次数"
                value={c.used}
                max={c.daily}
              />
              <fieldset
                disabled={pending || (c.paused === 2 && !c.admin)}
                style={{
                  border: "1px solid #98653044",
                  borderRadius: 12,
                  margin: "16px 0",
                  padding: 12,
                }}
              >
                <legend>渠道扣次方式</legend>
                <div className="filters">
                  {["output", "dispatch"].map((mode) => {
                    const label = mode === "dispatch" ? "转发即扣" : "出字才扣";
                    return (
                      <button
                        type="button"
                        key={mode}
                        aria-pressed={c.billing === mode}
                        className={c.billing === mode ? "on" : "lite"}
                        onClick={() => {
                          if (
                            mode !== c.billing &&
                            window.confirm(
                              "将 " +
                                c.id +
                                " 切换为「" +
                                label +
                                "」？该渠道已发放的 Key 也会从下一次请求开始使用新规则。",
                            )
                          )
                            change("relay_billing", { billing: mode });
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <p className="muted">
                  {c.billing === "dispatch"
                    ? "向上游发起生成请求就扣一次，空回复、报错或中途停止也计次。"
                    : "收到非空正文或具名工具调用才扣一次。出字前停止不扣，出字后停止计一次。"}{" "}
                  查询模型不扣次。
                </p>
              </fieldset>
              <p className="muted">
                每天北京时间零点重置。所有使用者共享渠道额度，用完即停。每枚 Key
                同时只能进行一次对话请求。
              </p>
              {c.mine && c.ready && !c.paused ? (
                <Offer key={c.id} c={c} pending={pending} run={run} />
              ) : (
                <p>
                  {!c.mine ? "仅渠道所有者可以投蛋。" : "渠道恢复后即可投蛋。"}
                </p>
              )}
              {c.stock.length > 0 && (
                <details>
                  <summary>退回的中转蛋（{c.stock.length}）</summary>
                  <p className="muted">
                    重投保留原模型、次数与期限。重新放出后，首次领取才开始计时。
                  </p>
                  {c.stock.map((s) => (
                    <div
                      className="row"
                      key={s.asset}
                      style={{ flexWrap: "wrap", padding: "8px 0" }}
                    >
                      <strong>
                        {s.model} · {s.daily} 次/日 · {s.days} 天
                      </strong>
                      {["normal", "flash"].map((kind) => (
                        <button
                          className="lite"
                          key={kind}
                          disabled={pending || !!c.paused || !c.ready}
                          onClick={() =>
                            run("donate", { kind, reuse: [s.asset] })
                          }
                        >
                          {kind === "normal" ? "重投常规蛋" : "重投闪电蛋"}
                        </button>
                      ))}
                      <button
                        className="lite"
                        disabled={pending}
                        onClick={() => {
                          if (window.confirm("永久删除这份退回库存？"))
                            change("delete_inventory", { ids: [s.asset] });
                        }}
                      >
                        删除
                      </button>
                    </div>
                  ))}
                </details>
              )}
              {c.admin && c.unknown.length > 0 && (
                <section>
                  <h3>待核对扣次</h3>
                  <p className="muted">
                    按时间显示最早的 20
                    条。请先核对上游记录，退款只影响请求当日的额度。
                  </p>
                  {c.unknown.map((r) => (
                    <div
                      key={r.id}
                      style={{
                        padding: "10px 0",
                        borderBottom: "1px solid #98653033",
                      }}
                    >
                      <b>
                        {r.model || "已移除授权"} {r.mask}
                      </b>{" "}
                      · {new Date(r.started).toLocaleString()}
                      <br />
                      <code>{r.id}</code>
                      <div className="filters">
                        {["refund", "ok"].map((decision) => {
                          const label =
                            decision === "ok" ? "确认扣次" : "退回一次";
                          return (
                            <button
                              key={decision}
                              className="lite"
                              disabled={pending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    label +
                                      "？核对结果将记入日志，不能重复处理。",
                                  )
                                )
                                  change("relay_resolve", {
                                    id: r.id,
                                    decision,
                                  });
                              }}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </section>
              )}
              <div className="row">
                <h3>已签发的 Key</h3>
                {(c.page > 0 || c.more) && (
                  <div className="filters">
                    <button
                      disabled={!c.page}
                      className="lite"
                      onClick={() => setPage(c.page - 1)}
                    >
                      上一页
                    </button>
                    <span>第 {c.page + 1} 页</span>
                    <button
                      className="lite"
                      disabled={!c.more}
                      onClick={() => setPage(c.page + 1)}
                    >
                      下一页
                    </button>
                  </div>
                )}
              </div>
              {!c.grants.length && (
                <p className="muted">
                  中奖者首次领取后，这里会显示用量和到期时间。
                </p>
              )}
              {c.grants.map((g) => (
                <div
                  key={g.asset}
                  className="row"
                  style={{
                    padding: "10px 0",
                    borderBottom: "1px solid #98653033",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <b>{g.model}</b> · <code>{g.mask}</code>
                    <br />
                    <small>
                      今日已用 {g.used}/{g.daily} 次 ·{" "}
                      {new Date(g.expires).toLocaleString()} 到期
                    </small>
                  </div>
                  {g.revoked ? (
                    "已撤销"
                  ) : g.expires <= Date.now() ? (
                    "已到期"
                  ) : (
                    <button
                      className="lite"
                      disabled={pending}
                      onClick={() => {
                        if (
                          window.confirm(
                            "永久撤销 " + g.mask + "？此操作无法撤回。",
                          )
                        )
                          change("relay_revoke", { id: g.asset });
                      }}
                    >
                      撤销
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
        </article>
      )}
    </>
  );
}
function Offer({ c, pending, run }) {
  const [values, set] = useState({
    daily: Math.min(c.daily, 10),
    count: 1,
    days: 7,
    model: c.models[0],
    kind: "normal",
  });
  const field = (k) => ({
    value: values[k],
    onChange: (e) => set({ ...values, [k]: e.target.value }),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const { kind, model, count, daily, days } = values;
        run("donate", {
          kind,
          relay: {
            channel: c.id,
            model,
            count: +count,
            daily: +daily,
            days: +days,
          },
        });
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(min(155px,100%),1fr))",
          gap: 12,
        }}
      >
        <label>
          场次
          <select {...field("kind")}>
            <option value="normal">常规蛋</option>
            <option value="flash">闪电蛋</option>
          </select>
        </label>
        <label>
          公开模型
          <select {...field("model")}>
            {c.models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        {["count", "daily", "days"].map((k, i) => (
          <label key={k}>
            {["份数", "每份每天可用次数", "首次领取后有效天数"][i]}
            <input
              type="number"
              min="1"
              max={[100, c.daily, 365][i]}
              required
              {...field(k)}
            />
          </label>
        ))}
      </div>
      <p>
        本批每天最多使用 {values.count * values.daily} 次。
        {values.count * values.daily > c.daily
          ? "已超过渠道日限，部分用户可能无法用满个人额度。"
          : "首次领取时生成独立虚拟 Key。"}
      </p>
      <button disabled={pending}>{pending ? "处理中…" : "存入留存处"}</button>
    </form>
  );
}
