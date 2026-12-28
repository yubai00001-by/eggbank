export class Stop extends Error {
  constructor(status, message, retry) {
    super(message);
    this.status = status;
    this.retry = retry;
  }
}
export const fail = (...a) => {
  throw new Stop(...a);
};
export async function discord(
  path,
  init,
  send = fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
) {
  for (let i = 0; i < 3; i++) {
    const r = await send("https://discord.com/api/v10/" + path, {
      ...init,
      signal: AbortSignal.timeout(5000),
      redirect: "manual",
    });
    if (r.status === 429) {
      const a = await r.json().catch(() => ({}));
      const sec =
        Math.max(
          Number(r.headers.get("Retry-After") || 0),
          Number(a.retry_after || 0),
        ) || 1;
      if (i === 2 || sec > 2)
        fail(429, "Discord 繁忙，请稍后重试", Math.ceil(sec));
      await sleep(sec * 1000 + 50 + Math.random() * 100);
      continue;
    }
    if (r.status === 404 && path.endsWith("/member")) return { roles: [] };
    if (r.status === 401 || r.status === 400) fail(401, "请重新登录");
    if (!r.ok) fail(503, "Discord 暂不可用");
    return r.json();
  }
}
export const token = (e, args, send) =>
  discord(
    "oauth2/token",
    {
      method: "POST",
      body: new URLSearchParams({
        client_id: e.DISCORD_CLIENT_ID,
        client_secret: e.DISCORD_CLIENT_SECRET,
        ...args,
      }),
    },
    send,
  );
export const headers = (t) => ({
  headers: { Authorization: "Bearer " + t.access_token },
});
export function extractDiscordIdentity(user, nick = "") {
  if (!user?.username) return null;
  const cleanNick = typeof nick === "string" ? nick.trim().slice(0, 40) : "";
  return {
    name: user.global_name || user.username,
    username: user.username,
    ...(cleanNick ? { nick: cleanNick } : {}),
    avatar: discordAvatar(user),
  };
}
export async function member(e, id, t, send) {
  const m = await discord(
    "users/@me/guilds/" + e.REQUIRED_GUILD_ID + "/member",
    headers(t),
    send,
  );
  if ((m.user && m.user.id !== id) || !Array.isArray(m.roles))
    fail(503, "成员信息异常");
  const roles = m.pending ? [] : m.roles;
  const profile = extractDiscordIdentity(m.user, m.nick);
  if (profile) roles.profile = profile;
  return roles;
}
export function defaultDiscordAvatar(uid, discriminator) {
  if (
    typeof discriminator === "string" &&
    discriminator !== "0" &&
    /^\d+$/.test(discriminator)
  ) {
    return (
      "https://cdn.discordapp.com/embed/avatars/" +
      (Number(discriminator) % 5) +
      ".png"
    );
  }
  if (typeof uid === "string" && /^\d+$/.test(uid)) {
    try {
      const idx = Number((BigInt(uid) >> 22n) % 6n);
      return "https://cdn.discordapp.com/embed/avatars/" + idx + ".png";
    } catch {}
  }
  return null;
}
export function discordAvatar(user) {
  if (!user?.id) return null;
  if (user.avatar && /^[a-z0-9_]+$/i.test(user.avatar)) {
    return (
      "https://cdn.discordapp.com/avatars/" +
      user.id +
      "/" +
      user.avatar +
      ".png"
    );
  }
  return defaultDiscordAvatar(user.id, user.discriminator);
}
