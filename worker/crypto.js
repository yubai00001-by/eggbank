const enc = new TextEncoder(),
  bytes = (s) => enc.encode(s);
export const pack = (b) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const unpack = (s) =>
  Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
export const nonce = (n = 32) =>
  pack(crypto.getRandomValues(new Uint8Array(n)));
const keyCache = new Map();
const importK = async (secret, alg, use) => {
  const algName = typeof alg === "string" ? alg : alg.name;
  const cacheKey = `${algName}:${use}:${secret}`;
  let k = keyCache.get(cacheKey);
  if (k) return k;
  const raw = unpack(secret);
  if (raw.length !== 32) throw Error("config");
  k = await crypto.subtle.importKey("raw", raw, alg, false, [use]);
  if (keyCache.size >= 64) keyCache.clear();
  keyCache.set(cacheKey, k);
  return k;
};
const mac = { name: "HMAC", hash: "SHA-256" };
export async function tag(secret, value) {
  return pack(
    await crypto.subtle.sign(
      "HMAC",
      await importK(secret, mac, "sign"),
      bytes(value),
    ),
  );
}
export async function verifyTag(secret, value, sig) {
  if (typeof sig !== "string" || sig.length < 32 || sig.length > 128)
    return false;
  try {
    return await crypto.subtle.verify(
      "HMAC",
      await importK(secret, mac, "verify"),
      unpack(sig),
      bytes(value),
    );
  } catch {
    return false;
  }
}
export async function seal(secret, value, context) {
  const iv = nonce(12);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: unpack(iv), additionalData: bytes(context) },
    await importK(secret, "AES-GCM", "encrypt"),
    bytes(value),
  );
  return iv + "." + pack(ct);
}
export async function open(secret, value, context) {
  const [iv, ct] = value.split(".");
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unpack(iv), additionalData: bytes(context) },
      await importK(secret, "AES-GCM", "decrypt"),
      unpack(ct),
    ),
  );
}
export async function sign(e, sid) {
  const value = await seal(e.SESSION_ENCRYPTION_SECRET, sid, "bank-session");
  return value + "." + (await tag(e.SESSION_SIGNING_SECRET, value));
}
export async function verify(e, cookie) {
  const [iv, ct, sig, ...extra] = cookie.split("."),
    value = iv + "." + ct;
  if (
    extra.length ||
    !sig ||
    !(await crypto.subtle.verify(
      "HMAC",
      await importK(e.SESSION_SIGNING_SECRET, mac, "verify"),
      unpack(sig),
      bytes(value),
    ))
  )
    throw Error("invalid");
  return open(e.SESSION_ENCRYPTION_SECRET, value, "bank-session");
}
function key(e, v) {
  return v === Number(e.KEY_VERSION)
    ? e.KEY_ENCRYPTION_SECRET
    : JSON.parse(e.OLD_KEYS_JSON || "{}")[v];
}
export async function wrap(e, id, donor, plain, fpSalt = "") {
  const v = Number(e.KEY_VERSION);
  if (!Number.isSafeInteger(v) || v < 1 || !plain.trim())
    throw Error("invalid");
  const [iv, ciphertext] = (
    await seal(key(e, v), plain.trim(), JSON.stringify([id, donor, v]))
  ).split(".");
  return {
    id,
    donor,
    iv,
    ciphertext,
    key_version: v,
    fingerprint: await tag(
      e.KEY_FINGERPRINT_SECRET,
      plain.trim().split("\n")[0] + (fpSalt ? "#" + fpSalt : ""),
    ),
  };
}
export async function unwrap(e, a) {
  return open(
    key(e, a.key_version),
    a.iv + "." + a.ciphertext,
    JSON.stringify([a.id, a.donor, a.key_version]),
  );
}
export async function rotate(e, id) {
  const a = await e.DB.prepare("SELECT * FROM vault WHERE id=?")
    .bind(id)
    .first();
  if (!a || a.key_version >= Number(e.KEY_VERSION)) return false;
  const plain = await unwrap(e, a);
  const b = await wrap(e, id, a.donor, plain);
  if ((await unwrap(e, b)) !== plain) throw Error("check");
  return (
    (
      await e.DB.prepare(
        "UPDATE vault SET ciphertext=?,iv=?,key_version=? WHERE id=? AND key_version=? AND iv=?",
      )
        .bind(b.ciphertext, b.iv, b.key_version, id, a.key_version, a.iv)
        .run()
    ).meta.changes === 1
  );
}
