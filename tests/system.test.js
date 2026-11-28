const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { openDatabase, store } = require('../src/database');
const { hashPassword } = require('../src/rules');
const { createApp } = require('../src/server');

const credentials = { email: 'person@example.test', password: 'TestPassword24' };
const fields = { blood_group: 'B+', city: 'Guwahati', area: 'Dispur' };

function browser(base) {
    let cookie = '';
    return async (path, body) => {
        const headers = { Cookie: cookie };
        if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
        const response = await fetch(base + path, {
            method: body ? 'POST' : 'GET',
            headers,
            body: body ? new URLSearchParams(body) : undefined,
            redirect: 'manual'
        });
        const setCookie = response.headers.get('set-cookie');
        if (setCookie) cookie = setCookie.split(';')[0];
        const html = await response.text();
        return {
            status: response.status, html, headers: response.headers,
            csrf: html.match(/name="csrf" value="([a-f0-9]+)"/)?.[1]
        };
    };
}

async function setup(t) {
    const db = openDatabase(':memory:');
    const server = createApp(db).listen(0, '127.0.0.1');
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        db.close();
    });
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    return { client: () => browser(base), db, data: store(db) };
}

async function register(client, email = credentials.email) {
    const { csrf } = await client('/register');
    return client('/register', { ...credentials, email, name: 'Sample Person', csrf });
}

test('S01 registers, rotates the session, rejects duplicates, signs out and signs back in', async t => {
    const { client } = await setup(t);
    const person = client();
    const form = await person('/register');
    assert.match(form.headers.get('set-cookie'), /HttpOnly.*SameSite=Lax/i);
    const response = await person('/register', {
        ...credentials, name: 'Sample Person', csrf: form.csrf
    });
    assert.equal(response.status, 303);
    assert.notEqual(response.headers.get('set-cookie'), form.headers.get('set-cookie'));
    const { csrf, html } = await person('/dashboard');
    assert.match(html, /Welcome, Sample Person/);
    assert.equal((await register(client(), 'PERSON@EXAMPLE.TEST')).status, 409);
    assert.equal((await person('/logout', { csrf })).status, 303);
    assert.equal((await person('/dashboard')).headers.get('location'), '/login');
    const login = await person('/login');
    assert.equal((await person('/login', { ...credentials, password: 'wrong', csrf: login.csrf })).status, 401);
    assert.equal((await person('/login', { ...credentials, csrf: login.csrf })).status, 303);
});

test('S02 checks CSRF, route ownership and HTML escaping', async t => {
    const { client } = await setup(t);
    const owner = client();
    const other = client();
    await register(owner);
    await register(other, 'other@example.test');
    assert.equal((await owner('/requests', fields)).status, 403);
    const { csrf } = await owner('/requests/new');
    const bad = await owner('/requests', { ...fields, csrf, blood_group: 'B' });
    assert.equal(bad.status, 400);
    const good = await owner('/requests', { ...fields, csrf, note: '<b>sample</b>' });
    assert.equal(good.status, 303);
    const path = good.headers.get('location');
    const detail = await owner(path);
    assert.match(detail.html, /&lt;b&gt;sample&lt;\/b&gt;/);
    assert.equal((await other(path)).status, 404);
    assert.equal((await other('/admin')).status, 403);
});

test('S03 follows the request, profile, response, inbox and fulfilment workflow', async t => {
    const { client } = await setup(t);
    const owner = client();
    const donor = client();
    await register(owner);
    await register(donor, 'donor@example.test');
    const ownerToken = (await owner('/requests/new')).csrf;
    const created = await owner('/requests', { ...fields, csrf: ownerToken, note: '' });
    const path = created.headers.get('location');
    const donorToken = (await donor('/profile')).csrf;
    await donor('/profile', { ...fields, available: 'on', csrf: donorToken });
    assert.match((await donor('/matching')).html, /Same area/);
    const decision = { response: 'ACCEPT', csrf: donorToken };
    assert.equal((await donor(path + '/respond', decision)).status, 303);
    assert.equal((await donor(path + '/respond', decision)).status, 409);
    assert.match((await owner('/notifications')).html, /A donor accepted request/);
    assert.equal((await owner('/notifications/1/read', { csrf: ownerToken })).status, 303);
    assert.equal((await owner(path + '/status', { csrf: ownerToken, status: 'FULFILLED' })).status, 303);
    assert.match((await donor('/responses')).html, /FULFILLED/);
    assert.match((await donor('/notifications')).html, /changed to fulfilled/);
});

test('S04 gives the administrator summary and the six report views', async t => {
    const { client, data } = await setup(t);
    const admin = client();
    data.addUser('Demo Admin', credentials.email, await hashPassword(credentials.password), 'ADMIN');
    const { csrf } = await admin('/login');
    await admin('/login', { ...credentials, csrf });
    assert.match((await admin('/admin')).html, /Review sample records/);
    for (const section of ['users', 'donors', 'requests', 'responses', 'open', 'groups']) {
        assert.equal((await admin('/admin/' + section)).status, 200);
    }
    assert.equal((await admin('/admin/constructor')).status, 404);
});
