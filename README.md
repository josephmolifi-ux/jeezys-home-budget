# Jeezy's Home Budget Solution

Live at **https://pulaplanner.com** (once deployed). A subscription budgeting web app for individuals and families in Botswana: payslip and PAYE, income and expenses, bills, savings, goals and sinking funds, budget vs actual, clubs (Motshelo, birthday club), building projects, debt planning, net worth, reports and Excel export.

## What's in this repository

| Path | What it is |
|---|---|
| `server.js` | The web server (Node.js + Express): accounts, logins, saving each household's budget, plans and payments, admin. |
| `src/db.js` | MySQL/MariaDB connection. Creates the tables automatically on first start. |
| `src/state.js` | The empty budget a new household starts with. |
| `views/app.html` | The budget app itself (built from `prototype/index.html` by `tools/port.py`). |
| `public/` | Home page, log in / sign up, privacy notice, admin page, logo and styles. |
| `prototype/index.html` | The original single-page design the app is built from. |
| `DEPLOY.md` | Step-by-step guide to put the app live on Spaceship hosting. |

## Plans

| Plan | Price | Earners | Logins |
|---|---|---|---|
| Starter | P39 / month | 1 | 1 |
| Family | P79 / month | 6 | 4 |
| Pro | P149 / month | Unlimited | 10 |

Every new account gets 14 days of Pro free. Yearly billing = 10 × monthly. Prices live in `server.js` (`PLANS`) and in the app (`PLANS` in `views/app.html`) and on the home page.

## Payments

Customers pick a plan and a method (Orange Money, MyZaka, Smega, card, bank transfer) and get your payment details and a reference such as `JZ00012`. You check your statement and press **Mark paid** on `/admin`; the plan starts straight away. Hooking up an automatic gateway (e.g. DPO Pay) later only changes `/api/plan/request` and adds a webhook.

## Run it on your own computer

1. Install Node.js 18+ and MySQL or MariaDB.
2. Create a database and user, copy `.env.example` to `.env` and fill it in.
3. `npm install` then `npm start`, and open http://localhost:3000

## Changing the app

Edit `prototype/index.html` (the single-page design), then run `python3 tools/port.py` to rebuild `views/app.html`.
