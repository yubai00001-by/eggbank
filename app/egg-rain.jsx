"use client";
import React, { useEffect, useState } from "react";

// 12x14 Stardew Valley style pixel egg sprite
// Palette keys: O=outline, B=base, S=shadow, H=highlight
const EGG_GRID = [
  "....OOOO....",
  "...OBBBBO...",
  "..OBHBBBBO..",
  "..OHHBBBBO..",
  ".OBHBBBBBSO.",
  ".OBBBBBBBSO.",
  ".OBBBBBBBSO.",
  ".OBBBBBBBSSO",
  ".OBBBBBBSSO.",
  ".OSBBBBSSSO.",
  "..OSSBSSSSO.",
  "..OSSSSSSO..",
  "...OOOOOO...",
  "............",
];

const PALETTES = [
  // Classic White Egg
  { O: "#353c39", B: "#fff8df", S: "#e5d7b0", H: "#ffffff" },
  // Warm Brown Egg
  { O: "#353c39", B: "#e4a265", S: "#b86f39", H: "#fbd9b0" },
  // Rare Golden Egg
  { O: "#353c39", B: "#ffd74a", S: "#d68c1c", H: "#fff8c7" },
  // Stardew Blue Egg
  { O: "#353c39", B: "#8fd9f2", S: "#57a7c6", H: "#e0f8ff" },
];

const RIBBON_COLORS = [
  { main: "#ffd954", shade: "#d99b1e" }, // Gold
  { main: "#f57c73", shade: "#c74840" }, // Coral
  { main: "#72d6a6", shade: "#3b9d71" }, // Mint
  { main: "#7ecdf2", shade: "#4493bd" }, // Sky
  { main: "#ffa959", shade: "#cc6f24" }, // Peach
  { main: "#d1a8f5", shade: "#9364c4" }, // Lavender
];

const SPARKLE_COLORS = ["#ffe566", "#fff8d6", "#ff9e80", "#8fe3ff", "#a5f0c5"];

function PixelEgg({ variant = 0, size = 34 }) {
  const pal = PALETTES[variant % PALETTES.length];
  const rects = [];
  for (let y = 0; y < EGG_GRID.length; y++) {
    const row = EGG_GRID[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch !== "." && pal[ch]) {
        rects.push(
          <rect
            key={x + "_" + y}
            x={x}
            y={y}
            width="1"
            height="1"
            fill={pal[ch]}
          />,
        );
      }
    }
  }
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={Math.round((size * 14) / 12)}
      viewBox="0 0 12 14"
      shapeRendering="crispEdges"
      style={{ display: "block", imageRendering: "pixelated" }}
    >
      {rects}
    </svg>
  );
}

// 5x11 wavy pixel ribbon
function PixelRibbon({ colorIdx = 0, size = 14 }) {
  const c = RIBBON_COLORS[colorIdx % RIBBON_COLORS.length];
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={Math.round(size * 2.2)}
      viewBox="0 0 5 11"
      shapeRendering="crispEdges"
      style={{ display: "block", imageRendering: "pixelated" }}
    >
      <rect x="1" y="0" width="2" height="2" fill={c.main} />
      <rect x="2" y="2" width="2" height="2" fill={c.shade} />
      <rect x="3" y="4" width="2" height="2" fill={c.main} />
      <rect x="2" y="6" width="2" height="2" fill={c.shade} />
      <rect x="1" y="8" width="2" height="2" fill={c.main} />
      <rect x="0" y="9" width="1" height="2" fill={c.shade} />
    </svg>
  );
}

// 7x7 pixel sparkle star
function PixelSparkle({ color = "#ffe566", size = 16 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 7 7"
      shapeRendering="crispEdges"
      style={{ display: "block", imageRendering: "pixelated" }}
    >
      <rect x="3" y="0" width="1" height="2" fill={color} />
      <rect x="3" y="5" width="1" height="2" fill={color} />
      <rect x="0" y="3" width="2" height="1" fill={color} />
      <rect x="5" y="3" width="2" height="1" fill={color} />
      <rect x="2" y="2" width="3" height="3" fill={color} />
      <rect x="3" y="3" width="1" height="1" fill="#ffffff" />
    </svg>
  );
}

export function EggRain({ burstKey = 0 }) {
  const [scene, setScene] = useState(null);

  useEffect(() => {
    if (!burstKey) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const eggs = Array.from({ length: 34 }, (_, i) => {
      const r = Math.random();
      const variant = r < 0.34 ? 0 : r < 0.62 ? 1 : r < 0.85 ? 2 : 3;
      return {
        id: "e-" + burstKey + "-" + i,
        variant,
        left: 3 + Math.random() * 92,
        size: 28 + Math.floor(Math.random() * 18),
        delay: Math.random() * 1.1,
        duration: 3.1 + Math.random() * 1.2,
        sway: (Math.random() > 0.5 ? 1 : -1) * (14 + Math.random() * 24),
        rot: (Math.random() > 0.5 ? 1 : -1) * (14 + Math.random() * 26),
      };
    });

    const ribbons = Array.from({ length: 36 }, (_, i) => ({
      id: "r-" + burstKey + "-" + i,
      colorIdx: i % RIBBON_COLORS.length,
      left: 2 + Math.random() * 95,
      size: 11 + Math.floor(Math.random() * 7),
      delay: Math.random() * 1.3,
      duration: 2.6 + Math.random() * 1.6,
      sway: (Math.random() > 0.5 ? 1 : -1) * (24 + Math.random() * 40),
      spin: (Math.random() > 0.5 ? 1 : -1) * (180 + Math.random() * 240),
    }));

    const sparkles = Array.from({ length: 22 }, (_, i) => ({
      id: "s-" + burstKey + "-" + i,
      color: SPARKLE_COLORS[i % SPARKLE_COLORS.length],
      left: 6 + Math.random() * 88,
      top: 22 + Math.random() * 44,
      size: 13 + Math.floor(Math.random() * 11),
      delay: 0.7 + Math.random() * 1.5,
      duration: 1.2 + Math.random() * 0.8,
      driftY: -(18 + Math.random() * 26),
    }));

    setScene({ eggs, ribbons, sparkles });
    const timer = setTimeout(() => setScene(null), 5800);
    return () => clearTimeout(timer);
  }, [burstKey]);

  if (!scene) return null;

  return (
    <div className="egg-rain-layer" aria-hidden="true">
      <style>{`
        .egg-rain-layer{position:fixed;inset:0;pointer-events:none;z-index:40;overflow:hidden}
        .egg-drop{position:fixed;top:-64px;will-change:transform,opacity;animation-name:eggBounceFall;animation-timing-function:ease-in-out;animation-fill-mode:forwards}
        .ribbon-drop{position:fixed;top:-40px;will-change:transform,opacity;animation-name:ribbonFlutter;animation-timing-function:linear;animation-fill-mode:forwards}
        .sparkle-pop{position:fixed;will-change:transform,opacity;opacity:0;animation-name:sparkleBurst;animation-timing-function:ease-out;animation-fill-mode:forwards}

        @keyframes eggBounceFall{
          0%{transform:translate3d(0,0,0) rotate(0deg) scale(1,1);opacity:0}
          8%{opacity:1}
          45%{transform:translate3d(var(--egg-sway),52vh,0) rotate(calc(var(--egg-rot) * .5)) scale(1.08,.9);opacity:1}
          54%{transform:translate3d(calc(var(--egg-sway) * .75),42vh,0) rotate(calc(var(--egg-rot) * -.35)) scale(.94,1.08);opacity:1}
          64%{transform:translate3d(calc(var(--egg-sway) * .35),55vh,0) rotate(calc(var(--egg-rot) * .25)) scale(1,1);opacity:1}
          92%{opacity:1}
          100%{transform:translate3d(calc(var(--egg-sway) * -.5),114vh,0) rotate(var(--egg-rot)) scale(1,1);opacity:0}
        }

        @keyframes ribbonFlutter{
          0%{transform:translate3d(0,0,0) rotate(0deg) rotateY(0deg);opacity:0}
          10%{opacity:1}
          35%{transform:translate3d(var(--rib-sway),38vh,0) rotate(calc(var(--rib-spin) * .35)) rotateY(160deg);opacity:1}
          70%{transform:translate3d(calc(var(--rib-sway) * -.6),76vh,0) rotate(calc(var(--rib-spin) * .75)) rotateY(320deg);opacity:1}
          92%{opacity:.95}
          100%{transform:translate3d(calc(var(--rib-sway) * .4),114vh,0) rotate(var(--rib-spin)) rotateY(480deg);opacity:0}
        }

        @keyframes sparkleBurst{
          0%{transform:translate3d(0,0,0) scale(.2) rotate(0deg);opacity:0}
          28%{transform:translate3d(0,calc(var(--sp-y) * .4),0) scale(1.18) rotate(30deg);opacity:1}
          65%{transform:translate3d(0,calc(var(--sp-y) * .85),0) scale(.95) rotate(65deg);opacity:.9}
          100%{transform:translate3d(0,var(--sp-y),0) scale(.2) rotate(95deg);opacity:0}
        }
      `}</style>

      {scene.ribbons.map((r) => (
        <div
          key={r.id}
          className="ribbon-drop"
          style={{
            left: r.left + "vw",
            animationDelay: r.delay.toFixed(2) + "s",
            animationDuration: r.duration.toFixed(2) + "s",
            "--rib-sway": r.sway.toFixed(0) + "px",
            "--rib-spin": r.spin.toFixed(0) + "deg",
          }}
        >
          <PixelRibbon colorIdx={r.colorIdx} size={r.size} />
        </div>
      ))}

      {scene.eggs.map((d) => (
        <div
          key={d.id}
          className="egg-drop"
          style={{
            left: d.left + "vw",
            animationDelay: d.delay.toFixed(2) + "s",
            animationDuration: d.duration.toFixed(2) + "s",
            "--egg-sway": d.sway.toFixed(0) + "px",
            "--egg-rot": d.rot.toFixed(0) + "deg",
          }}
        >
          <PixelEgg variant={d.variant} size={d.size} />
        </div>
      ))}

      {scene.sparkles.map((s) => (
        <div
          key={s.id}
          className="sparkle-pop"
          style={{
            left: s.left + "vw",
            top: s.top + "vh",
            animationDelay: s.delay.toFixed(2) + "s",
            animationDuration: s.duration.toFixed(2) + "s",
            "--sp-y": s.driftY.toFixed(0) + "px",
          }}
        >
          <PixelSparkle color={s.color} size={s.size} />
        </div>
      ))}
    </div>
  );
}
