const { openDatabase, store, transaction } = require('./database');
const { hashPassword } = require('./rules');

const suffix = '@example.test';

async function seed() {
    const password = await hashPassword('BloodMatchDemo24');
    const db = openDatabase();
    const data = store(db);

    try {
        const seeded = transaction(db, () => {
            if (data.counts().users) {
                if (process.argv.includes('--if-empty')) return false;
                throw new Error('Seeding requires an empty database. Use a fresh DB_FILE for a separate demo.');
            }

            const accounts = [
                ['Demo Administrator', 'admin', 'ADMIN'],
                ['Ananya Das', 'requester', 'MEMBER'],
                ['Rohan Deka', 'donor', 'MEMBER'],
                ['Mira Bora', 'mira', 'MEMBER'],
                ['Ishan Roy', 'ishan', 'MEMBER'],
                ['Nila Sharma', 'nila', 'MEMBER'],
                ['Kabir Sen', 'kabir', 'MEMBER'],
                ['Tara Nath', 'tara', 'MEMBER']
            ];
            const ids = new Map();
            for (const [name, alias, role] of accounts) {
                ids.set(alias, data.addUser(name, alias + suffix, password, role));
            }

            const profiles = [
                ['donor', 'O+', 'Guwahati', 'Dispur', 1],
                ['mira', 'O+', 'Guwahati', 'Dispur', 1],
                ['ishan', 'O+', 'Guwahati', 'Pan Bazaar', 1],
                ['nila', 'O+', 'Tezpur', 'Bam Parbatia', 1],
                ['kabir', 'O+', 'Guwahati', 'Dispur', 0],
                ['tara', 'A+', 'Guwahati', 'Dispur', 1]
            ];
            for (const [alias, blood_group, city, area, available] of profiles) {
                data.saveProfile(ids.get(alias), { blood_group, city, area }, available);
            }

            data.createRequest(ids.get('requester'), {
                blood_group: 'O+', city: 'Guwahati', area: 'Dispur'
            }, 'Fictional request for demonstrating location priority and donor responses.');
            data.createRequest(ids.get('requester'), {
                blood_group: 'A+', city: 'Guwahati', area: 'Dispur'
            }, 'Fictional request used to demonstrate exact recorded group matching.');
            data.createRequest(ids.get('requester'), {
                blood_group: 'O+', city: 'Tezpur', area: 'Bam Parbatia'
            }, 'Fictional request used to demonstrate a different city.');
            return true;
        });
        if (seeded) console.log('Demo accounts created. See README.md for the sign-in details.');
    } finally {
        db.close();
    }
}

seed().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
