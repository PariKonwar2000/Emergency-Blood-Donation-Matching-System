# Emergency Blood Donation Matching System

BCSP-064 local academic prototype. All demo accounts, requests and decisions use fictional data. The matching query compares stored group labels and location. Medical screening and clinical compatibility are outside the application.

## Run in Visual Studio Code

1. Install Node.js 24 or later, including npm.
2. Extract the ZIP and open the **blood-match** folder in VS Code.
3. Open **Terminal → New Terminal** and run:

   ```powershell
   node --version
   npm ci
   npm run seed
   npm start
   ```

4. Open <http://127.0.0.1:3000>. The server listens on loopback and writes its database under `data/`.
5. Run `npm test` in a second terminal. This runs 16 unit, SQLite integration and HTTP system tests against isolated databases.

`npm ci` initially needs access to the npm registry. There is no separate SQLite server to install.

## Demo logins

| Activity | Email |
| --- | --- |
| Requester | requester@example.test |
| Donor who can accept | donor@example.test |
| Second donor who can decline | mira@example.test |
| Read-only administrator | admin@example.test |

The shared sample password is `BloodMatchDemo24`.

Use separate browser profiles or a regular and a private window to sign in to two accounts at once. On a fresh seed, the requester can open request #1 to see four possible donors, or create a new O+ request for Guwahati and Dispur. As the donor, open **Matching requests** and accept the corresponding request. Sign in as the second donor to demonstrate Decline. Return to the requester tab and open **Notifications**, then **My requests** to view the decisions and update the status. The administrator can inspect the resulting records under **Administration**.

## Debug

Stop any running instance with **Ctrl+C**, choose **Run and Debug → Run Blood Match**, and press **F5**. Set a breakpoint in `src/server.js` at the response route, then step into `respond` in `src/database.js` to see validation and the transaction. For terminal hot reload, use `npm run dev`.

If port 3000 is busy, stop the other server or set a different port before starting. To create a separate demonstration database without disturbing existing rows, choose a fresh filename:

```powershell
$env:PORT = '3100'
$env:DB_FILE = 'data/demo-second.sqlite'
npm run seed
npm start
```

Reuse the same variables in that terminal to reopen the second database. `npm run seed` refuses to write to a database with existing users.

## Source map

- `src/server.js` handles web routes and keeps the current account on the request.
- `src/database.js` implements matching, responses and reports with bound SQL.
- `src/schema.sql` defines the five tables, constraints and indexes.
- `src/rules.js` and `src/session.js` handle validation, credentials and sessions.
- `views/` contains the EJS pages. `public/` contains CSS and the note counter.
- `tests/` covers the rules, database transactions and HTTP workflows.

The supplied configuration is for a single local instance. The session store is in memory, and sample credentials must remain confined to the demonstration data.
