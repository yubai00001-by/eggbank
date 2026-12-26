import { Player } from "./community.jsx";
export const metadata = { title: "激荡银行 · 抽奖大厅" };
export default function Layout({ children }) {
  return (
    <html lang="zh-CN">
      <body style={{ margin: 0 }}>
        {children}
        <Player />
      </body>
    </html>
  );
}
