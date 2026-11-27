const test = require('node:test');
const assert = require('node:assert/strict');
const {
    emailAddress, location, nextStatuses, recordId, newPassword,
    hashPassword, verifyPassword
} = require('../src/rules');

test('U01 normalises and validates email addresses', () => {
    assert.equal(emailAddress('  DEMO@Example.Test '), 'demo@example.test');
    assert.throws(() => emailAddress('demo@local'), /valid email/);
});

test('U02 accepts an exact group and trims both location fields', () => {
    assert.deepEqual(location({ blood_group: 'O+', city: ' Tezpur ', area: ' Town ' }),
        { blood_group: 'O+', city: 'Tezpur', area: 'Town' });
});

test('U03 rejects invalid blood groups and incomplete location fields', () => {
    assert.throws(() => location({ blood_group: 'O' }), /blood group/);
    assert.throws(() => location({ blood_group: 'O+', city: '', area: 'Town' }), /City/);
    assert.throws(() => location({ blood_group: 'O+', city: 'Tezpur', area: 'x'.repeat(61) }), /Area/);
});

test('U04 enforces the terminal request statuses', () => {
    assert.deepEqual(nextStatuses('OPEN'), ['IN_PROGRESS', 'FULFILLED', 'CANCELLED', 'CLOSED']);
    assert.deepEqual(nextStatuses('IN_PROGRESS'), ['FULFILLED', 'CANCELLED', 'CLOSED']);
    for (const state of ['FULFILLED', 'CANCELLED', 'CLOSED', 'constructor']) {
        assert.deepEqual(nextStatuses(state), []);
    }
});

test('U05 accepts only a positive safe integer as a record reference', () => {
    assert.equal(recordId('23'), 23);
    for (const input of ['0', '2x', '-1', '1.5', '9007199254740992']) {
        assert.throws(() => recordId(input), /not found/);
    }
});

test('U06 hashes the same password with a fresh salt and verifies it', async () => {
    const password = newPassword('ClassDemo24!');
    const first = await hashPassword(password);
    const second = await hashPassword(password);
    assert.notEqual(first, second);
    assert.equal(await verifyPassword(password, first), true);
    assert.equal(await verifyPassword('WrongPassword', first), false);
    assert.throws(() => newPassword('short'), /10/);
});
