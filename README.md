# NutriPlan

A small, privacy-first web app that builds a **daily eating routine from your body weight**, gives a **tip for every meal**, and shows a **vitamin and supplement timetable** (what to take, and when).

- Multilingual UI: **English, Arabic (العربية), Kurdish Sorani (کوردی), Turkish (Türkçe), French (Français)**, with right-to-left layout for Arabic and Kurdish
- **Email + password** sign-up and login
- Privacy by design: no trackers, no third-party requests, passwords hashed with scrypt, data export and one-click account deletion
- Tiny stack: Node.js + Express + built-in SQLite, vanilla JavaScript front end, no build step

> **Medical disclaimer.** NutriPlan gives general nutrition education. It is **not medical advice** and is not meant for children, pregnancy, eating disorders or medical conditions. Talk to a doctor or registered dietitian before changing your diet or starting supplements.

---

## What it does

1. You enter sex, age, height, weight, activity level, goal (lose / maintain / gain), eating style (everything / vegetarian / vegan), wake-up time, and whether you want an afternoon snack.
2. The app calculates your energy needs and daily targets:
   - BMI and category
   - Resting energy (BMR) and total daily energy use (TDEE)
   - A daily calorie target and protein / carbs / fat in grams
   - A daily water target
   - Expected weekly weight change
3. It builds a **meal schedule** (breakfast, lunch, optional snack, dinner) timed from your wake-up time. Each meal shows its calories and macros, good food choices that respect your eating style, and practical tips.
4. It builds a **vitamin timetable** showing when each supplement is usually taken (for example vitamin D with your biggest meal, iron between meals away from tea and calcium, magnesium in the evening), with a plain-language note for each.
5. Your profile is saved to your account, so the plan is there when you log back in. You can print it or save it as a PDF.

## Quick start

Requires **Node.js 22.13 or newer** (the app uses Node's built-in `node:sqlite`, so there is no native database module to compile).

```bash
git clone https://github.com/<your-username>/nutriplan.git
cd nutriplan
npm install
npm start
```

Open <http://127.0.0.1:3000>.

Node prints an "SQLite is an experimental feature" warning on start. That comes from Node itself and is harmless.

### Configuration

Copy `.env.example` and set the variables in your environment (the app reads `process.env`; it does not load `.env` files by itself):

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` in Docker or behind a reverse proxy on another host |
| `DB_PATH` | `./data/nutriplan.db` | SQLite file location (`:memory:` is supported for tests) |
| `NODE_ENV` | | Set to `production` to mark the session cookie `Secure` (HTTPS only) |
| `COOKIE_SECURE` | | Set to `true` to force the `Secure` cookie flag |
| `TRUST_PROXY` | | Set to `true` when behind one reverse proxy, so rate limiting sees real client IPs |

### Docker

```bash
docker build -t nutriplan .
docker run -d -p 3000:3000 -v nutriplan-data:/app/data -e NODE_ENV=production nutriplan
```

Put it behind an HTTPS reverse proxy (Caddy, nginx, Traefik) and set `TRUST_PROXY=true`. Without HTTPS, production cookies marked `Secure` will not be sent by browsers.

## How the numbers are calculated

All logic is in [`src/plan.js`](src/plan.js) as pure functions, covered by tests.

| Item | Method |
| --- | --- |
| BMR | Mifflin-St Jeor: `10·kg + 6.25·cm − 5·age + 5` (men) or `− 161` (women) |
| TDEE | BMR × activity factor (1.2, 1.375, 1.55, 1.725, 1.9) |
| Lose weight | TDEE minus 20%, capped at a 550 kcal deficit (about 0.5 kg per week) |
| Gain weight | TDEE plus 300 kcal |
| Protein | 1.6 g/kg when losing or gaining, 1.2 to 1.4 g/kg when maintaining, capped at 35% of calories. For BMI of 30 and above, a blend of actual and BMI-25 weight is used |
| Fat | 27% of calories |
| Carbs | The remaining calories |
| Water | About 32 ml per kg, plus 0.5 L if moderately active or more, clamped to 1.5 to 4 L |
| Meal split | With snack: 25 / 33 / 10 / 32%. Without: 28 / 38 / 34% |

### Built-in safety rules

- **Adults only.** Ages under 18 are rejected with a message to see a doctor or dietitian.
- **Calorie floor.** Targets are never below 1,500 kcal (men) or 1,200 kcal (women); the user is told when the floor is applied.
- **No weight-loss plans when BMI is under 18.5.** The plan switches to maintenance and advises seeing a doctor.
- **Capped rate of loss** and a small, gradual surplus for gain.
- **No supplement doses.** The vitamin schedule only covers timing and interactions. The right dose depends on blood tests and a clinician, and the app says so. Iron, zinc and calcium are marked "only if a test shows a need".

### Vitamin timing rules used

- Fat-soluble vitamins (D) and omega-3: with a meal that contains fat
- B12 and multivitamin: with breakfast
- Iron: between meals with a vitamin C food, at least 2 hours away from coffee, tea, dairy and calcium
- Zinc: with lunch, away from iron and calcium
- Calcium: with dinner, in small amounts, away from iron
- Magnesium: in the evening

## Privacy and security

What is stored: email, a salted scrypt hash of the password, language, and the profile fields you enter. Nothing else.

- No analytics, no ads, no third-party scripts, no external fonts. A strict Content-Security-Policy (`default-src 'self'`) enforces that the page can only talk to itself.
- Passwords are hashed with **scrypt** and a per-user salt; comparison is timing-safe, and unknown-email logins take the same time as wrong-password logins.
- Sessions are random 256-bit tokens in an **HTTP-only, SameSite=Strict** cookie. Only a SHA-256 hash of the token is stored in the database. Sessions expire after 30 days.
- All state-changing API calls require an `X-Requested-With: fetch` header, on top of SameSite cookies, as CSRF protection.
- Login, registration and account deletion are **rate limited**.
- The UI never uses `innerHTML`; all content is inserted as text.
- **Right of access:** *Download my data* returns everything stored about you as JSON.
- **Right to erasure:** *Delete my account* (password required) permanently removes the user, profile and all sessions.
- A user-facing privacy policy is in the app (footer button and sign-up checkbox).

The person who hosts the server controls the database. If you host this for other people, you are responsible for their data under the laws that apply to you (for example GDPR), including keeping HTTPS on and backing up the database securely.

## Languages

Translations live in [`public/i18n.js`](public/i18n.js) as flat key/value maps. The plan engine only emits keys and numbers, so the server never needs translations.

To add a language:

1. Copy the `en` block in `public/i18n.js`, translate the values, and add the language to `LANGS` (with `dir: 'rtl'` if needed).
2. Add the code to the `LANGS` array in `src/app.js`.
3. Run `npm test`. A test fails if any key is missing, extra or empty, or if the plan engine can emit a key your language lacks.

The Arabic, Kurdish, Turkish and French texts were written for this project and should be reviewed by native speakers before a public launch, especially the health wording.

## API

All endpoints are JSON. Mutating requests need `X-Requested-With: fetch`. Errors look like `{ "error": "code" }`.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/register` | | `{ email, password, consent: true, lang }` creates an account and logs in |
| `POST` | `/api/login` | | `{ email, password }` |
| `POST` | `/api/logout` | | Ends the session |
| `GET` | `/api/me` | yes | Email, language, saved profile and plan |
| `PUT` | `/api/profile` | yes | Validates and saves the profile, returns the plan |
| `PUT` | `/api/lang` | yes | `{ lang }` |
| `GET` | `/api/export` | yes | Download all your data |
| `DELETE` | `/api/account` | yes | `{ password }` deletes the account |
| `GET` | `/api/health` | | Liveness check |

## Project structure

```
server.js            entry point
src/app.js           Express app: routes, security headers, CSRF guard
src/auth.js          scrypt hashing, sessions, cookies, rate limiter
src/db.js            SQLite schema (node:sqlite)
src/plan.js          nutrition engine (pure functions)
public/              front end (index.html, app.js, i18n.js, style.css)
test/                node:test suites: engine, API flow, translations
```

## Tests

```bash
npm test
```

23 tests cover the nutrition maths and safety rules, the full register/login/profile/export/delete flow, CSRF and rate limiting, and translation completeness.

## Known limitations and ideas

- **No email verification or password reset yet.** "Login by email" currently means email + password. Adding verification or magic links needs an SMTP provider; the `users` table and session code are ready for it.
- The rate limiter is in memory, so it is per process. Use a shared store if you run several instances.
- Food suggestions are generic food groups, not full recipes or a meal-by-meal menu.
- Supplement guidance is general and does not account for medications or conditions.

## License

MIT, see [LICENSE](LICENSE).
