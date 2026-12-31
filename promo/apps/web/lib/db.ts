import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export const DATA_DIR = process.env.NOVIS_DATA_DIR || path.join(process.cwd(), "data");
export const MEDIA_DIR = path.join(DATA_DIR, "media");
export const BROWSER_DIR = path.join(DATA_DIR, "browser");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  industry TEXT DEFAULT '',
  region TEXT DEFAULT '',
  website TEXT DEFAULT '',
  description TEXT DEFAULT '',
  brand_tone TEXT DEFAULT '',
  target_audience TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  type TEXT DEFAULT 'product',
  name TEXT NOT NULL,
  price TEXT DEFAULT '',
  category TEXT DEFAULT '',
  description TEXT DEFAULT '',
  ingredients TEXT DEFAULT '',
  usps TEXT DEFAULT '[]',
  facts TEXT DEFAULT '[]',
  keywords TEXT DEFAULT '[]',
  forbidden TEXT DEFAULT '[]',
  target TEXT DEFAULT '',
  proof TEXT DEFAULT '[]',
  links TEXT DEFAULT '[]',
  images TEXT DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  title TEXT NOT NULL,
  objective TEXT DEFAULT 'awareness',
  status TEXT DEFAULT 'active',
  keywords TEXT DEFAULT '[]',
  channels TEXT DEFAULT '[]',
  daily_target INTEGER DEFAULT 3,
  start_date TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  day TEXT NOT NULL,
  channel TEXT NOT NULL,
  format TEXT DEFAULT '',
  angle TEXT DEFAULT '',
  keyword TEXT DEFAULT '',
  status TEXT DEFAULT 'planned',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS contents (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  plan_id TEXT,
  client_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  format TEXT DEFAULT '',
  title TEXT DEFAULT '',
  body TEXT DEFAULT '',
  hashtags TEXT DEFAULT '[]',
  meta TEXT DEFAULT '{}',
  images TEXT DEFAULT '[]',
  status TEXT DEFAULT 'review',
  variant TEXT DEFAULT 'A',
  score REAL DEFAULT 0,
  review TEXT DEFAULT '[]',
  ai_model TEXT DEFAULT '',
  scheduled_at TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS publications (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  mode TEXT DEFAULT 'preview',
  status TEXT DEFAULT 'published',
  external_url TEXT,
  external_id TEXT,
  error TEXT,
  scheduled_at TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS metrics (
  id TEXT PRIMARY KEY,
  publication_id TEXT NOT NULL,
  content_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  views INTEGER DEFAULT 0,
  likes INTEGER DEFAULT 0,
  saves INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  clicks INTEGER DEFAULT 0,
  conversions INTEGER DEFAULT 0,
  rank INTEGER,
  simulated INTEGER DEFAULT 1,
  captured_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS channel_accounts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  handle TEXT DEFAULT '',
  status TEXT DEFAULT 'demo',
  config TEXT DEFAULT '{}',
  updated_at TEXT NOT NULL,
  UNIQUE(client_id, channel)
);
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  type TEXT DEFAULT 'info',
  message TEXT NOT NULL,
  detail TEXT DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contents_campaign ON contents(campaign_id);
CREATE INDEX IF NOT EXISTS idx_contents_client ON contents(client_id);
CREATE INDEX IF NOT EXISTS idx_plans_campaign ON plans(campaign_id);
CREATE INDEX IF NOT EXISTS idx_publications_content ON publications(content_id);
CREATE INDEX IF NOT EXISTS idx_metrics_content ON metrics(content_id);
`;

declare global {
  // eslint-disable-next-line no-var
  var __novisDb: Database.Database | undefined;
}

export function getDb(): Database.Database {
  if (globalThis.__novisDb) return globalThis.__novisDb;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.mkdirSync(BROWSER_DIR, { recursive: true });
  const db = new Database(path.join(DATA_DIR, "novis-promo.db"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  globalThis.__novisDb = db;
  return db;
}
