"use client";
import React, { useEffect, useState } from "react";
function landscape(night = false) {
  let seed = 29;
  const random = (n) => {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((seed / 2147483647) * n);
  };
  const colors = {};
  function box(x, y, w, h, c) {
    colors[c] ??= [];
    colors[c].push(
      "M" +
        Math.round(x) +
        " " +
        Math.round(y) +
        "h" +
        w +
        "v" +
        h +
        "h-" +
        w +
        "z",
    );
  }
  const layers = [];
  const flush = () => {
    for (const [c, parts] of Object.entries(colors)) {
      layers.push(
        <path key={layers.length} fill={"#" + c} d={parts.join("")} />,
      );
      delete colors[c];
    }
  };
  const ink = night ? "141c1a" : "353c39",
    white = night ? "d8dec9" : "fff8d9";
  const sky = night
    ? [
        "0b1523",
        "0e1b2c",
        "112034",
        "15263d",
        "192d45",
        "1d334c",
        "213a52",
        "244056",
        "28465a",
        "2c4c5d",
        "305260",
      ]
    : [
        "75cadd",
        "7dd0e1",
        "85d6e6",
        "94dce9",
        "a2e2eb",
        "b1e8eb",
        "c0edeb",
        "cff3e9",
        "daf4e2",
        "e9f7d9",
        "fff6d1",
      ];
  for (let i = 0; i < 15; i++) box(0, i * 6, 320, 6, sky[Math.min(10, i)]);
  flush();
  if (night) {
    const stars = [
      [14, 7, 1],
      [34, 15, 1],
      [52, 6, 2],
      [78, 12, 1],
      [96, 21, 1],
      [111, 5, 1],
      [134, 16, 1],
      [158, 8, 2],
      [176, 19, 1],
      [194, 11, 1],
      [238, 14, 1],
      [252, 6, 1],
      [274, 18, 1],
      [304, 10, 2],
      [42, 28, 1],
      [184, 30, 1],
    ];
    for (const [sx, sy, sz] of stars)
      box(sx, sy, sz, sz, sz === 2 ? "fff5c4" : "b7d8eb");
    flush();
  }
  const cloudShadow = night ? "1a2c3d" : "e3efec";
  const cloudBody = night ? "2d465a" : white;
  for (const [x, y] of [
    [-8, 12],
    [117, 9],
    [145, 24],
    [260, 8],
    [293, 27],
    [65, 32],
  ]) {
    box(x, y + 6, 37, 3, cloudShadow);
    box(x + 3, y + 4, 30, 4, cloudBody);
    box(x + 9, y, 13, 5, cloudBody);
    box(x + 7, y + 2, 19, 5, cloudBody);
    box(x + 36, y + 4, 5, 1, cloudBody);
  }
  flush();
  const hillColors = night
    ? ["1a3742", "153e39", "244b36"]
    : ["7bbfc2", "56a790", "a6cb59"];
  const ridgeColor = night ? "3a6a50" : "d4df69";
  for (let i = 0; i < 3; i++) {
    for (let x = 0; x < 320; x += 2) {
      const y = Math.floor(
        51 + 10 * i + 6 * Math.sin(x / 26 + i * 3) + 4 * Math.sin(x / 15 + i),
      );
      box(x, y, 2, 90 - y, hillColors[i]);
      if (i === 1 && random(3) === 0)
        box(x, y - 3 - random(6), 2, 10, hillColors[1]);
      if (i === 2) box(x, y, 2, 3, ridgeColor);
    }
    flush();
  }
  const grassPalette = night
    ? ["1e4030", "316144", "173327"]
    : ["82b84b", "cee366", "6d9e47"];
  for (let i = 0; i < 500; i++)
    box(
      random(320),
      74 + random(16),
      random(3) + 1,
      1,
      grassPalette[random(3)],
    );
  flush();
  for (let i = 0; i < 18; i++)
    box(196 - i * 3, 72 + i, 10 + i, 1, night ? "685c43" : "f8d48b");
  flush();
  function tree(x, y, s) {
    box(x - 1, y - s, 3, s, night ? "35261c" : "684d3a");
    for (let i = 0; i < s; i++) {
      const w =
        3 + Math.round(Math.sqrt(1 - Math.pow((2 * i) / s - 1, 2)) * s * 0.45);
      box(x - w, y - s - 6 + i, 2 * w, 1, night ? "0f2926" : "24665a");
      box(
        x - w + 1,
        y - s - 6 + i,
        w + random(4),
        1,
        i < s / 3
          ? night
            ? "2c6049"
            : "90c94f"
          : night
            ? "1b4436"
            : "579e4b",
      );
    }
  }
  for (const x of [1, 12, 29, 42, 140, 166, 229, 240, 254, 306, 320]) {
    tree(x, 74, 11 + random(14));
    flush();
  }
  for (const x of [0, 90, 225, 272]) {
    for (let j = 0; j < 2; j++) {
      box(x, 74 + j * 4, 45, 2, night ? "3e291d" : "96623e");
      box(x, 74 + j * 4, 45, 1, night ? "75553b" : "f8ce80");
    }
    for (let j = 0; j < 5; j++) {
      box(x + j * 10, 71, 3, 11, night ? "473122" : "a77649");
      box(x + j * 10, 71, 2, 10, night ? "856244" : "ffe2a0");
    }
  }
  flush();
  for (const x of [0, 1]) {
    let a = x ? 256 : 125,
      y = x ? 47 : 59,
      w = x ? 32 : 20;
    box(a, y, w, 20, night ? "4e4537" : "fae3a4");
    box(a + 3, y - 6, 4, 10, night ? "342018" : "784531");
    flush();
    for (let j = 0; j < 9; j++) {
      box(
        a - 3 + j,
        y - j,
        w + 6 - 2 * j,
        1,
        j % 3 === 0
          ? night
            ? "4f261f"
            : "af4932"
          : night
            ? "6d3629"
            : "e57442",
      );
    }
    box(a, y + 1, w, 2, night ? "382a1f" : "b87948");
    if (night) box(a + 4, y + 6, 7, 9, "6d5b36");
    box(a + 5, y + 7, 5, 7, ink);
    box(a + 5, y + 8, 4, 4, night ? "ffd25a" : "ffd669");
    if (night) box(a + 6, y + 9, 2, 2, "fff5be");
    box(a + w - 8, y + 6, 6, 14, night ? "3b281e" : "765039");
    flush();
  }
  const bird = [
    "          RR RR         ",
    "         RrrRrrR        ",
    "         RrrrrR         ",
    "       IIIIIIIII        ",
    "      IwwwwwwwwwI       ",
    "     IwwwwwwwwwwwI      ",
    "    IwwwwwwwwwwwwwI     ",
    "    IwwIwwwwIwwwwwI     ",
    "  IIwwwwyyyywwwwwwwI    ",
    "  IorwwwwRRwwwwwwwwI  II",
    "   IIwwwwrrwwwwwwwwIIIwI",
    "   IwwwwwwwwwwwwwwwwwwwI",
    "   IwwwwwwwwwIIIIwwwwwI ",
    "   IwwwwwwwwIwwwwIwwwwI ",
    "   IwwwwwwwwwIwwwwwwwI  ",
    "    IsswwwwwwwIwwwssI   ",
    "     IIsssssssssssII    ",
    "       IIIIIIIIIII      ",
    "         o    o         ",
    "        oo   oo         ",
  ];
  box(181, 78, 46, 3, night ? "153023" : "699943");
  flush();
  const birdPalette = night
    ? {
        R: "733425",
        r: "d94e32",
        I: ink,
        w: "ebe3c8",
        s: "bda57c",
        o: "bf6c24",
        y: "f0b232",
      }
    : {
        R: "8b402d",
        r: "ed5433",
        I: ink,
        w: "fffbe8",
        s: "f4d29a",
        o: "d77c2a",
        y: "ffbf35",
      };
  bird.forEach((row, i) =>
    [...row].forEach((c, j) => {
      if (c !== " ") box(177 + j * 3, 20 + i * 3, 3, 3, birdPalette[c]);
    }),
  );
  flush();
  for (const x of [4, 17, 26, 65, 80, 112, 125, 237, 249, 264, 273, 302, 312]) {
    const y = 77 + random(10);
    box(x, y, 1, 5, night ? "1d4531" : "438354");
    box(x - 2, y - 1, 5, 2, white);
    box(x - 1, y - 2, 3, 4, white);
    box(x, y - 1, 1, 2, night ? "d68638" : "fb9c42");
  }
  if (night) {
    for (const [fx, fy] of [
      [35, 64],
      [92, 68],
      [152, 62],
      [236, 66],
      [294, 69],
    ]) {
      box(fx, fy, 2, 2, "ffe878");
      box(fx + 1, fy - 1, 1, 1, "b8f08a");
    }
  }
  flush();
  return layers;
}
const artDay = landscape(false);
const artNight = landscape(true);
function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const sync = () => {
      try {
        const saved = localStorage.getItem("bank-theme");
        const isDark =
          saved === "dark" ||
          (saved !== "light" &&
            window.matchMedia("(prefers-color-scheme: dark)").matches);
        document.documentElement.dataset.theme = isDark ? "dark" : "light";
        setDark(isDark);
      } catch {
        setDark(document.documentElement.dataset.theme === "dark");
      }
    };
    sync();
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onMq = () => {
      try {
        if (!localStorage.getItem("bank-theme")) sync();
      } catch {}
    };
    const onStorage = (ev) => {
      if (ev.key === "bank-theme") sync();
    };
    mq?.addEventListener?.("change", onMq);
    window.addEventListener("storage", onStorage);
    return () => {
      mq?.removeEventListener?.("change", onMq);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const toggle = () => {
    const next =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setDark(next === "dark");
    try {
      localStorage.setItem("bank-theme", next);
    } catch {}
  };

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={dark ? "切换到浅色模式" : "切换到深色模式"}
      title={dark ? "切换到浅色模式" : "切换到深色模式"}
      onClick={toggle}
    >
      <span className="theme-lbl theme-lbl-light">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
        夜间
      </span>
      <span className="theme-lbl theme-lbl-dark">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
        </svg>
        日间
      </span>
    </button>
  );
}
export function Farm({ config = {}, booting = false }) {
  return (
    <>
      <header className="farm">
        <svg
          className="farm-art-day"
          aria-hidden="true"
          viewBox="0 0 320 90"
          preserveAspectRatio="xMidYMid slice"
          shapeRendering="crispEdges"
        >
          {artDay}
        </svg>
        <svg
          className="farm-art-night"
          aria-hidden="true"
          viewBox="0 0 320 90"
          preserveAspectRatio="xMidYMid slice"
          shapeRendering="crispEdges"
        >
          {artNight}
        </svg>
        <ThemeToggle />
        {!booting && (
          <div>
            <b>✦　社区共享农场</b>
            <h1>{config.title || "激荡银行"}</h1>
            <span>{config.banner || "投一颗蛋，送一份好运"}</span>
          </div>
        )}
      </header>
      {!booting && config.notice && (
        <aside className="notice">公告　{config.notice}</aside>
      )}
    </>
  );
}
export const style = `
html{scrollbar-gutter:stable}
body{background-color:#fcf4d8;background-image:linear-gradient(#b5975812 1px,transparent 1px),linear-gradient(90deg,#b5975812 1px,transparent 1px);background-size:22px 22px;color:#283e35}main{max-width:900px;padding:6px 16px 100px}main header.farm{isolation:isolate;position:relative;min-height:clamp(164px,25vw,240px);display:flex;align-items:center;padding:18px 5%;border:3px solid #284b40;margin:12px 0 18px}header.farm>svg{position:absolute;inset:0;width:100%;height:100%;max-width:none;z-index:-1;float:none}header.farm>div{width:53%;overflow-wrap:anywhere;color:#173f39;text-shadow:1px 2px #fffee9}header.farm>div b{font-size:13px}header.farm>div h1{font-size:clamp(28px,6vw,54px);font-weight:1000;margin:0;line-height:1.4;letter-spacing:.05em;text-shadow:2px 3px #fffde4}header.farm>div>span{font-size:clamp(12px,2vw,18px);font-weight:700}
article,section,dialog,header,button{border-radius:10px}article,section{background:#fffdf0;padding:clamp(14px,3vw,22px)}button{transition:transform .1s;font-size:15px;min-height:40px}button:active{transform:translate(1px,2px);box-shadow:none}button:hover{filter:brightness(.97)}button.on{background:#216453}input[type=checkbox]{accent-color:#306d55;width:17px;height:17px;vertical-align:middle}
.strip,.notice{background:#f9df94;border:2px solid #344b39;box-shadow:3px 4px #193b34;padding:10px 14px;margin:12px 0;border-radius:11px}.strip{background:#245749;color:#fffbe6;display:flex;gap:12px;align-items:center;overflow:hidden;padding:13px 16px;min-height:54px}.strip strong{white-space:nowrap;color:#ffe299;font-size:16px;padding:3px 10px;border-radius:7px;background:#ffffff1c;letter-spacing:.5px;flex-shrink:0}.strip .strip-viewport{overflow:hidden;flex:1;min-width:0;position:relative;contain:layout style paint}.strip .strip-viewport.static{overflow-x:auto;scrollbar-width:thin}.strip .strip-track{display:flex;align-items:center;width:max-content;white-space:nowrap;will-change:transform}.strip .strip-slot{display:inline-flex;align-items:center;flex-shrink:0;padding-right:44px}.strip .strip-item{background:transparent;border:none;box-shadow:none;margin:0;min-height:0;color:#fffbe6;display:inline-flex;align-items:center;font-size:17px;font-weight:600;letter-spacing:.3px;line-height:1.4;cursor:pointer;border-radius:6px;padding:2px 7px;white-space:nowrap;transition:background .15s}.strip .strip-item:hover,.strip .strip-item:focus-visible{background:#ffffff24;text-decoration:underline;text-underline-offset:4px;filter:none;outline:2px solid #ffe299;outline-offset:1px}.strip .strip-item:active{transform:none}.strip .strip-ctrl{color:#193b34;flex-shrink:0;box-shadow:none;margin:0;padding:5px 12px;min-height:32px;font-size:13px}
.demo{background:#fff9df}.demo p{font-size:14px}.demo .quick{display:block;width:100%;margin:10px 0;background:#ffd357}.mini{display:flex;flex-wrap:wrap;gap:5px}.mini button{margin:1px;font-size:14px;padding:5px 8px}nav{gap:4px;margin:8px 0}nav button{margin:1px;padding:8px 10px}summary{list-style-position:inside}details{margin-top:12px;border-top:1px dashed #acb19c}.letter{margin:10px 0;background:#f3f2dc;border-radius:8px;padding:12px;white-space:pre-wrap}.pinned{background:#ffe4b8}.letter button{min-height:32px;padding:4px 8px;font-size:13px}
.honor{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 0;border-bottom:1px dashed #b9b991}.toast{margin:10px 0;cursor:pointer}.notice{white-space:pre-wrap}.timer{color:#a34b2b}dialog{max-height:80vh;overflow:auto}h3{font-size:17px}small{line-height:1.7}.invitation{padding:14px 0;display:flex;justify-content:space-between;align-items:center;gap:8px}.invitation b{font-size:17px}.invitation button{flex-shrink:0}
@media(max-width:550px){main{padding:4px 12px 100px}header.farm>svg{width:142%;left:-22%}header.farm>div{width:56%}header.farm>div b{font-size:12px}body{font-size:15px}nav button{font-size:14px}header.farm>div h1{font-size:clamp(24px,8vw,35px)}.row small{max-width:100%}}
header.farm>div>span{display:inline-block;background:#fff9e4e8;border-radius:4px;padding:1px 6px;margin-top:5px;max-width:100%;overflow-wrap:anywhere}header.farm>div h1{font-size:clamp(26px,5vw,48px)}.short{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 12px;flex-wrap:wrap}.short details{border:none;margin:0}.short details[open]{width:100%}.short .row{gap:6px}.short b{font-size:13px}.short button{font-size:13px;padding:3px 7px;min-height:32px}.short summary{font-size:14px;margin:0}.short details[open] summary{margin-bottom:10px}
@media(max-width:550px){header.farm>div{width:59%}header.farm>div h1{font-size:clamp(21px,7.7vw,36px)}.short{padding:6px 9px}.short b{font-size:12px}.short summary{font-size:13px}.toast{font-size:14px}main header.farm{height:auto;min-height:155px;padding-block:18px}}
@media(prefers-reduced-motion:reduce){.disc{animation:none!important}}
input:not([type=checkbox]):not([type=range]),textarea,select{font-size:max(16px,1em)}
textarea{resize:vertical}
.floating-toast{position:fixed;top:14px;left:0;right:0;margin-inline:auto;width:fit-content;z-index:30;display:flex;align-items:center;gap:10px;max-width:min(92vw,540px);overflow-wrap:anywhere;padding:11px 16px;border-radius:10px;border:2px solid #193b34;box-shadow:3px 4px #193b34;font-weight:700;cursor:pointer;color:#fff;background:#193b34}
.floating-toast.ok{background:#216453}
.floating-toast.err{background:#a33627}
.floating-toast .toast-x{all:unset;cursor:pointer;font-size:18px;line-height:1;padding:0 4px;opacity:.85;flex-shrink:0}
.modal-backdrop,.cf-overlay{position:fixed;inset:0;z-index:25;background:#17332ba8;display:flex;align-items:center;justify-content:center;padding:16px;overscroll-behavior:contain}
.cf-overlay{z-index:28;opacity:0;pointer-events:none;transition:opacity .15s ease}
.cf-overlay.show{opacity:1;pointer-events:auto}
.modal-box,.cf-card{background:#fffef7;border:2.5px solid #193b34;box-shadow:4px 5px #193b34;border-radius:14px;padding:18px;width:min(100%,440px);max-height:86dvh;overflow-y:auto;overflow-wrap:anywhere;overscroll-behavior:contain}
.prize-box{width:min(100%,520px)}
.prize-row{margin:10px 0}
.cf-slot{min-height:66px;display:flex;align-items:center;justify-content:safe center;overflow-x:auto;margin:12px 0}
@media(max-width:420px){.cf-overlay{padding:8px}.cf-card{padding:12px}.modal-backdrop{padding:10px}.modal-box{padding:14px}}
.modal-desc,.muted{color:#4d6b5d;font-size:14px}
.modal-actions,.cf-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:14px}
.modal-actions button,.cf-actions button{margin:0}
button.danger{background:#c84333;color:#fff}
.btn-sm{min-height:30px;padding:4px 10px;font-size:13px;margin:0;border-radius:8px;box-shadow:1px 1.5px #193b34}
.answer-list{margin:10px 0;padding-left:20px;max-height:50dvh;overflow-y:auto;overscroll-behavior:contain}
.answer-list li{margin:6px 0;padding:6px 10px;background:#f5f2dc;border-radius:7px}
.filters{display:flex;gap:8px 7px;flex-wrap:wrap;align-items:center;margin:8px 0}
.filters button{margin:0;padding:4px 11px;min-height:30px;font-size:13px;font-weight:700;border-radius:999px;border:1.6px solid #193b34;box-shadow:2px 3px #193b34;transition:transform .08s,box-shadow .08s}
.filters button:active{transform:translate(1.5px,2px);box-shadow:none}
.subnav{display:flex;gap:4px;flex-wrap:wrap;margin:10px 0 12px;padding:4px;background:#efe8c8;border:1.8px solid #193b34;border-radius:11px}
.subnav button{margin:0;flex:1 1 auto;min-width:84px;min-height:32px;padding:4px 10px;font-size:13.5px;border-radius:7px;border:1.4px solid transparent;box-shadow:none;background:transparent}
.subnav button.lite{background:transparent}
.subnav button.lite:hover{background:#fffdf099;filter:none}
.subnav button.on{background:#216453;color:#fff;border-color:#193b34}
.subnav button:active{transform:none}
.pool-toolbar{background:#f7f1d5;border:2px solid #193b34;box-shadow:2px 3px #193b34;border-radius:12px;padding:10px 12px;margin:8px 0 12px;display:flex;flex-direction:column;gap:9px}
.pool-toolbar .filters{margin:0}
.toolbar-row{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.toolbar-models{padding-top:8px;border-top:1px dashed #bfb999}
.toolbar-label{font-size:12.5px;font-weight:700;color:#476658;margin-right:2px;white-space:nowrap}
.toolbar-search{position:relative;flex:1 1 170px;max-width:250px;min-width:145px;margin-left:auto}
.toolbar-search input{margin:0!important;min-height:31px;height:31px;padding:3px 26px 3px 10px;font-size:13px!important;border-radius:999px;border-width:1.6px}
.toolbar-clear{all:unset;position:absolute;right:6px;top:50%;transform:translateY(-50%);cursor:pointer;font-size:15px;line-height:1;padding:2px 5px;opacity:.7}
.card-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:10px}
.card-actions-left,.card-actions-right{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.card-actions button{margin:0}
.card-manage{margin-top:10px;padding-top:8px;border-top:1px dashed #acb19c}
.card-manage>summary{margin:0;font-size:13.5px;color:#355649;user-select:none}
.manage-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-top:8px}
.manage-group{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.manage-bar button{margin:0;min-height:30px;padding:3px 10px;font-size:13px;box-shadow:none}
.pool-card.settled-compact{padding:12px 16px;margin:10px 0}
.pool-card.settled-compact h2{font-size:18px;margin:4px 0}
.winner-av{border-radius:50%;object-fit:cover;flex-shrink:0;display:inline-block;background:#f3ebd3}
.winner-av.pill-av{width:20px;height:20px}
.winner-av-fb{display:inline-flex;align-items:center;justify-content:center;font-weight:800;line-height:1;user-select:none}
.winner-more-link{all:unset;cursor:pointer;font-size:12.5px;font-weight:700;color:#216453;text-decoration:underline;text-underline-offset:2px}
.sanzi-nest-wrap{--sanzi-drop:#3a241026;--sanzi-base:#4f2e11;--sanzi-hole-mid:#5b3717;--sanzi-hole-deep:#3c220c;--sanzi-hole-edge:#2a1606;--sanzi-s1:#5c3715;--sanzi-s2:#8b5620;--sanzi-s3:#c0832b;--sanzi-s4:#e8b648;--sanzi-s5:#fce38e;margin:8px 0 5px}
.sanzi-nest-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:3px}
.sanzi-nest-caption{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#664723}
.sanzi-nest-caption b{font-size:13px;color:#4f3112}
.sanzi-nest-stage{position:relative;user-select:none;margin:2px 0 4px}
.sanzi-svg{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
.sanzi-svg-back{z-index:1}
.sanzi-svg-front{z-index:var(--sanzi-front-z,6)}
.sanzi-clutch{position:absolute;inset:0}
.sanzi-chick{all:unset;box-sizing:border-box;position:absolute;display:flex;align-items:center;justify-content:center;transform:translate(-50%,-50%) rotate(var(--chick-tilt,0deg));transition:transform .16s cubic-bezier(.2,.9,.3,1.2);outline:none}
.sanzi-chick.clickable{cursor:pointer}
.sanzi-chick.is-active,.sanzi-chick:hover,.sanzi-chick:focus-visible{transform:translate(-50%,calc(-50% - 7px)) scale(1.12) rotate(0deg);z-index:var(--sanzi-active-z,8)!important}
.sanzi-chick .sanzi-av{width:100%;height:100%;border:2.2px solid #fffdf4;box-shadow:0 4px 5px #26140590}
.sanzi-chick.is-mine .sanzi-av{border-color:#ffd463;box-shadow:0 0 0 2px #b8660c,0 4px 6px #26140599}
.sanzi-chick.is-myegg .sanzi-av{border-color:#97f0cd;box-shadow:0 0 0 1.5px #1d5d47,0 4px 5px #26140590}
.sanzi-dot{position:absolute;top:-3px;right:-2px;min-width:15px;height:15px;padding:0 3px;border-radius:999px;font-size:10px;font-weight:800;line-height:13px;text-align:center;color:#fff;border:1.4px solid #fffef7;pointer-events:none}
.sanzi-dot.me,.sanzi-dot.ok{background:#216453}
.sanzi-dot.bad{background:#c84333}
.sanzi-pop{position:absolute;bottom:calc(100% + 5px);left:50%;transform:translateX(-50%) scale(.92);opacity:0;pointer-events:none;white-space:nowrap;padding:2px 8px;border-radius:999px;background:#24170be8;color:#fff7dc;border:1.2px solid #dca848;font-size:11.5px;font-weight:700;line-height:1.35;box-shadow:0 2px 5px #00000045;transition:opacity .12s,transform .12s}
.sanzi-chick.is-active .sanzi-pop,.sanzi-chick:hover .sanzi-pop,.sanzi-chick:focus-visible .sanzi-pop{opacity:1;transform:translateX(-50%) scale(1)}
.sanzi-deco-egg{position:absolute;border-radius:50% 50% 48% 48% / 60% 60% 42% 42%;border:1.8px solid #593616;box-shadow:inset -3px -4px 0 #00000018,inset 3px 3px 0 #ffffff85,0 3px 4px #24130485;pointer-events:none}
.sanzi-deco-egg.cream{background:#fff6dc}
.sanzi-deco-egg.tan{background:#e7ab6d}
.sanzi-more-egg{all:unset;box-sizing:border-box;cursor:pointer;position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;border-radius:50%;border:1.8px dashed #fff3c4;background:#593617e6;color:#ffe7a0;font-size:12px;font-weight:800;box-shadow:0 3px 5px #24130485}
.sanzi-more-egg:hover{background:#73471f;z-index:var(--sanzi-active-z,8)!important}
.sanzi-roster{display:flex;align-items:center;gap:4px 6px;flex-wrap:wrap;margin-top:2px}
.sanzi-name-tag{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:3px;padding:1px 7px;border-radius:999px;background:#f4ecd0;border:1.2px solid #d2c195;color:#4a3319;font-size:12px;font-weight:600;line-height:1.35}
.sanzi-name-tag.clickable{cursor:pointer}
.sanzi-name-tag.is-active,.sanzi-name-tag:hover{background:#ffe8a8;border-color:#b37924}
.sanzi-name-tag.is-mine{background:#fff0be;border-color:#c9801c;font-weight:700}
.sanzi-name-tag em{font-style:normal;color:#216453;font-size:11px}
.sanzi-name-tag i{font-style:normal;font-weight:800;font-size:11px}
.sanzi-name-tag i.ok{color:#216453}
.sanzi-name-tag i.bad{color:#c84333}
.winner-list-box{display:flex;align-items:center;gap:6px 8px;flex-wrap:wrap;margin:7px 0 3px}
.winner-list-lbl{font-size:12.5px;font-weight:700;color:#476658;white-space:nowrap}
.winner-list-items{display:inline-flex;align-items:center;gap:5px 6px;flex-wrap:wrap}
.winner-pill{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;padding:2px 8px 2px 3px;border-radius:999px;border:1.4px solid #c5c2a5;background:#f6f2dc;color:#1f3b33;font-size:12.5px;font-weight:600;line-height:1.3}
.winner-pill.clickable{cursor:pointer}
.winner-pill.clickable:hover{border-color:#216453;background:#eef6e8}
.winner-pill.is-mine{background:#fff2c6;border-color:#c9821e}
.winner-pill.is-myegg{border-color:#2b755d}
.winner-pill-name{max-width:108px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.winner-tag-me{font-style:normal;font-size:11px;font-weight:800;padding:0 5px;border-radius:999px;background:#216453;color:#fff}
.winner-state{font-style:normal;font-size:11px;font-weight:800}
.winner-state.ok{color:#216453}
.winner-state.bad{color:#c84333}
.winner-more-btn{all:unset;cursor:pointer;padding:2px 8px;border-radius:999px;border:1.3px dashed #8c9681;font-size:12px;font-weight:700;color:#355649}
.letter-head{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.letter-actions{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.letter-actions button{margin:0;min-height:25px!important;padding:2px 8px!important;font-size:12px!important;border-radius:999px;box-shadow:none;border-width:1.2px}
.preset-wrap{margin:8px 0 6px}
.preset-bar{display:flex;align-items:center;gap:6px}
.preset-roll{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;min-height:30px;margin:0;padding:0;border-radius:50%;box-shadow:1px 1.5px #193b34}
.preset-list{display:flex;flex-direction:column;gap:5px;margin-top:6px}
.preset-card{display:block;width:100%;margin:0;padding:7px 10px;min-height:0;text-align:left;font-size:13.5px;font-weight:500;line-height:1.45;background:#f7f4e2;color:#213b34;border:1.5px solid #c5c9ae;border-radius:8px;box-shadow:none;white-space:pre-wrap;overflow-wrap:anywhere;cursor:pointer}
.preset-card:hover{background:#fff8db;border-color:#216453;filter:none}
.preset-card:active{transform:none}
.preset-card.selected{background:#e4f5ea;border-color:#216453}
.demo-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;margin:8px 0}
.demo-grid button{margin:0;width:100%}
.prize-banner{background:#fff0b3;border:2.5px solid #9c5b16;box-shadow:3px 4px #9c5b16;border-radius:12px;padding:12px 15px;margin:12px 0;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.rule-tip{border:none;margin:6px 0 10px;padding:6px 10px;background:#e8f3df;border-radius:8px;font-size:14px}
.rule-tip summary{margin:0;font-weight:700;color:#245749}
.rule-tip p{margin:6px 0 2px;font-size:13px;color:#345447}
.check-row{display:flex;gap:14px;flex-wrap:wrap;margin:8px 0}
.key-meta{display:flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:13px;margin:-6px 0 10px}
.key-meta .bad{color:#b13222;font-weight:700}
.key-meta .good{color:#216453;font-weight:700}
.pool-card.open{border-color:#216453}
.pool-card.won{background:#fffbe6;border-color:#b06b17}
.badge-open{background:#c9efd7;color:#154a36}
.badge-wait{background:#ffe9b3;color:#7a4b0b}
.badge-done{background:#e7e6dc;color:#4f5c56}
.badge-err{background:#f9d2cc;color:#8c2318}
.status-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 12px;background:#fffdf0;border:2px solid #193b34;border-radius:10px;margin:10px 0}
nav,.list-head,details,input,textarea,select{scroll-margin-top:68px}
.boot-card{display:flex;flex-direction:column;gap:10px}
.skel-line{height:16px;border-radius:6px;background:linear-gradient(90deg,#efe7c6 25%,#f9f3db 50%,#efe7c6 75%);background-size:200% 100%;animation:skel 1.2s ease-in-out infinite}
@keyframes skel{from{background-position:200% 0}to{background-position:-200% 0}}
@media(prefers-reduced-motion:reduce){.skel-line{animation:none!important}}
.stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(108px,1fr));gap:8px;margin:12px 0}
.stat-box{background:#f7f2d6;border:1.8px solid #193b34;border-radius:10px;padding:10px 8px;text-align:center}
.stat-box.warn{background:#fce2dc;border-color:#a33627}
.stat-box b{display:block;font-size:22px;line-height:1.2;color:#1b3a33}
.stat-box.warn b{color:#a33627}
.stat-box span{font-size:12px;color:#4d6b5d}
.admin-list{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.admin-item{background:#f7f4e2;border:1.5px solid #bfc4a8;border-radius:9px;padding:10px 12px}
.inline-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}
.inline-bar input{flex:1;min-width:180px;margin:0}
.inline-bar button{margin:0;flex-shrink:0}
.rule-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:4px 14px;margin-top:8px}
.admin-modal{width:min(100%,780px);max-height:90dvh}
.modal-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-bottom:10px;margin-bottom:10px;border-bottom:1.5px dashed #bfc4a8}
.tag-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tag-row code{display:inline-block;padding:2px 7px;margin:0;font-size:13px}
.link-btn{display:inline-flex;align-items:center;gap:5px;margin:0;min-height:26px;padding:2px 8px;font-size:13px;font-weight:700;background:#e8f3df;color:#174738;border:1.4px solid #2b6654;border-radius:7px;box-shadow:none;line-height:1.3}
.link-btn:hover{background:#d7ebd0;filter:none}
.inline-panel{margin-top:10px;padding:10px 12px;border-radius:9px;background:#f5edd0;border:1.5px dashed #a33627}
.stat-box.clickable{cursor:pointer}
.stat-box.clickable:hover{filter:brightness(.97)}
.thanks-card{background:#fff1bf;text-align:center;border:3px solid #264f40;padding:10px 14px;box-shadow:3px 4px #264f40;margin:12px 0;overflow-wrap:anywhere}
.thanks-title{margin:0;font-size:18px;font-weight:800;color:#1b3a33;cursor:pointer}
.thanks-names{font-size:16px;font-weight:800;color:#864220;margin-top:8px;line-height:1.7}
.err-text{color:#b13222}
.inv-detail{margin-top:6px;padding-top:6px;border-top:1px dashed #c8c6ad;font-size:13px}
header.farm>svg.farm-art-night{display:none}
.theme-toggle{position:absolute;top:10px;right:10px;z-index:2;display:inline-flex;align-items:center;justify-content:center;width:78px;height:34px;min-height:34px;margin:0;padding:0;font-size:13px;font-weight:700;line-height:1;white-space:nowrap;border-radius:999px;background:#fffdf0e8;color:#193b34;border:2px solid #193b34;box-shadow:2px 2px #193b34}
.theme-toggle .theme-lbl{display:inline-flex;align-items:center;justify-content:center;gap:5px}
.theme-toggle .theme-lbl-dark{display:none}
html[data-theme="light"]{color-scheme:light}
html[data-theme="dark"]{color-scheme:dark}
html[data-theme="dark"] header.farm>svg.farm-art-day{display:none}
html[data-theme="dark"] header.farm>svg.farm-art-night{display:block}
html[data-theme="dark"] .theme-toggle{background:#152220e6;color:#ffe494;border-color:#5b8073;box-shadow:2px 2px #070b0a}
html[data-theme="dark"] .theme-toggle .theme-lbl-light{display:none}
html[data-theme="dark"] .theme-toggle .theme-lbl-dark{display:inline-flex}
html[data-theme="dark"] body{background-color:#131b19;background-image:linear-gradient(#d7c4880e 1px,transparent 1px),linear-gradient(90deg,#d7c4880e 1px,transparent 1px);color:#edf2e6}
html[data-theme="dark"] a{color:#7cd9b6}
html[data-theme="dark"] header,html[data-theme="dark"] article,html[data-theme="dark"] section,html[data-theme="dark"] dialog{background:#1c2724;border-color:#3a554c;box-shadow:3px 4px #080d0c}
html[data-theme="dark"] main header.farm{background:#12202d;border-color:#44645a}
html[data-theme="dark"] header.farm>div{color:#fff6d6;text-shadow:1px 2px #0b1520}
html[data-theme="dark"] header.farm>div h1{text-shadow:2px 3px #0b1520}
html[data-theme="dark"] header.farm>div>span{background:#111d1de3;color:#f4e8c1}
html[data-theme="dark"] small,html[data-theme="dark"] footer,html[data-theme="dark"] .modal-desc,html[data-theme="dark"] .muted{color:#9ab3a6}
html[data-theme="dark"] button,html[data-theme="dark"] input,html[data-theme="dark"] textarea,html[data-theme="dark"] select{border-color:#446258}
html[data-theme="dark"] button{background:#c9982e;color:#141d1b;box-shadow:1px 2px #080d0c}
html[data-theme="dark"] button:hover{filter:brightness(1.08)}
html[data-theme="dark"] button:disabled:hover{filter:none}
html[data-theme="dark"] button.lite{background:#253430;color:#e4ece0}
html[data-theme="dark"] button.on{background:#2c7d66;color:#f5fbf8}
html[data-theme="dark"] button.danger{background:#b83c2d;color:#fff4f2}
html[data-theme="dark"] .btn-sm{box-shadow:1px 1.5px #080d0c}
html[data-theme="dark"] .filters button{border-color:#4b6b60;box-shadow:2px 3px #070b0a}
html[data-theme="dark"] .filters button:active{box-shadow:none}
html[data-theme="dark"] .subnav button,html[data-theme="dark"] .manage-bar button,html[data-theme="dark"] .letter-actions button{box-shadow:none}
html[data-theme="dark"] .subnav{background:#141e1b;border-color:#3a554c}
html[data-theme="dark"] .subnav button.lite{background:transparent;color:#bfd0c6;border-color:transparent}
html[data-theme="dark"] .subnav button.lite:hover{background:#22312d;filter:none}
html[data-theme="dark"] .subnav button.on{background:#2c7d66;color:#f5fbf8;border-color:#4b9e84}
html[data-theme="dark"] .pool-toolbar{background:#182320;border-color:#3a554c;box-shadow:2px 3px #070b0a}
html[data-theme="dark"] .toolbar-models{border-top-color:#354d45}
html[data-theme="dark"] .toolbar-label{color:#9ab3a6}
html[data-theme="dark"] .toolbar-clear{background:transparent;border:none;box-shadow:none;color:#9ab3a6}
html[data-theme="dark"] .card-manage{border-top-color:#3b524a}
html[data-theme="dark"] .card-manage>summary{color:#9ab3a6}
.sanzi-chick:active{transform:translate(-50%,calc(-50% - 7px)) scale(1.12) rotate(0deg)}
.sanzi-more-egg:active{transform:translate(-50%,-50%)}
.sanzi-name-tag:active,.winner-more-link:active,.winner-pill:active,.winner-more-btn:active{transform:none}
html[data-theme="dark"] .winner-av{background:#24322d}
html[data-theme="dark"] .sanzi-chick,html[data-theme="dark"] .winner-more-link{background:transparent;border:none;box-shadow:none;color:inherit}
html[data-theme="dark"] .sanzi-more-egg{background:#3a2410eb;border-color:#e4b969;color:#ffe6a3;box-shadow:0 3px 5px #00000090}
html[data-theme="dark"] .sanzi-chick:hover,html[data-theme="dark"] .sanzi-more-egg:hover,html[data-theme="dark"] .sanzi-name-tag:hover,html[data-theme="dark"] .winner-more-link:hover,html[data-theme="dark"] .winner-pill:hover,html[data-theme="dark"] .winner-more-btn:hover{filter:none}
html[data-theme="dark"] .sanzi-nest-wrap{--sanzi-drop:#00000066;--sanzi-base:#2c1908;--sanzi-hole-mid:#38200c;--sanzi-hole-deep:#221306;--sanzi-hole-edge:#160b03;--sanzi-s1:#3d240d;--sanzi-s2:#694018;--sanzi-s3:#9c6623;--sanzi-s4:#ca923a;--sanzi-s5:#ecc471}
html[data-theme="dark"] .sanzi-nest-caption{color:#b6a483}
html[data-theme="dark"] .sanzi-nest-caption b{color:#ebd09c}
html[data-theme="dark"] .winner-more-link{color:#7cd9b6}
html[data-theme="dark"] .sanzi-chick .sanzi-av{border-color:#e8d9b5;box-shadow:0 4px 6px #000000aa}
html[data-theme="dark"] .sanzi-chick.is-mine .sanzi-av{border-color:#ffd466;box-shadow:0 0 0 2px #c57819,0 4px 6px #000000aa}
html[data-theme="dark"] .sanzi-chick.is-myegg .sanzi-av{border-color:#78e3bc}
html[data-theme="dark"] .sanzi-dot{border-color:#26180c}
html[data-theme="dark"] .sanzi-deco-egg{border-color:#3a220c}
html[data-theme="dark"] .sanzi-deco-egg.cream{background:#e7dcc0}
html[data-theme="dark"] .sanzi-deco-egg.tan{background:#c58d52}
html[data-theme="dark"] .sanzi-name-tag{background:#242e28;border-color:#3e5246;color:#e3e8db;box-shadow:none}
html[data-theme="dark"] .sanzi-name-tag.is-active,html[data-theme="dark"] .sanzi-name-tag:hover{background:#3a2e18;border-color:#b88635;color:#ffe6ab}
html[data-theme="dark"] .sanzi-name-tag.is-mine{background:#362b15;border-color:#c98d2b;color:#ffe4a0}
html[data-theme="dark"] .sanzi-name-tag em,html[data-theme="dark"] .sanzi-name-tag i.ok{color:#6ee0b5}
html[data-theme="dark"] .sanzi-name-tag i.bad{color:#ff8f82}
html[data-theme="dark"] .winner-list-lbl{color:#9ab3a6}
html[data-theme="dark"] .winner-pill{background:#23302c;border-color:#3d554d;color:#e5ede2;box-shadow:none}
html[data-theme="dark"] .winner-pill.clickable:hover{background:#293c36;border-color:#52b492}
html[data-theme="dark"] .winner-pill.is-mine{background:#382d16;border-color:#c98e2b}
html[data-theme="dark"] .winner-pill.is-myegg{border-color:#4ca688}
html[data-theme="dark"] .winner-tag-me{background:#2c7d66}
html[data-theme="dark"] .winner-state.ok{color:#6ee0b5}
html[data-theme="dark"] .winner-state.bad{color:#ff8f82}
html[data-theme="dark"] .winner-more-btn{background:transparent;box-shadow:none;border-color:#4c685e;color:#9cc2b3}
html[data-theme="dark"] input:not([type=checkbox]):not([type=range]),html[data-theme="dark"] textarea,html[data-theme="dark"] select{background:#141d1b;color:#edf2e6}
html[data-theme="dark"] input[type=checkbox],html[data-theme="dark"] progress{accent-color:#4db891}
html[data-theme="dark"] details,html[data-theme="dark"] .honor,html[data-theme="dark"] .spec-section,html[data-theme="dark"] .model-usage-row,html[data-theme="dark"] .inv-detail{border-color:#3b524a}
html[data-theme="dark"] .notice{background:#352c17;border-color:#8c6e2c;box-shadow:3px 4px #080d0c;color:#f7e5b4}
html[data-theme="dark"] .strip{background:#15332b;border-color:#3a554c;box-shadow:3px 4px #080d0c;color:#f3f0dc}
html[data-theme="dark"] .strip strong{color:#ffe299;background:#ffffff14}
html[data-theme="dark"] .strip .strip-item{color:#f3f0dc;background:transparent;border:none;box-shadow:none}
html[data-theme="dark"] .strip .strip-item:hover,html[data-theme="dark"] .strip .strip-item:focus-visible{background:#ffffff24;filter:none}
html[data-theme="dark"] .strip .strip-ctrl{background:#253430;color:#e4ece0;border-color:#446258;box-shadow:none}
html[data-theme="dark"] .demo{background:#212c27}
html[data-theme="dark"] .demo .quick{background:#c9982e;color:#141d1b}
html[data-theme="dark"] .thanks-card{background:#2a2516;border-color:#846a30;box-shadow:3px 4px #080d0c}
html[data-theme="dark"] .thanks-title{color:#f5e6bb}
html[data-theme="dark"] .thanks-names{color:#f5c574}
html[data-theme="dark"] .letter,html[data-theme="dark"] .answer-list li{background:#23302c}
html[data-theme="dark"] .preset-roll{box-shadow:1px 1.5px #080d0c}
html[data-theme="dark"] .preset-card{background:#222f2b;color:#e6ede0;border-color:#3b524a;box-shadow:none}
html[data-theme="dark"] .preset-card:hover{background:#283934;border-color:#4ca688;filter:none}
html[data-theme="dark"] .preset-card.selected{background:#1a3a30;border-color:#4ca688}
html[data-theme="dark"] .pinned{background:#3a2d18}
html[data-theme="dark"] .timer{color:#f59b6e}
html[data-theme="dark"] code{background:#141f1c;color:#ffe394;border:1px solid #354f46}
html[data-theme="dark"] .chip{background:#244035;color:#d7f2e3}
html[data-theme="dark"] .badge-open{background:#194435;color:#98ebca}
html[data-theme="dark"] .badge-wait,html[data-theme="dark"] .pool-tag-usage{background:#423315;color:#ffd685}
html[data-theme="dark"] .badge-done{background:#2a3430;color:#b6c6be}
html[data-theme="dark"] .badge-err{background:#4a201b;color:#ffb3a8}
html[data-theme="dark"] .pool-card.open{border-color:#3c997d}
html[data-theme="dark"] .pool-card.won{background:#282417;border-color:#c99335}
html[data-theme="dark"] .prize-banner{background:#352b15;border-color:#c98c2b;box-shadow:3px 4px #080d0c}
html[data-theme="dark"] .rule-tip{background:#1a2e27}
html[data-theme="dark"] .rule-tip summary{color:#85d4b4}
html[data-theme="dark"] .rule-tip p{color:#b8d1c4}
html[data-theme="dark"] .key-meta .bad,html[data-theme="dark"] .err-text{color:#ff8f82}
html[data-theme="dark"] .key-meta .good{color:#6ee0b5}
html[data-theme="dark"] .status-bar{background:#1c2724;border-color:#3a554c}
html[data-theme="dark"] .skel-line{background:linear-gradient(90deg,#23312c 25%,#2f433d 50%,#23312c 75%);background-size:200% 100%}
html[data-theme="dark"] .stat-box{background:#222e2a;border-color:#3a554c}
html[data-theme="dark"] .stat-box b{color:#edf2e6}
html[data-theme="dark"] .stat-box span{color:#9ab3a6}
html[data-theme="dark"] .stat-box.warn{background:#3d1e1b;border-color:#b84435}
html[data-theme="dark"] .stat-box.warn b{color:#ff9c90}
html[data-theme="dark"] .admin-item{background:#222e2a;border-color:#3b524a}
html[data-theme="dark"] .modal-head{border-bottom-color:#3b524a}
html[data-theme="dark"] .link-btn{background:#1b352c;color:#93e5c5;border-color:#3d7a65;box-shadow:none}
html[data-theme="dark"] .link-btn:hover{background:#23463a;filter:none}
html[data-theme="dark"] .inline-panel{background:#2c1d1b;border-color:#b84435}
html[data-theme="dark"] .stat-box.clickable:hover{filter:brightness(1.08)}
html[data-theme="dark"] .modal-backdrop,html[data-theme="dark"] .cf-overlay{background:#060c0ab8}
html[data-theme="dark"] .modal-box,html[data-theme="dark"] .cf-card{background:#1c2724;border-color:#446258;box-shadow:4px 5px #070b0a}
html[data-theme="dark"] .floating-toast{border-color:#446258;box-shadow:3px 4px #070b0a;background:#1e3830;color:#fff}
html[data-theme="dark"] .floating-toast.ok{background:#246b56}
html[data-theme="dark"] .floating-toast.err{background:#a83628}
html[data-theme="dark"] .floating-toast .toast-x{background:transparent;border:none;box-shadow:none;color:#fff}
`;
