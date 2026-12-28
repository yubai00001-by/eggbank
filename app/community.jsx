"use client";
import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  PRESET_COMMENT_MAX_LEN,
  drawPresetCopies,
  renderPresetCopy,
} from "../worker/preset-copy.js";

const FEED_SPEED_PX = 48;

function feedItemKey(item) {
  return (
    (item?.text || "") +
    "\0" +
    (item?.title || "") +
    "\0" +
    (item?.alias || "")
  );
}

function feedSignature(list) {
  return list.map(feedItemKey).sort().join("\u0001");
}

export function Feed({ items = [] }) {
  const [pause, setPause] = useState(false);
  const [active, setActive] = useState(null);
  const [reduced, setReduced] = useState(false);

  const viewportRef = useRef(null);
  const trackRef = useRef(null);
  const itemMapRef = useRef(new WeakMap());
  const queueRef = useRef([]);
  const sigRef = useRef("");
  const cursorRef = useRef(0);
  const lastAppendedKeyRef = useRef("");
  const offsetRef = useRef(0);
  const rafRef = useRef(0);
  const lastTsRef = useRef(0);
  const stateRef = useRef({
    pause: false,
    active: false,
    focus: false,
    inView: true,
    reduced: false,
  });
  const syncLoopRef = useRef(() => {});

  stateRef.current.pause = pause;
  stateRef.current.active = Boolean(active);
  stateRef.current.reduced = reduced;

  const hasItems = items.length > 0;

  useEffect(() => {
    if (!active) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (ev) => {
      if (ev.key === "Escape") setActive(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [active]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (!items.length) {
      queueRef.current = [];
      sigRef.current = "";
      cursorRef.current = 0;
      lastAppendedKeyRef.current = "";
      offsetRef.current = 0;
      return;
    }
    const nextSig = feedSignature(items);
    if (nextSig === sigRef.current) return;
    sigRef.current = nextSig;
    queueRef.current = items.slice();
    cursorRef.current = cursorRef.current % queueRef.current.length;
    if (stateRef.current.reduced && trackRef.current) {
      const track = trackRef.current;
      track.textContent = "";
      track.style.transform = "";
      offsetRef.current = 0;
      for (const item of queueRef.current) {
        const slot = document.createElement("span");
        slot.className = "strip-slot";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "strip-item";
        btn.title = "点击查看来自哪个奖池";
        btn.textContent = "✦ " + item.text;
        itemMapRef.current.set(btn, item);
        slot.appendChild(btn);
        track.appendChild(slot);
      }
    } else {
      syncLoopRef.current();
    }
  }, [items]);

  useEffect(() => {
    if (!hasItems) return;
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!viewport || !track) return;

    const makeSlot = (item) => {
      const slot = document.createElement("span");
      slot.className = "strip-slot";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "strip-item";
      btn.title = "点击查看来自哪个奖池";
      btn.textContent = "✦ " + item.text;
      itemMapRef.current.set(btn, item);
      slot.appendChild(btn);
      return slot;
    };

    const nextItem = () => {
      const q = queueRef.current;
      if (!q.length) return null;
      let idx = cursorRef.current % q.length;
      if (q.length > 1 && feedItemKey(q[idx]) === lastAppendedKeyRef.current) {
        idx = (idx + 1) % q.length;
      }
      const item = q[idx];
      cursorRef.current = (idx + 1) % q.length;
      lastAppendedKeyRef.current = feedItemKey(item);
      return item;
    };

    const applyTransform = () => {
      track.style.transform = `translate3d(${-offsetRef.current}px,0,0)`;
    };

    // Cached geometry so normal 60/120fps frames do ZERO DOM layout reads
    let cachedVw = 0;
    let cachedTrackW = 0;
    let cachedFirstW = 0;

    const measureGeometry = () => {
      cachedVw = viewport.getBoundingClientRect().width || 360;
      cachedTrackW = track.getBoundingClientRect().width;
      const first = track.firstElementChild;
      if (!first) {
        cachedFirstW = 0;
        return;
      }
      const second = first.nextElementSibling;
      const firstRect = first.getBoundingClientRect();
      cachedFirstW = second
        ? second.getBoundingClientRect().left - firstRect.left
        : firstRect.width;
    };

    const fillTrack = () => {
      if (!queueRef.current.length) return;
      if (cachedVw <= 0) cachedVw = viewport.getBoundingClientRect().width || 360;
      const target = cachedVw + 260;
      let appended = false;
      let safety = 0;
      while (safety++ < 40) {
        if (
          track.childElementCount >= 2 &&
          cachedTrackW - offsetRef.current >= target
        )
          break;
        const item = nextItem();
        if (!item) break;
        const slot = makeSlot(item);
        track.appendChild(slot);
        appended = true;
        const slotW = slot.getBoundingClientRect().width;
        if (slotW <= 0) break;
        cachedTrackW += slotW;
      }
      if (appended || cachedFirstW <= 0) measureGeometry();
    };

    const onClick = (ev) => {
      const btn = ev.target?.closest?.(".strip-item");
      if (!btn) return;
      btn.blur();
      stateRef.current.focus = false;
      const item = itemMapRef.current.get(btn);
      if (item) setActive(item);
    };

    if (!queueRef.current.length && items.length) {
      queueRef.current = items.slice();
      sigRef.current = feedSignature(items);
      cursorRef.current = 0;
    }

    if (reduced) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      lastTsRef.current = 0;
      track.textContent = "";
      track.style.transform = "";
      offsetRef.current = 0;
      for (const item of queueRef.current) track.appendChild(makeSlot(item));
      track.addEventListener("click", onClick);
      syncLoopRef.current = () => {};
      return () => {
        track.removeEventListener("click", onClick);
      };
    }

    track.textContent = "";
    offsetRef.current = 0;
    cachedTrackW = 0;
    cachedFirstW = 0;
    fillTrack();
    applyTransform();

    const shouldRun = () => {
      const st = stateRef.current;
      return (
        !document.hidden &&
        st.inView &&
        !st.pause &&
        !st.active &&
        !st.focus &&
        !st.reduced &&
        queueRef.current.length > 0
      );
    };

    const step = (ts) => {
      rafRef.current = 0;
      if (!shouldRun()) {
        lastTsRef.current = 0;
        return;
      }
      if (!lastTsRef.current) {
        lastTsRef.current = ts;
      } else {
        const dt = Math.min(0.05, Math.max(0, (ts - lastTsRef.current) / 1000));
        lastTsRef.current = ts;
        offsetRef.current += FEED_SPEED_PX * dt;
      }

      // Only touch DOM when the head slot actually exits or right buffer runs low (~once every few seconds)
      let mutated = false;
      if (cachedFirstW > 0 && offsetRef.current >= cachedFirstW) {
        let safety = 0;
        while (track.firstElementChild && safety++ < 20) {
          const first = track.firstElementChild;
          const second = first.nextElementSibling;
          const firstRect = first.getBoundingClientRect();
          const adv = second
            ? second.getBoundingClientRect().left - firstRect.left
            : firstRect.width;
          if (adv <= 0 || offsetRef.current < adv) {
            cachedFirstW = adv;
            break;
          }
          offsetRef.current -= adv;
          cachedTrackW = Math.max(0, cachedTrackW - adv);
          first.remove();
          mutated = true;
        }
        if (mutated) measureGeometry();
      }

      if (
        track.childElementCount < 2 ||
        cachedTrackW - offsetRef.current < cachedVw + 260
      ) {
        fillTrack();
      }

      applyTransform();
      rafRef.current = requestAnimationFrame(step);
    };

    const syncLoop = () => {
      if (shouldRun()) {
        if (
          track.childElementCount < 2 ||
          cachedTrackW - offsetRef.current < cachedVw + 260
        ) {
          fillTrack();
        }
        if (!rafRef.current) {
          lastTsRef.current = 0;
          rafRef.current = requestAnimationFrame(step);
        }
      } else if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
        lastTsRef.current = 0;
      }
    };
    syncLoopRef.current = syncLoop;

    const onVis = () => {
      lastTsRef.current = 0;
      syncLoop();
    };
    const onFocusIn = (ev) => {
      if (ev.target?.matches?.(":focus-visible")) {
        stateRef.current.focus = true;
        syncLoop();
      }
    };
    const onFocusOut = (ev) => {
      if (!viewport.contains(ev.relatedTarget)) {
        stateRef.current.focus = false;
        syncLoop();
      }
    };

    document.addEventListener("visibilitychange", onVis);
    viewport.addEventListener("focusin", onFocusIn);
    viewport.addEventListener("focusout", onFocusOut);
    track.addEventListener("click", onClick);

    let alive = true;
    document.fonts?.ready?.then(() => {
      if (!alive) return;
      measureGeometry();
      fillTrack();
    });

    let ro;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        measureGeometry();
        fillTrack();
      });
      ro.observe(viewport);
    }

    let io;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        stateRef.current.inView = entry.isIntersecting;
        syncLoop();
      });
      io.observe(viewport);
    }

    syncLoop();

    return () => {
      alive = false;
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      lastTsRef.current = 0;
      syncLoopRef.current = () => {};
      document.removeEventListener("visibilitychange", onVis);
      viewport.removeEventListener("focusin", onFocusIn);
      viewport.removeEventListener("focusout", onFocusOut);
      track.removeEventListener("click", onClick);
      ro?.disconnect();
      io?.disconnect();
    };
  }, [hasItems, reduced]);

  useEffect(() => {
    syncLoopRef.current();
  }, [pause, active]);

  if (!hasItems) return null;

  return (
    <>
      <div className="strip">
        <strong>显眼包</strong>
        <div
          className={"strip-viewport" + (reduced ? " static" : "")}
          ref={viewportRef}
        >
          <div className="strip-track" ref={trackRef} />
        </div>
        {!reduced && (
          <button
            type="button"
            className="strip-ctrl"
            onClick={() => setPause((p) => !p)}
          >
            {pause ? "继续" : "暂停"}
          </button>
        )}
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
    posts = (g?.feed || []).filter((x) => x.alias);
  const content = [
    "蛋妈妈感谢墙",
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
        {rows.length > 0 && (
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

export function PrivacyForm({ x, change, saving, inline = false }) {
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

  const inner = (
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
      style={
        inline
          ? {
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap",
              marginTop: 8,
              paddingTop: 8,
              borderTop: "1px dashed #acb19c66",
            }
          : undefined
      }
    >
      <div className="check-row" style={inline ? { margin: 0, fontSize: 13.5 } : undefined}>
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
          />{" "}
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
          />{" "}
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
            />{" "}
            感谢墙署名
          </label>
        )}
      </div>
      {inline ? (
        dirty && (
          <button
            type="submit"
            className="on btn-sm"
            disabled={saving}
          >
            {saving ? "保存中…" : "保存展示设置"}
          </button>
        )
      ) : (
        <p>
          <button type="submit" disabled={saving}>
            {saving ? "保存中…" : "保存本场设置"}
          </button>
        </p>
      )}
    </form>
  );

  if (inline) return inner;
  return (
    <details>
      <summary>互动与署名设置</summary>
      {inner}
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
  hidePrivacy = false,
}) {
  const [text, setText] = useState("");
  const [share, setShare] = useState(false);
  const [anon, setAnon] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [presetPick, setPresetPick] = useState({ items: [], indices: [] });
  const [rollSpin, setRollSpin] = useState(0);
  const textareaRef = useRef(null);
  const rows = (g?.threads || []).filter((v) => v.pool === x.id);
  const presetCopies = useMemo(
    () =>
      g?.presetCopyEnabled && Array.isArray(g?.presetCopies)
        ? g.presetCopies
        : [],
    [g?.presetCopyEnabled, g?.presetCopies],
  );
  const presetEnabled = presetCopies.length > 0;
  const presetSig = useMemo(() => presetCopies.join("\u0001"), [presetCopies]);

  useEffect(() => {
    if (!presetEnabled) {
      setPresetOpen(false);
      setPresetPick({ items: [], indices: [] });
      return;
    }
    setPresetPick((prev) =>
      prev.items.length ? drawPresetCopies(presetCopies, 3, []) : prev,
    );
  }, [presetEnabled, presetSig]);

  const nowTs = serverNow || Date.now();
  if (
    claimOnly ||
    ["review", "withdrawn"].includes(x.status) ||
    x.opens_at > nowTs
  )
    return null;

  const commenting = pendingKey === "comment:" + x.id;
  const trimmedLen = text.trim().length;
  const tooLong = trimmedLen > PRESET_COMMENT_MAX_LEN;

  const togglePreset = () => {
    if (!presetOpen) {
      setPresetPick(drawPresetCopies(presetCopies, 3, []));
      setPresetOpen(true);
    } else {
      setPresetOpen(false);
    }
  };

  const refreshPreset = () => {
    setRollSpin((n) => n + 1);
    setPresetPick((prev) => drawPresetCopies(presetCopies, 3, prev.indices));
  };

  return (
    <>
      {!hidePrivacy && Boolean(x.own) && x.kind !== "tea" && (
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
              <div className="letter-head">
                <small style={{ display: "inline-flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                  {v.pinned ? <span>♥ 妈妈翻牌</span> : null}
                  {!v.anon && v.authorAvatar && (
                    <img
                      src={v.authorAvatar}
                      width="18"
                      height="18"
                      alt=""
                      referrerPolicy="no-referrer"
                      style={{ borderRadius: "50%", flexShrink: 0 }}
                      onError={(ev) => {
                        ev.currentTarget.style.display = "none";
                      }}
                    />
                  )}
                  <b>{v.anon ? "匿名" : v.authorName || "社区成员"}</b>
                  {!!v.mine && <span>(我)</span>}
                  <span>· {new Date(v.at).toLocaleDateString()}</span>
                </small>
                <div className="letter-actions">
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
                      className={v.pinned ? "on" : "lite"}
                      disabled={pendingKey === "pin:" + v.id}
                      onClick={() => change("pin", { mid: v.id }, "pin:" + v.id)}
                    >
                      {v.pinned ? "已翻牌" : "翻牌"}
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
                      下飘屏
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
                          message: "隐藏后将同时移出飘屏。",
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
                </div>
              </div>
              <p style={{ margin: "4px 0 0" }}>{v.body}</p>
            </div>
          ))}
          <form
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (!text.trim() || tooLong) return;
              const ok = await change(
                "comment",
                { text: text.trim(), share: !!x.screen && share, anon },
                "comment:" + x.id,
              );
              if (ok) {
                setText("");
                setShare(false);
                setAnon(false);
                setPresetOpen(false);
              }
            }}
          >
            {presetEnabled && (
              <div className="preset-wrap">
                <div className="preset-bar">
                  <button
                    type="button"
                    className={presetOpen ? "on btn-sm" : "lite btn-sm"}
                    aria-expanded={presetOpen}
                    onClick={togglePreset}
                  >
                    嘴替
                  </button>
                  {presetOpen && presetCopies.length > 1 && (
                    <button
                      type="button"
                      className="lite preset-roll"
                      aria-label="随机刷新"
                      title="随机刷新"
                      onClick={refreshPreset}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        style={{
                          transform: `rotate(${rollSpin * 180}deg)`,
                          transition: "transform .22s ease",
                        }}
                      >
                        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                        <path d="M21 3v6h-6" />
                      </svg>
                    </button>
                  )}
                </div>
                {presetOpen && (
                  <div className="preset-list">
                    {presetPick.items.map((tpl, idx) => {
                      const rendered = renderPresetCopy(tpl, x);
                      const selected = text.trim() === rendered;
                      return (
                        <button
                          key={idx + ":" + tpl}
                          type="button"
                          className={
                            "preset-card" + (selected ? " selected" : "")
                          }
                          onClick={() => {
                            setText(rendered);
                            textareaRef.current?.focus();
                          }}
                        >
                          {rendered}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            <textarea
              ref={textareaRef}
              rows="2"
              maxLength={PRESET_COMMENT_MAX_LEN}
              required
              value={text}
              onChange={(ev) => setText(ev.target.value)}
              placeholder="留一句感谢吧，每人每场最多 3 条（不用抽奖也能感谢）"
            />
            <div className="row">
              <div className="check-row" style={{ margin: 0 }}>
                <label>
                  <input
                    type="checkbox"
                    checked={anon}
                    onChange={(ev) => setAnon(ev.target.checked)}
                  />
                  匿名留言
                </label>
                {!!x.screen && (
                  <label>
                    <input
                      type="checkbox"
                      checked={share}
                      onChange={(ev) => setShare(ev.target.checked)}
                    />
                    允许飘屏与感谢墙引用
                  </label>
                )}
              </div>
              <small className={tooLong ? "err-text" : undefined}>
                {text.length}/{PRESET_COMMENT_MAX_LEN}
              </small>
            </div>
            <p>
              <button
                type="submit"
                disabled={commenting || !text.trim() || tooLong}
              >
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

function cleanTrackName(raw, fallbackIdx) {
  let s = String(raw || "").trim();
  if (s) {
    try {
      s = decodeURIComponent(s);
    } catch {}
    s = s
      .replace(/\.(mp3|ogg|oga|wav|m4a|flac|aac|opus|webm)$/i, "")
      .replace(/_/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  return s || "曲目 " + (fallbackIdx + 1);
}

function parseTrackLine(line, idx) {
  const trimmed = String(line || "").trim();
  if (!trimmed) return null;
  const pipe = trimmed.search(/[|｜]\s*https:\/\//);
  const customTitle = pipe >= 0 ? trimmed.slice(0, pipe).trim().slice(0, 60) : "";
  const rawUrl = pipe >= 0 ? trimmed.slice(pipe + 1).trim() : trimmed;
  if (!rawUrl.startsWith("https://")) return null;
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== "https:") return null;
  const url = parsedUrl.href;
  return { url, title: customTitle || titleFromUrl(url, idx) };
}

function titleFromUrl(url, idx) {
  try {
    const pathname = new URL(url).pathname;
    const seg = pathname.split("/").filter(Boolean).pop() || "";
    return cleanTrackName(seg, idx);
  } catch {
    return "曲目 " + (idx + 1);
  }
}

function fmtAudioTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m + ":" + String(s).padStart(2, "0");
}

export function Player() {
  const [list, setList] = useState([]),
    [open, setOpen] = useState(false),
    [on, setOn] = useState(false),
    [vol, setVol] = useState(0.35),
    [muted, setMuted] = useState(false),
    [userPaused, setUserPaused] = useState(false),
    [index, setIndex] = useState(0),
    [mode, setMode] = useState("list"), // "list" | "one" | "shuffle"
    [curTime, setCurTime] = useState(0),
    [duration, setDuration] = useState(0),
    [err, setErr] = useState("");
  const offline = import.meta.env.MODE === "offline";
  const wrapRef = useRef(null),
    audioRef = useRef(null),
    activeRowRef = useRef(null),
    badRef = useRef(0),
    tokenRef = useRef(0),
    seekingRef = useRef(false),
    switchingRef = useRef(false),
    blobUrlsRef = useRef([]);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const userPausedRef = useRef(userPaused);
  userPausedRef.current = userPaused;
  const volRef = useRef(vol);
  volRef.current = vol;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const safeIdx = list.length
    ? ((index % list.length) + list.length) % list.length
    : 0;
  const currentTrack = list[safeIdx] || null;

  useEffect(() => {
    return () => {
      blobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      blobUrlsRef.current = [];
    };
  }, []);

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
    requestAnimationFrame(() => {
      activeRowRef.current?.scrollIntoView({ block: "nearest" });
    });
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      activeRowRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [safeIdx, open]);

  useEffect(() => {
    let prefs = {};
    try {
      prefs = JSON.parse(localStorage.getItem("bank-player") || "{}");
    } catch {}
    const initVol = prefs.vol ?? 0.35;
    const initMuted = !!prefs.muted;
    const initPaused = !!prefs.paused;
    const initMode = ["list", "one", "shuffle"].includes(prefs.mode)
      ? prefs.mode
      : prefs.repeat
        ? "one"
        : "list";
    const initIdx =
      Number.isInteger(prefs.index) && prefs.index >= 0 ? prefs.index : 0;
    volRef.current = initVol;
    mutedRef.current = initMuted;
    userPausedRef.current = initPaused;
    modeRef.current = initMode;
    setVol(initVol);
    setMuted(initMuted);
    setUserPaused(initPaused);
    setMode(initMode);
    setIndex(initIdx);
    setPrefsLoaded(true);
    let previous = "";
    function change(ev) {
      const value = ev.detail || "";
      if (previous === value) return;
      previous = value;
      tokenRef.current++;
      if (audioRef.current) {
        switchingRef.current = true;
        audioRef.current.pause();
        audioRef.current.removeAttribute("src");
        switchingRef.current = false;
      }
      setOn(false);
      setErr("");
      setCurTime(0);
      setDuration(0);
      badRef.current = 0;
      const parsed = [];
      for (const rawLine of value.split("\n")) {
        const item = parseTrackLine(rawLine, parsed.length);
        if (item) parsed.push(item);
      }
      setList(parsed);
    }
    window.addEventListener("bank-music", change);
    change({ detail: window.bankMusic });
    return () => window.removeEventListener("bank-music", change);
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : vol;
      audioRef.current.muted = muted;
    }
    if (!prefsLoaded) return;
    try {
      localStorage.setItem(
        "bank-player",
        JSON.stringify({
          vol,
          muted,
          paused: userPaused,
          index: list.length ? safeIdx : index,
          mode,
          repeat: mode === "one",
        }),
      );
    } catch {}
  }, [vol, muted, userPaused, index, safeIdx, list.length, mode, prefsLoaded]);

  function pickNextIndex(fromIdx, step = 1) {
    if (!list.length) return 0;
    if (modeRef.current === "shuffle" && list.length > 1) {
      let next = fromIdx;
      for (let k = 0; k < 6 && next === fromIdx; k++) {
        next = Math.floor(Math.random() * list.length);
      }
      return next;
    }
    return (((fromIdx + step) % list.length) + list.length) % list.length;
  }

  async function play(i, again = false) {
    if (!list.length || !audioRef.current) return;
    const j = ((i % list.length) + list.length) % list.length,
      n = ++tokenRef.current;
    const track = list[j];
    const switching = !again || audioRef.current.getAttribute("src") !== track.url;
    setIndex(j);
    setErr("");
    if (switching) {
      switchingRef.current = true;
      setCurTime(0);
      setDuration(0);
      audioRef.current.src = track.url;
      switchingRef.current = false;
    }
    audioRef.current.muted = mutedRef.current;
    audioRef.current.volume = mutedRef.current ? 0 : volRef.current;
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

  function pausePlayback() {
    userPausedRef.current = true;
    setUserPaused(true);
    tokenRef.current++;
    audioRef.current?.pause();
    setOn(false);
  }

  function resumeIntent() {
    userPausedRef.current = false;
    setUserPaused(false);
    badRef.current = 0;
  }

  function selectTrack(i) {
    if (i === safeIdx && audioRef.current?.getAttribute("src") === list[i]?.url) {
      if (on) {
        pausePlayback();
      } else {
        resumeIntent();
        play(i, true);
      }
      return;
    }
    resumeIntent();
    play(i, false);
  }

  // Auto-play on visit; if browser blocks unmuted autoplay, seamlessly start on first valid click/tap/key
  useEffect(() => {
    if (offline || !list.length || userPausedRef.current) return;
    const audio = audioRef.current;
    if (!audio) return;
    const startIdx = ((index % list.length) + list.length) % list.length;
    let active = true;
    const tryAuto = async () => {
      if (!active || userPausedRef.current || !audioRef.current || !list.length)
        return true;
      const n = ++tokenRef.current;
      audioRef.current.muted = mutedRef.current;
      audioRef.current.volume = mutedRef.current ? 0 : volRef.current;
      if (!audioRef.current.getAttribute("src")) {
        audioRef.current.src = list[startIdx].url;
      }
      try {
        await audioRef.current.play();
        if (n === tokenRef.current) {
          setIndex(startIdx);
          setOn(true);
          setErr("");
          badRef.current = 0;
        }
        return "ok";
      } catch (e) {
        return e?.name === "NotAllowedError" ? "blocked" : "err";
      }
    };
    const cleanup = () => {
      window.removeEventListener("click", onGesture, true);
      window.removeEventListener("touchend", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
    };
    const onGesture = async (ev) => {
      cleanup();
      if (!active || userPausedRef.current) return;
      if (wrapRef.current?.contains(ev.target)) return;
      await tryAuto();
    };
    tryAuto().then((status) => {
      if (status === "blocked" && active && !userPausedRef.current) {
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

  const modeLabel =
    mode === "one" ? "单曲循环" : mode === "shuffle" ? "随机播放" : "列表循环";
  const nextMode = () =>
    setMode((m) => (m === "list" ? "one" : m === "one" ? "shuffle" : "list"));

  return (
    <div className="player" ref={wrapRef}>
      <style>{`
.player{position:fixed;z-index:12;bottom:14px;right:12px;max-width:calc(100vw - 24px);font:14px system-ui;color:#213b34}
.player .deck{background:#fff9d8;box-shadow:3px 4px #243735;border:2px solid #243735;padding:12px;border-radius:12px;width:min(316px,calc(100vw - 24px));max-height:calc(100dvh - 76px);overflow-y:auto;overscroll-behavior:contain;margin-bottom:8px}
.player .deck-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.player .deck-head b{font-size:15px}
.player .deck-count{font-size:12px;font-weight:700;padding:1px 7px;border-radius:999px;background:#efe6be;color:#355649}
.player .deck-file{display:block;margin:0 0 8px}
.player .deck-file small{display:block;margin-bottom:4px;font-size:12px;color:#476658}
.player .deck-file input[type=file]{display:block;width:100%;max-width:100%;font-size:12px;padding:4px 6px;margin:0;border:1.5px solid #243735;border-radius:8px;background:#fffef7}
.player .deck-now{background:#f5edd0;border:1.5px solid #c9c39e;border-radius:9px;padding:8px 10px;margin-bottom:8px}
.player .deck-title{font-weight:700;font-size:14px;color:#183a31;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.player .deck-sub{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;color:#4d6b5d;margin-top:2px}
.player .deck-sub.err{color:#b13222;font-weight:600}
.player .deck-seek{display:block;width:100%;border:none;background:transparent;padding:0;margin:6px 0 0;accent-color:#245749;cursor:pointer}
.player .deck-controls{display:flex;align-items:center;gap:5px;margin-bottom:8px}
.player .deck-controls button{margin:0;min-height:34px;padding:4px 9px;font-size:13px;line-height:1.2}
.player .deck-controls .deck-play{flex:1;background:#245749;color:#fffbe6}
.player .deck-controls .deck-mode{background:#fffdf6;font-size:12px;padding:4px 8px;white-space:nowrap}
.player .deck-list{max-height:196px;overflow-y:auto;overscroll-behavior:contain;border:1.5px solid #c9c39e;border-radius:9px;background:#fffef5;padding:3px;margin-bottom:8px}
.player .deck-row{display:flex;align-items:center;gap:7px;width:100%;margin:0;padding:6px 8px;min-height:32px;border:none;border-radius:6px;background:transparent;box-shadow:none;color:#213b34;font-size:13px;font-weight:500;text-align:left;cursor:pointer}
.player .deck-row:hover{background:#efe7c6;filter:none}
.player .deck-row:active{transform:none}
.player .deck-row.active{background:#245749;color:#fffbe6;font-weight:700}
.player .deck-row.active:hover{background:#1f4c40}
.player .deck-num{width:22px;flex-shrink:0;text-align:center;font-size:12px;font-variant-numeric:tabular-nums;opacity:.75}
.player .deck-row.active .deck-num{opacity:1;color:#ffd968}
.player .deck-name{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.player .deck-empty{padding:12px 8px;text-align:center;font-size:13px;color:#5a7467}
.player .deck-vol{display:flex;align-items:center;gap:6px}
.player .deck-vol button{margin:0;min-height:28px;padding:2px 6px;font-size:13px;background:#fffdf6;box-shadow:none;border-width:1.4px}
.player .deck-vol input[type=range]{flex:1;min-width:0;border:none;background:transparent;padding:0;margin:0;accent-color:#245749}
.player .deck-vol span{width:34px;text-align:right;font-size:12px;font-variant-numeric:tabular-nums;color:#476658}
.player>button{display:block;margin-left:auto;margin-right:0}
.disc{display:inline-block;border-radius:50%;width:28px;height:28px;vertical-align:middle;background:radial-gradient(circle,#fff8da 7%,#ef865c 9% 24%,#243735 26% 44%,#6b7469 45% 48%,#1b2d31 49%);border-top:2px solid #8bb18c;margin-right:5px}
.go{animation:spin 1.8s infinite steps(12)}
.player i{position:absolute;right:5px;animation:notes 1.2s infinite steps(6)}
html[data-theme="dark"] .player{color:#e6ede0}
html[data-theme="dark"] .player>button{background:#23332e;color:#edf2e6;border-color:#4f7266;box-shadow:2px 3px #070b0a}
html[data-theme="dark"] .player .deck{background:#1c2724;box-shadow:3px 4px #070b0a;border-color:#446258}
html[data-theme="dark"] .player .deck-count{background:#2b3d37;color:#a7cab9}
html[data-theme="dark"] .player .deck-file small{color:#9ab3a6}
html[data-theme="dark"] .player .deck-file input[type=file]{border-color:#446258;background:#141d1b;color:#edf2e6}
html[data-theme="dark"] .player .deck-now{background:#141f1c;border-color:#3a554c}
html[data-theme="dark"] .player .deck-title{color:#f0f5ea}
html[data-theme="dark"] .player .deck-sub{color:#9ab3a6}
html[data-theme="dark"] .player .deck-sub.err{color:#ff8f82}
html[data-theme="dark"] .player .deck-seek,html[data-theme="dark"] .player .deck-vol input[type=range]{accent-color:#52b895}
html[data-theme="dark"] .player .deck-controls .deck-play{background:#2c7d66;color:#f5fbf8}
html[data-theme="dark"] .player .deck-controls .deck-mode,html[data-theme="dark"] .player .deck-vol button{background:#253430;color:#e6ede0;border-color:#446258}
html[data-theme="dark"] .player .deck-vol button{box-shadow:none}
html[data-theme="dark"] .player .deck-list{border-color:#3a554c;background:#141d1b}
html[data-theme="dark"] .player .deck-row{color:#dce6da;background:transparent;border:none;box-shadow:none}
html[data-theme="dark"] .player .deck-row:hover{background:#243430;filter:none}
html[data-theme="dark"] .player .deck-row.active{background:#2b735e;color:#fffbe6}
html[data-theme="dark"] .player .deck-row.active:hover{background:#32856c;filter:none}
html[data-theme="dark"] .player .deck-empty,html[data-theme="dark"] .player .deck-vol span{color:#9ab3a6}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes notes{to{transform:translate(-14px,-34px);opacity:0}}
      `}</style>
      <audio
        ref={audioRef}
        preload="auto"
        loop={mode === "one"}
        onEnded={() => {
          if (modeRef.current === "one") return;
          play(pickNextIndex(safeIdx, 1));
        }}
        onPause={(ev) => {
          if (!switchingRef.current && !ev.currentTarget.ended) setOn(false);
        }}
        onPlay={() => {
          setOn(true);
        }}
        onLoadedMetadata={(ev) => {
          const d = ev.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onDurationChange={(ev) => {
          const d = ev.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onTimeUpdate={(ev) => {
          if (!seekingRef.current) setCurTime(ev.currentTarget.currentTime || 0);
        }}
        onError={() => {
          if (on && audioRef.current?.src) {
            setOn(false);
            setErr("音源中断，请切换曲目");
          }
        }}
      />
      {open && (
        <div className="deck">
          <div className="deck-head">
            <b>田野唱片机</b>
            <span className="deck-count">
              {list.length ? `${safeIdx + 1} / ${list.length}` : "暂无曲目"}
            </span>
          </div>

          {offline && (
            <label className="deck-file">
              <small>离线演示：选择本地音频文件（可多选，不上传）</small>
              <input
                type="file"
                accept="audio/*"
                multiple
                onChange={(ev) => {
                  const files = Array.from(ev.target.files || []);
                  if (!files.length) return;
                  tokenRef.current++;
                  audioRef.current?.pause();
                  setOn(false);
                  setErr("");
                  setCurTime(0);
                  setDuration(0);
                  audioRef.current?.removeAttribute("src");
                  blobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
                  const next = files.map((f, i) => ({
                    url: URL.createObjectURL(f),
                    title: cleanTrackName(f.name, i),
                  }));
                  blobUrlsRef.current = next.map((x) => x.url);
                  setIndex(0);
                  setList(next);
                }}
              />
            </label>
          )}

          <div className="deck-now">
            <div
              className="deck-title"
              title={currentTrack ? currentTrack.title : ""}
            >
              {currentTrack
                ? currentTrack.title
                : offline
                  ? "未选择音频"
                  : "暂无歌单"}
            </div>
            <div className={"deck-sub" + (err ? " err" : "")}>
              <span>
                {err ||
                  (currentTrack
                    ? on
                      ? "正在播放"
                      : "已暂停"
                    : offline
                      ? "选好本地歌曲后点击曲目即可播放"
                      : "等待站长在后台添加歌单")}
              </span>
              {currentTrack && (
                <span>
                  {fmtAudioTime(curTime)} / {fmtAudioTime(duration)}
                </span>
              )}
            </div>
            {currentTrack && (
              <input
                type="range"
                className="deck-seek"
                aria-label="播放进度"
                min="0"
                max={duration > 0 ? duration : 1}
                step="0.5"
                value={Math.min(curTime, duration > 0 ? duration : 1)}
                disabled={!duration}
                onPointerDown={() => {
                  seekingRef.current = true;
                }}
                onPointerUp={() => {
                  seekingRef.current = false;
                }}
                onPointerCancel={() => {
                  seekingRef.current = false;
                }}
                onChange={(ev) => {
                  const t = Number(ev.target.value);
                  setCurTime(t);
                  if (audioRef.current && Number.isFinite(t)) {
                    audioRef.current.currentTime = t;
                  }
                }}
              />
            )}
          </div>

          <div className="deck-controls">
            <button
              type="button"
              className="lite"
              disabled={!list.length}
              title="上一首"
              aria-label="上一首"
              onClick={() => {
                resumeIntent();
                play(pickNextIndex(safeIdx, -1));
              }}
            >
              ⏮
            </button>
            <button
              type="button"
              className="deck-play"
              disabled={!list.length}
              onClick={() => {
                if (on) {
                  pausePlayback();
                } else {
                  resumeIntent();
                  play(safeIdx, true);
                }
              }}
            >
              {on ? "⏸ 暂停" : "▶ 播放"}
            </button>
            <button
              type="button"
              className="lite"
              disabled={!list.length}
              title="下一首"
              aria-label="下一首"
              onClick={() => {
                resumeIntent();
                play(pickNextIndex(safeIdx, 1));
              }}
            >
              ⏭
            </button>
            <button
              type="button"
              className="deck-mode"
              onClick={nextMode}
              title="切换循环模式"
            >
              {modeLabel}
            </button>
          </div>

          <div className="deck-list" role="listbox" aria-label="播放列表">
            {list.length ? (
              list.map((track, i) => {
                const isCur = i === safeIdx;
                return (
                  <button
                    key={track.url + ":" + i}
                    ref={isCur ? activeRowRef : null}
                    type="button"
                    role="option"
                    aria-selected={isCur}
                    className={"deck-row" + (isCur ? " active" : "")}
                    title={track.title}
                    onClick={() => selectTrack(i)}
                  >
                    <span className="deck-num">
                      {isCur && on ? "♫" : String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="deck-name">{track.title}</span>
                  </button>
                );
              })
            ) : (
              <div className="deck-empty">
                {offline ? "选择本地音频后这里会显示歌单" : "歌单为空"}
              </div>
            )}
          </div>

          <div className="deck-vol">
            <button
              type="button"
              aria-label={muted ? "取消静音" : "静音"}
              title={muted ? "取消静音" : "静音"}
              onClick={() => setMuted((m) => !m)}
            >
              {muted || vol === 0 ? "🔇" : vol < 0.5 ? "🔉" : "🔊"}
            </button>
            <input
              type="range"
              aria-label="音量"
              min="0"
              max="1"
              step=".05"
              value={muted ? 0 : vol}
              onChange={(ev) => {
                const v = Number(ev.target.value);
                setVol(v);
                if (v > 0 && muted) setMuted(false);
              }}
            />
            <span>{Math.round((muted ? 0 : vol) * 100)}%</span>
          </div>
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
