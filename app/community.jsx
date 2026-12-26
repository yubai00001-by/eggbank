"use client";
import React, { useState, useEffect, useRef } from "react";
export function Feed({ items = [] }) {
  const [pause, P] = useState(false);
  if (!items.length) return null;
  const line =
    items.map((x) => "✦ " + x.title + "　" + x.text).join("　　　 ") +
    "　　　 ";
  return (
    <div className="strip">
      <strong>显眼包</strong>
      <div>
        <span
          style={{
            animationPlayState: pause ? "paused" : undefined,
            animationDuration: Math.max(16, line.length * 0.18) + "s",
          }}
        >
          {line + line}
        </span>
      </div>
      <button onClick={() => P(!pause)}>{pause ? "继续" : "暂停"}</button>
    </div>
  );
}
export function Wall({ g }) {
  const rows = g?.wall || [],
    s = g?.sponsors || [],
    posts = (g?.feed || []).filter((x) => x.alias);
  const content = [
    "蛋妈妈感谢墙",
    ...s.map((x) => "建站支持 · " + x),
    ...rows.map(
      (x) =>
        x.alias +
        "　" +
        x.eggs +
        " 枚 / " +
        x.rounds +
        " 场 · " +
        x.thanks +
        " 条公开感谢",
    ),
    ...posts.map((x) => "致 " + x.alias + " ｜ " + x.text),
  ].join("\n");
  return (
    <article>
      <div className="row">
        <h2>蛋妈妈感谢墙</h2>
        {!!(rows.length || s.length) && (
          <a
            download="感谢墙.txt"
            href={
              "data:text/plain;charset=utf-8," + encodeURIComponent(content)
            }
          >
            导出纯文本
          </a>
        )}
      </div>
      {s.length > 0 && <p>建站支持 · {s.join("、")}</p>}
      {!rows.length && <p>还没有选择公开署名的投蛋妈妈。</p>}
      {rows.map((a, i) => (
        <div className="honor" key={i}>
          <b>✿ {a.alias}</b>
          <span>
            {a.eggs} 枚 · {a.rounds} 场 · {a.thanks} 条感谢
          </span>
        </div>
      ))}
      {posts.map((x, i) => (
        <div key={i} className="letter">
          <small>
            致 {x.alias} · {x.title}
          </small>
          <p>{x.text}</p>
        </div>
      ))}
      <small>只汇总同意公开的署名和感谢，导出前请核对内容。</small>
    </article>
  );
}
export function Thread({ x, g, admin, change, busy }) {
  const rows = (g?.threads || []).filter((v) => v.pool === x.id);
  if (["review", "withdrawn"].includes(x.status) || x.opens_at > Date.now())
    return null;
  return (
    <>
      {x.own && x.kind !== "tea" && (
        <details>
          <summary>互动与署名设置</summary>
          <form
            key={[x.comments, x.screen, x.honor].join()}
            onSubmit={(ev) => {
              ev.preventDefault();
              const f = new FormData(ev.currentTarget);
              change("privacy", {
                comments: f.has("comments"),
                screen: f.has("screen"),
                honor: f.has("honor"),
              });
            }}
          >
            <label>
              <input
                name="comments"
                type="checkbox"
                defaultChecked={!!x.comments}
              />
              允许留言
            </label>
            　
            <label>
              <input
                name="screen"
                type="checkbox"
                defaultChecked={!!x.screen}
              />
              允许飘屏
            </label>
            　
            {(x.named || x.honor) && (
              <label>
                <input
                  name="honor"
                  type="checkbox"
                  defaultChecked={!!x.honor}
                />
                感谢墙署名
              </label>
            )}
            <p>
              <button>保存本场设置</button>
            </p>
          </form>
        </details>
      )}
      {!!x.comments && (
        <details>
          <summary>
            感谢留言 · {rows.length}{" "}
            {rows.some((v) => v.pinned) ? "♥ 妈妈已翻牌" : ""}
          </summary>
          {rows.length === 0 && (
            <small>还没有留言。报名后可以向投蛋妈妈说声谢谢。</small>
          )}
          {rows.map((v) => (
            <div key={v.id} className={"letter " + (v.pinned ? "pinned" : "")}>
              <small>
                {v.pinned ? "♥ 妈妈翻牌　" : ""}
                {v.mine ? "我的留言" : "参与者"} ·{" "}
                {new Date(v.at).toLocaleDateString()}
              </small>
              <p>{v.body}</p>
              <button
                className="lite"
                disabled={v.mine || !!v.liked}
                onClick={() => change("like", { mid: v.id })}
              >
                ♥ {v.hearts}
              </button>
              {x.own && x.kind !== "tea" && (
                <button onClick={() => change("pin", { mid: v.id })}>
                  {v.pinned ? "取消翻牌" : "妈妈翻牌"}
                </button>
              )}
              {(x.own || admin) && (
                <button
                  className="lite"
                  onClick={() =>
                    confirm("隐藏后将同时移出飘屏。确认隐藏？") &&
                    change("hide", { mid: v.id })
                  }
                >
                  隐藏
                </button>
              )}
              {!!v.mine && !!v.share && (
                <button
                  className="lite"
                  onClick={() => change("unshare", { mid: v.id })}
                >
                  撤销公开
                </button>
              )}
            </div>
          ))}
          {!!x.joined && (
            <form
              onSubmit={async (ev) => {
                ev.preventDefault();
                const form = ev.currentTarget;
                const f = new FormData(form);
                if (
                  await change("comment", {
                    text: f.get("text"),
                    share: f.has("share"),
                  })
                )
                  form.reset();
              }}
            >
              <textarea
                name="text"
                rows="2"
                maxLength={120}
                required
                placeholder="留一句感谢吧，每人每场最多 3 条"
              />
              {!!x.screen && (
                <label>
                  <input name="share" type="checkbox" />
                  同意公开飘屏和感谢墙引用
                </label>
              )}
              <p>
                <button disabled={busy}>送出感谢</button>
              </p>
            </form>
          )}
          <small>显示最近及置顶的 20 条，请勿发布个人信息或 Key。</small>
        </details>
      )}
    </>
  );
}
export function Brand({ config = {}, run }) {
  return (
    <details>
      <summary>站名、横幅和公告</summary>
      <form
        key={JSON.stringify(config)}
        onSubmit={(ev) => {
          ev.preventDefault();
          run("brand", Object.fromEntries(new FormData(ev.currentTarget)));
        }}
      >
        {[
          ["title", "站名", 16],
          ["banner", "横幅", 45],
          ["notice", "公告", 160],
        ].map(([k, n, l]) => (
          <label key={k}>
            {n}
            <input name={k} maxLength={l} defaultValue={config[k] || ""} />
          </label>
        ))}
        <button>更新站点</button>
      </form>
    </details>
  );
}
export function Player() {
  const [list, L] = useState([]),
    [open, O] = useState(false),
    [on, S] = useState(false),
    [vol, V] = useState(0.35),
    [index, I] = useState(0),
    [repeat, R] = useState(false),
    [err, E] = useState("");
  const offline = import.meta.env.MODE === "offline";
  const a = useRef(null),
    bad = useRef(0),
    token = useRef(0);
  useEffect(() => {
    let prefs = {};
    try {
      prefs = JSON.parse(localStorage.getItem("bank-player") || "{}");
    } catch {}
    V(prefs.vol ?? 0.35);
    R(!!prefs.repeat);
    I(prefs.index || 0);
    let previous = "";
    function change(ev) {
      const value = ev.detail || "";
      if (previous === value) return;
      previous = value;
      token.current++;
      a.current.pause();
      a.current.removeAttribute("src");
      S(false);
      E("");
      bad.current = 0;
      L(
        value
          .split("\n")
          .map((v) => v.trim())
          .filter((x) => /^https:\/\//.test(x)),
      );
    }
    window.addEventListener("bank-music", change);
    change({ detail: window.bankMusic });
    return () => window.removeEventListener("bank-music", change);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(
        "bank-player",
        JSON.stringify({ vol, index, repeat }),
      );
    } catch {}
    a.current.volume = vol;
  }, [vol, index, repeat]);
  async function play(i, again = false) {
    if (!list.length) return;
    const j = i % list.length,
      n = ++token.current;
    I(j);
    E("");
    a.current.muted = false;
    if (!again || !a.current.getAttribute("src")) a.current.src = list[j];
    try {
      await a.current.play();
      if (n === token.current) {
        S(true);
        bad.current = 0;
      }
    } catch {
      if (n !== token.current) return;
      if (++bad.current < list.length) return play(j + 1);
      S(false);
      E("歌单暂时无法播放，请检查音源");
      bad.current = 0;
    }
  }
  return (
    <div className="player">
      <style>{`.player{position:fixed;z-index:5;bottom:14px;right:12px;max-width:calc(100vw - 28px);font:14px system-ui;color:#213b34}.player button{margin:3px} .player .deck input{display:block;max-width:100%;font-size:13px;padding:5px}.player .deck p{margin:8px 0}.disc{display:inline-block;border-radius:50%;width:28px;height:28px;vertical-align:middle;background:radial-gradient(circle,#fff8da 7%,#ef865c 9% 24%,#243735 26% 44%,#6b7469 45% 48%,#1b2d31 49%);border-top:2px solid #8bb18c;margin-right:5px}.deck{background:#fff9d8;box-shadow:3px 4px #243735;border:2px solid #243735;padding:10px;border-radius:10px;max-width:265px}.player>button{display:block;margin-left:auto}.go{animation:spin 1.8s infinite steps(12)}.player i{position:absolute;right:5px;animation:notes 1.2s infinite steps(6)}@keyframes spin{to{transform:rotate(360deg)}}@keyframes notes{to{transform:translate(-14px,-34px);opacity:0}}`}</style>
      <audio
        ref={a}
        preload="none"
        onEnded={() => play(index + 1)}
        loop={repeat}
        onError={() => {
          if (on && a.current.src) {
            S(false);
            E("音源中断，请切换曲目");
          }
        }}
      />
      {open && (
        <div className="deck">
          <b>田野唱片机</b>
          {offline && (
            <label>
              <p>仅在本机播放自己的音频</p>
              <input
                type="file"
                accept="audio/*"
                multiple
                onChange={(ev) => {
                  token.current++;
                  a.current.pause();
                  S(false);
                  E("");
                  a.current.removeAttribute("src");
                  list.forEach((u) => URL.revokeObjectURL(u));
                  I(0);
                  L(
                    Array.from(ev.target.files).map((f) =>
                      URL.createObjectURL(f),
                    ),
                  );
                }}
              />
            </label>
          )}
          <p>
            {err ||
              (list.length
                ? "曲目 " + ((index % list.length) + 1) + " / " + list.length
                : offline
                  ? "选择文件后点播放"
                  : "暂无歌单，等待站长添加授权音源。")}
          </p>
          <button
            disabled={!list.length}
            onClick={() => {
              if (on) {
                token.current++;
                a.current.pause();
                S(false);
              } else play(index, true);
            }}
          >
            {on ? "暂停" : "播放"}
          </button>
          <button disabled={!list.length} onClick={() => play(index + 1)}>
            下一首
          </button>
          <button onClick={() => R(!repeat)}>
            {repeat ? "单曲循环" : "列表循环"}
          </button>
          <label>
            音量
            <input
              type="range"
              min="0"
              max="1"
              step=".05"
              value={vol}
              onChange={(ev) => V(Number(ev.target.value))}
            />
          </label>
        </div>
      )}
      <button aria-expanded={open} onClick={() => O(!open)}>
        <span className={"disc " + (on ? "go" : "")} />
        {on && <i>♫</i>}
        {open ? "收起" : "唱片机"}
      </button>
    </div>
  );
}
