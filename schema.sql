PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('MEMBER', 'ADMIN')),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS donor_profiles (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
    blood_group TEXT NOT NULL CHECK (
        blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')
    ),
    city TEXT NOT NULL COLLATE NOCASE CHECK (length(trim(city)) BETWEEN 2 AND 60),
    area TEXT NOT NULL COLLATE NOCASE CHECK (length(trim(area)) BETWEEN 2 AND 60),
    available INTEGER NOT NULL CHECK (available IN (0, 1)),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS blood_requests (
    id INTEGER PRIMARY KEY,
    requester_id INTEGER NOT NULL REFERENCES users(id),
    blood_group TEXT NOT NULL CHECK (
        blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')
    ),
    city TEXT NOT NULL COLLATE NOCASE CHECK (length(trim(city)) BETWEEN 2 AND 60),
    area TEXT NOT NULL COLLATE NOCASE CHECK (length(trim(area)) BETWEEN 2 AND 60),
    note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 300),
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (
        status IN ('OPEN', 'IN_PROGRESS', 'FULFILLED', 'CANCELLED', 'CLOSED')
    ),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS donor_responses (
    id INTEGER PRIMARY KEY,
    request_id INTEGER NOT NULL REFERENCES blood_requests(id),
    donor_id INTEGER NOT NULL REFERENCES donor_profiles(id),
    response TEXT NOT NULL CHECK (response IN ('ACCEPT', 'DECLINE')),
    responded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (request_id, donor_id)
);

CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    request_id INTEGER NOT NULL REFERENCES blood_requests(id),
    message TEXT NOT NULL,
    read_status INTEGER NOT NULL DEFAULT 0 CHECK (read_status IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS donor_search
    ON donor_profiles (blood_group, available);
CREATE INDEX IF NOT EXISTS request_search
    ON blood_requests (status, blood_group);
CREATE INDEX IF NOT EXISTS request_owner
    ON blood_requests (requester_id, id);
CREATE INDEX IF NOT EXISTS response_donor
    ON donor_responses (donor_id, id);
CREATE INDEX IF NOT EXISTS notification_inbox
    ON notifications (user_id, read_status, id);
