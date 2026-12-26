# CodeCampus

A college coding platform: practice problems with hidden test cases, timed contests with live
ICPC-style standings, per-problem discussion, a leaderboard, a personal code workspace, and
faculty analytics. Code is compiled and run in **six languages (C, C++, Java, JavaScript,
TypeScript, Python)** inside isolated, throw-away **Docker containers**. Everything is
self-hosted. Nothing paid is required; AI hints are optional and need an API key.

Final-year B.Tech (CSE) project, Jorhat Engineering College.

![Solving a problem](docs/screenshots/4-submit.png)

---

## 1. Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, TypeScript, React Router, Tailwind CSS, Monaco Editor, Recharts, Socket.IO client, lucide icons |
| API | Node.js 22, Express 5, TypeScript, zod validation, Socket.IO (realtime), helmet, express-rate-limit |
| Auth | E-mail + password accounts stored in PostgreSQL (bcrypt hashes), separate Student and Faculty login portals, JWT access token + rotating refresh token in httpOnly cookies, role-based access control (STUDENT / ADMIN) |
| Database | PostgreSQL 16 + Prisma ORM |
| Cache / ranking | Redis 7 (sorted sets for leaderboards, run results, chat rate limits) |
| Queue | RabbitMQ (submissions → judge workers → results) |
| Judge | Node.js worker + one Docker container per submission (gcc 13, g++ 13, OpenJDK 21, Node 18, TypeScript 5.6, Python 3.12) |
| Deployment | Docker Compose (7 services), nginx serves the React build and proxies the API |

The starter code we built on (DeshCode) used Node/TS/Express microservices with Prisma,
RabbitMQ, Kafka + Zookeeper + Debezium + Redis, and a JavaScript-only judge. CodeCampus keeps
that stack's core (Express, TypeScript, Prisma, PostgreSQL, RabbitMQ, Redis, Docker) and
drops the parts that cost RAM without helping a college deployment (see §4).

## 2. Architecture

```
 Browser (React + Monaco)
     │  HTTPS: REST /api/v1/*  +  WebSocket /socket.io
     ▼
 nginx (frontend container) ──► backend (Express API + Socket.IO)
                                   │        │          │
                          PostgreSQL     Redis      RabbitMQ
                         (source of    (leaderboards, │  judge.jobs ▲ judge.results / judge.status
                          truth)        run cache)    ▼             │
                                                    worker(s) ──────┘
                                                      │ docker create / cp / start
                                                      ▼
                                         sandbox container (1 per submission)
                                         no network · read-only · non-root · CPU/RAM/PID limits
```

* **Modular monolith API.** One Express app with modules: `auth`, `problems`, `submissions`,
  `judge`, `contests`, `discussions`, `leaderboard`, `workspace`, `users`, `analytics`. A single
  Postgres database means contest results, solves and leaderboards stay consistent with no
  cross-service sync.
* **Judge worker** is a separate process (scale it with `docker compose up --scale worker=3`).
  It consumes `judge.jobs`, runs the code, and publishes results. The API stores the verdict,
  updates leaderboards, and pushes `submission:update` to the student over Socket.IO. The
  frontend also polls, so a dropped socket never leaves a submission "pending".

### Request flow for a submission
1. `POST /api/v1/submissions` validates the language, contest window and rate limit (12/min),
   stores a `PENDING` submission and publishes a job with **all** test inputs.
2. The worker writes `main.<ext>` and `in/1..N.txt`, creates a sandbox container, copies the
   files in, compiles **once** and runs every test with a time limit, recording time and peak memory.
   Expected outputs never enter the container.
3. The worker compares outputs (trailing whitespace and blank lines ignored) and gives a verdict:
   `ACCEPTED`, `WRONG_ANSWER`, `COMPILATION_ERROR`, `RUNTIME_ERROR`, `TIME_LIMIT_EXCEEDED`,
   `MEMORY_LIMIT_EXCEEDED` (or `INTERNAL_ERROR`).
4. The API saves the per-test results. For hidden tests it stores only the verdict, time and
   memory, never the input or output, so nothing can leak through the API.

## 3. Features

| Feature | What it does |
|---|---|
| **Authentication & sessions** | Accounts are e-mail + password, stored in the database (bcrypt hash only, never the plain password); no e-mail verification step. **Two separate portals:** `/login` (Student) and `/admin/login` (Faculty/Admin). Each accepts only its own role, so a student cannot sign in through the faculty portal and vice versa. Students sign up themselves and are signed in immediately. Faculty accounts are created by an existing admin. 15-minute access JWT + 14-day refresh token, rotated on every refresh, with reuse detection (a stolen old token revokes the whole session family). Active-sessions list, "log out other devices", change password. |
| **Secure exams** | Locked laptop app plus a linked phone, live monitoring, automatic lock after repeated violations. See [docs/SECURE-EXAMS.md](docs/SECURE-EXAMS.md). |
| **Login history** | Login time, logout time, device and IP address of every sign-in, with filters and Excel export. |
| **Batches and marks** | Contests can be limited to batches; marks, attendance and the exam log export to Excel. |
| **Code similarity** | Finds copied programs in a contest even after renaming and reformatting, with a side-by-side view. |
| **Answer checking** | Exact text, decimal tolerance, several accepted answers, or a faculty checker program run in the sandbox. |
| **AI help** | Hints and code review while practising only. The server refuses it to anyone in a running contest and for any problem in one. |
| **Sign-in options** | Password reset by e-mail and college single sign-on (OpenID Connect), each switched on in `.env`. |
| **Account management** | Faculty portal → Users: add student or faculty accounts, reset a forgotten password (signs the user out everywhere), disable/enable accounts (disabled users cannot log in and leave the leaderboard), change roles. |
| **Problems** | Faculty create problems in Markdown with input/output format, constraints, topic, tags, time and memory limits, allowed languages and starter code. **No difficulty levels.** Each problem has **1–5 visible sample tests** (shown to students with explanations) and **at least one hidden test** (up to 100 in total). The editor can generate expected outputs by running a reference solution. Problems can be kept as drafts. |
| **Run vs Submit** | *Run* uses the samples or custom input and is not recorded. *Submit* judges against every test. Students see full details for samples and only pass/fail, time and memory for hidden tests, as on LeetCode. |
| **6 languages** | C (gnu17), C++ (gnu++17), Java 21 (any public class name), JavaScript (Node), TypeScript (type-checked with `tsc`), Python 3.12. Slower runtimes get a fair time multiplier (Java ×2+0.5s, JS/TS ×2+0.2s, Python ×3+0.1s). |
| **Contests** | Faculty schedule contests, pick or create problems (labels A, B, C…, custom points) and set a wrong-answer penalty. Students register, see a live countdown, and the problems unlock at start. ICPC scoring: points, then penalty (minutes to AC + penalty × wrong tries; compile errors are free). Live standings grid via Socket.IO. Drafts used in a contest stay private until faculty publish them afterwards. |
| **Discussions** | A real-time chat panel on every problem (Socket.IO rooms), with replies, edit/delete and Markdown/code. Rate-limited to 8 messages per 10 s. **Locked automatically while the problem is in a running contest.** |
| **Leaderboard** | Students are ranked by problems solved, ties broken by who reached that count first. Stored in a Redis sorted set: an update is `O(log n)` and a page read is `O(log n + 50)`, using about 100 bytes per student. It can be rebuilt from Postgres at any time (admin button). |
| **Workspace** | A personal coding playground (any language, custom stdin, runs in the same sandbox) with saved snippets (up to 100). |
| **Dashboard & analytics** | Students: solved count, rank, streak, 30-day activity chart, verdict and language breakdown, topic progress, recent submissions. Faculty: platform totals, submissions per day, verdict distribution, hardest problems, most active students. |
| **Admin tools** | Problem and contest editors, contest rosters, all submissions (with code), user management (role changes revoke that user's sessions). |

## 4. What we fixed or changed from the starter code, and why

| Problem in the starter | Fix |
|---|---|
| Session handling: the refresh logic was copied into every service, an expired token fell through and sent two responses, and logout did not revoke anything server-side. | One auth module. Refresh tokens are random 256-bit values stored as SHA-256 hashes in a `Session` table, rotated on use, with reuse detection, server-side logout, and the role re-read from the DB on refresh. The frontend refreshes once for all parallel 401s (single-flight). |
| Anyone could sign up as admin by sending `role` in the body. | Sign-up always creates `STUDENT`. Only an admin can promote a user. |
| `GET /problem` returned the hidden test cases. Submissions were readable by anyone. | Students only receive samples plus a hidden-test count. Submissions are visible only to their owner or an admin. |
| The judge ran JavaScript only, with one container per test case. | Six languages, stdin/stdout, **one container per submission** (compile once), with security flags and verdicts for all error types. |
| `ContestParticipant.userId` was `@unique`, so a student could join only one contest ever. | Composite key `(contestId, userId)`. |
| Kafka + Zookeeper + Debezium just to feed a leaderboard (more than 2 GB RAM). | Redis sorted sets updated directly when a problem is first solved, rebuildable from Postgres. Runs fine on an 8 GB laptop. |
| A RabbitMQ channel per request (channel leak) and a double connect. | One connection, channels reused, automatic reconnect, durable queues, manual acks. |
| No CORS, no `/me`, five separate DBs and ports. | One API on one port behind nginx, CORS with credentials, `/api/v1/auth/me`. |

The starter code is based on [DeshCode](https://github.com/mdarkanurl/DeshCode) (MIT
licence). Most of CodeCampus was rewritten, but we credit that project.

## 5. Judge security

Each submission runs in a new container from `codecampus-sandbox:latest` with:

* `--network none`: no internet and no access to the database, Redis or RabbitMQ
* `--memory = --memory-swap` (hard cap), `--cpus 1`, `--pids-limit 256` (fork bombs end as TLE), `nofile` limit
* `--read-only` root filesystem with a small `tmpfs` for `/tmp`, `--cap-drop ALL`, `no-new-privileges`, non-root user `10001`
* `ulimit -f` 8 MB output cap, a 30 s compile timeout, a per-test `timeout -s KILL`, and a wall-clock kill switch for the whole job
* expected outputs are compared **outside** the container, and the container is deleted with its volume afterwards

We tested all of these: infinite loop → TLE, 400 MB allocation → MLE, `urlopen` → "Network
unreachable", writing to `/etc` → "Read-only file system", fork bomb → contained TLE.

> The worker needs the Docker socket to start sandboxes, so treat the worker container as
> trusted infrastructure. Student code never runs in it.

## 6. Running it

### Option A: Docker Compose (recommended, one command)
Requirements: Docker Desktop or Docker Engine with Compose v2, about 4 GB free RAM, and about 3 GB of disk
(the language sandbox image is about 1.4 GB).

```bash
cp .env.example .env
```
Edit `.env` and set `ACCESS_TOKEN_SECRET` to a long random string (`openssl rand -hex 32`), then:
```bash
docker compose up -d --build
```
**Windows (PowerShell):** run every command from the folder that contains `docker-compose.yml`.
If you extracted the zip, that is the inner `codecampus` folder, not the folder you extracted into:
```powershell
cd codecampus
Copy-Item .env.example .env
```
PowerShell has no `openssl`, so generate the secret with:
```powershell
-join ((1..64) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) })
```
Docker Desktop must be running with the WSL 2 backend (the default).

Open **http://localhost:8080**. The first build takes 5–10 minutes (it installs gcc, the JDK, Node and Python into the sandbox image).

Useful commands:
```bash
docker compose logs -f backend worker
```
```bash
docker compose up -d --scale worker=3
```
```bash
docker compose down
```
(`docker compose down -v` also deletes the database.)

> **College network with a TLS-intercepting proxy?** If `npm ci` fails with
> `SELF_SIGNED_CERT_IN_CHAIN`, save the proxy's CA certificate as `proxy-ca.crt` and add to each
> service's `build:` section `secrets: [extra_ca]`, plus a top-level
> `secrets: { extra_ca: { file: ./proxy-ca.crt } }`. The certificate is used only during the build.

### Option B: local development (hot reload)
Requirements: Node 20+, PostgreSQL, Redis, RabbitMQ and Docker. The quickest way to get the three services is
`docker compose up -d postgres redis rabbitmq` after publishing their ports, or installing them natively.

```bash
docker build -t codecampus-sandbox:latest worker/sandbox
```
```bash
cd backend && cp .env.example .env && npm install && npx prisma migrate deploy && npm run seed && npm run dev
```
```bash
cd worker && cp .env.example .env && npm install && npm run dev
```
```bash
cd frontend && npm install && npm run dev
```
Open **http://localhost:5173**. Vite proxies `/api` and `/socket.io` to the API on port 4000.

### Logging in
* **Students:** http://localhost:8080/login. New students click **Create an account** and are signed in straight away.
* **Faculty / Admin:** http://localhost:8080/admin/login (or the **Faculty / Admin** tab on the login page).
  The first admin comes from `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env`. Add more faculty from **Users → Add account**.
* **Forgotten password:** set `SMTP_URL` to let users reset it by e-mail. Without it, an admin sets a new one from **Users → Reset password**.
  Users can change their own password on their Profile page.

### Demo accounts (created by the seed)
| Portal | E-mail | Password |
|---|---|---|
| Faculty / Admin (`/admin/login`) | `admin@codecampus.local` | `Admin@12345` (from `ADMIN_EMAIL` / `ADMIN_PASSWORD`) |
| Student (`/login`) | `student1@codecampus.local` … `student3@codecampus.local` | `Student@123` |

The seed adds 8 problems (6 published, 2 drafts used in contests), a running contest and an
upcoming contest. It is idempotent and never overwrites your data. Set `SEED_DEMO_DATA=false`
in production. **Change the admin password before a real deployment.**

## 7. Project layout

```
backend/            Express API + Socket.IO
  prisma/           schema.prisma, migrations, seed.ts
  src/config        env validation (zod), language list + starter code
  src/lib           prisma, redis, rabbitmq, mailer, realtime, http helpers
  src/middlewares   auth (JWT + roles), validation, error handler
  src/modules/*     auth, problems, submissions, judge, contests, discussions,
                    leaderboard, workspace, users, analytics
worker/             judge worker
  sandbox/          Dockerfile (all toolchains) + run.sh (compile + run all tests)
  src/              RabbitMQ consumer, sandbox runner, verdict logic, output compare (+ tests)
frontend/           React app (pages/, components/, lib/, context/), nginx.conf
desktop/            CodeCampus Secure: the locked exam app (Electron + a Windows keyboard lock in C)
docker-compose.yml  full stack
docs/SECURE-EXAMS.md  setup, rules and limits of secure exams
docs/screenshots/   UI screenshots
```

## 8. API overview (`/api/v1`)

| Area | Endpoints |
|---|---|
| auth | `POST signup` (student) · `POST student/login` · `POST admin/login` · `POST refresh, logout, logout-all` · `GET/PATCH me` · `PUT change-password` · `GET sessions` · `DELETE sessions/:id` · `GET config` · `POST forgot-password, reset-password` · `GET sso/start, sso/callback` |
| proctor | laptop: `POST /contests/:id/challenge, start` · `POST /sessions/:id/heartbeat, events, pair-code, finish` · phone: `POST /phone/link, status` · admin: `GET /contests/:id/monitor`, `GET /sessions/:id/events`, `POST /sessions/:id/{unlock,lock,end,reopen,reset-phone}` |
| ai | `POST /help` (practice only) |
| problems | `GET / (search, topic, tag, page)` · `GET /languages` · `GET /meta/tags` · `GET /:slug` · admin: `POST /`, `PUT /:id`, `PATCH /:id/publish`, `DELETE /:id`, `GET /:id/full`, `POST /tools/generate-outputs` |
| submissions | `POST /` (submit) · `POST /run` · `GET /runs/:id` · `GET /` (mine) · `GET /:id` · admin `GET /all` |
| contests | `GET /` · `GET /:id` · `POST /:id/register` · `DELETE /:id/register` · `GET /:id/leaderboard` · admin: `POST /`, `PUT /:id`, `DELETE /:id`, `GET /:id/participants`, `POST /:id/publish-problems`, `GET /:id/export` (Excel), `GET /:id/similarity` |
| discussions | `GET/POST /problems/:problemId/messages` · `PATCH/DELETE /messages/:id` |
| leaderboard | `GET /` · admin `POST /rebuild` |
| workspace | `GET/POST /snippets` · `GET/PUT/DELETE /snippets/:id` |
| users (admin) | `GET /?role=&q=` · `POST /` (create account) · `PATCH /:id` (details, enable/disable) · `POST /:id/password` (reset) · `PATCH /:id/role` · `GET /batches` · `GET /logins`, `GET /logins/export` |
| analytics | `GET /me` · admin `GET /overview` |

Every response uses the same envelope: `{ Success, Message, Data, Errors }`.

## 9. Testing done

* Type checks: `backend` `tsc --noEmit`, `worker` `tsc --noEmit`, `frontend` `tsc -b` plus a production build all pass.
* Worker unit tests: `cd worker && npm test` (output comparison).
* Backend API tests: `cd backend && npm ci && npx prisma generate`, then `npm run test:services` (starts a throw-away Postgres and Redis in Docker), `npm test`, and `npm run test:services:down`. They cover login and sessions, login history, roles, hidden test cases, contest scoring, secure exams, plagiarism, exports, password reset, single sign-on and AI limits against a real database; only RabbitMQ and the judge are simulated.
* Judge matrix (all 6 languages): Accepted, Wrong Answer, Compilation Error (C, TS type error, Python syntax), Runtime Error, TLE, MLE, network blocked, fork bomb, read-only filesystem.
* API scenarios: sign-up (signed in at once, `role` in the body ignored), duplicate e-mail rejected, each portal rejects the other role, admin creates faculty, password reset and disabling revoke sessions, refresh/logout, refresh-token reuse after logout rejected, theft detection revokes the family, a student cannot self-assign admin, hidden tests never returned, contest gating (unregistered → 403, draft problem hidden before registering), discussion locked during a contest, ICPC penalty maths.
* Browser end-to-end (Playwright): student and faculty portals, sign-up, wrong-portal message, admin creates faculty and resets passwords, login, problem list, Monaco editor, Run, Submit, Wrong Answer, discussion, contest register and standings, leaderboard, workspace, silent token refresh, admin analytics, problem editor with output generator. No console errors.
* Docker Compose: the full stack builds and starts, runs migrations, seeds data, and judges submissions.

## 10. Known limitations and future work

### Before a real deployment (security checklist)

The server will not start in production with the example `ACCESS_TOKEN_SECRET`, and warns if the demo
`SECURE_APP_KEY` or `ADMIN_PASSWORD` are left unchanged. Also:

* Serve over **HTTPS** and set `COOKIE_SECURE=true`, so login cookies are never sent in the clear.
* Give each of `ACCESS_TOKEN_SECRET` and `SECURE_APP_KEY` a fresh value (`openssl rand -hex 32`), and change `ADMIN_PASSWORD`.
* Students pick their own `batch` when they sign up, so **batch alone is not proof of identity** for an exam.
  For graded exams, have faculty set each student's batch (Users screen) or turn on college single sign-on,
  and check the live monitor against your attendance list.
* The app shell and API send `X-Frame-Options`/CSP and brute-force limits are per account; review them if you
  change the deployment.


* What secure exams cannot prevent is listed in [docs/SECURE-EXAMS.md](docs/SECURE-EXAMS.md#what-it-cannot-do).
* An Android/iOS app that locks the phone itself, instead of noticing when the exam screen is left.
* Interactive problems.
* gVisor (`--runtime=runsc`) for stronger sandboxing and automatic scaling of workers.

### Optional features

| Feature | Set in `.env` |
|---|---|
| Secure exams | `SECURE_APP_KEY`, and `PUBLIC_URL` that phones can reach |
| Password reset by e-mail | `SMTP_URL`, `MAIL_FROM` |
| College single sign-on | `SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET`, `SSO_ALLOWED_DOMAINS` |
| AI help | `ANTHROPIC_API_KEY` ([create one](https://platform.claude.com)). Paid per use; the problem and the student's code are sent to Anthropic. `AI_REQUESTS_PER_HOUR` limits each student. |
