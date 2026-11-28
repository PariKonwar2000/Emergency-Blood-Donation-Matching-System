const express = require('express');
const { join, dirname } = require('node:path');
const { openDatabase, store } = require('./database');
const { sessions } = require('./session');
const {
    FormError, groups, field, emailAddress, location, nextStatuses,
    recordId, newPassword, hashPassword, verifyPassword
} = require('./rules');

const root = join(__dirname, '..');
const secure = process.env.SECURE_COOKIE === '1';

function createApp(db, { secureCookies = secure } = {}) {
    const app = express();
    const data = store(db);
    app.disable('x-powered-by');
    app.set('view engine', 'ejs');
    app.set('views', join(root, 'views'));

    app.use((req, res, next) => {
        res.set({
            'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:",
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer'
        });
        next();
    });
    app.use('/static', express.static(join(root, 'public')));
    app.use('/vendor', express.static(join(
        dirname(require.resolve('bootstrap/package.json')), 'dist', 'css'
    )));
    app.get('/favicon.ico', (req, res) => res.status(204).end());
    app.use(express.urlencoded({ extended: false, limit: '12kb', parameterLimit: 20 }));
    app.use(sessions({ secure: secureCookies }));

    app.use((req, res, next) => {
        res.set('Cache-Control', 'no-store');
        req.user = req.session.userId ? data.getUser(req.session.userId) : null;
        res.locals.user = req.user;
        res.locals.csrf = req.session.csrf;
        res.locals.groups = groups;
        res.locals.current = req.path;
        res.locals.flash = req.session.flash;
        delete req.session.flash;
        if (req.method === 'POST' && req.body?.csrf !== req.session.csrf) {
            return next(new FormError('The form expired. Open the page again and retry.', 403));
        }
        next();
    });

    function page(res, view, title, model = {}) {
        res.render('layout', { view, title, ...model });
    }

    function member(req, res, next) {
        if (!req.user) return res.redirect(303, '/login');
        next();
    }

    function admin(req, res, next) {
        if (req.user.role !== 'ADMIN') return next(new FormError('Administrator access is required.', 403));
        next();
    }

    function done(req, res, message, path) {
        req.session.flash = message;
        res.redirect(303, path);
    }

    app.get('/', (req, res) => {
        if (req.user) return res.redirect('/dashboard');
        page(res, 'home', 'Emergency Blood Donation Matching System');
    });

    app.get('/register', (req, res) => page(res, 'auth', 'Create an account', { mode: 'register' }));
    app.get('/login', (req, res) => page(res, 'auth', 'Sign in', { mode: 'login' }));

    app.post('/register', async (req, res) => {
        const name = field(req.body.name, 'Name', 2, 80);
        const email = emailAddress(req.body.email);
        const hash = await hashPassword(newPassword(req.body.password));
        const userId = data.addUser(name, email, hash);
        req.startSession(userId);
        done(req, res, 'Your account is ready.', '/dashboard');
    });

    app.post('/login', async (req, res) => {
        const account = data.findLogin(emailAddress(req.body.email));
        if (!account || !(await verifyPassword(req.body.password, account.password_hash))) {
            throw new FormError('Email or password is incorrect.', 401);
        }
        req.startSession(account.id);
        done(req, res, 'You are signed in.', '/dashboard');
    });

    app.post('/logout', member, (req, res) => {
        req.endSession();
        res.redirect(303, '/');
    });

    app.get('/dashboard', member, (req, res) => {
        const profile = data.profile(req.user.id);
        const requests = data.myRequests(req.user.id);
        const inbox = data.inbox(req.user.id);
        const openRequests = requests.filter(request => request.status === 'OPEN');
        const stats = [
            { label: 'My open requests', total: openRequests.length, path: '/requests' },
            { label: 'Matching requests', total: data.matchingRequests(profile).length, path: '/matching' },
            { label: 'Unread notifications', total: inbox.filter(item => !item.read_status).length,
                path: '/notifications' }
        ];
        page(res, 'dashboard', 'Operations dashboard', {
            profile, stats, openRequests: openRequests.slice(0, 5), activity: inbox.slice(0, 4)
        });
    });

    app.get('/profile', member, (req, res) => {
        page(res, 'editor', 'Donor profile', {
            mode: 'profile', values: data.profile(req.user.id) || {}
        });
    });

    app.post('/profile', member, (req, res) => {
        const values = location(req.body);
        data.saveProfile(req.user.id, values, Number(req.body.available === 'on'));
        done(req, res, 'Donor profile saved.', '/profile');
    });

    app.get('/requests/new', member, (req, res) => {
        page(res, 'editor', 'Create a blood request', { mode: 'request', values: {} });
    });

    app.post('/requests', member, (req, res) => {
        const values = location(req.body);
        const note = field(req.body.note, 'Note', 0, 300);
        const id = data.createRequest(req.user.id, values, note);
        done(req, res, 'Request published.', `/requests/${id}`);
    });

    app.get('/requests', member, (req, res) => {
        page(res, 'requests', 'My requests', { requests: data.myRequests(req.user.id) });
    });

    app.get('/requests/:id', member, (req, res) => {
        const request = data.ownedRequest(recordId(req.params.id), req.user.id);
        page(res, 'detail', `Request #${request.id}`, {
            request,
            candidates: data.candidates(request),
            responses: data.requestResponses(request.id),
            statuses: nextStatuses(request.status)
        });
    });

    app.post('/requests/:id/status', member, (req, res) => {
        const id = recordId(req.params.id);
        data.changeStatus(id, req.user.id, req.body.status);
        done(req, res, 'Request status updated.', `/requests/${id}`);
    });

    app.get('/matching', member, (req, res) => {
        const profile = data.profile(req.user.id);
        page(res, 'matching', 'Matching requests', {
            profile, requests: data.matchingRequests(profile)
        });
    });

    app.post('/requests/:id/respond', member, (req, res) => {
        data.respond(req.user.id, recordId(req.params.id), req.body.response);
        done(req, res, 'Your response was recorded.', '/responses');
    });

    app.get('/responses', member, (req, res) => {
        page(res, 'records', 'My responses', {
            rows: data.myResponses(req.user.id), tabs: null
        });
    });

    app.get('/notifications', member, (req, res) => {
        page(res, 'inbox', 'Notifications', { items: data.inbox(req.user.id) });
    });

    app.post('/notifications/:id/read', member, (req, res) => {
        data.markRead(recordId(req.params.id), req.user.id);
        done(req, res, 'Notification marked as read.', '/notifications');
    });

    const sections = {
        users: 'User records',
        donors: 'Donor profiles',
        requests: 'Blood requests',
        responses: 'Response records',
        open: 'Open requests',
        groups: 'Availability by blood group'
    };

    app.get('/admin', member, admin, (req, res) => {
        page(res, 'admin', 'Administration', { counts: data.counts(), sections });
    });

    app.get('/admin/:section', member, admin, (req, res) => {
        const section = req.params.section;
        const rows = data.report(section);
        page(res, 'records', sections[section], { rows, tabs: sections });
    });

    app.use((req, res, next) => next(new FormError('Page not found.', 404)));

    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        const known = error instanceof FormError;
        const status = known ? error.status : error.type === 'entity.too.large' ? 413 : 500;
        if (status === 500) console.error(error);
        const message = known ? error.message : status === 413
            ? 'The submitted form is too large.' : 'The server could not complete your request.';
        const fallback = req.path === '/register' || req.path === '/login' ? req.path : '/';
        res.status(status);
        res.render('layout', {
            view: 'error', title: 'Request could not be completed',
            user: null, csrf: '', flash: null, current: req.path,
            status, message, fallback, ...res.locals
        });
    });

    return app;
}

if (require.main === module) {
    const port = Number(process.env.PORT || 3000);
    const host = process.env.HOST || '127.0.0.1';
    const db = openDatabase();
    const server = createApp(db).listen(port, host, () => {
        console.log(`Blood Match is listening on http://${host}:${port}`);
    });
    for (const signal of ['SIGINT', 'SIGTERM']) {
        process.once(signal, () => server.close(() => db.close()));
    }
}

module.exports = { createApp };
