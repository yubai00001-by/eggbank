import fs from "node:fs";
import path from "node:path";
import { createHmac, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

export function loadEnvFile(envFile) {
  const parsed = {};
  if (envFile && fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx > 0) {
        const key = trimmed.slice(0, idx).trim();
        let val = trimmed.slice(idx + 1).trim();
        if (
          val.length >= 2 &&
          ((val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith("'") && val.endsWith("'")))
        ) {
          val = val.slice(1, -1);
        }
        parsed[key] = val;
      }
    }
  }
  return parsed;
}

export function signCronPayload(
  secret,
  ts = Date.now(),
  nonceStr = randomBytes(24).toString("base64url"),
  mode = "auto",
) {
  const rawKey = Buffer.from(String(secret || ""), "base64url");
  if (rawKey.length !== 32) {
    throw new Error("Invalid SESSION_SIGNING_SECRET (expected 32-byte base64url)");
  }
  const canonical = `bank-cron:${ts}:${nonceStr}:${mode}`;
  const sig = createHmac("sha256", rawKey).update(canonical).digest("base64url");
  return { ts, nonce: nonceStr, mode, sig };
}

export function resolveCronUrl(cfg) {
  const direct = String(cfg.BANK_CRON_URL || "").trim();
  if (direct) return direct;
  const origin = String(cfg.APP_ORIGIN || "")
    .trim()
    .replace(/\/+$/, "");
  return origin ? origin + "/bank/cron" : "";
}

export async function triggerHttpCron(
  cfg,
  { send = fetch, now = Date.now(), mode = "auto" } = {},
) {
  const url = resolveCronUrl(cfg);
  if (!url) {
    throw new Error("Missing BANK_CRON_URL or APP_ORIGIN for HTTP cron tick");
  }
  if (!cfg.SESSION_SIGNING_SECRET) {
    throw new Error("Missing SESSION_SIGNING_SECRET for HTTP cron signature");
  }
  const signed = signCronPayload(
    cfg.SESSION_SIGNING_SECRET,
    now,
    undefined,
    mode,
  );
  const res = await send(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-bank-cron-sig": signed.sig,
      "user-agent": "eggbank-cron-tick/1.0",
    },
    body: JSON.stringify({
      ts: signed.ts,
      nonce: signed.nonce,
      mode: signed.mode,
    }),
    signal: AbortSignal.timeout(25000),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok || !data?.ok) {
    throw new Error(
      `HTTP ${res.status}: ${data?.error || text.slice(0, 200) || "cron failed"}`,
    );
  }
  return data;
}

async function runOfflineDirectD1(cfg, d1Persist, d1Id, mode = "auto") {
  const [{ Miniflare }, { tick, settleAll }] = await Promise.all([
    import("miniflare"),
    import("./worker/rounds.js"),
  ]);
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok'); } }",
    d1Databases: { DB: d1Id },
    d1Persist,
    compatibilityDate: "2026-05-15",
  });
  try {
    const DB = await mf.getD1Database("DB");
    const e = { ...cfg, DB };
    const now = Date.now();
    const runCleanup =
      mode === "cleanup"
        ? true
        : mode === "settle"
          ? false
          : new Date(now).getUTCMinutes() % 10 === 0;
    if (runCleanup) {
      let ok = true;
      try {
        await DB.batch(
          ["sessions", "oauth_states", "rates", "captcha_state"].map((table) =>
            DB.prepare(
              "DELETE FROM " +
                table +
                " WHERE rowid IN (SELECT rowid FROM " +
                table +
                " WHERE until<=? LIMIT 1000)",
            ).bind(now),
          ),
        );
      } catch (err) {
        ok = false;
        console.error("CRON_CLEANUP_ERR", err);
        process.exitCode = 1;
      }
      try {
        await tick(e);
        if (ok)
          console.log(
            "CRON_OFFLINE_FULL_TICK_OK",
            new Date(now).toISOString(),
          );
      } catch (err) {
        console.error("CRON_TICK_ERR", err);
        process.exitCode = 1;
      }
    } else {
      try {
        await settleAll(e);
        console.log("CRON_OFFLINE_SETTLE_OK", new Date(now).toISOString());
      } catch (err) {
        console.error("CRON_SETTLE_ERR", err);
        process.exitCode = 1;
      }
    }
  } finally {
    await mf.dispose();
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const envFile = process.env.BANK_ENV_FILE || "/opt/xxnm-bank/.env.prod";
  const fileCfg = loadEnvFile(envFile);
  const cfg = { ...fileCfg, ...process.env };
  const offlineD1 = process.argv.includes("--offline-d1");
  const mode = process.argv.includes("--cleanup")
    ? "cleanup"
    : process.argv.includes("--settle")
      ? "settle"
      : "auto";

  if (offlineD1) {
    const d1Persist =
      cfg.BANK_D1_PERSIST || "/opt/xxnm-bank/data/v3/d1";
    const d1Id =
      cfg.BANK_D1_ID || "00000000-0000-4000-8000-000000000000";
    await runOfflineDirectD1(cfg, d1Persist, d1Id, mode);
  } else {
    try {
      const now = Date.now();
      const out = await triggerHttpCron(cfg, { now, mode });
      if (out.skipped) {
        console.log("CRON_SKIPPED_RUNNING", new Date(now).toISOString());
      } else if (out.kind === "full_tick") {
        console.log("CRON_FULL_TICK_OK", new Date(now).toISOString());
      } else {
        console.log("CRON_SETTLE_OK", new Date(now).toISOString());
      }
    } catch (err) {
      console.error("CRON_HTTP_ERR", err?.message || err);
      process.exitCode = 1;
    }
  }
}
