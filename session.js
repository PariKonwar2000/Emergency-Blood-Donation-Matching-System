const { randomBytes } = require('node:crypto');

const cookieName = 'blood_match';
const lifetime = 2 * 60 * 60 * 1000;

function token() {
    return randomBytes(32).toString('hex');
}

function sessions({ secure = false } = {}) {
    const active = new Map();
    const cookie = {
        httpOnly: true, sameSite: 'lax', secure, path: '/'
    };

    return (req, res, next) => {
        const now = Date.now();
        for (const [id, session] of active) {
            if (session.expires <= now) active.delete(id);
        }

        const match = (req.headers.cookie || '').match(
            /(?:^|;\s*)blood_match=([a-f0-9]{64})(?:;|$)/
        );
        let id = match?.[1];

        function replace(userId = null) {
            active.delete(id);
            id = token();
            req.session = { userId, csrf: token(), expires: now + lifetime };
            active.set(id, req.session);
            res.cookie(cookieName, id, { ...cookie, maxAge: lifetime });
        }

        req.session = active.get(id);
        if (!req.session) replace();
        req.startSession = userId => replace(userId);
        req.endSession = () => {
            active.delete(id);
            res.clearCookie(cookieName, cookie);
        };
        next();
    };
}

module.exports = { sessions };
