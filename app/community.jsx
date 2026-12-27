"use client";
import React, { useState, useEffect, useRef } from "react";

export function Feed({ items = [] }) {
  const [pause, setPause] = useState(false);
  const [active, setActive] = useState(null);
  if (!items.length) return null;
  const unitLen = items.reduce((acc, x) => acc + (x.text?.length || 0) + 5, 0);
  const repeat = Math.max(2, Math.ceil(110 / Math.max(1, unitLen)));
  const halfList = [];
  for (let r = 0; r < repeat; r++) {
    for (let i = 0; i < items.length; i++) {
      halfList.push({ item: items[i], key: r + "-" + i });
    }
  }
  const duration = Math.max(22, unitLen * repeat * 0.22);

  const renderSeg = (prefix, hidden) => (
    <span className="strip-seg" aria-hidden={hidden || undefined}>
      {halfList.map(({ item, key }) => (
        <span
          key={prefix + key}
          className="strip-item"
          role="button"
          tabIndex={hidden ? -1 : 0}
          title="点击查看来自哪个奖池"
          onClick={() => setActive(item)}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" || ev.key === " ") {
              ev.preventDefault();
              setActive(item);
            }
          }}
        >
          ✦ {item.text}
        </span>
      ))}
    </span>
  );

  return (
    <>
      <div className="strip">
        <strong>显眼包</strong>
        <div className="strip-viewport">
          <div
            className="strip-track"
            style={{
              animationPlayState: pause || active ? "paused" : undefined,
              animationDuration: duration + "s",
            }}
          >
            {renderSeg("a-", false)}
            {renderSeg("b-", true)}
          </div>
        </div>
        <button type="button" onClick={() => setPause(!pause)}>
          {pause ? "继续" : "暂停"}
        </button>
      </div>
      {active && (
        <div
          className="modal-backdrop"
          onClick={() => setActive(null)}
        >
          <div
            className="modal-box"
            role="dialog"
            aria-modal="true"
            onClick={(ev) => ev.stopPropagation()}
          >
            <h3>✦ 显眼包感谢</h3>
            <div className="letter" style={{ margin: "10px 0" }}>
              {active.text}
            </div>
            <p style={{ fontSize: 14, margin: "8px 0 4px" }}>
              <b>来自奖池：</b>
              {active.title || "社区奖池"}
            </p>
            {active.alias && (
              <p className="muted" style={{ margin: "2px 0 0" }}>
                投蛋妈妈：{active.alias}
              </p>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="on"
                onClick={() => setActive(null)}
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </>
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

function PrivacyForm({ x, change, saving }) {
  const [comments, setComments] = useState(!!x.comments);
  const [screen, setScreen] = useState(!!x.screen);
  const [honor, setHonor] = useState(!!x.honor);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setComments(!!x.comments);
      setScreen(!!x.screen);
      setHonor(!!x.honor);
    }
  }, [x.comments, x.screen, x.honor, dirty]);

  return (
    <details>
      <summary>互动与署名设置</summary>
      <form
        onSubmit={async (ev) => {
          ev.preventDefault();
          const ok = await change(
            "privacy",
            { comments, screen: comments && screen, honor },
            "privacy:" + x.id,
          );
          if (ok) setDirty(false);
        }}
      >
        <div className="check-row">
          <label>
            <input
              type="checkbox"
              checked={comments}
              onChange={(ev) => {
                const v = ev.target.checked;
                setComments(v);
                if (!v) setScreen(false);
                setDirty(true);
              }}
            />
            允许留言
          </label>
          <label className={!comments ? "muted" : undefined}>
            <input
              type="checkbox"
              checked={comments && screen}
              disabled={!comments}
              onChange={(ev) => {
                setScreen(ev.target.checked);
                setDirty(true);
              }}
            />
            允许飘屏
          </label>
          {(x.named || x.honor) && (
            <label>
              <input
                type="checkbox"
                checked={honor}
                onChange={(ev) => {
                  setHonor(ev.target.checked);
                  setDirty(true);
                }}
              />
              感谢墙署名
            </label>
          )}
        </div>
        <p>
          <button type="submit" disabled={saving}>
            {saving ? "保存中…" : "保存本场设置"}
          </button>
        </p>
      </form>
    </details>
  );
}

export function Thread({
  x,
  g,
  admin,
  change,
  pendingKey,
  serverNow,
  askConfirm,
  claimOnly,
}) {
  const [text, setText] = useState("");
  const [share, setShare] = useState(false);
  const rows = (g?.threads || []).filter((v) => v.pool === x.id);
  const nowTs = serverNow || Date.now();
  if (
    claimOnly ||
    ["review", "withdrawn"].includes(x.status) ||
    x.opens_at > nowTs
  )
    return null;

  const commenting = pendingKey === "comment:" + x.id;

  return (
    <>
      {Boolean(x.own) && x.kind !== "tea" && (
        <PrivacyForm
          x={x}
          change={change}
          saving={pendingKey === "privacy:" + x.id}
        />
      )}
      {!!x.comments && (
        <details>
          <summary>
            感谢留言 · {rows.length}{" "}
            {rows.some((v) => v.pinned) ? "♥ 妈妈已翻牌" : ""}
          </summary>
          {rows.length === 0 && (
            <small>还没有留言，来向投蛋妈妈说声谢谢吧。</small>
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
                type="button"
                className="lite"
                disabled={v.mine || !!v.liked || pendingKey === "like:" + v.id}
                onClick={() => change("like", { mid: v.id }, "like:" + v.id)}
              >
                ♥ {v.hearts}
              </button>
              {Boolean(x.own) && x.kind !== "tea" && (
                <button
                  type="button"
                  disabled={pendingKey === "pin:" + v.id}
                  onClick={() => change("pin", { mid: v.id }, "pin:" + v.id)}
                >
                  {v.pinned ? "取消翻牌" : "妈妈翻牌"}
                </button>
              )}
              {Boolean(x.own || admin) && (
                <button
                  type="button"
                  className="lite"
                  disabled={pendingKey === "hide:" + v.id}
                  onClick={() =>
                    askConfirm({
                      title: "隐藏这条留言？",
                      message: "隐藏后将同时移出飘屏，操作不可撤销。",
                      confirmLabel: "确认隐藏",
                      danger: true,
                      onConfirm: () =>
                        change("hide", { mid: v.id }, "hide:" + v.id),
                    })
                  }
                >
                  隐藏
                </button>
              )}
              {Boolean(v.mine || x.own || admin) && (
                <button
                  type="button"
                  className="danger"
                  disabled={pendingKey === "del_comment:" + v.id}
                  onClick={() =>
                    askConfirm({
                      title: "删除这条留言？",
                      message: "删除后将从留言区与飘屏永久移除，不可恢复。",
                      confirmLabel: "确认删除",
                      danger: true,
                      onConfirm: () =>
                        change("del_comment", { mid: v.id }, "del_comment:" + v.id),
                    })
                  }
                >
                  {pendingKey === "del_comment:" + v.id ? "删除中…" : "删除"}
                </button>
              )}
              {!!v.mine && !!v.share && (
                <button
                  type="button"
                  className="lite"
                  disabled={pendingKey === "unshare:" + v.id}
                  onClick={() =>
                    change("unshare", { mid: v.id }, "unshare:" + v.id)
                  }
                >
                  撤销公开
                </button>
              )}
            </div>
          ))}
          <form
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (!text.trim()) return;
              const ok = await change(
                "comment",
                { text: text.trim(), share: !!x.screen && share },
                "comment:" + x.id,
              );
              if (ok) {
                setText("");
                setShare(false);
              }
            }}
          >
            <textarea
              rows="2"
              maxLength={120}
              required
              value={text}
              onChange={(ev) => setText(ev.target.value)}
              placeholder="留一句感谢吧，每人每场最多 3 条（不用抽奖也能感谢）"
            />
            <div className="row">
              {!!x.screen ? (
                <label>
                  <input
                    type="checkbox"
                    checked={share}
                    onChange={(ev) => setShare(ev.target.checked)}
                  />
                  同意公开飘屏和感谢墙引用
                </label>
              ) : (
                <span />
              )}
              <small>{text.length}/120</small>
            </div>
            <p>
              <button type="submit" disabled={commenting || !text.trim()}>
                {commenting ? "发送中…" : "送出感谢"}
              </button>
            </p>
          </form>
          <small>显示最近及置顶的 20 条，请勿发布个人信息或 Key。</small>
        </details>
      )}
    </>
  );
}

export function Brand({ config = {}, run, pendingKey }) {
  const [form, setForm] = useState({
    title: config.title || "",
    banner: config.banner || "",
    notice: config.notice || "",
  });
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setForm({
        title: config.title || "",
        banner: config.banner || "",
        notice: config.notice || "",
      });
    }
  }, [config.title, config.banner, config.notice, dirty]);

  const saving = pendingKey === "brand";

  return (
    <details>
      <summary>站名、横幅和公告</summary>
      <form
        onSubmit={async (ev) => {
          ev.preventDefault();
          const ok = await run("brand", form, "brand");
          if (ok) setDirty(false);
        }}
      >
        {[
          ["title", "站名", 16],
          ["banner", "横幅", 45],
          ["notice", "公告", 160],
        ].map(([k, n, l]) => (
          <label key={k}>
            {n}
            <input
              maxLength={l}
              value={form[k]}
              onChange={(ev) => {
                setForm((prev) => ({ ...prev, [k]: ev.target.value }));
                setDirty(true);
              }}
            />
          </label>
        ))}
        <button type="submit" disabled={saving}>
          {saving ? "保存中…" : "更新站点"}
        </button>
      </form>
    </details>
  );
}

export function Player() {
  const [list, setList] = useState([]),
    [open, setOpen] = useState(false),
    [on, setOn] = useState(false),
    [vol, setVol] = useState(0.35),
    [index, setIndex] = useState(0),
    [repeat, setRepeat] = useState(false),
    [err, setErr] = useState("");
  const offline = import.meta.env.MODE === "offline";
  const wrapRef = useRef(null),
    audioRef = useRef(null),
    badRef = useRef(0),
    tokenRef = useRef(0),
    prefsReadyRef = useRef(false);

  const userPausedRef = useRef(false);
  const autoTriedRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onDown = (ev) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target))
        setOpen(false);
    };
    const onKey = (ev) => {
      if (ev.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    let prefs = {};
    try {
      prefs = JSON.parse(localStorage.getItem("bank-player") || "{}");
    } catch {}
    setVol(prefs.vol ?? 0.35);
    setRepeat(!!prefs.repeat);
    setIndex(prefs.index || 0);
    prefsReadyRef.current = true;
    let previous = "";
    function change(ev) {
      const value = ev.detail || "";
      if (previous === value) return;
      previous = value;
      tokenRef.current++;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute("src");
      }
      setOn(false);
      setErr("");
      badRef.current = 0;
      setList(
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
    if (audioRef.current) audioRef.current.volume = vol;
    if (!prefsReadyRef.current) return;
    try {
      localStorage.setItem(
        "bank-player",
        JSON.stringify({ vol, index, repeat }),
      );
    } catch {}
  }, [vol, index, repeat]);

  async function play(i, again = false) {
    if (!list.length || !audioRef.current) return;
    const j = i % list.length,
      n = ++tokenRef.current;
    setIndex(j);
    setErr("");
    audioRef.current.muted = false;
    if (!again || !audioRef.current.getAttribute("src"))
      audioRef.current.src = list[j];
    try {
      await audioRef.current.play();
      if (n === tokenRef.current) {
        setOn(true);
        badRef.current = 0;
      }
    } catch {
      if (n !== tokenRef.current) return;
      if (++badRef.current < list.length) return play(j + 1);
      setOn(false);
      setErr("歌单暂时无法播放，请检查音源");
      badRef.current = 0;
    }
  }

  // Auto-play on visit; if browser blocks unmuted autoplay, seamlessly start on first valid click/tap/key
  useEffect(() => {
    if (offline || !list.length || userPausedRef.current) return;
    const audio = audioRef.current;
    if (!audio) return;
    const startIdx = index % list.length;
    let active = true;
    const tryAuto = async () => {
      if (!active || userPausedRef.current || !audioRef.current || !list.length)
        return true;
      const n = ++tokenRef.current;
      audioRef.current.muted = false;
      audioRef.current.volume = vol;
      if (!audioRef.current.getAttribute("src")) {
        audioRef.current.src = list[startIdx];
      }
      try {
        await audioRef.current.play();
        if (n === tokenRef.current) {
          setIndex(startIdx);
          setOn(true);
          setErr("");
          badRef.current = 0;
        }
        return true;
      } catch {
        return false;
      }
    };
    const cleanup = () => {
      window.removeEventListener("click", onGesture, true);
      window.removeEventListener("touchend", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
    };
    const onGesture = async (ev) => {
      if (!active || userPausedRef.current) {
        cleanup();
        return;
      }
      if (wrapRef.current?.contains(ev.target)) {
        cleanup();
        return;
      }
      const ok = await tryAuto();
      if (ok) cleanup();
    };
    tryAuto().then((ok) => {
      if (!ok && active && !userPausedRef.current) {
        window.addEventListener("click", onGesture, true);
        window.addEventListener("touchend", onGesture, true);
        window.addEventListener("keydown", onGesture, true);
      }
    });
    return () => {
      active = false;
      cleanup();
    };
  }, [list, offline]);

  return (
    <div className="player" ref={wrapRef}>
      <style>{`.player{position:fixed;z-index:5;bottom:14px;right:12px;max-width:calc(100vw - 28px);font:14px system-ui;color:#213b34}.player button{margin:3px}.player .deck label{display:block;margin-top:8px}.player .deck input[type=file]{display:block;max-width:100%;font-size:13px;padding:5px}.player .deck input[type=range]{display:block;width:100%;border:none;background:transparent;padding:0;margin:4px 0;accent-color:#245749}.player .deck p{margin:8px 0}.disc{display:inline-block;border-radius:50%;width:28px;height:28px;vertical-align:middle;background:radial-gradient(circle,#fff8da 7%,#ef865c 9% 24%,#243735 26% 44%,#6b7469 45% 48%,#1b2d31 49%);border-top:2px solid #8bb18c;margin-right:5px}.deck{background:#fff9d8;box-shadow:3px 4px #243735;border:2px solid #243735;padding:10px;border-radius:10px;max-width:265px;margin-bottom:8px}.player>button{display:block;margin-left:auto}.go{animation:spin 1.8s infinite steps(12)}.player i{position:absolute;right:5px;animation:notes 1.2s infinite steps(6)}@keyframes spin{to{transform:rotate(360deg)}}@keyframes notes{to{transform:translate(-14px,-34px);opacity:0}}`}</style>
      <audio
        ref={audioRef}
        preload="auto"
        onEnded={() => play(index + 1)}
        loop={repeat}
        onError={() => {
          if (on && audioRef.current?.src) {
            setOn(false);
            setErr("音源中断，请切换曲目");
          }
        }}
      />
      {open && (
        <div className="deck">
          <b>田野唱片机</b>
          {offline && (
            <label>
              <div style={{ margin: "6px 0" }}>仅在本机播放自己的音频</div>
              <input
                type="file"
                accept="audio/*"
                multiple
                onChange={(ev) => {
                  tokenRef.current++;
                  audioRef.current?.pause();
                  setOn(false);
                  setErr("");
                  audioRef.current?.removeAttribute("src");
                  list.forEach((u) => URL.revokeObjectURL(u));
                  setIndex(0);
                  setList(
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
            type="button"
            disabled={!list.length}
            onClick={() => {
              if (on) {
                userPausedRef.current = true;
                tokenRef.current++;
                audioRef.current?.pause();
                setOn(false);
              } else {
                userPausedRef.current = false;
                play(index, true);
              }
            }}
          >
            {on ? "暂停" : "播放"}
          </button>
          <button
            type="button"
            disabled={!list.length}
            onClick={() => play(index + 1)}
          >
            下一首
          </button>
          <button type="button" onClick={() => setRepeat(!repeat)}>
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
              onChange={(ev) => setVol(Number(ev.target.value))}
            />
          </label>
        </div>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className={"disc " + (on ? "go" : "")} />
        {on && <i>♫</i>}
        {open ? "收起" : "唱片机"}
      </button>
    </div>
  );
}
