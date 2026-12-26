import { USAGE_METER_COLUMNS } from "./modules/economy/metering";
import type { DatabaseSync as DatabaseSyncT } from "node:sqlite";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ENV } from "./env";
import { migrateSchedule } from "./scheduleSchema";
import { SITE_GIFT_DAYS } from "../shared/plans";

// Loaded through require so bundlers (vite/vitest) leave the built-in module alone.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

export type DB = DatabaseSyncT;

const SCHEMA = `
PRAGMA busy_timeout = 3000;
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  business_description TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT 'free',
  locale TEXT NOT NULL DEFAULT 'he',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner',
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS docs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'text',
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id TEXT NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  text TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, chunk_id UNINDEXED, workspace_id UNINDEXED, tokenize = 'unicode61 remove_diacritics 2');

CREATE TABLE IF NOT EXISTS apps (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  spec TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  spec TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  data TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'user',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS records_app_entity ON records(app_id, entity, created_at);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'specialist',
  parent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
  description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  tools TEXT NOT NULL DEFAULT '[]',
  rules TEXT NOT NULL DEFAULT '',
  public_token TEXT NOT NULL UNIQUE,
  widget_enabled INTEGER NOT NULL DEFAULT 0,
  greeting TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id TEXT REFERENCES agents(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'agent',
  channel TEXT NOT NULL DEFAULT 'web',
  external_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS conv_lookup ON conversations(workspace_id, agent_id, channel, external_id);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id TEXT,
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_ws ON activity(workspace_id, created_at);

CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id TEXT,
  channel TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);

-- How the owner rewrote a draft before sending it (modules/corrections.ts): changed sentences only, without figures or names.
CREATE TABLE IF NOT EXISTS corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  outbox_id INTEGER NOT NULL REFERENCES outbox(id) ON DELETE CASCADE,
  before TEXT NOT NULL,
  after TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS routines (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prompt TEXT NOT NULL,
  every_minutes INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at INTEGER,
  next_run_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'member',
  created_by TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL,
  feature TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
`;

export function openDb(file?: string): DB {
  const target = file ?? path.join(ENV.dataDir, "platform.db");
  if (target !== ":memory:") fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/**
 * CREATE TABLE IF NOT EXISTS never changes a table that already exists, so columns added after
 * the first release are added here. Every step must be safe to run on every start.
 */
function migrate(d: DB) {
  addColumnIfMissing(d, "workspaces", "locale", "TEXT NOT NULL DEFAULT 'he'");
  // Privacy details of the business (the data controller), shown on public forms and the widget.
  for (const col of ["legal_name", "vat_id", "address", "privacy_email", "privacy_url"]) addColumnIfMissing(d, "workspaces", col, "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "workspaces", "marketing_consent", "INTEGER NOT NULL DEFAULT 0");
  // Proof of consent (GDPR art. 7(1)): what the person was shown and what they chose.
  // Never the raw IP: a salted hash is enough to tell submissions apart.
  d.exec(`CREATE TABLE IF NOT EXISTS consents (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    app_id TEXT,
    record_id TEXT,
    purpose TEXT NOT NULL,
    granted INTEGER NOT NULL,
    text TEXT NOT NULL,
    locale TEXT NOT NULL,
    ip_hash TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    withdrawn_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS consents_record ON consents(workspace_id, record_id);`);
  // Real sending from the outbox: when it went out, the provider's message id, or why it failed.
  addColumnIfMissing(d, "outbox", "sent_at", "INTEGER");
  addColumnIfMissing(d, "outbox", "provider_id", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "outbox", "error", "TEXT NOT NULL DEFAULT ''");
  // 7D.12: 'marketing' messages are checked against the person's opt-out when queued and again when sent.
  addColumnIfMissing(d, "outbox", "purpose", "TEXT NOT NULL DEFAULT ''");
  // 7D.12: what a message is about (e.g. booking:<id>), so a message about a booking that was cancelled
  // or moved is withdrawn instead of waiting for approval with the old time.
  addColumnIfMissing(d, "outbox", "ref", "TEXT NOT NULL DEFAULT ''");
  // Hand-off to a person: who is answering the conversation now (ai | human | closed), and why.
  addColumnIfMissing(d, "conversations", "mode", "TEXT NOT NULL DEFAULT 'ai'");
  addColumnIfMissing(d, "conversations", "handoff_summary", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "conversations", "handoff_at", "INTEGER");
  // Messages a team member wrote (shown as the team, not the AI).
  addColumnIfMissing(d, "messages", "author", "TEXT NOT NULL DEFAULT ''");
  // The business profile the owner fills in once (shared/profile.ts); every agent receives it.
  addColumnIfMissing(d, "workspaces", "profile", "TEXT NOT NULL DEFAULT '{}'");
  // Bookings: opening hours / rules per workspace, and the appointments themselves.
  d.exec(`CREATE TABLE IF NOT EXISTS booking_settings (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    settings TEXT NOT NULL,
    public_token TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    service TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    source TEXT NOT NULL DEFAULT 'manual',
    conversation_id TEXT,
    reminder_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bookings_ws_time ON bookings(workspace_id, starts_at);`);
  // Whether the user proved the e-mail is theirs (Google sign-in or a reset link). Accounts that existed
  // before this column are trusted as they are.
  if (!(d.prepare("PRAGMA table_info(users)").all() as { name: string }[]).some((c) => c.name === "email_verified")) {
    d.exec("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0");
    d.exec("UPDATE users SET email_verified = 1");
  }
  // Cardcom subscriptions: each payment page opened, and the active subscription with its card token.
  d.exec(`CREATE TABLE IF NOT EXISTS billing_checkouts (lp_id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, plan TEXT NOT NULL, amount REAL NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS subscriptions (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, plan TEXT NOT NULL, token TEXT NOT NULL, card_month INTEGER NOT NULL, card_year INTEGER NOT NULL, last4 TEXT NOT NULL, amount REAL NOT NULL, status TEXT NOT NULL, period_end INTEGER NOT NULL, failures INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);`);
  // Which provider each payment page and subscription belongs to (Grow keeps its own ids).
  addColumnIfMissing(d, "billing_checkouts", "provider", "TEXT NOT NULL DEFAULT 'cardcom'");
  addColumnIfMissing(d, "billing_checkouts", "token", "TEXT NOT NULL DEFAULT ''");
  for (const col of ["ext_id", "tx_id", "tx_token", "asmachta"]) addColumnIfMissing(d, "subscriptions", col, "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "subscriptions", "provider", "TEXT NOT NULL DEFAULT 'cardcom'");
  // Phone videos turned into clips (studio): the source with its word timings and highlights, and the clips made from it.
  d.exec(`CREATE TABLE IF NOT EXISTS videos (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, name TEXT NOT NULL, file TEXT NOT NULL, size INTEGER NOT NULL, duration REAL NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, status TEXT NOT NULL, words TEXT NOT NULL, highlights TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS video_clips (id TEXT PRIMARY KEY, video_id TEXT NOT NULL, workspace_id TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, media_id TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', opts TEXT NOT NULL, created_at INTEGER NOT NULL);`);
  // A take's title (it becomes a Reel as a whole), a mirror picture to turn round, and whether the owner approved the words; and videos that come in parts.
  addColumnIfMissing(d, "videos", "auto", "TEXT");
  addColumnIfMissing(d, "videos", "flip", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(d, "videos", "checked", "INTEGER NOT NULL DEFAULT 0");
  d.exec("CREATE TABLE IF NOT EXISTS video_uploads (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, user_id TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, auto TEXT, flip INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)");
  // The business's own phone number for the receptionist (bought in Twilio by the platform).
  d.exec(`CREATE TABLE IF NOT EXISTS phone_numbers (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, number TEXT NOT NULL, sid TEXT NOT NULL, agent_id TEXT NOT NULL, created_at INTEGER NOT NULL)`);
  // Paid add-ons: one row per add-on or bundle bought (Grow direct debit of its own).
  d.exec(`CREATE TABLE IF NOT EXISTS addon_subscriptions (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, product TEXT NOT NULL, status TEXT NOT NULL, amount REAL NOT NULL, period_end INTEGER NOT NULL, failures INTEGER NOT NULL DEFAULT 0, provider TEXT NOT NULL DEFAULT 'grow', ext_id TEXT NOT NULL DEFAULT '', tx_id TEXT NOT NULL DEFAULT '', tx_token TEXT NOT NULL DEFAULT '', asmachta TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, product));
  CREATE INDEX IF NOT EXISTS addon_subscriptions_ext ON addon_subscriptions(ext_id);`);
  // Receipts and invoices for the business's own customers, in the business's own accounting system.
  d.exec(`CREATE TABLE IF NOT EXISTS invoice_accounts (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, provider TEXT NOT NULL, creds TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'invrec', label TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS invoice_docs (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, provider TEXT NOT NULL, ext_id TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, number TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', client TEXT NOT NULL, total REAL NOT NULL, payment TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS invoice_docs_ws ON invoice_docs(workspace_id, created_at);`);
  // Reading the owner's existing website: one job per business, reviewed before anything is applied.
  d.exec(`CREATE TABLE IF NOT EXISTS site_imports (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, url TEXT NOT NULL, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '', started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL DEFAULT 0)`);
  // The reviews add-on: one review request per visit, and a drafted reply for each new Google review.
  addColumnIfMissing(d, "bookings", "review_asked_at", "INTEGER");
  d.exec(`CREATE TABLE IF NOT EXISTS review_drafts (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, review_id TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', stars INTEGER NOT NULL DEFAULT 0, comment TEXT NOT NULL DEFAULT '', draft TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, review_id));
  CREATE TABLE IF NOT EXISTS review_poll (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, at INTEGER NOT NULL);`);
  // 7B F20: whether the first look at the reviews worked. Rows from before had their first look already (1).
  if (!(d.prepare("PRAGMA table_info(review_poll)").all() as { name: string }[]).some((c) => c.name === "seeded")) d.exec("ALTER TABLE review_poll ADD COLUMN seeded INTEGER NOT NULL DEFAULT 1");
  // The languages add-on: the business page in more languages, translated and kept current.
  addColumnIfMissing(d, "workspaces", "site_languages", "TEXT NOT NULL DEFAULT '[]'");
  d.exec(`CREATE TABLE IF NOT EXISTS site_translations (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, lang TEXT NOT NULL, data TEXT NOT NULL, source_hash TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, lang))`);
  // Lead callbacks (the "leadCallback" add-on): people who asked the business to call them back.
  d.exec(`CREATE TABLE IF NOT EXISTS lead_callbacks (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'site', status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, due_at INTEGER NOT NULL, call_sid TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS lead_callbacks_due ON lead_callbacks(status, due_at);
  CREATE INDEX IF NOT EXISTS lead_callbacks_ws ON lead_callbacks(workspace_id, phone, created_at);`);
  // WhatsApp broadcasts (the "broadcast" add-on): who agreed to receive them, each broadcast, each message sent.
  d.exec(`CREATE TABLE IF NOT EXISTS broadcast_contacts (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, phone TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL, consent_at INTEGER NOT NULL, consent_text TEXT NOT NULL DEFAULT '', opted_out_at INTEGER, PRIMARY KEY (workspace_id, phone));
  CREATE TABLE IF NOT EXISTS broadcasts (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, body TEXT NOT NULL, status TEXT NOT NULL,
    content_sid TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0, checked_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS broadcast_sends (broadcast_id TEXT NOT NULL REFERENCES broadcasts(id) ON DELETE CASCADE, phone TEXT NOT NULL, sid TEXT NOT NULL DEFAULT '', sent_at INTEGER NOT NULL, PRIMARY KEY (broadcast_id, phone));`);
  // The business's own WhatsApp number (the "ownNumber" add-on): the owner's request, until the platform sets it up.
  d.exec(`CREATE TABLE IF NOT EXISTS own_number_requests (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, display_name TEXT NOT NULL,
    source TEXT NOT NULL, number TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
  // The owner's own voice (the "voiceClone" add-on), with the owner's consent to clone it.
  d.exec(`CREATE TABLE IF NOT EXISTS voice_clones (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, voice_id TEXT NOT NULL,
    consent_text TEXT NOT NULL, consent_at INTEGER NOT NULL, user_id TEXT NOT NULL DEFAULT '', ip_hash TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`);
  // The live video assistant (the "videoAgent" add-on, Tavus): one persona per business, and each call.
  d.exec(`CREATE TABLE IF NOT EXISTS video_personas (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, persona_id TEXT NOT NULL, config_hash TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS video_calls (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, conversation_id TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER, max_s INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS video_calls_ws ON video_calls(workspace_id, started_at);`);
  // The digital twin (the "twin" add-on, Tavus): the owner's replica, and the videos made with it.
  d.exec(`CREATE TABLE IF NOT EXISTS twin_replicas (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, replica_id TEXT NOT NULL, status TEXT NOT NULL,
    error TEXT NOT NULL DEFAULT '', file_token TEXT NOT NULL DEFAULT '', checked_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS twin_videos (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, video_id TEXT NOT NULL, script TEXT NOT NULL,
    status TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);`);
  // The owner's video meeting with the CEO (the "videoAgent" add-on): the face the owner chose, the CEO's
  // Tavus persona, and which calls were meetings (their minutes count with the add-on's).
  addColumnIfMissing(d, "workspaces", "meeting_replica", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "video_calls", "kind", "TEXT NOT NULL DEFAULT 'site'");
  d.exec(`CREATE TABLE IF NOT EXISTS meeting_personas (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, persona_id TEXT NOT NULL, config_hash TEXT NOT NULL, updated_at INTEGER NOT NULL)`);
  // The Google kit: every field of a Google Business Profile, prepared for an owner who has none yet.
  d.exec(`CREATE TABLE IF NOT EXISTS google_kits (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, kit TEXT NOT NULL, created_at INTEGER NOT NULL)`);
  // Nirit (the "assistantCalls" add-on): calls the owner asked the assistant to make for them, and the
  // owner's personal details she may give on those calls, sealed (encrypted) as one blob.
  d.exec(`CREATE TABLE IF NOT EXISTS errands (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    to_name TEXT NOT NULL DEFAULT '', to_phone TEXT NOT NULL, goal TEXT NOT NULL, limits TEXT NOT NULL DEFAULT '', share TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, answered INTEGER NOT NULL DEFAULT 0, call_sid TEXT NOT NULL DEFAULT '', due_at INTEGER NOT NULL,
    question TEXT NOT NULL DEFAULT '', question_at INTEGER, answer TEXT, outcome TEXT NOT NULL DEFAULT '', report TEXT NOT NULL DEFAULT '', event TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL)`);
  d.exec(`CREATE TABLE IF NOT EXISTS owner_profiles (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, sealed TEXT NOT NULL, updated_at INTEGER NOT NULL)`);
  // The caller's number on a phone conversation (its external id is the call's), for the customer card.
  addColumnIfMissing(d, "conversations", "contact", "TEXT NOT NULL DEFAULT ''");
  // 7D.17 N2: when a person of the team last opened a handed-off conversation in the inbox (the only evidence that
  // the case was seen; without it, "seen" is unknown, never assumed either way).
  addColumnIfMissing(d, "conversations", "handoff_seen_at", "INTEGER");
  // Original background music made for the studio's videos (modules/studio/music.ts).
  d.exec(`CREATE TABLE IF NOT EXISTS music_tracks (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, file TEXT NOT NULL, brief TEXT NOT NULL DEFAULT '', seconds INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`);
  // The business's own domain, connected for them (modules/domains.ts).
  d.exec(`CREATE TABLE IF NOT EXISTS site_domains (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, host TEXT NOT NULL UNIQUE, base TEXT NOT NULL, mode TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'null', rid TEXT NOT NULL DEFAULT '', records TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, started_at INTEGER NOT NULL, checked_at INTEGER NOT NULL DEFAULT 0, reminded INTEGER NOT NULL DEFAULT 0, live_at INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '')`);
  addColumnIfMissing(d, "site_domains", "rid2", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "site_domains", "bare_ok", "INTEGER NOT NULL DEFAULT 0");
  // The owner's WhatsApp number is theirs once they send the business's code from it (ownerline.ts).
  d.exec(`CREATE TABLE IF NOT EXISTS owner_phone_verified (phone TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, at INTEGER NOT NULL)`);
  d.exec(`CREATE TABLE IF NOT EXISTS owner_line_codes (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, code TEXT NOT NULL, created_at INTEGER NOT NULL)`);
  // Conversations the owner had with the team (their mail, personal details, errands): owner eyes only.
  if (!(d.prepare("PRAGMA table_info(conversations)").all() as { name: string }[]).some((c) => c.name === "owner_private")) {
    addColumnIfMissing(d, "conversations", "owner_private", "INTEGER NOT NULL DEFAULT 0");
    // Until now nobody recorded who started a web chat: the ones that exist are kept for the owner.
    d.exec("UPDATE conversations SET owner_private = 1 WHERE kind = 'agent' AND channel = 'web'");
  }
  // One trial per business (modules/trial.ts): hashes only, kept after an account is deleted (so its
  // business column is not named workspace_id, which deletion clears).
  d.exec(`CREATE TABLE IF NOT EXISTS trial_ledger (key TEXT PRIMARY KEY, business TEXT NOT NULL, at INTEGER NOT NULL)`);
  addColumnIfMissing(d, "workspaces", "trial_full", "INTEGER NOT NULL DEFAULT 1");
  // Since when a business is on its plan, and when the files of its site became its own (0: they are not): bought
  // (modules/siteFiles.ts), or a year on Business, which stays true when the plan ends.
  if (!(d.prepare("PRAGMA table_info(workspaces)").all() as { name: string }[]).some((c) => c.name === "plan_since")) {
    d.exec("ALTER TABLE workspaces ADD COLUMN plan_since INTEGER NOT NULL DEFAULT 0");
    d.exec(`UPDATE workspaces SET plan_since = ${now()} WHERE plan != 'free'`);
  }
  addColumnIfMissing(d, "workspaces", "site_owned", "INTEGER NOT NULL DEFAULT 0");
  d.exec(`CREATE TRIGGER IF NOT EXISTS plan_moved AFTER UPDATE OF plan ON workspaces WHEN OLD.plan IS NOT NEW.plan BEGIN
    UPDATE workspaces SET plan_since = CAST(strftime('%s','now') AS INTEGER) * 1000,
      site_owned = CASE WHEN OLD.site_owned = 0 AND OLD.plan = 'business' AND OLD.plan_since > 0 AND CAST(strftime('%s','now') AS INTEGER) * 1000 - OLD.plan_since >= ${SITE_GIFT_DAYS * 864e5} THEN CAST(strftime('%s','now') AS INTEGER) * 1000 ELSE OLD.site_owned END
      WHERE id = NEW.id;
  END`);
  d.exec(`CREATE TABLE IF NOT EXISTS entitlement_lapses (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, what TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY (workspace_id, what))`);
  d.exec(`CREATE TABLE IF NOT EXISTS media_deleted (workspace_id TEXT NOT NULL, counted INTEGER NOT NULL, created_at INTEGER NOT NULL)`);
  d.exec(`CREATE TABLE IF NOT EXISTS email_verify (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, used_at INTEGER)`);
  addColumnIfMissing(d, "sessions", "created_at", "INTEGER NOT NULL DEFAULT 0");
  d.prepare("UPDATE sessions SET created_at = ? WHERE created_at = 0").run(Date.now());
  addColumnIfMissing(d, "api_keys", "created_by", "TEXT NOT NULL DEFAULT ''");
  // What a key opens: "" everything a key may do; "posts" only the posts the owner handed to Muse (modules/muse.ts).
  addColumnIfMissing(d, "api_keys", "scope", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "api_keys", "used_at", "INTEGER NOT NULL DEFAULT 0");
  // Knowledge a staff member added (not the owner): the team reads it, but it doesn't steer owner actions.
  addColumnIfMissing(d, "docs", "by_owner", "INTEGER NOT NULL DEFAULT 1");
  // The business's one primary owner (who opened it): no other owner can remove them or delete the business.
  addColumnIfMissing(d, "workspaces", "primary_owner", "TEXT NOT NULL DEFAULT ''");
  d.exec("UPDATE workspaces SET primary_owner = coalesce((SELECT user_id FROM members WHERE workspace_id = workspaces.id AND role = 'owner' ORDER BY rowid LIMIT 1), '') WHERE primary_owner = ''");
  // Stripe events already applied (Stripe may deliver one more than once).
  d.exec("CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL)");
  // Where each business was opened from (a one-way hash of the network), to limit full trials per network.
  d.exec("CREATE TABLE IF NOT EXISTS trial_networks (net TEXT NOT NULL, business TEXT NOT NULL, at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS trial_networks_net ON trial_networks(net, at)");
  // Waiting list: customers who want a time that is taken; a cancelled time is offered to them.
  d.exec(`CREATE TABLE IF NOT EXISTS waitlist (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    customer_name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', service TEXT NOT NULL DEFAULT '',
    from_date TEXT NOT NULL, to_date TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'waiting',
    offered_at INTEGER, conversation_id TEXT, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS waitlist_ws ON waitlist(workspace_id, status);
  CREATE TABLE IF NOT EXISTS chance_sent (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, phone TEXT NOT NULL, kind TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, phone, kind));
  CREATE TABLE IF NOT EXISTS recalls (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, phone TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, phone));`);
  // The owner's one switch: everything back to people (no AI replies, nothing sent on its own).
  addColumnIfMissing(d, "workspaces", "paused_at", "INTEGER");
  // Building a new business from the first answers runs on the server, not on the open screen: the owner may
  // leave and come back, and a restart picks it up again from what is kept here.
  d.exec(`CREATE TABLE IF NOT EXISTS onboarding_jobs (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT '',
    input TEXT NOT NULL,
    result TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL,
    finished_at INTEGER NOT NULL DEFAULT 0
  )`);
  // Starting from nothing (starter.ts): the page draft, the Google kit and the first-customers plan, each with its state.
  d.exec(`CREATE TABLE IF NOT EXISTS starter_kits (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    parts TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`);
  // The delivery check of a business page (siteInspect.ts): about which version of the page, what was found, and
  // whether the owner asked for the page to go online when it passes (1; 2: also with things worth correcting).
  d.exec(`CREATE TABLE IF NOT EXISTS site_checks (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    hash TEXT NOT NULL DEFAULT '',
    report TEXT NOT NULL DEFAULT '',
    publish INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`);
  // The pages our designer builds from an empty file (atelier/). Every try is a version of its own: one is being made,
  // one waits for the owner, one is online. Its pictures have random file names, which are also their addresses; a
  // version made out of another shares them. approved: null until the owner said yes (1) or no (0).
  d.exec(`CREATE TABLE IF NOT EXISTS site_pages (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    status TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT '',
    ask TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL DEFAULT '',
    files TEXT NOT NULL DEFAULT '{}',
    facts TEXT NOT NULL DEFAULT '{}',
    eyes TEXT NOT NULL DEFAULT '',
    faults TEXT NOT NULL DEFAULT '[]',
    stood TEXT NOT NULL DEFAULT '',
    card TEXT NOT NULL DEFAULT '',
    tries INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS site_pages_ws ON site_pages(workspace_id, version);
  CREATE TABLE IF NOT EXISTS site_page_pictures (
    page_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    file TEXT NOT NULL,
    w INTEGER NOT NULL,
    h INTEGER NOT NULL,
    mime TEXT NOT NULL,
    origin TEXT NOT NULL,
    cut INTEGER NOT NULL DEFAULT 0,
    face INTEGER NOT NULL DEFAULT 0,
    about TEXT NOT NULL DEFAULT '',
    made_from TEXT NOT NULL DEFAULT '[]',
    media_id TEXT NOT NULL DEFAULT '',
    approved INTEGER,
    note TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (page_id, name)
  );
  CREATE INDEX IF NOT EXISTS site_page_pictures_file ON site_page_pictures(file);
  CREATE TABLE IF NOT EXISTS site_photos (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    media_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    about TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, media_id)
  );`);
  // The films our director makes (reel/): kept while they are made, so a restart goes on from there; what comes out is a
  // piece like any other (media). Their pictures lie in site_page_pictures under the film's id.
  d.exec(`CREATE TABLE IF NOT EXISTS films (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT '',
    ask TEXT NOT NULL DEFAULT '',
    photos TEXT NOT NULL DEFAULT '[]',
    draw INTEGER NOT NULL DEFAULT 0,
    plan TEXT NOT NULL DEFAULT '',
    film TEXT NOT NULL DEFAULT '',
    score TEXT NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '',
    stood TEXT NOT NULL DEFAULT '',
    eyes TEXT NOT NULL DEFAULT '',
    faults TEXT NOT NULL DEFAULT '[]',
    media_id TEXT NOT NULL DEFAULT '',
    tries INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS films_ws ON films(workspace_id, created_at);`);
  // The posts and stories our designer makes one by one (poster/). Kept for a month with their pictures, so a change can go on from them.
  d.exec(`CREATE TABLE IF NOT EXISTS posters (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT '',
    format TEXT NOT NULL,
    ask TEXT NOT NULL DEFAULT '',
    photos TEXT NOT NULL DEFAULT '[]',
    draw INTEGER NOT NULL DEFAULT 0,
    from_id TEXT NOT NULL DEFAULT '',
    words TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    css TEXT NOT NULL DEFAULT '',
    js TEXT NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '',
    stood TEXT NOT NULL DEFAULT '',
    eyes TEXT NOT NULL DEFAULT '',
    faults TEXT NOT NULL DEFAULT '[]',
    media_id TEXT NOT NULL DEFAULT '',
    tries INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS posters_ws ON posters(workspace_id, created_at);`);
  // The logos our designer draws (logo/): what was asked, the drawings as they were written, and what the owner had before.
  d.exec(`CREATE TABLE IF NOT EXISTS logos (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT '',
    ask TEXT NOT NULL DEFAULT '',
    from_id TEXT NOT NULL DEFAULT '',
    from_at INTEGER NOT NULL DEFAULT 0,
    plan TEXT NOT NULL DEFAULT '',
    drafts TEXT NOT NULL DEFAULT '[]',
    made TEXT NOT NULL DEFAULT '[]',
    best INTEGER NOT NULL DEFAULT -1,
    chosen INTEGER NOT NULL DEFAULT -1,
    had TEXT NOT NULL DEFAULT '',
    eyes TEXT NOT NULL DEFAULT '',
    faults TEXT NOT NULL DEFAULT '[]',
    tries INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS logos_ws ON logos(workspace_id, created_at);`);
  // Whether the owner has looked at what came out: then the bar no longer calls them to it (modules/now.ts).
  // What the copywriter and the art director said before a logo was drawn.
  addColumnIfMissing(d, "logos", "crew", "TEXT NOT NULL DEFAULT ''");
  for (const t of ["logos", "site_pages"]) addColumnIfMissing(d, t, "seen", "INTEGER NOT NULL DEFAULT 0");
  // The music written for it, as it was measured (reel/compose.ts).
  addColumnIfMissing(d, "films", "music", "TEXT NOT NULL DEFAULT '[]'");
  // What the owner answered about pictures made with AI: also from my photos (me), only things and places (things), none.
  addColumnIfMissing(d, "workspaces", "site_ai", "TEXT NOT NULL DEFAULT ''");
  // The kind of site they asked for ('': the designer chooses) and how far its idea may go, 1 to 4 (shared/siteLook.ts).
  addColumnIfMissing(d, "workspaces", "site_look", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "workspaces", "site_far", "INTEGER NOT NULL DEFAULT 3");
  // And what they ask for on it, in their own words.
  addColumnIfMissing(d, "workspaces", "site_words", "TEXT NOT NULL DEFAULT ''");
  // The ideas for a post the team suggested last (modules/studio/ideas.ts).
  addColumnIfMissing(d, "workspaces", "studio_ideas", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "workspaces", "chances", "TEXT NOT NULL DEFAULT ''");
  // What the business sells, as it was photographed: never drawn anew.
  addColumnIfMissing(d, "site_page_pictures", "sold", "INTEGER NOT NULL DEFAULT 0");
  // What the owner needs from the team (customers, answering, booking, assistant, content), in their words too.
  addColumnIfMissing(d, "workspaces", "owner_needs", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "workspaces", "owner_needs_note", "TEXT NOT NULL DEFAULT ''");
  // The CEO's few messages that move a new business forward, each sent once.
  d.exec(`CREATE TABLE IF NOT EXISTS owner_nudges (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, key TEXT NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, key));`);
  // "personal": a person who only wants the assistant who calls for them (no business team).
  addColumnIfMissing(d, "workspaces", "kind", "TEXT NOT NULL DEFAULT 'business'");
  // Numbers whose owner asked, on a call, never to be called again: no assistant calls them, from any account.
  d.exec(`CREATE TABLE IF NOT EXISTS do_not_call (phone TEXT PRIMARY KEY, workspace_id TEXT, created_at INTEGER NOT NULL);`);
  // WhatsApp messages being answered, kept until the answer is out (a restart mid-answer resumes them).
  d.exec(`CREATE TABLE IF NOT EXISTS wa_answering (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, agent_id TEXT NOT NULL, sender TEXT NOT NULL, line TEXT NOT NULL, params TEXT NOT NULL, origin TEXT NOT NULL, created_at INTEGER NOT NULL);`);
  // What Nirit may tell and answer from on a call (the CEO's briefing), beside the task itself.
  addColumnIfMissing(d, "errands", "brief", "TEXT NOT NULL DEFAULT ''");
  // 7B: what really happened with the calendar for the appointment set on the call ('', added, not_connected, failed).
  addColumnIfMissing(d, "errands", "calendar", "TEXT NOT NULL DEFAULT ''");
  // 7B: two active bookings can never start at the same moment in one business, even from two
  // processes. An old install that already holds such a pair keeps working without the index (logged).
  // 7B: each broadcast send says how it went: sent, refused (one retry) or unknown (never resent).
  addColumnIfMissing(d, "broadcast_sends", "state", "TEXT NOT NULL DEFAULT 'sent'");
  addColumnIfMissing(d, "broadcast_sends", "error", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "broadcast_sends", "tries", "INTEGER NOT NULL DEFAULT 1");
  // 7B check: who or what the booking takes ('' = the business's one shared calendar, as today). A future
  // staff or room calendar gives each its own value, so two staff can take the same hour; the guard is
  // per business AND per resource. The overlap check itself (booking.ts busyBetween) runs inside an
  // IMMEDIATE transaction, so bookings that only partly overlap are refused too.
  addColumnIfMissing(d, "bookings", "resource", "TEXT NOT NULL DEFAULT ''");
  d.exec("DROP INDEX IF EXISTS bookings_one_active_start");
  try {
    d.exec("CREATE UNIQUE INDEX IF NOT EXISTS bookings_one_active_start_res ON bookings(workspace_id, resource, starts_at) WHERE status IN ('confirmed','pending')");
  } catch (e) {
    console.warn("bookings: same-start guard not added (existing overlapping bookings):", (e as Error).message);
  }
  // Where the business advertises, in the owner's words (asked once by the CEO; social.ts channelsPrompt).
  addColumnIfMissing(d, "workspaces", "owner_channels", "TEXT NOT NULL DEFAULT ''");
  // What led the owner to us at sign-up, as JSON (shared/cameFrom.ts); empty for whoever signed up before it was asked.
  addColumnIfMissing(d, "workspaces", "came_from", "TEXT NOT NULL DEFAULT ''");
  // Set at sign-in when the password would not pass today's check: the owner is asked, not forced, to change it.
  addColumnIfMissing(d, "users", "weak_password", "INTEGER NOT NULL DEFAULT 0");
  // The password before the last change (its hash) and when it was changed: typed again, it is told apart from a wrong one (auth.ts setPassword).
  addColumnIfMissing(d, "users", "password_was", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "users", "password_at", "INTEGER NOT NULL DEFAULT 0");
  // Usage notes already sent to the owner this month (80% and 100%), one each.
  d.exec(`CREATE TABLE IF NOT EXISTS meter_alerts (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, meter TEXT NOT NULL, month TEXT NOT NULL, level INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, meter, month, level));`);
  // WhatsApp's 24-hour window: each person's last message to a line, and messages waiting for a reply.
  d.exec(`CREATE TABLE IF NOT EXISTS wa_inbound (contact TEXT NOT NULL, line TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (contact, line));
  CREATE TABLE IF NOT EXISTS wa_pending (id INTEGER PRIMARY KEY AUTOINCREMENT, contact TEXT NOT NULL, line TEXT NOT NULL, body TEXT NOT NULL, media TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS wa_pending_contact ON wa_pending(contact, line);`);
  // When the team opened the page interview with the owner (once per business).
  d.exec(`CREATE TABLE IF NOT EXISTS site_interviews (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, invited_at INTEGER NOT NULL)`);
  // Records a customer conversation created, so its agent may update those and nothing else.
  d.exec(`CREATE TABLE IF NOT EXISTS conversation_records (conversation_id TEXT NOT NULL, record_id TEXT NOT NULL, PRIMARY KEY (conversation_id, record_id))`);
  // What agents may do alone (shared/approvals.ts).
  addColumnIfMissing(d, "workspaces", "approvals", "TEXT NOT NULL DEFAULT '{}'");
  // The business's public page (built from the profile), and an optional own domain for it.
  addColumnIfMissing(d, "workspaces", "site_slug", "TEXT");
  addColumnIfMissing(d, "workspaces", "site_content", "TEXT NOT NULL DEFAULT '{}'");
  // Department of an agent in the full team (ceo, marketing, sales, service, operations), '' for others.
  addColumnIfMissing(d, "agents", "department", "TEXT NOT NULL DEFAULT ''");
  // 7D.1: the old renames by name (Rona/Noa -> Maya, Marco -> Chiara, ...) ran here on every start, and
  // would also rename an agent the owner chose to call that. They now run once per business, only on an
  // agent identified by content, through the upgrade engine (server/upgrades/migrations.ts "legacy-names").
  // The agent's picture in the brand's set (e.g. "07" for the BEESNESS bee poses), '' for none.
  addColumnIfMissing(d, "agents", "avatar", "TEXT NOT NULL DEFAULT ''");
  // Full token accounting for cost: prompt-cache reads and writes, and web searches.
  addColumnIfMissing(d, "usage", "cache_read_tokens", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(d, "usage", "cache_write_tokens", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(d, "usage", "web_searches", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(d, "usage", "model", "TEXT NOT NULL DEFAULT ''");
  // The owner's own WhatsApp numbers (E.164, comma-separated): their line to the team.
  addColumnIfMissing(d, "workspaces", "owner_whatsapp", "TEXT NOT NULL DEFAULT ''");
  // Owners who set their number before numbers needed the code keep it, once: a number only one
  // business claims is that business's. Numbers two businesses claim wait for the code.
  if (!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'owner_phone_kept'").get()) {
    d.exec("BEGIN");
    const claims = new Map<string, string[]>();
    for (const w of d.prepare("SELECT id, owner_whatsapp FROM workspaces WHERE owner_whatsapp <> ''").all() as { id: string; owner_whatsapp: string }[])
      for (const p of new Set(w.owner_whatsapp.split(",").filter((x) => /^\+\d{7,15}$/.test(x)))) claims.set(p, [...(claims.get(p) ?? []), w.id]);
    const keep = d.prepare("INSERT OR IGNORE INTO owner_phone_verified (phone, workspace_id, at) VALUES (?,?,?)");
    for (const [p, ws] of claims) if (ws.length === 1) keep.run(p, ws[0], Date.now());
    // The marker last, in the same transaction: a crash halfway runs it all again next start.
    d.exec("CREATE TABLE owner_phone_kept (at INTEGER NOT NULL)");
    d.prepare("INSERT INTO owner_phone_kept (at) VALUES (?)").run(Date.now());
    d.exec("COMMIT");
  }
  // The morning brief: one message a day instead of many pings (on by default; the owner can turn it off).
  addColumnIfMissing(d, "workspaces", "morning_brief", "INTEGER NOT NULL DEFAULT 1");
  d.exec(`CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );`);
  d.exec(`CREATE TABLE IF NOT EXISTS google_accounts (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    email TEXT NOT NULL DEFAULT '',
    refresh_token TEXT NOT NULL,
    access_token TEXT NOT NULL DEFAULT '',
    expires_at INTEGER NOT NULL DEFAULT 0,
    scopes TEXT NOT NULL DEFAULT '',
    calendar_id TEXT NOT NULL DEFAULT 'primary',
    busy_at INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS google_oauth_state (state TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS google_busy (workspace_id TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS google_busy_ws ON google_busy(workspace_id, start);`);
  addColumnIfMissing(d, "bookings", "google_event_id", "TEXT");
  d.exec(`CREATE TABLE IF NOT EXISTS meta_accounts (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, page_id TEXT NOT NULL, page_name TEXT NOT NULL DEFAULT '', page_token TEXT NOT NULL, ig_id TEXT NOT NULL DEFAULT '', ig_username TEXT NOT NULL DEFAULT '', pages TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS social_posts (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, media_id TEXT NOT NULL, caption TEXT NOT NULL, targets TEXT NOT NULL, status TEXT NOT NULL, publish_at INTEGER NOT NULL, results TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS social_posts_due ON social_posts(status, publish_at);
  CREATE TABLE IF NOT EXISTS public_media (token TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, file TEXT NOT NULL, mime TEXT NOT NULL, expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS gbp_location (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, account TEXT NOT NULL, location TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL);`);
  d.exec(`CREATE TABLE IF NOT EXISTS launch_plans (workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE, plan TEXT NOT NULL, done TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL);`);
  d.exec(`CREATE TABLE IF NOT EXISTS settings_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS voice_agents (agent_id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, el_agent_id TEXT NOT NULL, config_hash TEXT NOT NULL, updated_at INTEGER NOT NULL);`);
  d.exec(`CREATE TABLE IF NOT EXISTS phone_calls (call_sid TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, started_at INTEGER NOT NULL, last_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS phone_calls_ws ON phone_calls(workspace_id, started_at);`);
  addColumnIfMissing(d, "phone_calls", "to_number", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "phone_calls", "kind", "TEXT NOT NULL DEFAULT 'in'");
  d.exec(`CREATE TABLE IF NOT EXISTS voice_clips (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, created_at INTEGER NOT NULL);`);
  d.exec(`CREATE TABLE IF NOT EXISTS alerts (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, day, kind)
  );`);
  d.exec(`CREATE TABLE IF NOT EXISTS briefs (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, day)
  );`);
  addColumnIfMissing(d, "workspaces", "site_enabled", "INTEGER NOT NULL DEFAULT 0");
  // When the owner went through the first questions (or skipped them); null sends a new owner to /welcome.
  addColumnIfMissing(d, "workspaces", "onboarded_at", "INTEGER");
  // The business's brand kit (shared/brandkit.ts): logo, colours, fonts.
  addColumnIfMissing(d, "workspaces", "brand_kit", "TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(d, "workspaces", "custom_domain", "TEXT");
  d.exec("CREATE UNIQUE INDEX IF NOT EXISTS workspaces_site_slug ON workspaces(site_slug) WHERE site_slug IS NOT NULL");
  d.exec("CREATE UNIQUE INDEX IF NOT EXISTS workspaces_custom_domain ON workspaces(custom_domain) WHERE custom_domain IS NOT NULL");
  // Addresses a business's page had before: they still lead to it (a link was already sent, a sign already printed), and no other business gets them.
  d.exec("CREATE TABLE IF NOT EXISTS site_old_slugs (slug TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, created_at INTEGER NOT NULL)");
  // Plans: trial end, and one row per AI reply for the monthly allowance.
  addColumnIfMissing(d, "workspaces", "trial_ends_at", "INTEGER");
  addColumnIfMissing(d, "workspaces", "stripe_customer", "TEXT");
  addColumnIfMissing(d, "workspaces", "stripe_subscription", "TEXT");
  // The business's own WhatsApp sender (a number approved on the platform's Twilio account).
  addColumnIfMissing(d, "workspaces", "whatsapp_from", "TEXT NOT NULL DEFAULT ''");
  // Content studio: photos the business uploads, and the images / videos made from them.
  d.exec(`CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    file TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '',
    meta TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS media_ws ON media(workspace_id, kind, created_at);`);
  // Articles on the business's page (/p/<slug>/blog/<post>).
  d.exec(`CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    excerpt TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    cover_id TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    created_at INTEGER NOT NULL,
    published_at INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS posts_slug ON posts(workspace_id, slug);`);
  // 7D.12: the topic an agent asked for, so the same article is not written twice.
  addColumnIfMissing(d, "posts", "topic", "TEXT NOT NULL DEFAULT ''");
  d.exec(`CREATE TABLE IF NOT EXISTS ai_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ai_replies_ws ON ai_replies(workspace_id, created_at);`);
  upgradeTables(d);
  approvalTables(d);
}

/**
 * 7D.13: who may approve (authority.ts): grants the owner gives staff, and the audit trail. And one
 * message per purpose: outbox.dedupe_key (e.g. reminder:<booking>@<time>) is unique among the messages
 * that still count (waiting, going out, sent, failed), whoever drafted them. Additive only.
 */
function approvalTables(d: DB) {
  d.exec(`CREATE TABLE IF NOT EXISTS approval_grants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    granted_by TEXT NOT NULL,
    granted_at INTEGER NOT NULL,
    revoked_at INTEGER,
    revoked_by TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS approval_grants_user ON approval_grants(workspace_id, user_id, kind);
  CREATE TABLE IF NOT EXISTS approval_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    kind TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    by_user TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS approval_audit_ws ON approval_audit(workspace_id, id);`);
  // 7D.14-T6: per-business overrides of pending product decisions (productDecisions.ts), set by the platform admin.
  d.exec("CREATE TABLE IF NOT EXISTS product_decisions (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, key TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('on','off')), set_by TEXT NOT NULL, set_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, key))");
  // Opt-outs of marketing by people not on the broadcast list (a lead, an e-mail contact), by phone or e-mail.
  d.exec("CREATE TABLE IF NOT EXISTS marketing_optouts (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, contact TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (workspace_id, contact))");
  // What a held WhatsApp message part is for: the held rest of a marketing message waits only while consent stands.
  addColumnIfMissing(d, "wa_pending", "purpose", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "wa_pending", "workspace_id", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "outbox", "dedupe_key", "TEXT NOT NULL DEFAULT ''");
  // 7D.13-S: who last changed a record's data, by kind (user, agent, customer, api): a record the owner
  // entered and someone outside later edited counts as outside text again (tools.ts query_records).
  addColumnIfMissing(d, "records", "updated_by", "TEXT NOT NULL DEFAULT ''");
  d.exec("CREATE UNIQUE INDEX IF NOT EXISTS outbox_dedupe ON outbox(workspace_id, dedupe_key) WHERE dedupe_key <> '' AND status IN ('pending','sending','sent','failed')");
}

/**
 * 7C: agent versions and upgrades (server/upgrades). Only empty tables and empty columns are added:
 * nothing here reads or changes an existing agent. Upgrades run only through server/upgrades/engine.ts.
 */
export function upgradeTables(d: DB) {
  // Which kind of agent this is in the catalog ('' = unknown or the owner's own agent) and its version.
  addColumnIfMissing(d, "agents", "catalog_key", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "agents", "catalog_version", "INTEGER NOT NULL DEFAULT 0");
  // 7D.1: where the agent's shared team rules are ('inline' = copied in rules, as before; 'runtime' = added at run time).
  addColumnIfMissing(d, "agents", "shared_rules", "TEXT NOT NULL DEFAULT 'inline'");
  // 7D.1-B: permissions the owner took away from this agent (tool keys). No upgrade or approval re-adds them.
  addColumnIfMissing(d, "agents", "denied_tools", "TEXT NOT NULL DEFAULT '[]'");
  // T12: which version of each runtime core text (upgrades/coreTexts.ts) the business is on, as JSON {key: version}.
  // '{}' = version 1 of every text (a business from before T12). A new business starts on the newest of its market;
  // an existing one moves only through a release (a platform migration, recorded and reversible).
  addColumnIfMissing(d, "workspaces", "core_texts", "TEXT NOT NULL DEFAULT '{}'");
  // 7D.14 T1B: a business that already existed before the active-agent allowance (a database from before 7D.13-P:
  // agents has no `paused` column yet) keeps its service until an explicit decision: up to the number of agents it
  // had then, the plan pauses none of them (agentLimit.ts), and customer channels it was answered on stay answered.
  // NULL = a business made since, under the 7D.13-P rules. Set once, before `paused` exists, so a second start (or a
  // start after a crash between the two steps) computes the same numbers.
  addColumnIfMissing(d, "workspaces", "legacy_agents", "INTEGER");
  if (!(d.prepare("PRAGMA table_info(agents)").all() as { name: string }[]).some((c) => c.name === "paused"))
    d.exec("UPDATE workspaces SET legacy_agents = (SELECT count(*) FROM agents a WHERE a.workspace_id = workspaces.id)");
  // 7D.13-P: '' = active; 'plan' = paused because the plan includes fewer active agents (comes back by
  // itself when there is room again); 'owner' = the owner paused it. Paused agents are kept, never deleted.
  // 7D.14-T1A: a database from before 7D.13-P (the production version) has no paused column. Its businesses
  // keep the service they had until the owner decides (owner's rule: no existing agent is switched off and
  // no existing business's service changes without an explicit decision): no agent is paused by the plan
  // (agents_plan_hold, cleared by the owner's own choice of active agents) and customer WhatsApp / e-mail
  // stay answered on Free (channels_plan_hold). Businesses created after the upgrade get the plan as built.
  const beforeP = !(d.prepare("PRAGMA table_info(agents)").all() as { name: string }[]).some((c) => c.name === "paused");
  addColumnIfMissing(d, "workspaces", "agents_plan_hold", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(d, "workspaces", "channels_plan_hold", "INTEGER NOT NULL DEFAULT 0");
  if (beforeP) d.exec("UPDATE workspaces SET agents_plan_hold = 1, channels_plan_hold = 1");
  addColumnIfMissing(d, "agents", "paused", "TEXT NOT NULL DEFAULT ''");
  // The agent allowance last seen (agentLimit.ts): agents paused by the plan come back only when it grows.
  addColumnIfMissing(d, "workspaces", "agents_limit_seen", "INTEGER");
  // 7D.1: routines know their catalog kind, version and the content they were installed from.
  addColumnIfMissing(d, "routines", "catalog_key", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "routines", "catalog_version", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(d, "routines", "base", "TEXT NOT NULL DEFAULT ''");
  // The agent that answers customers in the site chat, phone and video (X7). NULL: the old rule.
  addColumnIfMissing(d, "workspaces", "front_desk_agent_id", "TEXT");
  d.exec("DROP INDEX IF EXISTS agent_upgrades_once");
  d.exec(`CREATE TABLE IF NOT EXISTS agent_base (
    agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL,
    catalog_key TEXT NOT NULL,
    version INTEGER NOT NULL,
    locale TEXT NOT NULL,
    base TEXT NOT NULL,
    identified_by TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS agents_one_catalog_key ON agents(workspace_id, catalog_key) WHERE catalog_key != '';
  -- Found by the 7C load test: agents, routines and conversations had no index by business or agent,
  -- so every list scanned all businesses. Indexes only: no data changes.
  CREATE INDEX IF NOT EXISTS agents_ws ON agents(workspace_id, created_at);
  CREATE INDEX IF NOT EXISTS routines_ws_agent ON routines(workspace_id, agent_id);
  CREATE INDEX IF NOT EXISTS conversations_agent ON conversations(agent_id);

  CREATE TABLE IF NOT EXISTS agent_upgrades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    rollout_id TEXT NOT NULL DEFAULT '',
    workspace_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    catalog_key TEXT NOT NULL,
    action TEXT NOT NULL,
    from_version INTEGER NOT NULL,
    to_version INTEGER NOT NULL,
    before TEXT NOT NULL,
    after TEXT NOT NULL,
    base_before TEXT,
    decisions TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'applied',
    at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS agent_upgrades_once2 ON agent_upgrades(run_id, workspace_id, agent_id, action);
  CREATE INDEX IF NOT EXISTS agent_upgrades_ws ON agent_upgrades(workspace_id, at);
  CREATE TABLE IF NOT EXISTS agent_conflicts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL,
    agent_id TEXT NOT NULL DEFAULT '',
    catalog_key TEXT NOT NULL DEFAULT '',
    field TEXT NOT NULL,
    to_version INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS agent_conflicts_once ON agent_conflicts(workspace_id, agent_id, field, to_version);
  CREATE TABLE IF NOT EXISTS agent_grants (
    workspace_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    tool TEXT NOT NULL,
    to_version INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting',
    created_at INTEGER NOT NULL,
    PRIMARY KEY (agent_id, tool)
  );
  CREATE TABLE IF NOT EXISTS rollouts (
    id TEXT PRIMARY KEY,
    release TEXT NOT NULL,
    stages TEXT NOT NULL,
    stage INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ready',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS rollout_items (
    rollout_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    stage INTEGER NOT NULL,
    status TEXT NOT NULL,
    run_id TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    at INTEGER NOT NULL,
    PRIMARY KEY (rollout_id, workspace_id)
  );
  CREATE INDEX IF NOT EXISTS agent_base_ws ON agent_base(workspace_id);
  -- 7D.1: platform migrations done per business (shared rules to run time, old names), and the lease
  -- that lets only one server run a rollout at a time.
  CREATE TABLE IF NOT EXISTS platform_migrations (workspace_id TEXT NOT NULL, id TEXT NOT NULL, run_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (workspace_id, id));
  -- 7D.1-D: one record per produced piece, its brief and where it is (draft ... approved ... sent).
  CREATE TABLE IF NOT EXISTS productions (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, agent_id TEXT NOT NULL, format TEXT NOT NULL, brief TEXT NOT NULL, status TEXT NOT NULL, media TEXT NOT NULL DEFAULT '[]', review TEXT NOT NULL DEFAULT '{}', idem TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, parent_id TEXT, approved_by TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE UNIQUE INDEX IF NOT EXISTS productions_once ON productions(workspace_id, idem);
  CREATE INDEX IF NOT EXISTS productions_ws ON productions(workspace_id, created_at);
  -- 7D.4: money control. Every paid call reserves its worst case first (one row, unique key so a retry
  -- never counts twice), then settles at the real cost. Caps per call, task, piece, campaign, business
  -- per month, and the whole system per day and per month.
  CREATE TABLE IF NOT EXISTS budget_ledger (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, workspace_id TEXT NOT NULL, task TEXT NOT NULL DEFAULT '', piece TEXT NOT NULL DEFAULT '', campaign TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, what TEXT NOT NULL, model TEXT NOT NULL DEFAULT '', est_usd REAL NOT NULL, cost_usd REAL, state TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', month TEXT NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL, settled_at INTEGER);
  CREATE INDEX IF NOT EXISTS budget_ws_month ON budget_ledger(workspace_id, month);
  CREATE INDEX IF NOT EXISTS budget_month ON budget_ledger(month);
  CREATE INDEX IF NOT EXISTS budget_day ON budget_ledger(day);
  CREATE INDEX IF NOT EXISTS budget_task ON budget_ledger(task);
  CREATE INDEX IF NOT EXISTS budget_piece ON budget_ledger(workspace_id, piece);
  CREATE INDEX IF NOT EXISTS budget_campaign ON budget_ledger(workspace_id, campaign);
  CREATE TABLE IF NOT EXISTS budget_caps (level TEXT NOT NULL, scope TEXT NOT NULL, usd REAL NOT NULL, set_by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (level, scope));
  -- 7D.1-C: the owner's answers on the decisions screen (approved, declined, or "later" until a date).
  CREATE TABLE IF NOT EXISTS owner_decisions (workspace_id TEXT NOT NULL, item_key TEXT NOT NULL, state TEXT NOT NULL, decided_at INTEGER NOT NULL, later_until INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (workspace_id, item_key));
  -- 7D.2: the designer. References taken in (global, analysis text only, never images), learnings in
  -- separate layers (a business's own layers carry its workspace id and are never read by another),
  -- each business's visual language (versioned), and the directions proposed for a brief.
  CREATE TABLE IF NOT EXISTS design_refs (id TEXT PRIMARY KEY, url_key TEXT NOT NULL DEFAULT '', fingerprint TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE UNIQUE INDEX IF NOT EXISTS design_refs_fp ON design_refs(fingerprint);
  CREATE TABLE IF NOT EXISTS design_learnings (id TEXT PRIMARY KEY, workspace_id TEXT, layer TEXT NOT NULL, statement TEXT NOT NULL, source_kind TEXT NOT NULL, source_ref TEXT NOT NULL DEFAULT '', confidence REAL NOT NULL, retest TEXT NOT NULL, evidence TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS design_learnings_ws ON design_learnings(workspace_id, layer);
  CREATE TABLE IF NOT EXISTS brand_visual_language (workspace_id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, version));
  CREATE TABLE IF NOT EXISTS design_directions (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, brief TEXT NOT NULL, directions TEXT NOT NULL, chosen INTEGER, reason TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS design_critiques (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, subject TEXT NOT NULL, round INTEGER NOT NULL, media_id TEXT NOT NULL DEFAULT '', tech TEXT NOT NULL, blind TEXT, judgement TEXT, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS design_critiques_subject ON design_critiques(workspace_id, subject, round);
  CREATE INDEX IF NOT EXISTS design_directions_ws ON design_directions(workspace_id, created_at);
  -- 7D.4 part 6: one ad from an owner's photo, step by step (brief, photo reading, directions, method,
  -- pieces, critiques, phase times for the cost split), and the owner's decisions with their reasons.
  CREATE TABLE IF NOT EXISTS ad_jobs (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, status TEXT NOT NULL, request TEXT NOT NULL, media_id TEXT NOT NULL DEFAULT '', brief TEXT NOT NULL, photo TEXT NOT NULL DEFAULT '{}', directions_id TEXT NOT NULL DEFAULT '', method TEXT NOT NULL DEFAULT '{}', pieces TEXT NOT NULL DEFAULT '[]', phases TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS ad_jobs_ws ON ad_jobs(workspace_id, status, created_at);
  CREATE TABLE IF NOT EXISTS ad_decisions (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, job_id TEXT NOT NULL DEFAULT '', production_id TEXT NOT NULL, decision TEXT NOT NULL, reason TEXT NOT NULL, reason_kind TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS ad_decisions_ws ON ad_decisions(workspace_id, created_at);
  CREATE TABLE IF NOT EXISTS rollout_leases (rollout_id TEXT PRIMARY KEY, holder TEXT NOT NULL, expires_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS agent_grants_ws ON agent_grants(workspace_id, status);`);
  // 7D.5: the delivery requirements, the piece actually selected for delivery, and a preset an order (a runner,
  // a campaign) fixes before the designer starts.
  addColumnIfMissing(d, "ad_jobs", "delivery", "TEXT NOT NULL DEFAULT '{}'");
  // 7D.5: directions are weighed in a shuffled order; the order they were written in and who wrote them is kept.
  addColumnIfMissing(d, "design_directions", "written", "TEXT");
  addColumnIfMissing(d, "ad_jobs", "refs", "TEXT NOT NULL DEFAULT '[]'");
  // 7D.5-D: a new ad (concept step with Alon and Adi first) or an adaptation (price, size, text, an existing
  // campaign: no new concept), and the concept step's record (offered, failed, rejected with reason, chosen).
  addColumnIfMissing(d, "ad_jobs", "kind", "TEXT NOT NULL DEFAULT 'new'");
  addColumnIfMissing(d, "ad_jobs", "concepts", "TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing(d, "design_directions", "source", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "ad_jobs", "selected", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "ad_jobs", "selection", "TEXT NOT NULL DEFAULT '{}'");
  // 7D.6: a layer document refused before rendering is kept with the job, so a turn that stops (budget, error)
  // and a later turn can fix only its fields instead of losing it.
  addColumnIfMissing(d, "ad_jobs", "layer_draft", "TEXT NOT NULL DEFAULT ''");
  d.exec("CREATE TABLE IF NOT EXISTS ad_delivery_presets (workspace_id TEXT PRIMARY KEY, spec TEXT NOT NULL, created_at INTEGER NOT NULL)");
  // 7D.13-B: staff, services, rooms, time off, lodging units and stays (server/scheduleSchema.ts).
  migrateSchedule(d);
  // 7D.13 E: cost metering per call (economy/metering.ts): agent, task, route, cost and its basis on each usage row,
  // and the agent on each budget reservation. Additive; old rows keep their defaults.
  for (const [col, ddl] of USAGE_METER_COLUMNS) addColumnIfMissing(d, "usage", col, ddl);
  addColumnIfMissing(d, "budget_ledger", "agent_id", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "site_pages", "wrong", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "site_pages", "look", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(d, "site_pages", "far", "INTEGER NOT NULL DEFAULT 3");
  // Made in the free month (1), and what its owner was told of it since: that the month ends (2), that it is over (3).
  addColumnIfMissing(d, "site_pages", "trial", "INTEGER NOT NULL DEFAULT 0");
  d.exec("CREATE INDEX IF NOT EXISTS site_pages_trial ON site_pages(trial) WHERE trial > 0");
  // A talk with the team on the screen: whose it is, and what was asked and is not answered yet. Whoever leaves the page
  // and comes back finds it (routes/now.ts), also when a restart cut the answer off.
  d.exec(`CREATE TABLE IF NOT EXISTS talks (conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL DEFAULT '', asking TEXT NOT NULL DEFAULT '', asked_at INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '')`);
  // What was made or done for someone, from the press to its end: whoever left the page, or comes back the next day or after
  // a restart, is told how it ended, and the page it was asked on gets its answer (routes/now.ts). Kept for a day.
  d.exec(`CREATE TABLE IF NOT EXISTS works (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, user_id TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, agent TEXT NOT NULL DEFAULT '',
    private INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '', path TEXT NOT NULL DEFAULT '', href TEXT NOT NULL DEFAULT '', began_at INTEGER NOT NULL, ended_at INTEGER NOT NULL DEFAULT 0,
    ok INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '')`);
  d.exec("CREATE INDEX IF NOT EXISTS works_ws ON works(workspace_id, began_at)");
  d.exec(`CREATE INDEX IF NOT EXISTS talks_ws ON talks(workspace_id, user_id);
  -- What is happening now (modules/now.ts) is asked every few seconds while a page is open: each place by its business.
  CREATE INDEX IF NOT EXISTS conversations_human ON conversations(workspace_id) WHERE mode = 'human';
  CREATE INDEX IF NOT EXISTS outbox_ws ON outbox(workspace_id, status);
  CREATE INDEX IF NOT EXISTS social_posts_ws ON social_posts(workspace_id, publish_at);
  CREATE INDEX IF NOT EXISTS errands_ws ON errands(workspace_id, status);
  CREATE INDEX IF NOT EXISTS broadcasts_ws ON broadcasts(workspace_id, status);
  CREATE INDEX IF NOT EXISTS videos_ws ON videos(workspace_id, created_at);
  CREATE INDEX IF NOT EXISTS video_clips_ws ON video_clips(workspace_id, created_at);
  CREATE INDEX IF NOT EXISTS twin_videos_ws ON twin_videos(workspace_id, created_at);`);
  // 7D.16 M1: what is known about each call's money, apart (budget.ts header). Additive; old rows keep send_state ''.
  for (const [col, ddl] of [
    ["send_state", "TEXT NOT NULL DEFAULT ''"],
    ["measured_usd", "REAL"],
    ["partial_usd", "REAL"],
    ["verified_usd", "REAL"],
    ["verified_source", "TEXT NOT NULL DEFAULT ''"],
    ["resolution", "TEXT NOT NULL DEFAULT ''"],
    ["resolved_by", "TEXT NOT NULL DEFAULT ''"],
    ["resolved_at", "INTEGER"],
  ])
    addColumnIfMissing(d, "budget_ledger", col, ddl);
  d.exec("CREATE INDEX IF NOT EXISTS budget_send_state ON budget_ledger(send_state)");
  d.exec("CREATE INDEX IF NOT EXISTS usage_ws_time ON usage(workspace_id, created_at)");
}

export function addColumnIfMissing(d: DB, table: string, column: string, ddl: string) {
  const cols = d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

let shared: DB | null = null;
export function db(): DB {
  if (!shared) shared = openDb();
  return shared;
}
/** For tests: swap the shared connection. */
export function setDb(next: DB) {
  shared = next;
}

export const newId = () => crypto.randomUUID();
export const now = () => Date.now();

export function tx<T>(d: DB, fn: () => T, mode: "" | "IMMEDIATE" = ""): T {
  // IMMEDIATE takes the write lock before reading, so a check-then-insert cannot race another process.
  d.exec(mode ? `BEGIN ${mode}` : "BEGIN");
  try {
    const out = fn();
    d.exec("COMMIT");
    return out;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

export function logActivity(
  workspaceId: string,
  kind: string,
  summary: string,
  detail: unknown = {},
  agentId: string | null = null
) {
  db()
    .prepare("INSERT INTO activity (workspace_id, agent_id, kind, summary, detail, created_at) VALUES (?,?,?,?,?,?)")
    .run(workspaceId, agentId, kind, summary.slice(0, 500), JSON.stringify(detail), now());
}
