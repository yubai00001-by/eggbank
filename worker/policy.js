export const defaults = {
  cooldownMinutes: 60,
  daily: 2,
  flash: 2,
  normal: 4,
  tea: 300,
};
export const day = (t) => Math.floor((t + 28800000) / 86400000);
export function eligible(t, last, today, minutes = 60) {
  return today < 2 && (last == null || t - last >= minutes * 60000);
}
export const pool = (h) =>
  h == null ? "normal" : h <= 3 ? "flash" : h >= 20 ? "tea" : "normal";
export function permissions(e, id, roles) {
  const has = (str, input) =>
    String(str || "")
      .split(",")
      .map((x) => x.trim())
      .some((x) => x && input.includes(x));
  const donor = has(e.DONOR_ROLE_IDS, roles),
    member = has(e.REQUIRED_ROLE_IDS, roles),
    isAdmin = has(e.ADMIN_DISCORD_IDS, [id]);
  return {
    member,
    donor: donor || isAdmin,
    admin: isAdmin,
    sponsor: (member || donor || isAdmin) && has(e.SPONSOR_DISCORD_IDS, [id]),
  };
}
export const canJoin = (user, donor) => user.member && user.uid !== donor;
export async function alert(e, type, send = fetch) {
  const labels = {
    blocked: "队首结算阻塞",
    half: "冻结已满 30 分钟",
    day: "冻结已满 24 小时",
  };
  if (!Object.hasOwn(labels, type) || !e.DISCORD_WEBHOOK_URL) return false;
  const url = new URL(e.DISCORD_WEBHOOK_URL);
  if (
    url.origin !== "https://discord.com" ||
    !url.pathname.startsWith("/api/webhooks/")
  )
    return false;
  return (
    await send(url, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: "激荡银行 · " + labels[type] + "，请到管理台核对。",
        allowed_mentions: { parse: [] },
      }),
    })
  ).ok;
}
