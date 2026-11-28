const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase, store } = require('../src/database');

const local = { blood_group: 'O+', city: 'Guwahati', area: 'Dispur' };

function setup(t) {
    const db = openDatabase(':memory:');
    t.after(() => db.close());
    const data = store(db);
    const requester = data.addUser('Requester', 'owner@example.test', 'fixture');
    const donor = data.addUser('Donor', 'donor@example.test', 'fixture');
    data.saveProfile(donor, local, 1);
    const request = data.createRequest(requester, local, '');
    return { db, data, requester, donor, request };
}

test('I01 ranks available exact matches across three tiers', t => {
    const { data, requester, request } = setup(t);
    const cases = [
        ['Other City', { ...local, city: 'Tezpur' }, 1],
        ['Same City', { ...local, city: 'guwahati', area: 'Fancy Bazaar' }, 1],
        ['Unavailable', local, 0],
        ['Other Group', { ...local, blood_group: 'A+' }, 1],
        ['Owner Profile', local, 1]
    ];
    for (const [name, details, available] of cases) {
        const id = name === 'Owner Profile' ? requester
            : data.addUser(name, name.replace(' ', '') + '@example.test', 'fixture');
        data.saveProfile(id, details, available);
    }
    const candidates = data.candidates(data.ownedRequest(request, requester));
    assert.deepEqual(candidates.map(row => row.name), ['Donor', 'Same City', 'Other City']);
});

test('I02 stores one response and creates one notification', t => {
    const { data, requester, donor, request } = setup(t);
    data.respond(donor, request, 'ACCEPT');
    assert.throws(() => data.respond(donor, request, 'DECLINE'), /already responded/);
    assert.equal(data.myResponses(donor)[0].response, 'ACCEPT');
    assert.equal(data.inbox(requester).length, 1);
    assert.equal(data.candidates(data.ownedRequest(request, requester)).length, 0);
    assert.equal(data.matchingRequests(data.profile(donor)).length, 0);
});

test('I03 rolls back the response when notification insertion fails', t => {
    const { db, data, requester, donor, request } = setup(t);
    db.exec(`CREATE TRIGGER reject_notification BEFORE INSERT ON notifications
        BEGIN SELECT RAISE(ABORT, 'Fixture failure'); END;`);
    assert.throws(() => data.respond(donor, request, 'ACCEPT'), /Fixture failure/);
    assert.equal(data.myResponses(donor).length, 0);
    assert.equal(data.inbox(requester).length, 0);
});

test('I04 closes a request, alerts respondents and blocks new responses', t => {
    const { data, requester, donor, request } = setup(t);
    data.respond(donor, request, 'DECLINE');
    data.changeStatus(request, requester, 'IN_PROGRESS');
    const another = data.addUser('Another', 'another@example.test', 'fixture');
    data.saveProfile(another, local, 1);
    assert.throws(() => data.respond(another, request, 'ACCEPT'), /no longer available/);
    data.changeStatus(request, requester, 'FULFILLED');
    assert.equal(data.inbox(donor).length, 2);
    assert.equal(data.ownedRequest(request, requester).status, 'FULFILLED');
    assert.throws(() => data.changeStatus(request, requester, 'OPEN'), /no longer available/);
});

test('I05 protects notification ownership and makes read updates repeatable', t => {
    const { data, requester, donor, request } = setup(t);
    data.respond(donor, request, 'DECLINE');
    const notice = data.inbox(requester)[0];
    assert.throws(() => data.markRead(notice.id, donor), /not found/);
    data.markRead(notice.id, requester);
    data.markRead(notice.id, requester);
    assert.equal(data.inbox(requester)[0].read_status, 1);
});

test('I06 preserves one donor profile and applies relational constraints', t => {
    const { db, data, donor } = setup(t);
    const initial = data.profile(donor);
    data.saveProfile(donor, local, 0);
    assert.equal(data.profile(donor).id, initial.id);
    assert.equal(data.profile(donor).available, 0);
    assert.throws(() => data.addUser('D2', 'DONOR@EXAMPLE.TEST', 'fixture'), /already registered/);
    assert.throws(() => data.saveProfile(999, local, 0), /FOREIGN KEY/);
});
