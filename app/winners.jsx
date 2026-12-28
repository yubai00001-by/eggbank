"use client";
import React, { useState, useMemo, useId } from "react";

const COLLAPSE_LIMIT = 18;

const FALLBACK_TONES = [
  { bg: "#fff3c4", fg: "#754815" },
  { bg: "#d7f0fa", fg: "#1b556d" },
  { bg: "#d7f2df", fg: "#19573d" },
  { bg: "#fde2cf", fg: "#7c3917" },
  { bg: "#eadff8", fg: "#512f79" },
];

function hashStr(s) {
  let h = 2166136261;
  const str = String(s || "");
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hashTone(seedStr) {
  return FALLBACK_TONES[hashStr(seedStr) % FALLBACK_TONES.length];
}

function firstGlyph(name) {
  const clean = String(name || "").trim();
  if (!clean) return "蛋";
  return Array.from(clean)[0].toUpperCase();
}

function WinnerAvatar({ src, uid, name, slot, size = 34, className = "" }) {
  const [imgSrc, setImgSrc] = useState(src || "");
  const [triedDefault, setTriedDefault] = useState(false);

  React.useEffect(() => {
    setImgSrc(src || "");
    setTriedDefault(false);
  }, [src, uid]);

  if (imgSrc) {
    return (
      <img
        src={imgSrc}
        width={size}
        height={size}
        alt=""
        referrerPolicy="no-referrer"
        className={"winner-av " + className}
        onError={() => {
          if (!triedDefault && uid && /^\d+$/.test(String(uid))) {
            try {
              const idx = Number((BigInt(uid) >> 22n) % 6n);
              const fallbackUrl =
                "https://cdn.discordapp.com/embed/avatars/" + idx + ".png";
              setTriedDefault(true);
              if (fallbackUrl !== imgSrc) {
                setImgSrc(fallbackUrl);
                return;
              }
            } catch {}
          }
          setImgSrc("");
        }}
      />
    );
  }

  const tone = hashTone((name || "") + ":" + (slot || 0));
  return (
    <span
      aria-hidden="true"
      className={"winner-av winner-av-fb " + className}
      style={{
        backgroundColor: tone.bg,
        color: tone.fg,
        fontSize: Math.max(11, Math.round(size * 0.44)),
      }}
    >
      {firstGlyph(name)}
    </span>
  );
}

function buildWinnerTooltip(w, { own, staff, isTea }) {
  const parts = [];
  const label =
    staff &&
    w.username &&
    w.username.toLowerCase() !== String(w.name || "").toLowerCase()
      ? `${w.name || "成员"} (@${w.username})`
      : w.name || "社区成员";
  parts.push(label);
  if (w.mine) parts.push("我");
  if (isTea && own && w.myEgg) parts.push("抽中你投的蛋");
  if (own || staff) {
    parts.push(w.claimed ? "已领取" : "待领取");
    if (w.reheated) parts.push("已回锅");
    if (w.feedback === "ok") parts.push("反馈可用");
    else if (w.feedback === "invalid") parts.push("反馈失效");
  }
  return parts.join(" · ");
}

function makeRng(seed) {
  let s = (seed >>> 0) || 1337;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function splitClutchRows(total) {
  if (total <= 4) return [total];
  if (total === 5) return [3, 2];
  if (total === 6) return [3, 3];
  if (total === 7) return [4, 3];
  if (total === 8) return [4, 4];
  if (total === 9) return [5, 4];
  if (total === 10) return [5, 5];
  if (total === 11) return [4, 4, 3];
  if (total === 12) return [4, 5, 3];
  const maxCols = 6;
  const rowsCount = Math.ceil(total / maxCols);
  const base = Math.floor(total / rowsCount);
  const rem = total % rowsCount;
  const out = [];
  for (let r = 0; r < rowsCount; r++) {
    out.push(base + (r < rem ? 1 : 0));
  }
  return out;
}

const f1 = (n) => Math.round(n * 10) / 10;

// Procedural golden "馓子" (layered braided fan-skeins + U-turn fried loops + crisp straw wisps) chicken nest
function buildSanziNestLayout(count, hasMoreTile, seedKey) {
  const totalSlots = count + (hasMoreTile ? 1 : 0);
  const avSize = totalSlots <= 3 ? 42 : totalSlots <= 8 ? 38 : 34;
  const stepX = Math.round(avSize * 0.87);
  const stepY = Math.round(avSize * 0.68);
  const rowCounts = splitClutchRows(totalSlots);
  const numRows = rowCounts.length;
  const maxInRow = Math.max(...rowCounts, 1);

  const rawPts = [];
  const midRow = (numRows - 1) / 2;
  let globalIdx = 0;
  for (let r = 0; r < numRows; r++) {
    const cols = rowCounts[r];
    const stagger =
      numRows > 1 && r % 2 === 1 && cols === rowCounts[r - 1]
        ? stepX * 0.36
        : 0;
    const rowStart =
      -((cols - 1) * stepX) / 2 +
      stagger * 0.5 -
      (r % 2 === 0 && numRows > 1 && cols === maxInRow ? stagger * 0.25 : 0);
    for (let c = 0; c < cols; c++) {
      const x = rowStart + c * stepX;
      let y = (r - midRow) * stepY - 1.5;
      if (numRows === 1 && cols >= 3) {
        const norm = (c - (cols - 1) / 2) / ((cols - 1) / 2);
        y += (1 - norm * norm) * 4 - 1.5;
      }
      const tilts = [-5, 4, -2.5, 5, -3.5, 2.5, -4];
      rawPts.push({
        dx: x,
        dy: y,
        row: r,
        tilt: tilts[globalIdx % tilts.length],
      });
      globalIdx++;
    }
  }

  const decoEggs = [];
  if (totalSlots === 1) {
    decoEggs.push(
      { dx: -30, dy: 3, rot: -16, tone: "cream" },
      { dx: 29, dy: 4, rot: 14, tone: "tan" },
    );
  } else if (totalSlots === 2) {
    decoEggs.push({ dx: 0, dy: -12, rot: 7, tone: "cream", behind: true });
  }

  let minX = -24,
    maxX = 24,
    minY = -18,
    maxY = 18;
  for (const p of rawPts) {
    minX = Math.min(minX, p.dx - avSize * 0.5);
    maxX = Math.max(maxX, p.dx + avSize * 0.5);
    minY = Math.min(minY, p.dy - avSize * 0.5);
    maxY = Math.max(maxY, p.dy + avSize * 0.5);
  }
  for (const e of decoEggs) {
    minX = Math.min(minX, e.dx - 16);
    maxX = Math.max(maxX, e.dx + 16);
  }

  // Exact inner lip alignment so front straw rim always tucks ~16% of front-row chin!
  const rxIn = Math.max(48, (maxX - minX) / 2 + 11);
  const ryInTop = Math.max(27, -minY + 8);
  const ryInBot = Math.max(15, maxY - avSize * 0.16);
  const rimSide = 30;
  const rimTop = 22;
  const rimBot = 28;

  const rxOut = rxIn + rimSide;
  const ryOutTop = ryInTop + rimTop;
  const ryOutBot = ryInBot + rimBot;
  const marginX = 14;
  const marginTop = 12;
  const marginBot = 14;

  const stageW = Math.round((rxOut + marginX) * 2);
  const stageH = Math.round(ryOutTop + ryOutBot + marginTop + marginBot);
  const cx = stageW / 2;
  const cy = Math.round(marginTop + ryOutTop);

  const slots = rawPts.map((p) => ({
    x: cx + p.dx,
    y: cy + p.dy,
    row: p.row,
    tilt: p.tilt,
  }));
  const eggs = decoEggs.map((e) => ({
    ...e,
    x: cx + e.dx,
    y: cy + e.dy,
  }));

  const rand = makeRng(hashStr(seedKey + ":" + totalSlots));
  const ryInnerAt = (ang) => (Math.sin(ang) >= 0 ? ryInBot : ryInTop);
  const ryOuterAt = (ang) => (Math.sin(ang) >= 0 ? ryOutBot : ryOutTop);

  // t=0 is inner hollow edge, t=1 is outer rim edge
  const ptOnRing = (ang, t) => {
    const rx = rxIn + (rxOut - rxIn) * t;
    const ryi = ryInnerAt(ang);
    const ryo = ryOuterAt(ang);
    const ry = ryi + (ryo - ryi) * t;
    return [cx + Math.cos(ang) * rx, cy + Math.sin(ang) * ry];
  };

  const arcStrand = (a1, a2, t1, t2, bowExtra = 0) => {
    const [x1, y1] = ptOnRing(a1, t1);
    const [x2, y2] = ptOnRing(a2, t2);
    const aMid = (a1 + a2) / 2;
    const span = Math.abs(a2 - a1);
    const tMid = (t1 + t2) / 2;
    const bulge = 2 - Math.cos(span / 2);
    const rx = (rxIn + (rxOut - rxIn) * tMid) * bulge + bowExtra;
    const ryi = ryInnerAt(aMid);
    const ryo = ryOuterAt(aMid);
    const ry = (ryi + (ryo - ryi) * tMid) * bulge + bowExtra * 0.78;
    const qx = cx + Math.cos(aMid) * rx;
    const qy = cy + Math.sin(aMid) * ry;
    return `M${f1(x1)} ${f1(y1)}Q${f1(qx)} ${f1(qy)} ${f1(x2)} ${f1(y2)}`;
  };

  // Signature 馓子 U-turn folded loop around the outer rim
  const loopCmd = (aCenter, dir = 1, reachBoost = 0) => {
    const span = 0.28 + rand() * 0.22;
    const aStart = aCenter - span * dir;
    const aTip = aCenter + span * 0.56 * dir;
    const [x1, y1] = ptOnRing(aStart, 0.22 + rand() * 0.35);
    const [xt, yt] = ptOnRing(aTip, 1.02 + reachBoost + rand() * 0.12);
    const [x2, y2] = ptOnRing(
      aStart + span * 0.16 * dir,
      0.48 + rand() * 0.35,
    );
    const [qx1, qy1] = ptOnRing(aCenter, 1.08 + reachBoost + rand() * 0.1);
    const [qx2, qy2] = ptOnRing(aCenter + span * 0.24 * dir, 0.94);
    return `M${f1(x1)} ${f1(y1)}Q${f1(qx1)} ${f1(qy1)} ${f1(xt)} ${f1(yt)}Q${f1(qx2)} ${f1(qy2)} ${f1(x2)} ${f1(y2)}`;
  };

  const wispCmd = (ang) => {
    const [x1, y1] = ptOnRing(ang, 0.5 + rand() * 0.32);
    const dir = rand() > 0.5 ? 1 : -1;
    const aOut = ang + dir * (0.2 + rand() * 0.25);
    const [x2, y2] = ptOnRing(aOut, 1.08 + rand() * 0.17);
    const [qx, qy] = ptOnRing((ang + aOut) / 2, 0.96);
    return `M${f1(x1)} ${f1(y1)}Q${f1(qx)} ${f1(qy)} ${f1(x2)} ${f1(y2)}`;
  };

  // Build asymmetric closed ring/bowl base path & hollow path
  const sampleClosed = (tVal, steps = 40) => {
    const pts = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const [px, py] = ptOnRing(a, tVal);
      pts.push(`${i === 0 ? "M" : "L"}${f1(px)} ${f1(py)}`);
    }
    return pts.join("") + "Z";
  };
  const outerBowlPath = sampleClosed(0.95, 44);
  const innerHollowPath = sampleClosed(0.03, 40);

  // Solid front-lip crescent backing so front straw wall is 100% opaque over avatar chins
  const frontBackingPts = [];
  const fSteps = 24;
  for (let i = 0; i <= fSteps; i++) {
    const a = 0.04 * Math.PI + (i / fSteps) * 0.92 * Math.PI;
    const [px, py] = ptOnRing(a, 0.94);
    frontBackingPts.push(`${i === 0 ? "M" : "L"}${f1(px)} ${f1(py)}`);
  }
  for (let i = fSteps; i >= 0; i--) {
    const a = 0.04 * Math.PI + (i / fSteps) * 0.92 * Math.PI;
    // Taper inner edge up into side walls smoothly
    const taper = Math.sin(((i / fSteps) * Math.PI));
    const [px, py] = ptOnRing(a, 0.02 + (1 - taper) * 0.25);
    frontBackingPts.push(`L${f1(px)} ${f1(py)}`);
  }
  const frontCrescentPath = frontBackingPts.join("") + "Z";

  // 5 stroke passes: 0=dark roast outline, 1=toasted caramel, 2=ochre sanzi, 3=crispy gold sanzi, 4=wheat shine
  const backLayers = [[], [], [], [], []];
  const frontLayers = [[], [], [], [], []];
  const floorHay = [[], [], []];

  // Floor hay stalks inside the dark nest cavity (crisp & visible behind avatars!)
  for (let i = 0; i < 46; i++) {
    const a = rand() * Math.PI * 2;
    const rFrac = 0.16 + rand() * 0.72;
    const x0 = cx + Math.cos(a) * rxIn * rFrac;
    const y0 = cy + Math.sin(a) * ryInnerAt(a) * rFrac;
    const ang = a + Math.PI * 0.5 + (rand() - 0.5) * 1.15;
    const halfLen = 8 + rand() * 14;
    const x1 = x0 - Math.cos(ang) * halfLen;
    const y1 = y0 - Math.sin(ang) * halfLen * 0.62;
    const x2 = x0 + Math.cos(ang) * halfLen;
    const y2 = y0 + Math.sin(ang) * halfLen * 0.62;
    const qx = x0 + (rand() - 0.5) * 5;
    const qy = y0 + 2 + rand() * 3.5;
    floorHay[i < 18 ? 0 : i < 35 ? 1 : 2].push(
      `M${f1(x1)} ${f1(y1)}Q${f1(qx)} ${f1(qy)} ${f1(x2)} ${f1(y2)}`,
    );
  }

  // Structured overlapping 馓子 fan-skeins (一排排层叠缠绕的馓子扇股!) around the 360° ring
  const perimApprox = Math.PI * (rxOut + (ryOutTop + ryOutBot) * 0.5);
  const numSkeins = Math.max(14, Math.min(24, Math.round(perimApprox / 26)));
  for (let k = 0; k < numSkeins; k++) {
    const a0 = (k / numSkeins) * Math.PI * 2 + (rand() - 0.5) * 0.1;
    const dir = k % 2 === 0 ? 1 : -1;
    const arcSpan = 0.74 + rand() * 0.24;
    // 4 parallel-ish arched strands per skein, fanning from inner wall out to outer crest and back in
    for (let j = 0; j < 4; j++) {
      const a1 = a0 - arcSpan * 0.48 * dir + j * 0.045 * dir;
      const a2 = a0 + arcSpan * 0.52 * dir + j * 0.04 * dir;
      const tStart = 0.04 + j * 0.15 + rand() * 0.08;
      const tEnd = 0.14 + j * 0.16 + rand() * 0.08;
      const crestBow = 3.5 + j * 2.2 + rand() * 2.5;
      const cmd = arcStrand(a1, a2, tStart, tEnd, crestBow);
      // Dark under-outline + golden body so every skein pops crisply like fried 馓子!
      backLayers[0].push(cmd);
      backLayers[j === 0 ? 1 : j === 1 ? 2 : 3].push(cmd);
      if (j >= 2) backLayers[4].push(arcStrand(a1 + 0.05 * dir, a2 - 0.06 * dir, tStart + 0.03, tEnd + 0.03, crestBow));
    }
    // Folded U-turn loop at the tip of every skein
    const lp = loopCmd(a0 + 0.12 * dir, dir, (k % 3) * 0.03);
    backLayers[0].push(lp);
    backLayers[k % 2 === 0 ? 3 : 2].push(lp);
  }

  // Cross-weaving long binding strands + wild straw ends
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const span = (0.62 + rand() * 0.5) * (i % 2 === 0 ? 1 : -1);
    const cmd = arcStrand(a, a + span, 0.06 + rand() * 0.82, 0.12 + rand() * 0.84, (rand() - 0.4) * 4);
    backLayers[i % 3 === 0 ? 1 : i % 3 === 1 ? 2 : 3].push(cmd);
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    const w = wispCmd(a);
    backLayers[0].push(w);
    backLayers[i % 2 === 0 ? 3 : 2].push(w);
  }

  // Foreground braided 馓子 front lip (angles 0.05*PI .. 0.95*PI) overlapping bottom 16% of front avatars
  const frontSkeins = Math.max(7, Math.round(numSkeins * 0.48));
  for (let k = 0; k < frontSkeins; k++) {
    const frac = (k + 0.5) / frontSkeins;
    const a0 = 0.07 * Math.PI + frac * 0.86 * Math.PI + (rand() - 0.5) * 0.07;
    const dir = k % 2 === 0 ? 1 : -1;
    const halfSpan = 0.26 + rand() * 0.1;
    for (let j = 0; j < 4; j++) {
      const a1 = Math.max(0.01 * Math.PI, Math.min(0.99 * Math.PI, a0 - halfSpan * dir + j * 0.03 * dir));
      const a2 = Math.max(0.01 * Math.PI, Math.min(0.99 * Math.PI, a0 + halfSpan * dir + j * 0.03 * dir));
      const tStart = 0.04 + j * 0.18 + rand() * 0.07;
      const tEnd = 0.12 + j * 0.18 + rand() * 0.07;
      const crestBow = 2.5 + j * 1.9 + rand() * 2;
      const cmd = arcStrand(a1, a2, tStart, tEnd, crestBow);
      frontLayers[0].push(cmd);
      frontLayers[j === 0 ? 1 : j === 1 ? 2 : 3].push(cmd);
      if (j >= 2) {
        frontLayers[4].push(cmd);
      }
    }
    const lp = loopCmd(a0, dir, 0.02);
    frontLayers[0].push(lp);
    frontLayers[k % 2 === 0 ? 3 : 2].push(lp);
  }
  for (let i = 0; i < 12; i++) {
    const a = 0.08 * Math.PI + (i / 11) * 0.84 * Math.PI + (rand() - 0.5) * 0.08;
    const w = wispCmd(a);
    frontLayers[0].push(w);
    frontLayers[3].push(w);
  }

  return {
    stageW,
    stageH,
    cx,
    cy,
    rxOut,
    ryOutTop,
    ryOutBot,
    avSize,
    numRows,
    slots,
    eggs,
    outerBowlPath,
    innerHollowPath,
    frontCrescentPath,
    floorHayPaths: floorHay.map((arr) => arr.join("")),
    backPaths: backLayers.map((arr) => arr.join("")),
    frontPaths: frontLayers.map((arr) => arr.join("")),
  };
}

// Pass 0 is thick dark outline under-stroke, passes 1..3 are caramel/ochre/gold noodle bodies, pass 4 is fine fried highlight
const STROKE_WIDTHS = [4.2, 2.7, 2.4, 2.05, 1.05];
const STROKE_VARS = [
  "var(--sanzi-s1)",
  "var(--sanzi-s2)",
  "var(--sanzi-s3)",
  "var(--sanzi-s4)",
  "var(--sanzi-s5)",
];

function SanziNestView({
  shown,
  winners,
  hasOverflow,
  expanded,
  hiddenCount,
  setExpanded,
  showDetail,
  claimedCount,
  returnedCount,
  own,
  staff,
  isTea,
  onOpenUser,
}) {
  const [activeIdx, setActiveIdx] = useState(-1);
  const hasMoreTile = hasOverflow && !expanded;
  const seedKey = useMemo(
    () => shown.map((w) => (w.name || "") + (w.slot || "")).join("|"),
    [shown],
  );
  const geo = useMemo(
    () => buildSanziNestLayout(shown.length, hasMoreTile, seedKey),
    [shown.length, hasMoreTile, seedKey],
  );

  const uidGrad = useId();
  const gradId = "nh-" + uidGrad.replace(/[^a-zA-Z0-9_-]/g, "");
  const frontZ = geo.numRows + 2;
  const activeZ = geo.numRows + 4;

  const renderDecoEgg = (egg, idx) => (
    <span
      key={"degg-" + idx}
      aria-hidden="true"
      className={"sanzi-deco-egg " + egg.tone}
      style={{
        left: ((egg.x / geo.stageW) * 100).toFixed(2) + "%",
        top: ((egg.y / geo.stageH) * 100).toFixed(2) + "%",
        width: ((28 / geo.stageW) * 100).toFixed(2) + "%",
        height: ((33 / geo.stageH) * 100).toFixed(2) + "%",
        transform: `translate(-50%, -50%) rotate(${egg.rot}deg)`,
        zIndex: egg.behind ? 1 : 2,
      }}
    />
  );

  return (
    <div className="sanzi-nest-wrap">
      <div className="sanzi-nest-head">
        <span className="sanzi-nest-caption">
          <b>鸡窝</b>
          <span>
            {winners.length} 人中奖
            {showDetail ? ` · 已领 ${claimedCount}/${winners.length}` : ""}
            {returnedCount > 0 ? ` · 退回 ${returnedCount}` : ""}
          </span>
        </span>
        {hasOverflow && (
          <button
            type="button"
            className="winner-more-link"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "收起" : `展开全部 (${winners.length})`}
          </button>
        )}
      </div>

      <div
        className="sanzi-nest-stage"
        style={{
          width: `min(100%, ${geo.stageW}px)`,
          aspectRatio: `${geo.stageW} / ${geo.stageH}`,
          "--sanzi-front-z": frontZ,
          "--sanzi-active-z": activeZ,
        }}
      >
        {/* Layer 1: Ground shadow, woven 360° 馓子 rim, deep shadowed hollow & crisp floor hay */}
        <svg
          className="sanzi-svg sanzi-svg-back"
          aria-hidden="true"
          viewBox={`0 0 ${geo.stageW} ${geo.stageH}`}
        >
          <defs>
            <radialGradient id={gradId} cx="50%" cy="62%" r="58%">
              <stop offset="0%" stopColor="var(--sanzi-hole-mid)" />
              <stop offset="68%" stopColor="var(--sanzi-hole-deep)" />
              <stop offset="100%" stopColor="var(--sanzi-hole-edge)" />
            </radialGradient>
          </defs>
          <ellipse
            cx={geo.cx + 2}
            cy={geo.cy + (geo.ryOutBot - geo.ryOutTop) * 0.5 + 7}
            rx={geo.rxOut * 0.96}
            ry={(geo.ryOutTop + geo.ryOutBot) * 0.48}
            fill="var(--sanzi-drop)"
          />
          <path d={geo.outerBowlPath} fill="var(--sanzi-base)" />
          {geo.backPaths.map((d, i) => (
            <path
              key={"bp-" + i}
              d={d}
              fill="none"
              stroke={STROKE_VARS[i]}
              strokeWidth={STROKE_WIDTHS[i]}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          <path d={geo.innerHollowPath} fill={`url(#${gradId})`} />
          {geo.floorHayPaths.map((d, i) => (
            <path
              key={"fh-" + i}
              d={d}
              fill="none"
              stroke={STROKE_VARS[i + 1]}
              strokeWidth={1.7 - i * 0.25}
              strokeLinecap="round"
              opacity={0.78}
            />
          ))}
        </svg>

        {/* Layer 2: Avatars (and companion eggs) snuggled inside the hollow */}
        <div className="sanzi-clutch">
          {geo.eggs.filter((e) => e.behind).map(renderDecoEgg)}
          {shown.map((w, idx) => {
            const pos = geo.slots[idx];
            if (!pos) return null;
            const tip = buildWinnerTooltip(w, { own, staff, isTea });
            const canClick = Boolean(staff && w.uid && onOpenUser);
            const isActive = activeIdx === idx;
            const cls =
              "sanzi-chick" +
              (w.mine ? " is-mine" : "") +
              (isTea && own && w.myEgg ? " is-myegg" : "") +
              (isActive ? " is-active" : "") +
              (canClick ? " clickable" : "");
            const stylePos = {
              left: ((pos.x / geo.stageW) * 100).toFixed(2) + "%",
              top: ((pos.y / geo.stageH) * 100).toFixed(2) + "%",
              width: ((geo.avSize / geo.stageW) * 100).toFixed(2) + "%",
              height: ((geo.avSize / geo.stageH) * 100).toFixed(2) + "%",
              "--chick-tilt": `${pos.tilt}deg`,
              zIndex: isActive ? activeZ : 2 + pos.row,
            };
            const inner = (
              <>
                <WinnerAvatar
                  src={w.avatar}
                  uid={w.uid}
                  name={w.name}
                  slot={w.slot ?? idx}
                  size={geo.avSize}
                  className="sanzi-av"
                />
                {w.mine ? (
                  <span className="sanzi-dot me">我</span>
                ) : showDetail && w.feedback === "invalid" ? (
                  <span className="sanzi-dot bad">!</span>
                ) : showDetail && w.claimed ? (
                  <span className="sanzi-dot ok">✓</span>
                ) : null}
                <span className="sanzi-pop" aria-hidden="true">
                  {w.name || "成员"}
                  {showDetail
                    ? w.reheated
                      ? " · 已回锅"
                      : w.feedback === "invalid"
                        ? " · 失效"
                        : w.claimed
                          ? " · 已领"
                          : " · 待领"
                    : ""}
                </span>
              </>
            );
            return canClick ? (
              <button
                type="button"
                key={(w.uid || w.slot || idx) + "-chick"}
                className={cls}
                style={stylePos}
                title={tip}
                onMouseEnter={() => setActiveIdx(idx)}
                onMouseLeave={() =>
                  setActiveIdx((cur) => (cur === idx ? -1 : cur))
                }
                onFocus={() => setActiveIdx(idx)}
                onBlur={() => setActiveIdx((cur) => (cur === idx ? -1 : cur))}
                onClick={() => onOpenUser(w.uid)}
              >
                {inner}
              </button>
            ) : (
              <div
                key={(w.slot || idx) + "-chick"}
                className={cls}
                style={stylePos}
                title={tip}
                tabIndex={0}
                onMouseEnter={() => setActiveIdx(idx)}
                onMouseLeave={() =>
                  setActiveIdx((cur) => (cur === idx ? -1 : cur))
                }
                onFocus={() => setActiveIdx(idx)}
                onBlur={() => setActiveIdx((cur) => (cur === idx ? -1 : cur))}
              >
                {inner}
              </div>
            );
          })}
          {geo.eggs.filter((e) => !e.behind).map(renderDecoEgg)}
          {hasMoreTile &&
            (() => {
              const pos = geo.slots[shown.length];
              if (!pos) return null;
              return (
                <button
                  type="button"
                  className="sanzi-more-egg"
                  style={{
                    left: ((pos.x / geo.stageW) * 100).toFixed(2) + "%",
                    top: ((pos.y / geo.stageH) * 100).toFixed(2) + "%",
                    width: ((geo.avSize / geo.stageW) * 100).toFixed(2) + "%",
                    height: ((geo.avSize / geo.stageH) * 100).toFixed(2) + "%",
                    zIndex: 2 + pos.row,
                  }}
                  title={`展开其余 ${hiddenCount} 位中奖成员`}
                  onClick={() => setExpanded(true)}
                >
                  +{hiddenCount}
                </button>
              );
            })()}
        </div>

        {/* Layer 3: Opaque foreground braided 馓子 front lip tucking avatars inside the nest */}
        <svg
          className="sanzi-svg sanzi-svg-front"
          aria-hidden="true"
          viewBox={`0 0 ${geo.stageW} ${geo.stageH}`}
        >
          <path d={geo.frontCrescentPath} fill="var(--sanzi-base)" />
          {geo.frontPaths.map((d, i) => (
            <path
              key={"fp-" + i}
              d={d}
              fill="none"
              stroke={STROKE_VARS[i]}
              strokeWidth={STROKE_WIDTHS[i]}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
      </div>

      <div className="sanzi-roster">
        {shown.map((w, idx) => {
          const canClick = Boolean(staff && w.uid && onOpenUser);
          const tip = buildWinnerTooltip(w, { own, staff, isTea });
          const cls =
            "sanzi-name-tag" +
            (w.mine ? " is-mine" : "") +
            (activeIdx === idx ? " is-active" : "") +
            (canClick ? " clickable" : "");
          const label = (
            <>
              <span>{w.name || "社区成员"}</span>
              {w.mine && <em>(我)</em>}
              {showDetail && w.feedback === "invalid" ? (
                <i className="bad">!</i>
              ) : showDetail && w.claimed ? (
                <i className="ok">✓</i>
              ) : null}
            </>
          );
          return canClick ? (
            <button
              type="button"
              key={(w.uid || w.slot || idx) + "-rn"}
              className={cls}
              title={tip}
              onMouseEnter={() => setActiveIdx(idx)}
              onMouseLeave={() =>
                setActiveIdx((cur) => (cur === idx ? -1 : cur))
              }
              onClick={() => onOpenUser(w.uid)}
            >
              {label}
            </button>
          ) : (
            <span
              key={(w.slot || idx) + "-rn"}
              className={cls}
              title={tip}
              onMouseEnter={() => setActiveIdx(idx)}
              onMouseLeave={() =>
                setActiveIdx((cur) => (cur === idx ? -1 : cur))
              }
            >
              {label}
            </span>
          );
        })}
        {hasMoreTile && (
          <button
            type="button"
            className="winner-more-btn"
            onClick={() => setExpanded(true)}
          >
            +{hiddenCount} 人
          </button>
        )}
      </div>
    </div>
  );
}

export function WinnerShowcase({
  winners = [],
  mode = "list",
  own = false,
  isTea = false,
  staff = false,
  keyCount = 0,
  onOpenUser = null,
}) {
  const [expanded, setExpanded] = useState(false);

  if (!Array.isArray(winners) || winners.length === 0) {
    return (
      <small className="muted" style={{ display: "block", marginTop: 5 }}>
        {own || staff ? "本场无人中出，Key 已退回库存" : "本场无人中出"}
      </small>
    );
  }

  const showDetail = Boolean(own || staff);
  const claimedCount = showDetail
    ? winners.filter((w) => w.claimed).length
    : 0;
  const returnedCount =
    showDetail && keyCount > winners.length ? keyCount - winners.length : 0;
  const hasOverflow = winners.length > COLLAPSE_LIMIT;
  const shown =
    hasOverflow && !expanded ? winners.slice(0, COLLAPSE_LIMIT) : winners;
  const hiddenCount = winners.length - shown.length;

  if (mode === "nest") {
    return (
      <SanziNestView
        shown={shown}
        winners={winners}
        hasOverflow={hasOverflow}
        expanded={expanded}
        hiddenCount={hiddenCount}
        setExpanded={setExpanded}
        showDetail={showDetail}
        claimedCount={claimedCount}
        returnedCount={returnedCount}
        own={own}
        staff={staff}
        isTea={isTea}
        onOpenUser={onOpenUser}
      />
    );
  }

  return (
    <div className="winner-list-box">
      <span className="winner-list-lbl">
        中奖 {winners.length}
        {showDetail ? ` · 已领 ${claimedCount}/${winners.length}` : ""}
        {returnedCount > 0 ? ` · 退回 ${returnedCount}` : ""}
      </span>
      <div className="winner-list-items">
        {shown.map((w, idx) => {
          const tip = buildWinnerTooltip(w, { own, staff, isTea });
          const canClick = Boolean(staff && w.uid && onOpenUser);
          const cls =
            "winner-pill" +
            (w.mine ? " is-mine" : "") +
            (isTea && own && w.myEgg ? " is-myegg" : "") +
            (canClick ? " clickable" : "");
          const inner = (
            <>
              <WinnerAvatar
                src={w.avatar}
                uid={w.uid}
                name={w.name}
                slot={w.slot ?? idx}
                size={20}
                className="pill-av"
              />
              <span className="winner-pill-name">{w.name || "社区成员"}</span>
              {w.mine && <em className="winner-tag-me">我</em>}
              {showDetail && w.feedback === "invalid" ? (
                <i className="winner-state bad" aria-label="反馈失效">
                  !
                </i>
              ) : showDetail && w.claimed ? (
                <i className="winner-state ok" aria-label="已领取">
                  ✓
                </i>
              ) : null}
            </>
          );
          return canClick ? (
            <button
              type="button"
              key={(w.uid || w.slot || idx) + "-pill"}
              className={cls}
              title={tip}
              onClick={() => onOpenUser(w.uid)}
            >
              {inner}
            </button>
          ) : (
            <span
              key={(w.slot || idx) + "-pill"}
              className={cls}
              title={tip}
            >
              {inner}
            </span>
          );
        })}
        {hasOverflow && (
          <button
            type="button"
            className="winner-more-btn"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "收起" : `+${hiddenCount} 人`}
          </button>
        )}
      </div>
    </div>
  );
}
