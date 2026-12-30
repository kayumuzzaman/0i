// The schema for all six checkpoints. node:sqlite ships with Node 22 (it prints an ExperimentalWarning).
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,                       -- NULL for users who only sign in through a connection
  status TEXT NOT NULL DEFAULT 'active',    -- active | disabled
  failed_logins INTEGER NOT NULL DEFAULT 0, -- consecutive failures (checkpoint 1)
  webauthn_handle TEXT,                     -- random user handle for passkeys (checkpoint 6)
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,                 -- SHA-256 of the cookie value, never the value itself
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  idle_expires_at INTEGER NOT NULL,
  absolute_expires_at INTEGER NOT NULL,
  auth_time INTEGER NOT NULL,
  local_auth_time INTEGER,                  -- the last sign-in to WorkSphere itself, NULL when there was none
  amr TEXT NOT NULL,                        -- JSON array
  via TEXT NOT NULL,                        -- JSON array: password | passkey | email-link | conn_<id>
  csrf_secret TEXT NOT NULL,
  revoked_at INTEGER,
  revoked_reason TEXT,
  user_agent TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS email_tokens (
  token_hash TEXT PRIMARY KEY,              -- SHA-256 of the token in the link
  user_id TEXT NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL,                    -- verify | reset | magic | email-change
  sent_to TEXT NOT NULL,
  new_email TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS send_log (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sso_required INTEGER NOT NULL DEFAULT 0,
  connection_id TEXT
);
CREATE TABLE IF NOT EXISTS memberships (
  user_id TEXT NOT NULL REFERENCES users(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  role TEXT NOT NULL,
  PRIMARY KEY (user_id, workspace_id)
);
CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY,                      -- conn_acme
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  issuer TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_secret TEXT NOT NULL,
  verified_domains TEXT NOT NULL,           -- JSON array
  default_role TEXT NOT NULL DEFAULT 'member'
);
CREATE TABLE IF NOT EXISTS identities (
  connection_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (connection_id, subject)
);
CREATE TABLE IF NOT EXISTS login_txns (
  id_hash TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL,
  state TEXT NOT NULL,
  nonce TEXT NOT NULL,
  verifier TEXT NOT NULL,
  return_to TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id TEXT PRIMARY KEY,                      -- credential ID, base64url
  user_id TEXT NOT NULL REFERENCES users(id),
  public_key_jwk TEXT NOT NULL,
  counter INTEGER NOT NULL,
  backup_eligible INTEGER NOT NULL,
  backed_up INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS webauthn_challenges (
  key TEXT NOT NULL,                        -- session hash for registration, transaction id for sign-in
  purpose TEXT NOT NULL,                    -- register | authenticate
  challenge TEXT NOT NULL,
  user_id TEXT,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (key, purpose)
);
`;

export function openDb(file = ':memory:'): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // A worksphere.db made before this column existed.
  const columns = db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[];
  if (!columns.some((c) => c.name === 'local_auth_time')) db.exec('ALTER TABLE sessions ADD COLUMN local_auth_time INTEGER');
  return db;
}

/** Studio North (no SSO) and Acme (SSO required through its connection). */
export function seedWorkspaces(db: DatabaseSync, acmeIssuer = 'http://localhost:4000') {
  db.prepare('INSERT OR IGNORE INTO workspaces (id, name, sso_required, connection_id) VALUES (?, ?, ?, ?)').run('w_studio', 'Studio North', 0, null);
  db.prepare('INSERT OR IGNORE INTO workspaces (id, name, sso_required, connection_id) VALUES (?, ?, ?, ?)').run('w_acme', 'Acme Corp', 1, 'conn_acme');
  db.prepare(`INSERT OR REPLACE INTO connections (id, workspace_id, issuer, client_id, client_secret, verified_domains, default_role)
              VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run('conn_acme', 'w_acme', acmeIssuer, 'ws-at-acme', 'EXAMPLE-not-a-secret', JSON.stringify(['acme.example']), 'member');
}

export const json = <T>(text: unknown): T => JSON.parse(String(text)) as T;
