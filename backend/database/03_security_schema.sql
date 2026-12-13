-- 1. Define the authorized platform roles
CREATE TYPE user_role AS ENUM (
    'Colbits administrator',
    'consultation user'
);

-- 2. Create the custom users table
-- full_name (SCRUM-304/340): required by POST /users, but nullable here so accounts created before
-- the column existed keep working. The backend adds the column on start to a database loaded
-- before this change (src/auth/user.entity.ts, USERS_FULL_NAME_COLUMN_SQL). Keep both identical.
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    full_name TEXT,
    password_hash TEXT NOT NULL, 
    role user_role NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Create the scope assignments table for consultation users
CREATE TABLE user_scopes (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL, 
    entity_id TEXT NOT NULL, 
    UNIQUE(user_id, entity_type, entity_id)
);

-- 4. Create the token blacklist table for logout (SCRUM-147 / F-11)
CREATE TABLE token_blacklist (
    id SERIAL PRIMARY KEY,
    token TEXT UNIQUE NOT NULL,
    invalidated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 5. Sessions (NF-06) and failed-login lockout (NF-05), SCRUM-281/282/303.
-- The backend also creates both tables on start (src/auth/session-security.ts), so a database
-- loaded before this change needs no manual step. Keep the two definitions identical.
CREATE TABLE IF NOT EXISTS user_sessions (
    session_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    last_activity_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_sessions_user_id_idx ON user_sessions (user_id);

CREATE TABLE IF NOT EXISTS login_lockouts (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMP WITH TIME ZONE
);

-- 6. Password reset links (F-05, NF-04). Only the SHA-256 of each token is stored.
-- The backend also creates the table on start (src/password-reset/password-reset.sql.ts), so a
-- database loaded before this change needs no manual step. Keep the two definitions identical.
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user_id_idx ON password_reset_tokens (user_id);

-- 7. Insert test accounts (Both use the bcrypt hash for 'adminpassword')
INSERT INTO users (username, password_hash, role) 
VALUES 
    ('admin@colbits.com', E'$2b$10$qU/WlDIpMkzSurINwDX7mO9bD.Qoz3e1xwUSlVb3OrlyLAf0wvfJm', 'Colbits administrator'),
    ('client@colbits.com', E'$2b$10$qU/WlDIpMkzSurINwDX7mO9bD.Qoz3e1xwUSlVb3OrlyLAf0wvfJm', 'consultation user');

-- Names of the test accounts (SCRUM-340), set apart so the rows above stay as they were.
UPDATE users SET full_name = 'Colbits Administrator' WHERE username = 'admin@colbits.com';
UPDATE users SET full_name = 'Demo Client' WHERE username = 'client@colbits.com';

-- 8. Assign sample scope to the consultation user
-- entity_id is the numeric id for zone, substation and circuit, and the node name for node.
-- Never a circuit name: 'CTO 1' exists twice (circuit ids 1 and 3), so only the id is unambiguous.
INSERT INTO user_scopes (user_id, entity_type, entity_id) 
VALUES 
    (2, 'circuit', '1'),
    (2, 'node', '0000100001');