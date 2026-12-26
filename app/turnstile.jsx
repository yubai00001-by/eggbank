"use client";
import React, { useEffect, useRef, useState, useCallback } from "react";

const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise = null;

function loadTurnstileScript() {
  if (typeof window === "undefined")
    return Promise.reject(new Error("当前环境不支持人机验证"));
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    let el = document.querySelector(`script[src="${SCRIPT_SRC}"]`);
    const cleanupBroken = (msg) => {
      clearTimeout(timer);
      scriptPromise = null;
      if (el && !window.turnstile) {
        try {
          el.remove();
        } catch {}
      }
      reject(new Error(msg));
    };
    const timer = setTimeout(() => {
      cleanupBroken("Cloudflare 验证脚本加载超时，请检查网络或代理");
    }, 15000);
    const done = () => {
      clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else cleanupBroken("Cloudflare 验证组件未能初始化，请刷新重试");
    };
    const fail = () => {
      cleanupBroken("无法加载 Cloudflare 验证脚本，请检查网络或代理设置");
    };
    if (el) {
      el.addEventListener("load", done, { once: true });
      el.addEventListener("error", fail, { once: true });
      return;
    }
    el = document.createElement("script");
    el.src = SCRIPT_SRC;
    el.async = true;
    el.defer = true;
    el.onload = done;
    el.onerror = fail;
    document.head.appendChild(el);
  });
  return scriptPromise;
}

export function useTurnstile(siteKey) {
  const [req, setReq] = useState(null); // { action, id }
  const [visible, setVisible] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const hostRef = useRef(null);
  const widgetRef = useRef(null);
  const deferredRef = useRef(null);
  const timersRef = useRef({ show: null, hard: null });

  // Quietly warm up script without rendering any visible widget on the page
  useEffect(() => {
    if (!siteKey) return;
    loadTurnstileScript().catch(() => {});
  }, [siteKey]);

  const removeWidgetOnly = useCallback(() => {
    clearTimeout(timersRef.current.show);
    clearTimeout(timersRef.current.hard);
    timersRef.current = { show: null, hard: null };
    if (widgetRef.current != null && window.turnstile) {
      try {
        window.turnstile.remove(widgetRef.current);
      } catch {}
    }
    widgetRef.current = null;
    if (hostRef.current) hostRef.current.innerHTML = "";
  }, []);

  const cleanupWidget = useCallback(() => {
    removeWidgetOnly();
    setVisible(false);
    setInteractive(false);
    setReq(null);
  }, [removeWidgetOnly]);

  const settle = useCallback(
    (ok, val) => {
      const d = deferredRef.current;
      deferredRef.current = null;
      cleanupWidget();
      if (d) ok ? d.resolve(val) : d.reject(val);
    },
    [cleanupWidget],
  );

  const cancel = useCallback(() => {
    const err = new Error("已取消安全验证");
    err.cancelled = true;
    settle(false, err);
  }, [settle]);

  const requestToken = useCallback(
    (action = "login") => {
      if (!siteKey) return Promise.resolve("");
      if (deferredRef.current) {
        const prev = deferredRef.current;
        deferredRef.current = null;
        cleanupWidget();
        const err = new Error("已切换验证请求");
        err.cancelled = true;
        prev.reject(err);
      }
      return new Promise((resolve, reject) => {
        deferredRef.current = { resolve, reject };
        setVisible(false);
        setInteractive(false);
        setReq({ action, id: Date.now() + Math.random() });
      });
    },
    [siteKey, cleanupWidget],
  );

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      removeWidgetOnly();
      const d = deferredRef.current;
      deferredRef.current = null;
      if (d) {
        const err = new Error("验证已取消");
        err.cancelled = true;
        d.reject(err);
      }
    };
  }, [removeWidgetOnly]);

  useEffect(() => {
    if (!req || !siteKey) return;
    let alive = true;

    // On-demand render: uses default execution:"render" + appearance:"always" inside
    // our hidden-for-1.2s modal to avoid Turnstile's mobile execute+interaction-only stall.
    timersRef.current.show = setTimeout(() => {
      if (alive && deferredRef.current) setVisible(true);
    }, 1200);

    timersRef.current.hard = setTimeout(() => {
      if (alive && deferredRef.current)
        settle(false, new Error("安全验证超时，请检查网络或代理后重试"));
    }, 60000);

    (async () => {
      try {
        const ts = await loadTurnstileScript();
        if (!alive || !deferredRef.current || !hostRef.current) return;
        hostRef.current.innerHTML = "";
        const compact =
          typeof window !== "undefined" && window.innerWidth < 340;
        const wid = ts.render(hostRef.current, {
          sitekey: siteKey,
          action: req.action,
          execution: "render",
          appearance: "always",
          size: compact ? "compact" : "normal",
          theme: "light",
          "before-interactive-callback": () => {
            if (!alive) return;
            setInteractive(true);
            setVisible(true);
            clearTimeout(timersRef.current.hard);
            timersRef.current.hard = setTimeout(() => {
              if (alive && deferredRef.current)
                settle(false, new Error("安全验证已超时，请重试"));
            }, 90000);
          },
          "after-interactive-callback": () => {
            if (!alive) return;
            setInteractive(false);
          },
          callback: (token) => {
            if (!alive) return;
            settle(true, token);
          },
          "expired-callback": () => {
            if (!alive) return;
            settle(false, new Error("人机验证已过期，请重试"));
          },
          "timeout-callback": () => {
            if (!alive) return;
            settle(false, new Error("人机验证超时，请重试"));
          },
          "error-callback": () => {
            if (!alive) return;
            settle(
              false,
              new Error("Cloudflare 安全验证失败，请稍后重试或切换代理节点"),
            );
          },
        });
        if (wid == null) {
          throw new Error("Cloudflare 验证组件渲染失败，请重试");
        }
        widgetRef.current = wid;
      } catch (e) {
        if (alive) settle(false, e);
      }
    })();

    return () => {
      alive = false;
      removeWidgetOnly();
    };
  }, [req, siteKey, settle, removeWidgetOnly]);

  useEffect(() => {
    if (!visible) return;
    const onKey = (ev) => {
      if (ev.key === "Escape") cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, cancel]);

  const modal = req ? (
    <div
      className={"cf-overlay" + (visible ? " show" : "")}
      role={visible ? "dialog" : undefined}
      aria-modal={visible ? "true" : undefined}
      aria-hidden={!visible}
      onClick={(ev) => {
        if (visible && ev.target === ev.currentTarget) cancel();
      }}
    >
      <div className="cf-card">
        <h3>安全验证</h3>
        <p className="modal-desc">
          {interactive
            ? "请完成下方 Cloudflare 确认，通过后将自动继续。"
            : "正在完成安全校验，通过后将自动继续…"}
        </p>
        <div className="cf-slot" ref={hostRef} />
        <div className="cf-actions">
          <button
            type="button"
            className="lite"
            tabIndex={visible ? 0 : -1}
            onClick={cancel}
          >
            取消
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return {
    requestToken,
    turnstileModal: modal,
    verifying: !!req,
    turnstileVisible: visible,
  };
}
