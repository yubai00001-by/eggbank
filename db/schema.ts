import {
  sqliteTable,
  integer,
  text,
  primaryKey,
} from "drizzle-orm/sqlite-core";
export const owner = sqliteTable("owner", {
  id: integer().primaryKey(),
  uid: text().notNull(),
});
export const draws = sqliteTable("draws", {
  id: integer().primaryKey(),
  title: text().notNull(),
  ends: integer().notNull(),
  codes: text().notNull(),
});
export const entries = sqliteTable(
  "entries",
  { draw: integer().notNull(), uid: text().notNull(), lot: text().notNull() },
  (t) => [primaryKey({ columns: [t.draw, t.uid] })],
);
import { unique, foreignKey, index, check } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
const s = () => text().notNull(),
  i = () => integer().notNull();
export const users = sqliteTable(
  "users",
  {
    uid: s().primaryKey(),
    verified_until: i(),
    active: i().default(1),
    game_profile: text(),
    created_at: i(),
  },
  (t) => [check("active_flag", sql`active IN (0,1)`)],
);
const person = () => s().references(() => users.uid);
export const pools = sqliteTable(
  "pools",
  {
    id: s().primaryKey(),
    donor: person(),
    title: s(),
    status: s(),
    opens_at: i(),
    draw_at: i(),
    closed_at: integer(),
    key_count: i(),
    max_participants: i(),
    current_count: i().default(0),
    full_action: s(),
    duration_preset: s(),
    unassigned_keys_policy: s().default("return"),
    rules_json: s().default("{}"),
  },
  (t) => [
    index("due").on(t.status, t.draw_at),
    index("pools_donor").on(t.donor),
    check(
      "phase",
      sql`status IN ('review','scheduled','open','paused','closed','settled','withdrawn')`,
    ),
    check(
      "capacity",
      sql`key_count BETWEEN 1 AND 500 AND max_participants BETWEEN key_count AND 5000 AND current_count BETWEEN 0 AND max_participants`,
    ),
    check(
      "strategy",
      sql`full_action IN ('draw','lock') AND unassigned_keys_policy='return'`,
    ),
    check(
      "duration",
      sql`duration_preset IN ('flash','normal','slow','custom') AND draw_at-opens_at BETWEEN 60000 AND 86400000`,
    ),
    check("valid_rules", sql`json_valid(rules_json)`),
  ],
);
const ref = () => s().references(() => pools.id);
export const tickets = sqliteTable(
  "tickets",
  { pool: ref(), uid: person(), lot: s(), joined_at: i() },
  (t) => [
    primaryKey({ columns: [t.pool, t.uid] }),
    unique().on(t.pool, t.lot),
    index("mine").on(t.uid, t.pool),
    check("lot_size", sql`length(lot)=48`),
  ],
);
export const vault = sqliteTable(
  "vault",
  {
    id: s().primaryKey(),
    donor: person(),
    fingerprint: s().unique(),
    ciphertext: s(),
    iv: s(),
    key_version: i(),
    pool: text().references(() => pools.id),
    slot: integer(),
    winner: text(),
    first_view: integer(),
    feedback: text(),
  },
  (t) => [
    unique().on(t.key_version, t.iv),
    unique().on(t.pool, t.slot),
    unique().on(t.pool, t.winner),
    foreignKey({
      columns: [t.pool, t.winner],
      foreignColumns: [tickets.pool, tickets.uid],
    }),
    index("inventory").on(t.donor, t.pool),
    index("vault_winner").on(t.winner),
    index("vault_feedback").on(t.feedback),
    check(
      "position",
      sql`(pool IS NULL)=(slot IS NULL) AND (slot IS NULL OR slot>=1) AND (winner IS NULL OR pool IS NOT NULL)`,
    ),
    check(
      "receipt",
      sql`(first_view IS NULL OR winner IS NOT NULL) AND (feedback IS NULL OR (first_view IS NOT NULL AND feedback IN ('ok','invalid')))`,
    ),
  ],
);
export const allocations = sqliteTable(
  "allocations",
  {
    pool: ref(),
    slot: i(),
    asset: s().references(() => vault.id),
    winner: text(),
  },
  (t) => [
    primaryKey({ columns: [t.pool, t.slot] }),
    unique().on(t.pool, t.asset),
    unique().on(t.pool, t.winner),
    foreignKey({
      columns: [t.pool, t.winner],
      foreignColumns: [tickets.pool, tickets.uid],
    }),
  ],
);
export const sessions = sqliteTable(
  "sessions",
  {
    sid: s().primaryKey(),
    uid: person(),
    access: s(),
    token: s(),
    expires: i(),
    checked: i(),
    idle: i(),
    until: i(),
    lease: i().default(0),
    human_until: i().default(0),
  },
  (t) => [
    index("sessions_until").on(t.until),
    index("sessions_uid").on(t.uid),
  ],
);
export const states = sqliteTable(
  "oauth_states",
  {
    digest: s().primaryKey(),
    until: i(),
  },
  (t) => [index("oauth_states_until").on(t.until)],
);
export const rates = sqliteTable(
  "rates",
  {
    bucket: s().primaryKey(),
    n: i(),
    until: i(),
  },
  (t) => [index("rates_until").on(t.until)],
);
export const wins = sqliteTable(
  "wins",
  { uid: person(), pool: ref(), at: i() },
  (t) => [
    primaryKey({ columns: [t.uid, t.pool] }),
    index("who_won").on(t.uid, t.at),
  ],
);
export const settings = sqliteTable("settings", {
  name: s().primaryKey(),
  value: s(),
});
export const events = sqliteTable(
  "events",
  {
    id: s().primaryKey(),
    actor: s(),
    kind: s(),
    target: s(),
    detail: s(),
    at: i(),
  },
  (t) => [
    index("events_kind_at").on(t.kind, t.at),
    index("events_target_kind_at").on(t.target, t.kind, t.at),
    index("events_at").on(t.at),
  ],
);
export const notices = sqliteTable(
  "notices",
  {
    id: s().primaryKey(),
    kind: s(),
    retry: i(),
    sent: i().default(0),
  },
  (t) => [index("notices_pending").on(t.sent, t.retry)],
);
export const signals = sqliteTable(
  "signals",
  { uid: person(), net: s(), agent: s(), at: i(), pool: ref() },
  (t) => [
    primaryKey({ columns: [t.uid, t.pool] }),
    index("by_net").on(t.net, t.at),
    index("signals_at").on(t.at),
  ],
);
export const reviews = sqliteTable(
  "reviews",
  { uid: person(), pool: ref(), status: s(), reason: s(), at: i() },
  (t) => [
    primaryKey({ columns: [t.uid, t.pool] }),
    index("reviews_at").on(t.at),
    index("reviews_pool_status").on(t.pool, t.status),
    index("reviews_status").on(t.status),
  ],
);
export const profiles = sqliteTable("profiles", {
  uid: person().primaryKey(),
  mode: s(),
  alias: s(),
  trusted: i().default(0),
});
export const assertions = sqliteTable("assertions", { ok: i() }, (t) => [
  check("must_pass", sql`ok=1`),
]);
export const comments = sqliteTable(
  "comments",
  {
    id: s().primaryKey(),
    pool: ref(),
    uid: person(),
    body: s(),
    share: i(),
    anon: i().default(0),
    pinned: i().default(0),
    hidden: i().default(0),
    at: i(),
  },
  (t) => [
    index("thread").on(t.pool, t.at),
    index("author").on(t.uid, t.pool),
    index("broadcast").on(t.share, t.hidden, t.at),
    index("comments_at").on(t.at),
  ],
);
export const likes = sqliteTable(
  "likes",
  { comment: s().references(() => comments.id), uid: person() },
  (t) => [primaryKey({ columns: [t.comment, t.uid] })],
);
export const captchaState = sqliteTable(
  "captcha_state",
  {
    digest: s().primaryKey(),
    kind: s(),
    subject: s(),
    target_x: integer(),
    until: i(),
  },
  (t) => [
    index("captcha_expiry").on(t.until),
    check("captcha_kind", sql`kind IN ('challenge','pass')`),
    check("captcha_target", sql`(kind='challenge')=(target_x IS NOT NULL)`),
  ],
);
