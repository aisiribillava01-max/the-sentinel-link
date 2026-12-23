/**
 * SQLite database layer using better-sqlite3 with automatic fallback to Node's built-in node:sqlite.
 * Tables: nodes, uplinks, gateway_receptions, alerts, sos_timeline, messages, users, audit_log.
 * Supports idempotent migrations (CREATE TABLE IF NOT EXISTS + safe ALTER TABLE) without data loss.
 */

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import bcrypt from 'bcryptjs';
import { SOLDIER_REAL_NAMES } from './roster.js';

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
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_sim_time_sec REAL DEFAULT 0,
  contact_status TEXT DEFAULT 'ACTIVE',
  missed_checkins INTEGER DEFAULT 0,
  missing_since_sec REAL,
  last_vitals_severity TEXT DEFAULT 'NORMAL',
  dev_eui TEXT,
  firmware_version TEXT DEFAULT 'v1.0.0',
  registry_status TEXT DEFAULT 'provisioned'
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
  buffered INTEGER NOT NULL DEFAULT 0,
  origin_sim_time_sec REAL,
  forward_delay_sec REAL DEFAULT 0,
  dev_eui TEXT,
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
  decided_at TEXT,
  resolved_by TEXT,
  resolution_note TEXT,
  resolved_at TEXT,
  updated_at TEXT,
  last_gateway_id TEXT,
  last_rssi_dbm REAL
);

CREATE TABLE IF NOT EXISTS sos_timeline (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_username TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS missing_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id TEXT NOT NULL UNIQUE,
  node_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'missing' CHECK(status IN ('missing', 'acknowledged', 'found')),
  last_seen_sim_sec REAL NOT NULL,
  expected_interval_sec REAL NOT NULL,
  overdue_sec REAL NOT NULL,
  acknowledged_by TEXT,
  resolved_by TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS vitals_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_name TEXT NOT NULL UNIQUE,
  hr_low INTEGER NOT NULL DEFAULT 50,
  hr_high INTEGER NOT NULL DEFAULT 115,
  hr_critical_high INTEGER NOT NULL DEFAULT 145,
  spo2_low INTEGER NOT NULL DEFAULT 93,
  spo2_critical INTEGER NOT NULL DEFAULT 87,
  temp_low REAL NOT NULL DEFAULT 35.5,
  temp_high REAL NOT NULL DEFAULT 37.8,
  temp_critical REAL NOT NULL DEFAULT 39.0,
  auto_sos_on_critical INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS vitals_breaches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  packet_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('WARNING', 'CRITICAL')),
  reasons TEXT NOT NULL,
  heart_rate REAL,
  spo2 REAL,
  temp_c REAL,
  sim_time_sec REAL NOT NULL,
  acknowledged_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS store_forward_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  packet_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  gateway_id TEXT NOT NULL,
  origin_sim_time_sec REAL NOT NULL,
  delivered_sim_time_sec REAL NOT NULL,
  delay_sec REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS device_registry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dev_eui TEXT NOT NULL UNIQUE,
  node_id TEXT NOT NULL UNIQUE,
  callsign TEXT,
  unit TEXT,
  soldier_name TEXT,
  firmware_version TEXT DEFAULT 'v1.0.0',
  registered_by TEXT,
  status TEXT NOT NULL DEFAULT 'provisioned' CHECK(status IN ('provisioned', 'active', 'revoked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id TEXT,
  node_id TEXT NOT NULL,
  soldier_label TEXT NOT NULL,
  soldier_name TEXT,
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

CREATE TABLE IF NOT EXISTS rescue_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_node_id TEXT NOT NULL,
  incident_id TEXT,
  rescue_node_id TEXT NOT NULL,
  rescue_callsign TEXT NOT NULL,
  distance_m REAL,
  condition_summary TEXT,
  assigned_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'dispatched' CHECK(status IN ('dispatched', 'completed', 'cancelled')),
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_uplinks_node_time ON uplinks(node_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_receptions_packet ON gateway_receptions(packet_id);
CREATE INDEX IF NOT EXISTS idx_sos_timeline_incident ON sos_timeline(incident_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_missing_contacts_status ON missing_contacts(status, id DESC);
CREATE INDEX IF NOT EXISTS idx_vitals_breaches_node ON vitals_breaches(node_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_store_forward_time ON store_forward_log(id DESC);
CREATE INDEX IF NOT EXISTS idx_device_registry_node ON device_registry(node_id);
CREATE INDEX IF NOT EXISTS idx_messages_approval ON messages(approval_status, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(id DESC);
CREATE INDEX IF NOT EXISTS idx_rescue_target ON rescue_assignments(target_node_id, id DESC);
`;

const SAFE_ALTER_COLUMNS = [
  ['alerts', 'resolved_by', 'TEXT'],
  ['alerts', 'resolution_note', 'TEXT'],
  ['alerts', 'resolved_at', 'TEXT'],
  ['alerts', 'updated_at', 'TEXT'],
  ['alerts', 'last_gateway_id', 'TEXT'],
  ['alerts', 'last_rssi_dbm', 'REAL'],
  ['nodes', 'last_sim_time_sec', 'REAL DEFAULT 0'],
  ['nodes', 'contact_status', "TEXT DEFAULT 'ACTIVE'"],
  ['nodes', 'missed_checkins', 'INTEGER DEFAULT 0'],
  ['nodes', 'missing_since_sec', 'REAL'],
  ['nodes', 'last_vitals_severity', "TEXT DEFAULT 'NORMAL'"],
  ['nodes', 'dev_eui', 'TEXT'],
  ['nodes', 'firmware_version', "TEXT DEFAULT 'v1.0.0'"],
  ['nodes', 'registry_status', "TEXT DEFAULT 'provisioned'"],
  ['uplinks', 'buffered', 'INTEGER NOT NULL DEFAULT 0'],
  ['uplinks', 'origin_sim_time_sec', 'REAL'],
  ['uplinks', 'forward_delay_sec', 'REAL DEFAULT 0'],
  ['uplinks', 'dev_eui', 'TEXT'],
  ['messages', 'soldier_name', 'TEXT'],
];

/**
 * Safely add missing columns to existing SQLite tables without losing existing data.
 */
export function runSafeMigrations(db) {
  for (const [table, column, colType] of SAFE_ALTER_COLUMNS) {
    const existingCols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!existingCols.includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${colType}`);
    }
  }
}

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

  const famDefault = famPass || 'sentinel-fam-2025';
  const namedFamilyAccounts = SOLDIER_REAL_NAMES.map((fullName, idx) => {
    const parts = fullName.split(' ');
    const firstName = parts[0].toLowerCase();
    const lastName = parts.slice(1).join(' ') || fullName;
    const nodeId = `SLD-${String(idx + 1).padStart(3, '0')}`;
    return [
      `family_${firstName}`,
      famDefault,
      'family',
      `${lastName} Family (for ${fullName})`,
      nodeId,
    ];
  });

  return [
    ['command', cmdPass || 'sentinel-cmd-2025', 'command', 'HQ Sector Commander', null],
    ['officer', offPass || 'sentinel-off-2025', 'officer', 'Duty Medical Officer', null],
    ['family', famDefault, 'family', 'All Families Portal', null],
    ...namedFamilyAccounts,
  ];
}

export function seedDefaultUsers(db) {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  const insert = db.prepare(
    'INSERT OR IGNORE INTO users (username, password_hash, role, display_name, linked_soldier_id) VALUES (?, ?, ?, ?, ?)'
  );
  const users = getSeedUserConfig();
  const hashCache = new Map();
  const getHash = (pw) => {
    if (!hashCache.has(pw)) hashCache.set(pw, bcrypt.hashSync(pw, 8));
    return hashCache.get(pw);
  };

  if (!existing || Number(existing.cnt) === 0) {
    for (const [username, plainPassword, role, displayName, linkedSoldierId] of users) {
      insert.run(username, getHash(plainPassword), role, displayName, linkedSoldierId);
    }
    return;
  }

  // Safely add named per-soldier family accounts on existing databases without overwriting custom passwords
  for (const [username, plainPassword, role, displayName, linkedSoldierId] of users) {
    if (username.startsWith('family_')) {
      insert.run(username, getHash(plainPassword), role, displayName, linkedSoldierId);
    }
  }
}

export function seedDefaultVitalsRules(db) {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM vitals_rules').get();
  if (existing && Number(existing.cnt) > 0) return;
  db.prepare(
    `INSERT INTO vitals_rules (
       rule_name, hr_low, hr_high, hr_critical_high, spo2_low, spo2_critical,
       temp_low, temp_high, temp_critical, auto_sos_on_critical, updated_by
     ) VALUES ('default-tactical-triage', 50, 115, 145, 93, 87, 35.5, 37.8, 39.0, 1, 'system')`
  ).run();
}

export async function initDatabase(dbPath = process.env.DB_PATH || 'server/sentinel.db') {
  const { db, driver } = await createSqliteInstance(dbPath);
  db.exec(SCHEMA_SQL);
  runSafeMigrations(db);
  seedDefaultUsers(db);
  seedDefaultVitalsRules(db);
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

export function writeSosTimeline(db, { incidentId, eventType, username, role, details = null }) {
  db.prepare(
    'INSERT INTO sos_timeline (incident_id, event_type, actor_username, actor_role, details) VALUES (?, ?, ?, ?, ?)'
  ).run(
    incidentId,
    eventType,
    username,
    role,
    details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null
  );
}
