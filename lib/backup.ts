import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { db } from "./db";
import { UPLOADS_DIR } from "./attachments";
import { getServerSettings, getStoredJson, setStoredJson } from "./server-settings";

const execFileAsync = promisify(execFile);
const BACKUP_EXT = ".tar.gz";

export function backupDir(): string {
  return process.env.KIBON_BACKUP_DIR || path.join(process.cwd(), "data", "backups");
}

export function uploadsDir(): string {
  return process.env.KIBON_UPLOADS_DIR || UPLOADS_DIR;
}

export function dbFilePath(): string {
  return path.resolve(process.env.CHAT_DB_PATH ?? path.join(process.cwd(), "data", "chat.db"));
}

export type BackupInfo = {
  name: string;
  size: number;
  createdAt: string;
};

function timestamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function listBackups(): BackupInfo[] {
  const dir = backupDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(BACKUP_EXT))
    .map((name) => {
      const stat = fs.statSync(path.join(dir, name));
      return { name, size: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

function enforceRetention(keep: number): void {
  const backups = listBackups();
  for (const old of backups.slice(keep)) {
    try {
      fs.unlinkSync(path.join(backupDir(), old.name));
    } catch {
      // ignore cleanup failures
    }
  }
}

export async function createBackup(opts?: { label?: string; enforceRetention?: boolean }): Promise<BackupInfo> {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-backup-"));
  try {
    const stagedDb = path.join(staging, "chat.db");
    await db.$client.backup(stagedDb);

    const stagedUploads = path.join(staging, "uploads");
    const srcUploads = uploadsDir();
    if (fs.existsSync(srcUploads)) {
      fs.cpSync(srcUploads, stagedUploads, { recursive: true });
    } else {
      fs.mkdirSync(stagedUploads, { recursive: true });
    }

    let sessions = 0;
    let messages = 0;
    try {
      const snapshot = new Database(stagedDb, { readonly: true });
      sessions = (snapshot.prepare("SELECT COUNT(*) AS c FROM sessions").get() as { c: number }).c;
      messages = (snapshot.prepare("SELECT COUNT(*) AS c FROM messages").get() as { c: number }).c;
      snapshot.close();
    } catch {
      // counts are informational only
    }
    const manifest = {
      app: "kibon-chat",
      createdAt: new Date().toISOString(),
      sessions,
      messages,
      uploads: fs.readdirSync(stagedUploads).length,
    };
    fs.writeFileSync(path.join(staging, "manifest.json"), JSON.stringify(manifest, null, 2));

    const label = opts?.label ? `${opts.label.replace(/[^a-zA-Z0-9_-]/g, "")}-` : "";
    let name = `${label ? `kibon-${label}` : "kibon-backup"}-${timestamp()}${BACKUP_EXT}`;
    let counter = 2;
    while (fs.existsSync(path.join(dir, name))) {
      name = `${label ? `kibon-${label}` : "kibon-backup"}-${timestamp()}-${counter}${BACKUP_EXT}`;
      counter += 1;
    }
    const dest = path.join(dir, name);
    await execFileAsync("tar", ["-czf", dest, "-C", staging, "chat.db", "uploads", "manifest.json"], {
      timeout: 60_000,
      maxBuffer: 1024 * 1024,
    });
    if (opts?.enforceRetention !== false) {
      const keep = getServerSettings().backups.keep;
      enforceRetention(Math.max(1, keep));
    }
    const stat = fs.statSync(dest);
    return { name, size: stat.size, createdAt: stat.mtime.toISOString() };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

export function backupPath(name: string): string {
  const base = path.basename(name);
  if (base !== name || !/^[a-zA-Z0-9._-]+\.tar\.gz$/.test(base)) {
    throw new Error("잘못된 백업 파일 이름입니다.");
  }
  const full = path.join(backupDir(), base);
  if (!fs.existsSync(full)) throw new Error("백업 파일을 찾을 수 없습니다.");
  return full;
}

function copyRestoredUploads(stagedUploads: string): void {
  const target = uploadsDir();
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(target)) {
    fs.rmSync(path.join(target, entry), { recursive: true, force: true });
  }
  if (fs.existsSync(stagedUploads)) {
    fs.cpSync(stagedUploads, target, { recursive: true });
  }
}

function replaceLiveDatabase(sourceDbPath: string): void {
  const raw = db.$client;
  raw.pragma("wal_checkpoint(TRUNCATE)");
  raw.pragma("foreign_keys = OFF");
  try {
    raw.exec(`ATTACH DATABASE '${sourceDbPath.replace(/'/g, "''")}' AS restored`);
    const tables = raw
      .prepare("SELECT name, sql FROM restored.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string; sql: string }[];
    const sequence = raw
      .prepare("SELECT name FROM restored.sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")
      .get() as { name: string } | undefined;
    const objects = raw
      .prepare("SELECT type, name, sql FROM restored.sqlite_master WHERE type IN ('index', 'trigger') AND sql IS NOT NULL")
      .all() as { type: string; name: string; sql: string }[];

    const run = raw.transaction(() => {
      for (const t of tables) raw.exec(`DROP TABLE IF EXISTS main."${t.name}"`);
      for (const t of tables) raw.exec(t.sql);
      for (const t of tables) {
        raw.exec(`INSERT INTO main."${t.name}" SELECT * FROM restored."${t.name}"`);
      }
      if (sequence) {
        raw.exec("DELETE FROM main.sqlite_sequence");
        raw.exec("INSERT INTO main.sqlite_sequence SELECT * FROM restored.sqlite_sequence");
      }
    });
    run();
    for (const o of objects) {
      raw.exec(o.sql);
    }
    raw.exec("DETACH DATABASE restored");
    raw.pragma("foreign_keys = ON");
    raw.pragma("wal_checkpoint(TRUNCATE)");
  } catch (error) {
    try {
      raw.exec("DETACH DATABASE restored");
    } catch {
      // ignore
    }
    raw.pragma("foreign_keys = ON");
    throw error;
  }
}

export async function restoreBackup(name: string): Promise<{
  restored: string;
  preBackup: string;
  sessions: number;
  messages: number;
  uploads: number;
}> {
  const file = backupPath(name);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "kibon-restore-"));
  try {
    await execFileAsync("tar", ["-xzf", file, "-C", staging], { timeout: 60_000, maxBuffer: 1024 * 1024 });
    const stagedDb = path.join(staging, "chat.db");
    if (!fs.existsSync(stagedDb)) throw new Error("백업에 chat.db가 없습니다.");
    const check = new Database(stagedDb, { readonly: true, fileMustExist: true });
    let sessions = 0;
    let messages = 0;
    try {
      const integrity = check.prepare("PRAGMA integrity_check").get() as { integrity_check?: string };
      const value = integrity?.integrity_check ?? Object.values(integrity ?? {})[0];
      if (value !== "ok") throw new Error(`백업 DB가 손상되었습니다: ${String(value)}`);
      sessions = (check.prepare("SELECT COUNT(*) AS c FROM sessions").get() as { c: number }).c;
      messages = (check.prepare("SELECT COUNT(*) AS c FROM messages").get() as { c: number }).c;
    } finally {
      check.close();
    }

    const pre = await createBackup({ label: "pre-restore", enforceRetention: false });
    replaceLiveDatabase(stagedDb);
    copyRestoredUploads(path.join(staging, "uploads"));
    const uploads = fs.existsSync(uploadsDir()) ? fs.readdirSync(uploadsDir()).length : 0;
    return { restored: name, preBackup: pre.name, sessions, messages, uploads };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

function kstDateKey(date = new Date()): string {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Called from the scheduler tick; creates at most one automatic backup per KST day. */
export async function ensureDailyBackup(): Promise<BackupInfo | null> {
  if (process.env.NODE_ENV === "test") return null;
  const settings = getServerSettings();
  if (!settings.backups.enabled) return null;
  const today = kstDateKey();
  if (getStoredJson<string>("last_backup_day", "") === today) return null;
  try {
    const backup = await createBackup();
    setStoredJson("last_backup_day", today);
    return backup;
  } catch (error) {
    console.warn("[backup] daily backup failed:", error instanceof Error ? error.message : error);
    return null;
  }
}
