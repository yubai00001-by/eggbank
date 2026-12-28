"use client";
import React, { useState, useRef, useCallback, useEffect } from "react";

const HASH_SALT = "spirit-bank-v1::";
const DEFAULT_PROMPT = "向右拖动滑块，对准【图案相同】的格子";

function computeProof(challengeId, x, durationMs, trailLen) {
  const payload = `${HASH_SALT}${challengeId}|${Math.round(x * 10)}|${Math.round(durationMs)}|${trailLen}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < payload.length; i++) {
    const c = payload.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")
  );
}

function detectAutomation() {
  if (typeof window === "undefined") return "";
  if (navigator.webdriver) return "webdriver";
  if (window.__playwright || window.__pw_manual || window.__PW_inspect)
    return "playwright";
  if (window._phantom || window.callPhantom) return "phantom";
  for (const k of Object.keys(window)) {
    if (/^cdc_|^__webdriver_/.test(k)) return "selenium";
  }
  return "";
}

function SpiritCaptchaModal({ onSuccess, onCancel }) {
  const [challenge, setChallenge] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [statusMsg, setStatusMsg] = useState(DEFAULT_PROMPT);
  const [statusState, setStatusState] = useState("idle"); // idle | error | ok
  const [stageWidth, setStageWidth] = useState(320);

  const stageRef = useRef(null);
  const dragXRef = useRef(0);
  const dragStartRef = useRef(null);
  const submittingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const timersRef = useRef(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const timers = timersRef.current;
    return () => {
      mountedRef.current = false;
      for (const id of timers) clearTimeout(id);
      timers.clear();
    };
  }, []);

  const scheduleTimer = useCallback((fn, ms) => {
    if (!mountedRef.current) return;
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      if (mountedRef.current) fn();
    }, ms);
    timersRef.current.add(id);
  }, []);

  const loadChallenge = useCallback(async (errHint) => {
    const seq = ++loadSeqRef.current;
    dragStartRef.current = null;
    setDragging(false);
    setLoading(true);
    dragXRef.current = 0;
    setDragX(0);
    if (errHint) {
      setStatusState("error");
      setStatusMsg(errHint);
    } else {
      setStatusState("idle");
      setStatusMsg(DEFAULT_PROMPT);
    }
    try {
      const res = await fetch("/bank/captcha", {
        method: "GET",
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      if (!res.ok) throw new Error(data.error || "加载拼图失败");
      setChallenge(data);
    } catch (err) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setChallenge(null);
      setStatusState("error");
      setStatusMsg(err?.message || "加载拼图失败，请重试");
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        submittingRef.current = false;
        setSubmitting(false);
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadChallenge();
  }, [loadChallenge]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const sync = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setStageWidth(w);
    };
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [challenge]);

  const natW = challenge?.width || 320;
  const natH = challenge?.height || 150;
  const pieceSize = challenge?.piece_size || 54;
  const scale = stageWidth / natW;
  const maxNatX = natW - pieceSize;
  const maxVisualTrack = Math.max(1, stageWidth - 48);

  const finishDrag = useCallback(async () => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    setDragging(false);
    if (!start || !challenge || submittingRef.current) return;

    const finalX = dragXRef.current;
    const durationMs = Math.max(1, Math.round(performance.now() - start.startMs));
    const trail = start.trail.slice();
    if (finalX < 8) {
      dragXRef.current = 0;
      setDragX(0);
      return;
    }
    const lastPt = trail[trail.length - 1];
    if (
      !lastPt ||
      Math.abs(lastPt.x - finalX) >= 0.5 ||
      durationMs > lastPt.t
    ) {
      const endPt = {
        x: finalX,
        y: start.lastY ?? (lastPt ? lastPt.y : 0),
        t: Math.max(durationMs, lastPt ? lastPt.t : 0),
      };
      if (trail.length >= 360) trail[trail.length - 1] = endPt;
      else trail.push(endPt);
    }

    submittingRef.current = true;
    setSubmitting(true);
    setStatusState("idle");
    setStatusMsg("正在核验轨迹…");
    let keepLocked = false;
    try {
      const automation = detectAutomation();
      const proof = computeProof(
        challenge.challenge_id,
        finalX,
        durationMs,
        trail.length,
      );
      const res = await fetch("/bank/captcha/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-bank": "1",
        },
        body: JSON.stringify({
          challenge_id: challenge.challenge_id,
          x: finalX,
          duration_ms: durationMs,
          trail,
          trusted: start.trusted,
          webdriver: !!navigator.webdriver,
          automation,
          proof,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!mountedRef.current) return;
      if (res.ok && data.verified && data.pass_token) {
        keepLocked = true;
        setStatusState("ok");
        setStatusMsg("验证通过！");
        scheduleTimer(() => onSuccess(data.pass_token), 220);
      } else {
        keepLocked = true;
        const msg = data.message || data.error || "未对准，请重试";
        setStatusState("error");
        setStatusMsg(msg);
        scheduleTimer(() => loadChallenge(msg), 320);
      }
    } catch {
      if (!mountedRef.current) return;
      keepLocked = true;
      const msg = "网络波动，请重试";
      setStatusState("error");
      setStatusMsg(msg);
      scheduleTimer(() => loadChallenge(msg), 320);
    } finally {
      if (!keepLocked) {
        submittingRef.current = false;
        if (mountedRef.current) setSubmitting(false);
      }
    }
  }, [challenge, loadChallenge, onSuccess, scheduleTimer]);

  const onPointerDown = (ev) => {
    if (loading || submitting || !challenge) return;
    ev.preventDefault();
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    const now = performance.now();
    const y0 = Math.round(ev.clientY);
    dragStartRef.current = {
      clientX: ev.clientX,
      startMs: now,
      lastY: y0,
      trusted: ev.isTrusted !== false,
      trail: [{ x: 0, y: y0, t: 0 }],
    };
    setDragging(true);
    setStatusState("idle");
    setStatusMsg("拖动滑块对准上方相同图案…");
  };

  const onPointerMove = (ev) => {
    const start = dragStartRef.current;
    if (!start) return;
    const dxVisual = ev.clientX - start.clientX;
    const ratio = Math.max(0, Math.min(1, dxVisual / maxVisualTrack));
    const natX = Math.round(ratio * maxNatX * 10) / 10;
    const curY = Math.round(ev.clientY);
    const t = Math.round(performance.now() - start.startMs);
    dragXRef.current = natX;
    start.lastY = curY;
    setDragX(natX);
    const prev = start.trail[start.trail.length - 1];
    if (!prev || t - prev.t >= 12 || Math.abs(natX - prev.x) >= 1.5) {
      if (start.trail.length >= 358) {
        const compacted = [start.trail[0]];
        for (let i = 2; i < start.trail.length - 1; i += 2) {
          compacted.push(start.trail[i]);
        }
        compacted.push(start.trail[start.trail.length - 1]);
        start.trail = compacted;
      }
      start.trail.push({ x: natX, y: curY, t: Math.max(t, prev ? prev.t : 0) });
    }
  };

  const thumbLeft = (dragX / Math.max(1, maxNatX)) * maxVisualTrack;
  const pieceLeft = dragX * scale;

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal-box spirit-box"
        data-state={statusState}
        role="dialog"
        aria-modal="true"
        onClick={(ev) => ev.stopPropagation()}
      >
        <style>{`
          .spirit-box{width:min(100%,380px);padding:16px}
          .spirit-box[data-state='error']{border-color:#c84333;animation:spShake .26s linear}
          .spirit-box[data-state='ok']{border-color:#216453}
          @keyframes spShake{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}
          .spirit-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
          .spirit-head h3{margin:0;font-size:17px}
          .spirit-stage{position:relative;width:100%;aspect-ratio:320 / 150;overflow:hidden;border:2px solid #193b34;border-radius:10px;background:#eaf5df;user-select:none}
          .spirit-bg{display:block;width:100%;height:100%;pointer-events:none}
          .spirit-piece{position:absolute;left:0;pointer-events:none;filter:drop-shadow(1px 3px 3px rgba(25,59,52,.45));will-change:left}
          .spirit-refresh{position:absolute;top:6px;right:6px;margin:0;min-height:28px;padding:2px 8px;font-size:13px;background:#fffef7;border-radius:7px}
          .spirit-track{position:relative;height:42px;margin-top:12px;border:2px solid #193b34;border-radius:10px;background:#f3f2dc;display:flex;align-items:center;justify-content:center;overflow:hidden;user-select:none;touch-action:none}
          .spirit-fill{position:absolute;left:0;top:0;bottom:0;background:#c9efd7;pointer-events:none}
          .spirit-tip{position:relative;z-index:1;padding:0 12px 0 48px;font-size:13px;font-weight:700;color:#283e35;pointer-events:none;text-align:center}
          .spirit-tip.err{color:#b13222}
          .spirit-tip.ok{color:#154a36}
          .spirit-thumb{position:absolute;left:0;top:0;z-index:2;width:44px;height:38px;margin:0;min-height:38px;padding:0;border:none;border-right:2px solid #193b34;border-radius:8px 0 0 8px;background:#ffd968;color:#193b34;font-size:18px;font-weight:900;box-shadow:none;cursor:grab;touch-action:none}
          .spirit-thumb:active{cursor:grabbing;transform:none}
          .spirit-foot{display:flex;justify-content:space-between;align-items:center;margin-top:10px}
          html[data-theme="dark"] .spirit-box[data-state='error']{border-color:#d95443}
          html[data-theme="dark"] .spirit-box[data-state='ok']{border-color:#4db891}
          html[data-theme="dark"] .spirit-stage{border-color:#446258;background:#15201d}
          html[data-theme="dark"] .spirit-refresh{background:#253430;color:#edf2e6;border-color:#446258}
          html[data-theme="dark"] .spirit-track{border-color:#446258;background:#141d1b}
          html[data-theme="dark"] .spirit-fill{background:#1d4b3b}
          html[data-theme="dark"] .spirit-tip{color:#d5e2da}
          html[data-theme="dark"] .spirit-tip.err{color:#ff8f82}
          html[data-theme="dark"] .spirit-tip.ok{color:#8ae8c2}
          html[data-theme="dark"] .spirit-thumb{border-right-color:#446258;background:#c9982e;color:#141d1b;box-shadow:none}
        `}</style>
        <div className="spirit-head">
          <h3>安全验证 · 田野拼图</h3>
          <button
            type="button"
            className="lite"
            style={{ margin: 0, minHeight: 30, padding: "2px 10px", fontSize: 13 }}
            onClick={onCancel}
          >
            取消
          </button>
        </div>

        <div className="spirit-stage" ref={stageRef}>
          {loading ? (
            <div
              className="muted"
              style={{
                width: "100%",
                height: "100%",
                display: "grid",
                placeItems: "center",
                fontSize: 14,
              }}
            >
              正在生成拼图…
            </div>
          ) : (
            challenge && (
              <>
                <img
                  className="spirit-bg"
                  src={challenge.bg_url}
                  alt="拼图背景"
                  draggable={false}
                />
                <img
                  className="spirit-piece"
                  src={challenge.piece_url}
                  alt="拼图块"
                  draggable={false}
                  style={{
                    top: challenge.piece_y * scale,
                    left: pieceLeft,
                    width: pieceSize * scale,
                    height: pieceSize * scale,
                  }}
                />
              </>
            )
          )}
          <button
            type="button"
            className="spirit-refresh"
            disabled={loading || submitting}
            onClick={() => loadChallenge()}
            title="换一张拼图"
          >
            ↻ 换一张
          </button>
        </div>

        <div className="spirit-track">
          <div
            className="spirit-fill"
            style={{ width: thumbLeft + 22 }}
          />
          <span
            className={
              "spirit-tip" +
              (statusState === "error"
                ? " err"
                : statusState === "ok"
                  ? " ok"
                  : "")
            }
          >
            {statusMsg}
          </span>
          <button
            type="button"
            className="spirit-thumb"
            disabled={loading || submitting || !challenge}
            style={{ transform: `translateX(${thumbLeft}px)` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            aria-label="向右拖动完成拼图"
          >
            {statusState === "ok" ? "✓" : "→"}
          </button>
        </div>

        <div className="spirit-foot">
          <small>田野安全验证 · 滑动即通过</small>
          <small>{dragging ? "松手提交" : "拖入相同图案"}</small>
        </div>
      </div>
    </div>
  );
}

export function useTurnstile(siteKey) {
  const [active, setActive] = useState(false);
  const resolverRef = useRef(null);

  const close = useCallback(() => {
    setActive(false);
    const r = resolverRef.current;
    resolverRef.current = null;
    if (r) {
      const err = new Error("已取消安全验证");
      err.cancelled = true;
      r.reject(err);
    }
  }, []);

  const handleSuccess = useCallback((token) => {
    setActive(false);
    const r = resolverRef.current;
    resolverRef.current = null;
    if (r) r.resolve(token);
  }, []);

  const requestToken = useCallback(() => {
    if (!siteKey) return Promise.resolve("");
    return new Promise((resolve, reject) => {
      if (resolverRef.current) {
        resolverRef.current.reject(new Error("已取消上一次验证"));
      }
      resolverRef.current = { resolve, reject };
      setActive(true);
    });
  }, [siteKey]);

  const modal = active ? (
    <SpiritCaptchaModal onSuccess={handleSuccess} onCancel={close} />
  ) : null;

  return {
    requestToken,
    verifying: active,
    turnstileVisible: active,
    turnstileModal: modal,
    modal,
  };
}
