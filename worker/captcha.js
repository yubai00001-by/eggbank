// Self-hosted Spirit-Sigil Jigsaw Slider Captcha (inspired by spirit-captcha)
// Zero third-party SDK: 3-slot equal-energy puzzle + biometric trajectory validation + single-use pass_token.
import { nonce, tag } from "./crypto.js";
import { fail } from "./discord.js";

const WIDTH = 320;
const HEIGHT = 150;
const PIECE_SIZE = 54;
const TOLERANCE_PX = 10;
const CHALLENGE_TTL_MS = 120 * 1000;
const PASS_TOKEN_TTL_MS = 180 * 1000;
const HASH_SALT = "spirit-bank-v1::";

// Single-use challenges & pass tokens live in D1 (table captcha_state) so that a
// request landing on a different Worker isolate than the one that issued the
// challenge still validates. Only HMAC digests are stored, never raw tokens.
const challengeDigest = (e, challengeId) =>
  tag(e.SESSION_SIGNING_SECRET, "spirit:challenge:" + challengeId);
const passDigest = (e, rawToken, subject) =>
  tag(e.SESSION_SIGNING_SECRET, "spirit:" + rawToken + ":" + subject);

// 5 distinct high-contrast geometric/farm sigils (in 0..54 coordinate box)
const SIGILS = [
  {
    name: "star",
    path: "M27 7 L32.5 19.5 L46 21 L35.8 30 L38.6 43.5 L27 36.5 L15.4 43.5 L18.2 30 L8 21 L21.5 19.5 Z",
  },
  {
    name: "moon",
    path: "M33 9 A18 18 0 1 0 33 45 A13.5 13.5 0 1 1 33 9 Z",
  },
  {
    name: "diamond",
    path: "M27 7 L45 27 L27 47 L9 27 Z M27 16 L18 27 L27 38 L36 27 Z",
  },
  {
    name: "triangle",
    path: "M27 8 L46 43 L8 43 Z M27 19 L17 37 L37 37 Z",
  },
  {
    name: "cross",
    path: "M21 8 H33 V21 H46 V33 H33 V46 H21 V33 H8 V21 H21 Z",
  },
];

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function toDataUri(svg) {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

// Bit-exact 64-bit proof hash matching frontend (FNV-1a 32-bit dual lane)
export function computeProof(challengeId, x, durationMs, trailLen) {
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

function renderPuzzleSvgs(slots, targetIdx, pieceY) {
  // Warm Stardew retro meadow/parchment background with procedural waves & subtle noise
  const waveY1 = randInt(32, 58);
  const waveY2 = randInt(86, 118);
  const hueShift = randInt(-8, 8);
  const decors = [];
  for (let i = 0; i < 14; i++) {
    const cx = randInt(10, WIDTH - 10);
    const cy = randInt(10, HEIGHT - 10);
    const r = randInt(2, 5);
    decors.push(
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#245749" opacity="${(0.08 + Math.random() * 0.1).toFixed(2)}"/>`,
    );
  }
  for (let i = 0; i < 6; i++) {
    const x1 = randInt(0, WIDTH);
    const y1 = randInt(0, HEIGHT);
    const x2 = randInt(0, WIDTH);
    const y2 = randInt(0, HEIGHT);
    decors.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#193b34" stroke-width="1" opacity="0.1"/>`,
    );
  }

  // Render 3 equal-energy carved slots (1 true target + 2 decoys)
  const slotMarkup = slots
    .map((slot) => {
      const sig = SIGILS[slot.sigil];
      const rot = slot.rot;
      return `<g transform="translate(${slot.x},${pieceY}) rotate(${rot} 27 27)">
        <rect x="2" y="2" width="50" height="50" rx="10" fill="#173a31" fill-opacity="0.72" stroke="#193b34" stroke-width="2"/>
        <rect x="4" y="4" width="46" height="46" rx="8" fill="none" stroke="#fff8d9" stroke-opacity="0.22" stroke-width="1.2"/>
        <path d="${sig.path}" fill="#ffe28a" fill-opacity="0.88" fill-rule="evenodd" stroke="#193b34" stroke-width="1.6"/>
      </g>`;
    })
    .join("");

  const bgSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="hsl(${172 + hueShift},42%,82%)"/>
        <stop offset="55%" stop-color="#eaf5df"/>
        <stop offset="100%" stop-color="#fcf0c8"/>
      </linearGradient>
    </defs>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>
    <path d="M0 ${waveY1} Q80 ${waveY1 - 18} 160 ${waveY1} T320 ${waveY1} V${HEIGHT} H0 Z" fill="#9bd3bc" opacity="0.35"/>
    <path d="M0 ${waveY2} Q90 ${waveY2 + 16} 180 ${waveY2} T320 ${waveY2} V${HEIGHT} H0 Z" fill="#f3d88b" opacity="0.4"/>
    ${decors.join("")}
    ${slotMarkup}
  </svg>`;

  const target = slots[targetIdx];
  const targetSig = SIGILS[target.sigil];
  const pieceSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PIECE_SIZE}" height="${PIECE_SIZE}" viewBox="0 0 ${PIECE_SIZE} ${PIECE_SIZE}">
    <g transform="rotate(${target.rot} 27 27)">
      <rect x="2" y="2" width="50" height="50" rx="10" fill="#216453" stroke="#193b34" stroke-width="2.4"/>
      <rect x="5" y="5" width="44" height="44" rx="7" fill="none" stroke="#ffd968" stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="3 2"/>
      <path d="${targetSig.path}" fill="#ffd968" fill-rule="evenodd" stroke="#193b34" stroke-width="1.6"/>
    </g>
  </svg>`;

  return { bg_url: toDataUri(bgSvg), piece_url: toDataUri(pieceSvg) };
}

export async function issueCaptcha(e, subject) {
  const now = Date.now();
  await e.DB.prepare("DELETE FROM captcha_state WHERE until<=?")
    .bind(now)
    .run();

  // Pick 3 well-separated horizontal slot positions within [68, WIDTH - PIECE_SIZE - 12]
  const minX = 68;
  const maxX = WIDTH - PIECE_SIZE - 12; // 254
  const span = Math.floor((maxX - minX) / 3); // ~62
  const xs = shuffle([
    randInt(minX, minX + Math.max(4, span - 14)),
    randInt(minX + span + 4, minX + 2 * span - 12),
    randInt(minX + 2 * span + 4, maxX),
  ]);
  const sigilIds = shuffle([0, 1, 2, 3, 4]).slice(0, 3);
  const slots = xs.map((x, i) => ({
    x,
    sigil: sigilIds[i],
    rot: randInt(-5, 5),
  }));
  const targetIdx = randInt(0, 2);
  const pieceY = randInt(24, HEIGHT - PIECE_SIZE - 24);
  const challengeId = nonce(16);
  const { bg_url, piece_url } = renderPuzzleSvgs(slots, targetIdx, pieceY);

  await e.DB.prepare(
    "INSERT INTO captcha_state(digest,kind,subject,target_x,until) VALUES(?,?,?,?,?)",
  )
    .bind(
      await challengeDigest(e, challengeId),
      "challenge",
      subject,
      slots[targetIdx].x,
      now + CHALLENGE_TTL_MS,
    )
    .run();

  return {
    challenge_id: challengeId,
    bg_url,
    piece_url,
    piece_y: pieceY,
    width: WIDTH,
    height: HEIGHT,
    piece_size: PIECE_SIZE,
    expires_in_ms: CHALLENGE_TTL_MS,
  };
}

function validateTrajectory(input, challengeId, targetX) {
  if (input.trusted === false) return { ok: false, reason: "请使用真实鼠标或触屏拖动" };
  if (input.webdriver || (typeof input.automation === "string" && input.automation.trim()))
    return { ok: false, reason: "检测到自动化环境，验证未通过" };

  const x = Number(input.x);
  const durationMs = Number(input.duration_ms);
  const trail = Array.isArray(input.trail) ? input.trail : [];
  if (!Number.isFinite(x) || x < 0 || x > WIDTH)
    return { ok: false, reason: "滑块位置异常" };
  if (!Number.isFinite(durationMs) || durationMs < 120 || durationMs > 45000)
    return { ok: false, reason: "拖动速度异常，请重新拖动" };
  if (trail.length < 4 || trail.length > 400)
    return { ok: false, reason: "拖动轨迹过短，请平滑拖动" };
  for (const pt of trail) {
    if (
      !pt ||
      typeof pt !== "object" ||
      !Number.isFinite(pt.x) ||
      !Number.isFinite(pt.t)
    )
      return { ok: false, reason: "拖动轨迹异常，请重新尝试" };
  }

  const expectedProof = computeProof(challengeId, x, durationMs, trail.length);
  if (String(input.proof || "").trim() !== expectedProof)
    return { ok: false, reason: "校验签名不匹配，请重试" };

  if (Math.abs(x - targetX) > TOLERANCE_PX)
    return { ok: false, reason: "未对准相同图案的凹槽，请重试" };

  const first = trail[0];
  const last = trail[trail.length - 1];
  if (first.x > 42 || Math.abs(last.x - x) > 22)
    return { ok: false, reason: "轨迹起止点异常，请重新拖动" };

  const totalSpan = last.t - first.t;
  if (totalSpan < 90)
    return { ok: false, reason: "拖动过快，请重新拖动" };

  const totalDist = Math.max(18, Math.abs(last.x - first.x));
  let distinctX = 0;
  let prevDistinctX = -999;
  const speeds = [];

  for (let i = 0; i < trail.length; i++) {
    const pt = trail[i];
    if (i > 0) {
      const prev = trail[i - 1];
      const dt = pt.t - prev.t;
      if (dt < 0) return { ok: false, reason: "轨迹时间戳异常" };
      const dx = Math.abs(pt.x - prev.x);
      if (dt <= 24 && dx > totalDist * 0.72)
        return { ok: false, reason: "检测到瞬移拖动，请重新尝试" };
      if (dt >= 8 && dx >= 0.3) speeds.push(dx / dt);
    }
    if (Math.abs(pt.x - prevDistinctX) >= 1.5) {
      distinctX++;
      prevDistinctX = pt.x;
    }
  }
  if (distinctX < 4) return { ok: false, reason: "拖动轨迹异常，请重新尝试" };

  // Biometric speed variance check (reject constant-velocity bot loops)
  if (speeds.length >= 6) {
    const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
    if (mean > 0) {
      const variance =
        speeds.reduce((a, v) => a + (v - mean) * (v - mean), 0) / speeds.length;
      const cv = Math.sqrt(variance) / mean;
      if (cv < 0.065)
        return { ok: false, reason: "轨迹过于机械匀速，请自然拖动" };
    }
  }
  return { ok: true };
}

export async function verifyCaptcha(e, subject, input) {
  const now = Date.now();
  const cid = typeof input?.challenge_id === "string" ? input.challenge_id.trim() : "";
  // Always consume challenge on first attempt (anti-binary-search).
  const rec = cid
    ? await e.DB.prepare(
        "DELETE FROM captcha_state WHERE digest=? AND kind='challenge' RETURNING subject,target_x,until",
      )
        .bind(await challengeDigest(e, cid))
        .first()
    : null;
  if (!rec || rec.until <= now || rec.subject !== subject) {
    return {
      verified: false,
      message: "拼图已过期，请刷新重试",
    };
  }
  const check = validateTrajectory(input, cid, rec.target_x);
  if (!check.ok) {
    return {
      verified: false,
      message: check.reason,
    };
  }
  const rawToken = nonce(24);
  const digest = await passDigest(e, rawToken, subject);
  await e.DB.prepare(
    "INSERT INTO captcha_state(digest,kind,subject,target_x,until) VALUES(?,?,?,NULL,?)",
  )
    .bind(digest, "pass", subject, now + PASS_TOKEN_TTL_MS)
    .run();
  return {
    verified: true,
    pass_token: rawToken,
    expires_in_ms: PASS_TOKEN_TTL_MS,
    message: "验证通过",
  };
}

export async function consumeCaptchaToken(e, subject, tokenStr) {
  const now = Date.now();
  const raw = typeof tokenStr === "string" ? tokenStr.trim() : "";
  if (!raw) return false;
  const rec = await e.DB.prepare(
    "DELETE FROM captcha_state WHERE digest=? AND kind='pass' RETURNING until",
  )
    .bind(await passDigest(e, raw, subject))
    .first();
  return !!rec && rec.until > now;
}
