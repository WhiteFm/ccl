-- Constraints also protect the database if a future route omits a check.
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL,
    login_key TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'moderator'))
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL,
    expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);

CREATE TABLE IF NOT EXISTS characters (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL CHECK (status IN ('draft', 'submitted', 'approved', 'returned')),
    version INTEGER NOT NULL CHECK (version > 0),
    data TEXT NOT NULL CHECK (json_valid(data)),
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS characters_owner ON characters(owner_id, updated_at);
CREATE INDEX IF NOT EXISTS characters_status ON characters(status, updated_at);

CREATE TABLE IF NOT EXISTS events (
    character_id INTEGER NOT NULL REFERENCES characters(id),
    version INTEGER NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL CHECK (action IN ('create', 'edit', 'submit', 'withdraw', 'approve', 'return')),
    comment TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (character_id, version)
);
