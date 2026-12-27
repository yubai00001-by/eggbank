import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { ensureWorkerdPath } from "./scripts/workerd-path.mjs";
await ensureWorkerdPath();
if (!fs.existsSync(".dev.vars")) {
  const config = {
    LOCAL_MOCK: "true",
    APP_ORIGIN: "http://127.0.0.1:5173",
    DONOR_ROLE_IDS: "base",
    REQUIRED_ROLE_IDS: "active",
    ADMIN_DISCORD_IDS: "admin",
    SPONSOR_DISCORD_IDS: "sponsor",
    KEY_VERSION: 1,
  };
  for (const k of [
    "SESSION_ENCRYPTION",
    "SESSION_SIGNING",
    "OAUTH_TOKEN",
    "KEY_ENCRYPTION",
    "KEY_FINGERPRINT",
    "RISK_HMAC",
  ])
    config[k + "_SECRET"] = randomBytes(32).toString("base64url");
  fs.writeFileSync(
    ".dev.vars",
    Object.entries(config)
      .map(([k, v]) => k + "=" + v)
      .join("\n"),
    { mode: 0o600 },
  );
}
execFileSync(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "d1",
    "migrations",
    "apply",
    "DB",
    "--local",
  ],
  { stdio: "inherit" },
);
