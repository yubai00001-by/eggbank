// Test-only helper: solve the Spirit-Sigil captcha the way a human would,
// by matching the piece's sigil path against the three slots in the background
// SVG, then synthesising a plausible (non-constant-velocity) drag trajectory.
import { computeProof } from "../../worker/captcha.js";

const decodeDataUri = (url) =>
  decodeURIComponent(url.slice(url.indexOf(",") + 1));

export function solveSlotX(challenge) {
  const bg = decodeDataUri(challenge.bg_url);
  const piece = decodeDataUri(challenge.piece_url);
  const piecePath = (piece.match(/<path d="([^"]+)"/) || [])[1];
  if (!piecePath) throw new Error("piece svg has no sigil path");
  const slotRe =
    /<g transform="translate\(([\d.]+),[\d.]+\) rotate\([-\d.]+ 27 27\)">[\s\S]*?<path d="([^"]+)"/g;
  let match;
  let targetX = null;
  while ((match = slotRe.exec(bg))) {
    if (match[2] === piecePath) targetX = Number(match[1]);
  }
  if (targetX === null) throw new Error("no slot matches the piece sigil");
  return targetX;
}

export function captchaPayload(challenge) {
  const x = solveSlotX(challenge);
  const durationMs = 420;
  const fractions = [0, 0.05, 0.12, 0.21, 0.33, 0.46, 0.61, 0.76, 0.9, 1];
  const times = [0, 45, 80, 110, 170, 200, 260, 310, 360, 420];
  const trail = fractions.map((f, i) => ({
    x: Math.round(f * x * 10) / 10,
    y: 30,
    t: times[i],
  }));
  trail[trail.length - 1].x = x;
  return {
    challenge_id: challenge.challenge_id,
    x,
    duration_ms: durationMs,
    trail,
    trusted: true,
    webdriver: false,
    automation: "",
    proof: computeProof(challenge.challenge_id, x, durationMs, trail.length),
  };
}
