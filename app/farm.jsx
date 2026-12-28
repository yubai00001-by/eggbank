import React from "react";
function landscape() {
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
  const ink = "353c39",
    white = "fff8d9";
  for (let i = 0; i < 15; i++)
    box(
      0,
      i * 6,
      320,
      6,
      [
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
      ][Math.min(10, i)],
    );
  flush();
  for (const [x, y] of [
    [-8, 12],
    [117, 9],
    [145, 24],
    [260, 8],
    [293, 27],
    [65, 32],
  ]) {
    box(x, y + 6, 37, 3, "e3efec");
    box(x + 3, y + 4, 30, 4, white);
    box(x + 9, y, 13, 5, white);
    box(x + 7, y + 2, 19, 5, white);
    box(x + 36, y + 4, 5, 1, white);
  }
  flush();
  for (let i = 0; i < 3; i++) {
    for (let x = 0; x < 320; x += 2) {
      const y = Math.floor(
        51 + 10 * i + 6 * Math.sin(x / 26 + i * 3) + 4 * Math.sin(x / 15 + i),
      );
      box(x, y, 2, 90 - y, ["7bbfc2", "56a790", "a6cb59"][i]);
      if (i === 1 && random(3) === 0)
        box(x, y - 3 - random(6), 2, 10, "56a790");
      if (i === 2) box(x, y, 2, 3, "d4df69");
    }
    flush();
  }
  for (let i = 0; i < 500; i++)
    box(
      random(320),
      74 + random(16),
      random(3) + 1,
      1,
      ["82b84b", "cee366", "6d9e47"][random(3)],
    );
  flush();
  for (let i = 0; i < 18; i++) box(196 - i * 3, 72 + i, 10 + i, 1, "f8d48b");
  flush();
  function tree(x, y, s) {
    box(x - 1, y - s, 3, s, "684d3a");
    for (let i = 0; i < s; i++) {
      const w =
        3 + Math.round(Math.sqrt(1 - Math.pow((2 * i) / s - 1, 2)) * s * 0.45);
      box(x - w, y - s - 6 + i, 2 * w, 1, "24665a");
      box(
        x - w + 1,
        y - s - 6 + i,
        w + random(4),
        1,
        i < s / 3 ? "90c94f" : "579e4b",
      );
    }
  }
  for (const x of [1, 12, 29, 42, 140, 166, 229, 240, 254, 306, 320]) {
    tree(x, 74, 11 + random(14));
    flush();
  }
  for (const x of [0, 90, 225, 272]) {
    for (let j = 0; j < 2; j++) {
      box(x, 74 + j * 4, 45, 2, "96623e");
      box(x, 74 + j * 4, 45, 1, "f8ce80");
    }
    for (let j = 0; j < 5; j++) {
      box(x + j * 10, 71, 3, 11, "a77649");
      box(x + j * 10, 71, 2, 10, "ffe2a0");
    }
  }
  flush();
  for (const x of [0, 1]) {
    let a = x ? 256 : 125,
      y = x ? 47 : 59,
      w = x ? 32 : 20;
    box(a, y, w, 20, "fae3a4");
    box(a + 3, y - 6, 4, 10, "784531");
    flush();
    for (let j = 0; j < 9; j++) {
      box(
        a - 3 + j,
        y - j,
        w + 6 - 2 * j,
        1,
        j % 3 === 0 ? "af4932" : "e57442",
      );
    }
    box(a, y + 1, w, 2, "b87948");
    box(a + 5, y + 7, 5, 7, ink);
    box(a + 5, y + 8, 4, 4, "ffd669");
    box(a + w - 8, y + 6, 6, 14, "765039");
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
  box(181, 78, 46, 3, "699943");
  flush();
  bird.forEach((row, i) =>
    [...row].forEach((c, j) => {
      if (c !== " ")
        box(
          177 + j * 3,
          20 + i * 3,
          3,
          3,
          {
            R: "8b402d",
            r: "ed5433",
            I: ink,
            w: "fffbe8",
            s: "f4d29a",
            o: "d77c2a",
            y: "ffbf35",
          }[c],
        );
    }),
  );
  flush();
  for (const x of [4, 17, 26, 65, 80, 112, 125, 237, 249, 264, 273, 302, 312]) {
    const y = 77 + random(10);
    box(x, y, 1, 5, "438354");
    box(x - 2, y - 1, 5, 2, white);
    box(x - 1, y - 2, 3, 4, white);
    box(x, y - 1, 1, 2, "fb9c42");
  }
  flush();
  return layers;
}
const art = landscape();
export function Farm({ config = {}, booting = false }) {
  return (
    <>
      <header className="farm">
        <svg
          aria-hidden="true"
          viewBox="0 0 320 90"
          preserveAspectRatio="xMidYMid slice"
          shapeRendering="crispEdges"
        >
          {art}
        </svg>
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
body{background-color:#fcf4d8;background-image:linear-gradient(#b5975812 1px,transparent 1px),linear-gradient(90deg,#b5975812 1px,transparent 1px);background-size:22px 22px;color:#283e35}main{max-width:900px;padding:6px 16px 100px}main header.farm{isolation:isolate;position:relative;min-height:clamp(164px,25vw,240px);display:flex;align-items:center;padding:18px 5%;border:3px solid #284b40;margin:12px 0 18px}header.farm svg{position:absolute;inset:0;width:100%;height:100%;max-width:none;z-index:-1;float:none}header.farm div{width:53%;overflow-wrap:anywhere;color:#173f39;text-shadow:1px 2px #fffee9}header.farm b{font-size:13px}header.farm h1{font-size:clamp(28px,6vw,54px);font-weight:1000;margin:0;line-height:1.4;letter-spacing:.05em;text-shadow:2px 3px #fffde4}header.farm span{font-size:clamp(12px,2vw,18px);font-weight:700}
article,section,dialog,header,button{border-radius:10px}article,section{background:#fffdf0;padding:clamp(14px,3vw,22px)}button{transition:transform .1s;font-size:15px;min-height:40px}button:active{transform:translate(1px,2px);box-shadow:none}button:hover{filter:brightness(.97)}button.on{background:#216453}input[type=checkbox]{accent-color:#306d55;width:17px;height:17px;vertical-align:middle}
.strip,.notice{background:#f9df94;border:2px solid #344b39;box-shadow:3px 4px #193b34;padding:10px 14px;margin:12px 0;border-radius:11px}.strip{background:#245749;color:#fffbe6;display:flex;gap:12px;align-items:center;overflow:hidden;padding:13px 16px;min-height:54px}.strip strong{white-space:nowrap;color:#ffe299;font-size:16px;padding:3px 10px;border-radius:7px;background:#ffffff1c;letter-spacing:.5px;flex-shrink:0}.strip .strip-viewport{overflow:hidden;flex:1;min-width:0;position:relative;contain:layout style paint}.strip .strip-viewport.static{overflow-x:auto;scrollbar-width:thin}.strip .strip-track{display:flex;align-items:center;width:max-content;white-space:nowrap;will-change:transform}.strip .strip-slot{display:inline-flex;align-items:center;flex-shrink:0;padding-right:44px}.strip .strip-item{background:transparent;border:none;box-shadow:none;margin:0;min-height:0;color:#fffbe6;display:inline-flex;align-items:center;font-size:17px;font-weight:600;letter-spacing:.3px;line-height:1.4;cursor:pointer;border-radius:6px;padding:2px 7px;white-space:nowrap;transition:background .15s}.strip .strip-item:hover,.strip .strip-item:focus-visible{background:#ffffff24;text-decoration:underline;text-underline-offset:4px;filter:none;outline:2px solid #ffe299;outline-offset:1px}.strip .strip-item:active{transform:none}.strip .strip-ctrl{color:#193b34;flex-shrink:0;box-shadow:none;margin:0;padding:5px 12px;min-height:32px;font-size:13px}
.demo{background:#fff9df}.demo p{font-size:14px}.demo .quick{display:block;width:100%;margin:10px 0;background:#ffd357}.mini{display:flex;flex-wrap:wrap;gap:5px}.mini button{margin:1px;font-size:14px;padding:5px 8px}nav{gap:4px;margin:8px 0}nav button{margin:1px;padding:8px 10px}summary{list-style-position:inside}details{margin-top:12px;border-top:1px dashed #acb19c}.letter{margin:10px 0;background:#f3f2dc;border-radius:8px;padding:12px;white-space:pre-wrap}.pinned{background:#ffe4b8}.letter button{min-height:32px;padding:4px 8px;font-size:13px}
.honor{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 0;border-bottom:1px dashed #b9b991}.toast{margin:10px 0;cursor:pointer}.notice{white-space:pre-wrap}.timer{color:#a34b2b}dialog{max-height:80vh;overflow:auto}h3{font-size:17px}small{line-height:1.7}.invitation{padding:14px 0;display:flex;justify-content:space-between;align-items:center;gap:8px}.invitation b{font-size:17px}.invitation button{flex-shrink:0}
@media(max-width:550px){main{padding:4px 12px 100px}header.farm svg{width:142%;left:-22%}header.farm div{width:56%}header.farm b{font-size:12px}body{font-size:15px}nav button{font-size:14px}header.farm h1{font-size:clamp(24px,8vw,35px)}.row small{max-width:100%}}
header.farm span{display:inline-block;background:#fff9e4e8;border-radius:4px;padding:1px 6px;margin-top:5px;max-width:100%;overflow-wrap:anywhere}header.farm h1{font-size:clamp(26px,5vw,48px)}.short{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 12px;flex-wrap:wrap}.short details{border:none;margin:0}.short details[open]{width:100%}.short .row{gap:6px}.short b{font-size:13px}.short button{font-size:13px;padding:3px 7px;min-height:32px}.short summary{font-size:14px;margin:0}.short details[open] summary{margin-bottom:10px}
@media(max-width:550px){header.farm div{width:59%}header.farm h1{font-size:clamp(21px,7.7vw,36px)}.short{padding:6px 9px}.short b{font-size:12px}.short summary{font-size:13px}.toast{font-size:14px}main header.farm{height:auto;min-height:155px;padding-block:18px}}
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
.answer-list{margin:10px 0;padding-left:20px;max-height:50dvh;overflow-y:auto;overscroll-behavior:contain}
.answer-list li{margin:6px 0;padding:6px 10px;background:#f5f2dc;border-radius:7px}
.filters{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}
.filters button{margin:0;padding:5px 11px;min-height:34px;font-size:14px}
.subnav{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 14px}
.subnav button{margin:0;flex:1;min-width:110px}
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
`;
