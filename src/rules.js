const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveKey = promisify(scrypt);
const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const transitions = {
    OPEN: ['IN_PROGRESS', 'FULFILLED', 'CANCELLED', 'CLOSED'],
    IN_PROGRESS: ['FULFILLED', 'CANCELLED', 'CLOSED'],
    FULFILLED: [],
    CANCELLED: [],
    CLOSED: []
};

class FormError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

function clean(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function field(value, label, min, max) {
    const text = clean(value);
    if (text.length < min || text.length > max) {
        throw new FormError(`${label} must contain ${min}–${max} characters.`);
    }
    return text;
}

function emailAddress(value) {
    const email = field(value, 'Email', 5, 120).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new FormError('Enter a valid email address.');
    }
    return email;
}

function location(form) {
    if (!groups.includes(form.blood_group)) {
        throw new FormError('Select a blood group from the list.');
    }
    return {
        blood_group: form.blood_group,
        city: field(form.city, 'City', 2, 60),
        area: field(form.area, 'Area', 2, 60)
    };
}

function nextStatuses(status) {
    return Object.hasOwn(transitions, status) ? transitions[status] : [];
}

function recordId(value) {
    const id = Number(value);
    if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(id)) {
        throw new FormError('Record not found.', 404);
    }
    return id;
}

function newPassword(value) {
    if (typeof value !== 'string' || value.length < 10 || value.length > 128) {
        throw new FormError('Password must contain 10–128 characters.');
    }
    return value;
}

async function hashPassword(password) {
    const salt = randomBytes(16).toString('hex');
    const key = await deriveKey(password, salt, 64);
    return `${salt}:${key.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
    if (typeof password !== 'string' || password.length > 128) {
        return false;
    }
    const [salt, hex] = storedHash.split(':');
    const actual = await deriveKey(password, salt, 64);
    return timingSafeEqual(actual, Buffer.from(hex, 'hex'));
}

module.exports = {
    FormError, groups, field, emailAddress, location, nextStatuses,
    recordId, newPassword, hashPassword, verifyPassword
};
