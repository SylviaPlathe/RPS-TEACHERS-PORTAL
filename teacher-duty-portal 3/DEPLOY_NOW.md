# RPS Teachers Portal — deployment steps

## What was corrected
- The frontend now uses the school's existing `profiles`, `timetable_entries`, `substitutions`, `exam_duties`, `notices`, and `queries` tables.
- Login resolves the existing administrator IDs to their actual Auth emails.
- Teacher account management uses `profiles`; it no longer expects separate `teachers` or `admins` tables.
- Added only missing UI fields through an additive SQL migration. No existing tables are dropped.

## Do these steps in this order

### 1. Supabase SQL Editor
Run `supabase/compatibility_profiles_schema.sql` first.

Then run `supabase/link_existing_admins.sql`.

The last query must show exactly:
- `IPSADMIN01` — Ms. Ipsita Choudhury — `admin`
- `UMGADMIN02` — Mr. Umang Mehrotra — `admin`

The SQL does not change either Auth password.

### 2. Supabase Edge Function
The updated teacher-account manager is:
`supabase/functions/admin-teachers/index.ts`

In Supabase → Edge Functions, deploy/replace the function named **admin-teachers** with this file. Keep **Verify JWT ON**. Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; do not put either secret in the frontend or Render.

The optional `AUTH_EMAIL_DOMAIN` function secret should be `rps-portal.example.com` if you want to set it explicitly. That is also the frontend default.

### 3. Render
Keep these build environment variables set on the Render Static Site:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (the public anon/publishable key only)

Then run **Manual Deploy → Clear build cache & deploy**.

### 4. Test
1. Open the deployed Render URL in a private/incognito window.
2. Sign in with `IPSADMIN01` and that account's existing password.
3. Sign out and test `UMGADMIN02`.
4. Open Teachers. Creating a teacher requires the updated Edge Function to have been deployed.

## Important limitations
- This workspace cannot access your private Supabase project or Render account, so it cannot execute the SQL, deploy the Edge Function, or verify live credentials.
- The dependency installation timed out in this environment, so a complete Vite production build could not be run here. JavaScript syntax checks for the updated API and supporting `.js` modules passed.
- Do not run the old `supabase/migrations/001_portal_schema.sql` or `supabase/bootstrap_admins.sql` against this existing database.
