# Putting Jeezy's Home Budget Solution live on Spaceship

You need: a Spaceship **Web Hosting** plan (Essential or higher — it includes cPanel, Node.js and MySQL), the domain **pulaplanner.com** (already registered at Spaceship), and this GitHub repository.

## 1. Point the domain at the hosting
When you buy the hosting plan, choose **pulaplanner.com** as its main domain; Spaceship sets the DNS for you. Wait until `http://pulaplanner.com` shows the Spaceship placeholder page (this can take up to an hour).

## 2. Turn on HTTPS
cPanel → **SSL/TLS Status** → select the domain → **Run AutoSSL**. Wait until it shows a green padlock.

## 3. Create the database
cPanel → **MySQL® Databases**:
1. Create a database, e.g. `jeezys` (cPanel names it `cpaneluser_jeezys`).
2. Create a user with a strong password.
3. **Add user to database** → tick **ALL PRIVILEGES**.
Write down the full database name, user name and password.

## 4. Get the code from GitHub
cPanel → **Git™ Version Control** → **Create**:
- Clone URL: `https://github.com/josephmolifi-ux/jeezys-home-budget.git`
- Repository path: `jeezys-home-budget` (in your home folder — **not** inside `public_html`)
- Repository name: `jeezys-home-budget`

To get updates later: Git Version Control → **Manage** → **Pull or Deploy** → **Update from Remote**, then restart the app (step 7).

## 5. Create the Node.js app
cPanel → **Setup Node.js App** → **Create Application**:
- Node.js version: the newest 20.x or 22.x
- Application mode: **Production**
- Application root: `jeezys-home-budget`
- Application URL: `pulaplanner.com` (leave the path empty)
- Application startup file: `server.js`

Press **Create**.

## 6. Add the settings (environment variables)
On the same page, under **Environment variables**, add each line from `.env.example` with your real values:

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `SESSION_SECRET` | a long random text — at least 40 characters, never shared |
| `DB_HOST` | `localhost` |
| `DB_NAME` | the full database name from step 3 |
| `DB_USER` | the full user name from step 3 |
| `DB_PASSWORD` | the password from step 3 |
| `CANONICAL_HOST` | `pulaplanner.com` (sends www.pulaplanner.com visitors to the main address) |
| `ADMIN_EMAILS` | your email (you'll sign up with it to use `/admin`) |
| `PAY_ORANGE`, `PAY_MYZAKA`, `PAY_SMEGA`, `PAY_BANK`, `PAY_CARD` | the payment details customers should pay into |

Press **Save**.

## 7. Install and start
Still on the app's page: press **Run NPM Install**, wait for it to finish, then press **Restart**.
Open `https://pulaplanner.com` — you should see the home page. The database tables are created on the first start.

## 8. Make yourself the admin
Sign up on the site with the email you put in `ADMIN_EMAILS`, then open `https://pulaplanner.com/admin`.

## 9. Before you take real customers
- Fill in the bracketed details in `public/privacy.html` and have it checked against Botswana's Data Protection Act.
- Create the mailbox **support@pulaplanner.com** in cPanel → **Email Accounts** (the privacy notice and log-in page point customers to it).
- Test a full sign-up → plan request → **Mark paid** cycle yourself.
- In cPanel → **Backup**, make sure daily backups include the MySQL database.

## If something goes wrong
- **Site shows an error page:** Setup Node.js App → open the app → check the log file named there (usually `stderr.log` in the app folder).
- **"Database setup failed":** the DB name, user or password in step 6 is wrong, or the user isn't added to the database.
- **"SESSION_SECRET is not set":** add it in step 6 and restart.
- **Changes from GitHub don't show:** Update from Remote, then **Restart** the app.
