# Testing report — RPS Teacher Duty Portal

Honest record of what was actually run, what was not, and what only you can verify.
Nothing below is claimed unless it was executed on the final code. Date of testing: 13 Dec 2026.

## 1. Limits of the testing environment

| Not available to me | Consequence |
|---|---|
| Internet (npm registry) | I could **not** run `npm install` or the real `npm run build` (Vite). Code was compiled with esbuild instead. |
| PostgreSQL | The SQL migration, security policies and `rls_check.sql` have **not been executed**. They are reviewed, not proven. |
| Tailwind 3.4 | Layout was tested with Tailwind's v4 engine (same utility names, slightly different internals) — an approximation. |
| Your Supabase project, your Render account, your Render URL | Real login, real database, the Edge Function on Supabase and the live site are **untested**. |
| Real phones / iOS | PWA install and mobile behaviour were tested only in headless Chromium. |
| An uploaded ZIP | No ZIP came with this request, so I audited the project delivered earlier in this conversation. |

## 2. What I ran, and the result

| # | Test | How | Result |
|---|---|---|---|
| 1 | Production-mode compile of the whole app | esbuild bundle, `PROD=true` | compiles |
| 2 | Undefined names / missing imports | TypeScript checker over `src/` | none found |
| 3 | Edge Function strict type-check | `tsc --strict` | clean |
| 4 | **App workflows** against a simulated Supabase (not the real one) | Headless Chromium drives the real UI: wrong password; admin login; add teacher (ID + password shown); edit timetable slot; substitution (rejects same teacher); exam duty with exam name and Pre-Board rule; notice create/delete; query reply + resolve; logout; teacher login sees own substitution; timetable and duty-slip export; teacher sends query | 11/11 steps pass, 0 console errors |
| 5 | Missing-configuration screen | build with empty env vars | clear setup message, no blank page |
| 6 | **Layout / responsiveness** | every admin and teacher screen at 390, 768 and 1280 px, checking for sideways overflow and reachable navigation | 39/39 ok after fixes (Tailwind v4 approximation) |
| 7 | **Service worker** in real Chromium | new deploy appears on reload; app opens offline; cache named per build and old caches removed | 4/4 pass |
| 8 | **Edge Function logic** against a simulated Supabase | no token → 401; teacher → 403 and nothing created; admin create; ID numbering; skips leftover login; rollback on failed insert; hides internal errors; reset; invalid/unknown ID; remove deletes substitutions + row + login; CORS | 13/13 pass |
| 9 | Edge Function origin allow-list | foreign origin refused, allowed origin accepted, no-Origin refused, preflight | 4/4 pass |
| 10 | `verify:build` | good build passes; planted service-role key fails; missing Supabase URL fails; secret pasted as anon key fails; URL mismatch fails | behaves as intended on a *simulated* dist |
| 11 | `verify:deploy` | locally simulated site: correct config passes; missing rewrite + missing no-cache headers are reported | behaves as intended on a *simulated* site |

"Simulated Supabase" means an in-memory stand-in written for the test. It proves the app and function **logic**; it cannot prove real Supabase, Postgres or row-level-security behaviour.

## 3. Defects found and fixed in this audit

| Defect | Fix |
|---|---|
| Admins on phones had no **Queries** tab (bottom bar dropped it) | all six admin tabs shown |
| Teachers on phones could not reach **Profile** | profile button in the header (phones) |
| Timetable stretched the page sideways at tablet width | main column can shrink; table scrolls inside its card |
| "Current period" highlight used the hour of day (wrong for 40-min periods, recess; highlighted Saturday on Sundays) | uses the real period times; none on Sundays |
| `schema.sql` required a fresh project (risk to existing data) | replaced by preflight + guarded, transactional, non-destructive migration |
| Helper functions `is_admin()` etc. could overwrite same-named functions from another setup | renamed with `rps_` prefix |
| `bootstrap_admins.sql` could overwrite existing admin rows | now only inserts; never overwrites |
| Edge Function: wildcard CORS, no input limits, internal errors returned to the browser, teacher removal could fail on old foreign keys | origin allow-list, length/format validation, generic 500s with details only in server logs, audit log lines, explicit cleanup |
| Admin "Mark resolved"/other actions double-clicks | single-flight guard (earlier round) |

Earlier round (already delivered): working security rules (the first schema's admin check was blocked by itself), the `queries.subject` NOT NULL bug, 1000-row read limit, UTC date bug, ignored `style` on cards (pastel colours / NEW card), stale-forever service worker, real Supabase auth/data instead of local demo data.

## 4. NOT verified — needs your accounts

| Item | How to verify |
|---|---|
| `npm install` + `npm run build` | run both locally, then `npm run verify:build`. Render runs the same on every deploy. |
| Migration on your database | back up → run `00_preflight_READONLY.sql` → `001_portal_schema.sql`. It stops without changes if anything is unexpected. |
| Security rules | run `supabase/tests/rls_check.sql` and compare with the comments. |
| Edge Function on Supabase | deploy, then Admin → Teachers → Add Teacher. Check *Edge Functions → Logs* if it fails. |
| Hidden login email domain | `example.com` is an assumption. If Supabase refuses to create users, tell me the exact error. |
| Live Render URL | `npm run verify:deploy -- https://YOUR-SITE.onrender.com` |
| Real-device install, notifications of updates | install on one Android and one iPhone; deploy a change; reopen the app. |

## 5. Manual acceptance checklist (use two real accounts)

Admin: log in → add a teacher and note ID/password → edit details → edit one timetable period → reset password → create a substitution (date picker) → assign an exam duty (PA 1 … Pre-Board for class 10/12) → publish and delete a notice → reply to a query and mark it resolved → delete an old duty and an old substitution.
Teacher (the new account, on a phone): log in → timetable (swipe days) → the substitution shows with NEW → exam duty and slip → notices → send a query → see the admin's reply → Profile → log out.
Permissions: the teacher must not see other teachers' duties/queries, must have no admin screens, and the same account must be refused when you run section A of `rls_check.sql`.
Persistence: refresh and re-login on another device — everything is still there.

## 6. Security notes and residual risks

- The anon key is public by design; safety comes from the row-level security rules, which therefore **must** be checked with `rls_check.sql`.
- The secret key exists only inside Supabase's function environment. The build fails if a secret key is pasted into the app's variables, and `verify:deploy` scans the live bundle.
- Turn sign-ups off in Supabase (README step 1.4); otherwise anyone with the public key could create an account (it could read the staff name list and notices, nothing else).
- Password guessing is rate-limited by Supabase Auth; set a minimum length of 10. A removed teacher's open session can stay valid for up to an hour (token lifetime).
- Realtime: each change makes open dashboards re-read their data. With ~80 teachers this is comfortably within Supabase's free-plan connection limits, but watch usage after launch.
- Teacher names are visible to every signed-in user (needed to show who covers whom).
