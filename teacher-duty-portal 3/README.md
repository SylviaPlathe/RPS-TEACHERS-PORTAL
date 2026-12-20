# Ramanujan Public School – Teacher Duty Portal

React + Vite + Tailwind PWA. **Supabase** = login, database and security. **Render** = hosting.
No demo data, no passwords and no secret keys are in the code.

> `PROJECT_GUIDE.md` is the original design/presentation guide. Where it disagrees with this README
> (login, data storage, deployment), **this README is correct**. `TESTING_REPORT.md` lists exactly what was and was not verified.

## How it fits together

| Piece | What it does |
|---|---|
| **Supabase Auth** | Logins. Teacher ID `TCH101` becomes the hidden email `tch101@rps-portal.example.com` (nothing is ever emailed). |
| **Supabase database** | All school data. Row-level security: a teacher sees only their own timetable, substitutions, duties and queries (plus notices and the staff name list); admins see and edit everything; signed-out visitors see nothing. |
| **Edge Function `admin-teachers`** | Creates / resets / removes teacher logins. Runs on Supabase because it needs the secret key. Refuses anyone who is not an admin. |
| **Render static site** | Serves the built app. It only ever holds the public URL + public (anon) key. |

## Environment variable names

| Name | Where | Secret? | Notes |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Render (+ local `.env`) | no | Project Settings → API → Project URL. Needed **at build time**. |
| `VITE_SUPABASE_ANON_KEY` | Render (+ local `.env`) | no (public) | The *anon / publishable* key. **Never** the `service_role` / secret key — the build stops if you paste one. |
| `NODE_VERSION` | Render | no | `20.18.0` (already in `render.yaml`). |
| `VITE_AUTH_EMAIL_DOMAIN` | Render, optional | no | Only if you change the hidden email domain. Must equal the function's `AUTH_EMAIL_DOMAIN`. |
| `ALLOWED_ORIGINS` | Supabase → Edge Functions → Secrets | no | Recommended: `https://YOUR-SITE.onrender.com,http://localhost:5173` |
| `AUTH_EMAIL_DOMAIN` | Supabase function secret, optional | no | Default `rps-portal.example.com`. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Supabase only** (provided automatically to the function) | **YES** | Never put this on Render, in GitHub, in `.env`, or in chat. |

## 1. Supabase — protect your existing data first

1. **Back up.** Table Editor → each table → Export as CSV (and Database → Backups if your plan has it). Keep the files.
2. **Run `supabase/00_preflight_READONLY.sql`** (SQL Editor). It changes nothing and lists what already exists: tables, row counts, security policies, logins. Read it, or send me the result.
3. **Run `supabase/migrations/001_portal_schema.sql`.**
   - It is non-destructive: it never drops a table, column or row, and runs as one transaction (any error = nothing changes).
   - On a fresh project it creates everything. On a project with earlier portal tables it only adds what is missing.
   - If the project contains tables/policies it does not recognise, it **stops with a message and changes nothing** — send me the preflight output and I will adapt it.
4. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up". Under password settings set the minimum length to 10 or more.
5. **Create the three admin logins** — follow the instructions at the top of `supabase/bootstrap_admins.sql`, then run it. Choose strong, different passwords.
6. **Edge Functions → Deploy a new function → Via Editor**: name `admin-teachers`, paste `supabase/functions/admin-teachers/index.ts`, Deploy (leave *Verify JWT* on). Then **Edge Functions → Secrets** → add `ALLOWED_ORIGINS` (your Render address + `http://localhost:5173`).
7. **Run `supabase/tests/rls_check.sql`** (instructions inside) and confirm the teacher/admin/anonymous results match the comments.
8. **Project Settings → API**: copy the Project URL and the **anon/publishable** key.

## 2. Run and build locally

```bash
npm install
cp .env.example .env      # paste URL + anon key
npm run dev
npm run build             # must finish with no errors
npm run verify:build      # checks dist/: no secret keys, Supabase URL baked in, PWA files present
```
Commit the `package-lock.json` that `npm install` creates.

## 3. Deploy on Render

1. Push to GitHub (`.env` is git-ignored).
2. Render → **New → Blueprint** (reads `render.yaml`) — or **New → Static Site** with:
   - Build Command: `npm install && npm run build && npm run verify:build`
   - Publish Directory: `dist`
   - Environment: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `NODE_VERSION=20.18.0`
   - Redirects/Rewrites: `/*` → `/index.html` (Rewrite)
   - Headers: `/service-worker.js`, `/index.html`, `/manifest.json` → `Cache-Control: no-cache`; `/assets/*` → `Cache-Control: public, max-age=31536000, immutable`
3. The `VITE_` values are baked in at **build** time. After adding/changing them: **Manual Deploy → Clear build cache & deploy**. The build now fails with a clear message if they are missing or wrong.
4. Check the live site (this tests your real Render URL, not a preview):
   ```bash
   npm run verify:deploy -- https://YOUR-SITE.onrender.com
   ```
5. Then log in once as admin and once as a teacher on your phone (checklist in `TESTING_REPORT.md`).

## First use

1. Log in as `ADMIN01` (password from step 1.5). **Teachers → Add Teacher** shows the new Teacher ID and password **once** — give it to the teacher. **⋮ → Reset password** issues a new one.
2. Mr. Ankit Paul (Coordinator who also teaches): add him as a teacher, then run the optional `update public.admins …` line at the bottom of `bootstrap_admins.sql` with his Teacher ID.

## Updates reach users automatically
The service worker loads pages **network-first** and is registered under a new build id on every deploy; old caches are deleted. Installed phones update next time the app opens.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Migration stops with "Nothing was changed… not recognise" | Existing items differ from what the portal expects — run the preflight and send me the output. |
| "Incorrect ID or password" for an admin | Auth user email must be exactly `admin01@rps-portal.example.com` and the password must match. |
| "account isn't linked to a teacher or admin profile" | `bootstrap_admins.sql` not run yet (or run before the Auth users existed). |
| "Couldn't reach the admin-teachers function" | Not deployed, wrong name, or `ALLOWED_ORIGINS` doesn't include the site you're using. |
| "This site is not allowed to use this function" | Add that exact address (with `https://`, no trailing slash) to `ALLOWED_ORIGINS`. |
| "Portal isn't connected to Supabase" | The two `VITE_` variables were missing at build time — set, then Clear build cache & deploy. |
| Build fails at `verify:build` | Read its message: usually a missing variable, or a secret key pasted where the public one belongs. |
| Old version showing | `npm run verify:deploy` will say which header/rewrite is missing. |

## Known limits
- "Download timetable / duty slip" open a clean A4 page and the print dialog — choose **Save as PDF**.
- Icons in `public/icons/` are placeholders — replace with the school logo (same file names, 192 and 512 px).
- The "Install App" prompt button from the original spec is not built (phones still offer install from the browser menu).
- Supabase free projects pause after about a week of inactivity.
- Removing a teacher also deletes their timetable, duties, queries and substitution history (by design).
