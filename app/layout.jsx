import { Player } from "./community.jsx";
export const metadata = { title: "激荡银行 · 抽奖大厅" };
const THEME_BOOT =
  'try{var t=localStorage.getItem("bank-theme"),d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme:dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}';
export default function Layout({ children }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        <style>{`html[data-theme="dark"]{color-scheme:dark;background:#131b19}html[data-theme="dark"] body{background:#131b19;color:#edf2e6}`}</style>
      </head>
      <body style={{ margin: 0 }}>
        {children}
        <Player />
      </body>
    </html>
  );
}
