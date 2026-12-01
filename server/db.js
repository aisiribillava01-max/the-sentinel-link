/**
 * SQLite database layer using better-sqlite3 with automatic fallback to Node's built-in node:sqlite.
 * Tables: nodes, uplinks, gateway_receptions, alerts, messages, users, audit_log.
 */

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import bcrypt from 'bcryptjs';

const require = createRequire(import.meta.url);

async function createSqliteInstance(dbPath) {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  try {
    const BetterSqlite3 = require('better-sqlite3');
    const db = new BetterSqlite3(dbPath);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    return { db, driver: 'better-sqlite3' };
  } catch {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      db.exec('PRAGMA journal_mode = WAL;');
    }
    db.exec('PRAGMA foreign_keys = ON;');
    return { db, driver: 'node:sqlite' };
  }
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('command', 'officer', 'family')),
  display_name TEXT NOT NULL,
  linked_soldier_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS nodes (
  node_id TEXT PRIMARY KEY,
  callsign TEXT,
  unit TEXT,
  last_sf INTEGER,
  last_interval_sec INTEGER,
  last_status TEXT DEFAULT 'NORMAL',
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS uplinks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  packet_id TEXT NOT NULL UNIQUE,
  node_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  sf INTEGER NOT NULL,
  channel REAL NOT NULL,
  toa_ms REAL NOT NULL,
  is_sos INTEGER NOT NULL DEFAULT 0,
  is_abnormal INTEGER NOT NULL DEFAULT 0,
  incident_id TEXT,
  acked INTEGER NOT NULL DEFAULT 0,
  sim_time_sec REAL NOT NULL,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(node_id, seq)
);

CREATE TABLE IF NOT EXISTS gateway_receptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  packet_id TEXT NOT NULL,
  gateway_id TEXT NOT NULL,
  gateway_type TEXT NOT NULL,
  rssi_dbm REAL NOT NULL,
  snr_db REAL NOT NULL,
  dist_m REAL NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(packet_id, gateway_id),
  FOREIGN KEY(packet_id) REFERENCES uplinks(packet_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id TEXT NOT NULL UNIQUE,
  node_id TEXT NOT NULL,
  packet_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'resolved')),
  acked INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 1,
  sim_time_sec REAL NOT NULL,
  decided_by TEXT,
  decision_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id TEXT,
  node_id TEXT NOT NULL,
  soldier_label TEXT NOT NULL,
  status_code TEXT NOT NULL,
  message_text TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK(approval_status IN ('pending', 'approved', 'rejected')),
  approved_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  approved_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_username TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_uplinks_node_time ON uplinks(node_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_receptions_packet ON gateway_receptions(packet_id);
CREATE INDEX IF NOT EXISTS idx_messages_approval ON messages(approval_status, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(id DESC);
`;

export function getSeedUserConfig() {
  const isProd = process.env.NODE_ENV === 'production';
  const cmdPass = process.env.SEED_COMMAND_PASSWORD;
  const offPass = process.env.SEED_OFFICER_PASSWORD;
  const famPass = process.env.SEED_FAMILY_PASSWORD;

  if (isProd && (!cmdPass || !offPass || !famPass)) {
    throw new Error(
      'SEED_COMMAND_PASSWORD, SEED_OFFICER_PASSWORD, and SEED_FAMILY_PASSWORD must be set in production to seed users'
    );
  }

  return [
    ['command', cmdPass || 'sentinel-cmd-2025', 'command', 'HQ Sector Commander', null],
    ['officer', offPass || 'sentinel-off-2025', 'officer', 'Duty Medical Officer', null],
    ['family', famPass || 'sentinel-fam-2025', 'family', 'Soldier Family Portal', 'SLD-001'],
  ];
}

export function seedDefaultUsers(db) {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  if (existing && Number(existing.cnt) > 0) return;

  const insert = db.prepare(
    'INSERT INTO users (username, password_hash, role, display_name, linked_soldier_id) VALUES (?, ?, ?, ?, ?)'
  );
  const users = getSeedUserConfig();
  for (const [username, plainPassword, role, displayName, linkedSoldierId] of users) {
    insert.run(username, bcrypt.hashSync(plainPassword, 8), role, displayName, linkedSoldierId);
  }
}

export async function initDatabase(dbPath = process.env.DB_PATH || 'server/sentinel.db') {
  const { db, driver } = await createSqliteInstance(dbPath);
  db.exec(SCHEMA_SQL);
  seedDefaultUsers(db);
  return { db, driver };
}

export function writeAuditLog(db, { username, role, action, targetType = null, targetId = null, details = null }) {
  db.prepare(
    'INSERT INTO audit_log (actor_username, actor_role, action, target_type, target_id, details) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    username,
    role,
    action,
    targetType,
    targetId,
    details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null
  );
}
