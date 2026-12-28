import { build } from "vite";
import { writeFileSync } from "node:fs";
const result = await build({
  configFile: false,
  mode: "offline",
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    write: false,
    lib: { entry: "preview/demo.jsx", name: "BankOffline", formats: ["iife"] },
    minify: true,
  },
});
const js = (Array.isArray(result) ? result[0] : result).output.find(
  (x) => x.type === "chunk",
).code;
const themeBoot =
  'try{var t=localStorage.getItem("bank-theme"),d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme:dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}';
writeFileSync(
  "Bank-Demo.html",
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src blob:; img-src data:; form-action 'none'"><title>激荡银行 · 离线体验</title><script>${themeBoot}</script><style>html[data-theme="dark"]{color-scheme:dark;background:#131b19}html[data-theme="dark"] body{background:#131b19;color:#edf2e6}</style></head><body><div id="app">请用支持 JavaScript 的浏览器打开此文件。</div><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`,
);
