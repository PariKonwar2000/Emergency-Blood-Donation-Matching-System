const { DatabaseSync } = require('node:sqlite');
const { readFileSync, mkdirSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { FormError, nextStatuses } = require('./rules');

const defaultPath = join(__dirname, '..', 'data', 'blood-match.sqlite');

function openDatabase(filename = process.env.DB_FILE || defaultPath) {
    if (filename !== ':memory:') {
        mkdirSync(dirname(resolve(filename)), { recursive: true });
    }
    const db = new DatabaseSync(filename);
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
    db.exec(readFileSync(join(__dirname, 'schema.sql'), 'utf8'));
    return db;
}

function transaction(db, work) {
    db.exec('BEGIN IMMEDIATE');
    try {
        const result = work();
        db.exec('COMMIT');
        return result;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

function store(db) {
    const one = (sql, ...args) => db.prepare(sql).get(...args);
    const all = (sql, ...args) => db.prepare(sql).all(...args);
    const run = (sql, ...args) => db.prepare(sql).run(...args);

    function getUser(id) {
        return one(
            'SELECT id, name, email, role FROM users WHERE id = ? AND is_active = 1',
            id
        );
    }

    function findLogin(email) {
        return one(
            'SELECT id, password_hash FROM users WHERE email = ? AND is_active = 1',
            email
        );
    }

    function addUser(name, email, hash, role = 'MEMBER') {
        const result = run(`
            INSERT INTO users (name, email, password_hash, role)
            VALUES (?, ?, ?, ?) ON CONFLICT(email) DO NOTHING
        `, name, email, hash, role);
        if (!result.changes) {
            throw new FormError('This email address is already registered.', 409);
        }
        return result.lastInsertRowid;
    }

    function profile(userId) {
        return one('SELECT * FROM donor_profiles WHERE user_id = ?', userId);
    }

    function saveProfile(userId, details, available) {
        return run(`
            INSERT INTO donor_profiles (user_id, blood_group, city, area, available)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                blood_group = excluded.blood_group, city = excluded.city,
                area = excluded.area, available = excluded.available,
                updated_at = CURRENT_TIMESTAMP
        `, userId, details.blood_group, details.city, details.area, available);
    }

    function createRequest(userId, details, note) {
        return run(`
            INSERT INTO blood_requests (requester_id, blood_group, city, area, note)
            VALUES (?, ?, ?, ?, ?)
        `, userId, details.blood_group, details.city, details.area, note).lastInsertRowid;
    }

    function ownedRequest(id, ownerId) {
        const request = one(
            'SELECT * FROM blood_requests WHERE id = ? AND requester_id = ?',
            id, ownerId
        );
        if (!request) {
            throw new FormError('Request not found.', 404);
        }
        return request;
    }

    function myRequests(userId) {
        return all(`
            SELECT r.*, (SELECT count(*) FROM donor_responses x
                         WHERE x.request_id = r.id) AS responses
            FROM blood_requests r WHERE r.requester_id = ? ORDER BY r.id DESC
        `, userId);
    }

    function candidates(request) {
        if (request.status !== 'OPEN') {
            return [];
        }
        return all(`
            SELECT p.id, u.name, p.blood_group, p.city, p.area,
                CASE WHEN p.city = ? AND p.area = ? THEN 0
                     WHEN p.city = ? THEN 1 ELSE 2 END AS priority
            FROM donor_profiles p JOIN users u ON u.id = p.user_id
            WHERE p.blood_group = ? AND p.available = 1 AND u.is_active = 1
                AND p.user_id <> ?
                AND NOT EXISTS (
                    SELECT 1 FROM donor_responses x
                    WHERE x.request_id = ? AND x.donor_id = p.id
                )
            ORDER BY priority, p.id
        `, request.city, request.area, request.city, request.blood_group,
        request.requester_id, request.id);
    }

    function matchingRequests(donor) {
        if (!donor || !donor.available) {
            return [];
        }
        return all(`
            SELECT r.*,
                CASE WHEN r.city = ? AND r.area = ? THEN 0
                     WHEN r.city = ? THEN 1 ELSE 2 END AS priority
            FROM blood_requests r JOIN users u ON u.id = r.requester_id
            WHERE r.status = 'OPEN' AND r.blood_group = ?
                AND r.requester_id <> ? AND u.is_active = 1
                AND NOT EXISTS (
                    SELECT 1 FROM donor_responses x
                    WHERE x.request_id = r.id AND x.donor_id = ?
                )
            ORDER BY priority, r.id DESC
        `, donor.city, donor.area, donor.city, donor.blood_group, donor.user_id, donor.id);
    }

    function notify(userId, requestId, message) {
        run(`
            INSERT INTO notifications (user_id, request_id, message) VALUES (?, ?, ?)
        `, userId, requestId, message);
    }

    function changeStatus(id, ownerId, status) {
        transaction(db, () => {
            const request = ownedRequest(id, ownerId);
            if (!nextStatuses(request.status).includes(status)) {
                throw new FormError('This status change is no longer available.', 409);
            }
            run(`
                UPDATE blood_requests SET status = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, status, id);
            const recipients = all(`
                SELECT p.user_id FROM donor_responses x JOIN donor_profiles p
                ON p.id = x.donor_id WHERE x.request_id = ?
            `, id);
            for (const recipient of recipients) {
                notify(recipient.user_id, id,
                    `Request #${id} status changed to ${status.replace('_', ' ').toLowerCase()}.`);
            }
        });
    }

    function respond(userId, requestId, decision) {
        if (!['ACCEPT', 'DECLINE'].includes(decision)) {
            throw new FormError('Choose Accept or Decline.');
        }
        transaction(db, () => {
            const donor = profile(userId);
            const request = one(`
                SELECT r.* FROM blood_requests r JOIN users u ON u.id = r.requester_id
                WHERE r.id = ? AND u.is_active = 1
            `, requestId);
            if (!donor || !request || request.requester_id === userId) {
                throw new FormError('Request not available.', 404);
            }
            if (one('SELECT id FROM donor_responses WHERE request_id = ? AND donor_id = ?',
                requestId, donor.id)) {
                throw new FormError('You have already responded to this request.', 409);
            }
            if (request.status !== 'OPEN' || !donor.available
                || donor.blood_group !== request.blood_group) {
                throw new FormError('This request is no longer available for a response.', 409);
            }
            run(`
                INSERT INTO donor_responses (request_id, donor_id, response) VALUES (?, ?, ?)
            `, requestId, donor.id, decision);
            const verb = decision === 'ACCEPT' ? 'accepted' : 'declined';
            notify(request.requester_id, requestId, `A donor ${verb} request #${requestId}.`);
        });
    }

    function requestResponses(id) {
        return all(`
            SELECT x.response, x.responded_at, u.name
            FROM donor_responses x JOIN donor_profiles p ON p.id = x.donor_id
            JOIN users u ON u.id = p.user_id
            WHERE x.request_id = ? ORDER BY x.id DESC
        `, id);
    }

    function myResponses(userId) {
        return all(`
            SELECT x.request_id, x.response, x.responded_at, r.status, r.blood_group,
                   r.city, r.area
            FROM donor_responses x JOIN donor_profiles p ON p.id = x.donor_id
            JOIN blood_requests r ON r.id = x.request_id
            WHERE p.user_id = ? ORDER BY x.id DESC
        `, userId);
    }

    function inbox(userId) {
        return all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC', userId);
    }

    function markRead(id, userId) {
        if (!run('UPDATE notifications SET read_status = 1 WHERE id = ? AND user_id = ?',
            id, userId).changes) {
            throw new FormError('Notification not found.', 404);
        }
    }

    function report(section) {
        const queries = {
            users: 'SELECT id, name, role, is_active, created_at FROM users ORDER BY id DESC',
            donors: `SELECT p.id, u.name, p.blood_group, p.city, p.area, p.available
                     FROM donor_profiles p JOIN users u ON u.id = p.user_id ORDER BY p.id DESC`,
            requests: `SELECT id, blood_group, city, area, status, created_at
                       FROM blood_requests ORDER BY id DESC`,
            responses: `SELECT id, request_id, donor_id, response, responded_at
                        FROM donor_responses ORDER BY id DESC`,
            open: `SELECT id, blood_group, city, area, status, created_at
                   FROM blood_requests WHERE status = 'OPEN' ORDER BY id DESC`,
            groups: `SELECT p.blood_group, count(*) AS profiles, sum(
                        CASE WHEN u.is_active = 1 AND p.available = 1 THEN 1 ELSE 0 END
                     ) AS available FROM donor_profiles p JOIN users u ON u.id = p.user_id
                     GROUP BY p.blood_group ORDER BY p.blood_group`
        };
        if (!Object.hasOwn(queries, section)) {
            throw new FormError('Report not found.', 404);
        }
        return all(queries[section]);
    }

    function counts() {
        return one(`
            SELECT (SELECT count(*) FROM users) AS users,
                   (SELECT count(*) FROM donor_profiles) AS donors,
                   (SELECT count(*) FROM blood_requests) AS requests,
                   (SELECT count(*) FROM donor_responses) AS responses
        `);
    }

    return {
        getUser, findLogin, addUser, profile, saveProfile, createRequest, ownedRequest,
        myRequests, candidates, matchingRequests, changeStatus, respond, requestResponses,
        myResponses, inbox, markRead, report, counts
    };
}

module.exports = { openDatabase, store, transaction };
