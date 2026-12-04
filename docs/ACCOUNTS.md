# Accounts and saved models

This is the design for letting people sign in and keep a small set of saved models. Email sign-up and sign-in are moving to self-hosted Better Auth (server and screens are built, see "Implemented: sign-in screens" below). The saved-models API is built (see "Implemented: saved models API" below); the Save button and the models list in the page are not. It builds on the S3 plan in [DEPLOYMENT.md](DEPLOYMENT.md).

> Superseded: sign-in is moving from Neon Auth to self-hosted Better Auth, described in "Self-hosted Better Auth" below. The Neon Auth parts of this file (Pieces, Neon branches, Implemented: email sign-up, Sign-in with Google, Tables, Flows, security settings) are kept as history and no longer describe the target. The saved-models parts still apply, except that the user id is the Better Auth `user.id` instead of the Neon Auth `sub` claim.

## Self-hosted Better Auth

### Why we switched

- Cloudflare Turnstile is verified on the server for `/sign-up/email`. With managed Neon Auth it could not be enforced server-side.
- We send the emails ourselves (6-digit code for sign-up, link for password reset), with our own wording.
- The session is still a cookie on our own origin, so the site needs no cross-origin sign-in calls.

### What runs where

- `api/auth.ts` is one Vercel function. `vercel.json` rewrites `/api/auth/*` to it, and it hands the request to Better Auth.
- `api/_lib/auth.ts` builds Better Auth (`createAuth`, and `getAuth` which reads the settings below). `authEnv.ts` validates them, `mailer.ts` builds the emails, `sendMail.ts` sends them, `origin.ts` is the Origin check for our own routes.
- The Account section appears only when the server settings are complete: `/api/auth-config` answers 404 "Accounts are not set up" otherwise, so a missing variable hides the section (instead of showing a form whose every call fails) and is logged by name, never by value, once per cold start.
- Better Auth keeps its tables in the same Neon database, in the `public` schema: `db/migrations/0002_auth.sql`. Run it after `0001_models.sql`.
- Rate limits are stored in the database (table `rateLimit`), so they hold across serverless instances. Sign-in and sign-up keep Better Auth's stricter limit of 3 requests per 10 seconds per client and path. Everything else is 100 per minute. The client address comes from `x-real-ip`, then `x-forwarded-for`, which Vercel sets itself.
- Rules: password accounts confirm their email with a 6-digit code (10 minutes, 5 attempts) before they can sign in. Google accounts skip the code. A password reset link lasts 1 hour and signs the account out everywhere. Google sign-in links to an existing password account with the same email only when that account's email is confirmed (`requireLocalEmailVerified` is set explicitly; it is also the library default). Names are 1 to 100 characters. No profile image is stored.
- Sign-up with an email that already has an account gets a plain 422 "An account with this email already exists." This reveals which emails are registered. That was accepted on purpose. The order of checks is: the Turnstile captcha first, then the per-email limit, then this answer, so a bot cannot probe emails without a captcha solve. That holds only while the captcha is on: with `ALLOW_NO_CAPTCHA=1` (or outside production without a Turnstile key) only the per-email limit applies, and anyone who can send requests can find out which emails are registered. Because of the per-email limit (1 sign-up a minute), a second sign-up for the same email within a minute gets a 429 before it can get the 422.
- Deleting an account is still switched off (`/delete-user` is in `DISABLED_AUTH_PATHS`). The piece it needs is built: `deleteUserModels` in `api/_lib/deleteUserModels.ts` removes a user's S3 files and then their rows. It is not wired to anything yet, because the S3 files must go first and Better Auth's delete hook is not on. When deletion is turned on, call it from `beforeDelete` and let a failure stop the deletion.

### Limits

- Per email, in the database table `authThrottle` (keys are keyed hashes of the address, never the address). Every rule applies the same way whether or not the email has an account, so a 429 reveals nothing. `api/_lib/throttlePolicy.ts` is the list: sign-up 1 a minute and 3 an hour, resending a code 1 a minute and 5 an hour, checking a code 10 an hour, sign-in 20 an hour, password reset 1 a minute and 3 an hour. Failed code checks are also counted on their own (10 an hour), so rotating codes cannot be guessed from many IP addresses. Because the limit is per email, someone can lock a victim out of sign-in for up to an hour by sending 20 bad attempts; the per-IP limits do not stop that. That was accepted over letting guesses run free.
- A daily mail budget of 400 (`MAIL_DAILY_CAP`), counted per UTC day, of which 100 (`MAIL_RESET_RESERVED`) are kept for password reset mails: sign-up and code mails together stop at 300, resets can use the rest. At the limit sign-up, resend and reset answer 503. Sign-in is never refused for it (that would lock everyone out); the code email is skipped instead. One log line without addresses is written when 80 percent of the day is used.
- Remaining abuse path, stated plainly: someone with many captcha solves and many IP addresses can still use up the 300 sign-up mails for a day and so block new sign-ups until the next UTC day. The reserve keeps password resets working, the 80 percent log line is the alert, and the real fix is an email provider with a higher quota.
- Password reset needs a Turnstile solve, like sign-up (the Part B form must send the token).
- Throttles do not charge a bucket for requests Better Auth rejects anyway (an email with spaces around it, or not shaped like an address). If a usable address ever cannot be turned into a throttle key the request fails with a 500 instead of skipping the limit. The key is derived from the auth secret, not the secret itself.
- Accepted trade-off: the per-email buckets can still be used to lock a specific victim out for an hour. Checking a code (10 an hour), sign-in (20 an hour) and reset (3 an hour) can each be filled by an attacker who knows the address; reset now at least needs a captcha solve. The per-IP limits do not help against this. It was accepted over letting guesses run free.
- Table growth: `rateLimit` and `authThrottle` rows pile up until the cleanup jobs below run. Those jobs are planned with the storage PR; schedule them before real traffic.
- Requests are checked before Better Auth sees them (`api/_lib/authRequest.ts`): the path must be plain `/api/auth/...`, the body at most 10 KB, an email at most 254 characters. Anything else is a 400, so random paths never create rate-limit rows or captcha calls.
- Codes only confirm unverified accounts. For an account that is already verified, asking for a code sends nothing and checking one fails the same way a wrong code does, so a code can never act as a passwordless sign-in.
- The captcha token must have been issued for this site's hostname.

### Endpoints

Better Auth offers many endpoints this app does not use. `api/_lib/disabledPaths.ts` lists the ones that answer 404 (`DISABLED_AUTH_PATHS`) and the ones the app needs (`REQUIRED_AUTH_PATHS`); a test checks both against the real handler. To switch one on, remove it from the disabled list, add it to the required list, give it a throttle rule if it sends mail or checks a secret, and add tests.

### Known limitation: squatted emails and Google

Someone who signs up with a password using another person's email, and never confirms it, leaves an unverified account. When the real owner later tries Google sign-in with that email, linking is refused ("account not linked") because the local account is unverified. It clears after the 7 day purge of unverified accounts, or at once if the owner uses password reset on that address (a reset link also proves ownership of the address). This is a known limitation, accepted because the alternative (linking to an unverified account) would let the squatter take over the Google user's account.

### What is stored

The identifiers in `verification` are hashed, the 6-digit codes are encrypted (not hashed: a hashed 6-digit code is guessed instantly from a copy of the table), and the OAuth token columns of `account` are always null because nothing here uses them. Account squatting (signing up with someone else's email and never confirming) is limited by the 7 day purge of unverified accounts below, since an unverified account cannot be signed in to and a Google sign-in with that email links to it once the owner arrives.

### Settings

All are server only. Never give them a `VITE_` prefix. `.env.example` lists them with placeholders.

| Variable | Needed | Notes |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | production | At least 32 characters. Make one with `openssl rand -base64 32`. |
| `BETTER_AUTH_URL` | yes | The public address, `https://cad-wind-tunnel.vercel.app`. Must be https in production. |
| `DATABASE_URL` | yes | The pooled Neon URL. |
| `TURNSTILE_SECRET_KEY` | production | Required in production. Without it the server refuses to start, unless `ALLOW_NO_CAPTCHA=1` (below). Outside production a missing key only logs a warning. |
| `ALLOW_NO_CAPTCHA` | no | Set to exactly `1` to run production without a bot check. Only acceptable for a short, deliberate stretch, for example before the Cloudflare widget exists; sign-up is then open to scripts, and the per-email limits and the daily mail cap are the only brakes. Remove it as soon as the key is set. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional | Both or neither. Without them Google sign-in is off. |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | production | Both or neither. Without them in production no email is sent and sign-up fails with an error. |
| `TURNSTILE_SITE_KEY` | for the UI | Public. Returned by `/api/auth-config` so the forms can show the widget. It is not a `VITE_` variable. |

### Vercel steps

1. In Project Settings, Environment Variables, add each variable above for Production and for Preview. Vercel previews use the production rules (https only, a secret of 32 or more characters, a real mailer, a captcha key), so a Preview deployment without the full set fails to start. A preview also needs its own `BETTER_AUTH_URL`, and Google only allows the redirect URIs you list.
2. Run `db/migrations/0002_auth.sql` on the Neon database.
3. Redeploy, because variables are read when a deployment is built.

### Google

In Google Cloud Console, create an OAuth client of type Web application and add this authorised redirect URI: `https://cad-wind-tunnel.vercel.app/api/auth/callback/google`. Copy the client id and secret into the two variables.

### Gmail app password

The sender is a Gmail account with 2-step verification on. Create an app password under Google Account, Security, App passwords. Put the address in `GMAIL_USER` and the 16-character password in `GMAIL_APP_PASSWORD` (spaces are ignored). It is not the account's normal password.

### Turnstile

In the Cloudflare dashboard, add a Turnstile widget for the site's domain. The secret key goes in `TURNSTILE_SECRET_KEY`, the site key in `TURNSTILE_SITE_KEY`.

### Running outside Vercel

Anywhere other than Vercel, set `NODE_ENV=production`. Without it the server treats itself as a development machine and mail "console" mode can print verification codes and email addresses into the logs, and the https, secret-length and captcha rules are relaxed.

### Local development

Create `.env.auth.local` (git-ignored) with `BETTER_AUTH_URL=http://localhost:5173`, `DATABASE_URL` for a local Postgres with both migrations applied, and a made-up `BETTER_AUTH_SECRET`. `npm run dev` then serves `/api/auth/*` in the dev server. It reads only that file, never `.env.local`, and refuses to start unless the database host is `localhost` or `127.0.0.1`. Setting `AUTH_DEV_ALLOW_REMOTE_DB=1` in the same file overrides that on purpose. Without Gmail settings the codes and links are printed in the dev server log; that mode cannot exist in production. Without the file the site works as before.

### Neon: keep the Data API off

The Neon Data API and its roles must stay off for this database: the auth tables hold password hashes and session tokens. Check before launch:

- [ ] In the Neon console the Data API is disabled for the project and branch.
- [ ] No role other than the owner and `cad_api` can read the auth tables. Run `select grantee, privilege_type from information_schema.role_table_grants where table_name in ('user', 'session', 'account', 'verification') order by 1, 2;` and expect only those two roles (and no `PUBLIC`, `anonymous` or `authenticated`).
- [ ] The Neon Auth integration is switched off on the branch once sign-in has moved over, so its `neon_auth` schema and keys are no longer in use.

### Optional: a limited database role

The server only needs to read and write its own tables. Running it as a role that owns nothing limits the damage of a leaked connection string. Run this once as the database owner, after the migrations, and use that role's pooled URL as `DATABASE_URL`. Change the password. Cleanup jobs and migrations still run as the owner.

```sql
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'cad_api') then
    create role cad_api login password 'CHANGE_ME' nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
  end if;
end $$;
revoke create on schema public from public;
grant usage on schema public to cad_api;
grant select, insert, update, delete on "user", "session", "account", "verification", "rateLimit", "authThrottle", models to cad_api;
revoke execute on function models_touch_updated_at(), models_guard_update(), models_enforce_limit() from public;
```

### Cleanup jobs

Nothing deletes old rows by itself. These statements are meant to be scheduled with the storage work. They must run as the database owner: the limited role above is not given more rights than it needs.

```sql
-- expired sessions and verification rows
delete from "session" where "expiresAt" < now();
delete from "verification" where "expiresAt" < now();

-- idle rate limit rows (older than 10 minutes), at most 5000 per run; repeat until it deletes 0
delete from "rateLimit" where "id" in (
  select "id" from "rateLimit"
  where "lastRequest" < (extract(epoch from now() - interval '10 minutes') * 1000)::bigint
  limit 5000
);

-- expired throttle windows (the longest window is one day)
delete from "authThrottle" where "windowStart" < now() - interval '1 day';

-- unverified accounts older than 7 days that own no models
delete from "user" u
where u."emailVerified" = false
  and u."createdAt" < now() - interval '7 days'
  and not exists (select 1 from models m where m.user_id = u."id");
```

The report for models whose user no longer exists must compare `u."id" = m.user_id` (an earlier draft had a typo):

```sql
select m.user_id, count(*) from models m
where not exists (select 1 from "user" u where u."id" = m.user_id)
group by m.user_id;
```

### Rules for future routes

- Sessions are cookies. Better Auth checks Origin only on requests that carry cookies, and only for its own routes. Every future route of ours that changes data must call `isAllowedRequestOrigin(request.method, request.headers, BETTER_AUTH_URL)` before doing anything, and read the user id from the session, never from the request body.
- `models.user_id` has no foreign key to `"user"."id"` on purpose. The storage feature must delete a user's S3 objects before their rows go, and a cascade or a blocked delete would lose track of files that still need removing.

## Scope

The product is deliberately small. A signed-in user can:

- test one model at a time in the tunnel, as anyone can
- keep up to 5 saved models
- switch between them, which loads the chosen file into the tunnel in place of the current one
- rename a model and change its unit
- delete a model, which frees a slot for a new one

That is all. There are no saved test settings, no sharing by link and no expiry. Changing the file itself means deleting the model and adding a new one. Wind direction is a separate feature that does not depend on accounts.

## What stays the same

The tunnel works without an account. Dropping a file, viewing the flow and reading the numbers never needs a sign-in and never uploads anything. Signing in only adds a Save button and a "my models" list. That keeps the free, no-friction first visit and keeps the privacy claim in the README true for anyone who does not sign in.

## Pieces (superseded, Neon Auth)

- Neon Postgres holds users and our own tables.
- Neon Auth handles sign-in, including Google. It is managed Better Auth that keeps its users, sessions and settings in a `neon_auth` schema inside the same database. After sign-in the browser holds a JWT whose `sub` claim is the user's id.
- Amazon S3 holds the model files. The AWS account does not exist yet, so that part waits.
- A few Vercel functions under `api/` sit between the browser and the database and bucket. The site stays static everywhere else.

## Neon branches match our environments (superseded, Neon Auth)

Neon gives every database branch its own copy of the auth data and its own sign-in address. Sessions and tokens do not cross branches. That fits the Git flow in `DEPLOYMENT.md` directly:

- Neon branch `production`, used by the Vercel Production environment (the `prod` Git branch).
- Neon branch `staging`, used by the `staging` Git branch.
- Short-lived Neon branches for previews or for trying a migration, deleted afterwards.

Each Neon branch needs its own Google redirect address registered, so the three sign-in addresses are three separate entries in the Google console.

## Implemented: sign-in screens (self-hosted Better Auth)

Email sign-up, email codes, sign-in, sign-out, password reset and Google sign-in are built on the self-hosted server above. The tunnel stays fully usable without an account. Saving models is not built yet, so an account does nothing else today and there is no Save button.

What exists:

- An Account section at the top of the control panel. `src/components/AccountPanel.tsx` is the switcher and is lazy-loaded behind `AccountBoundary`; the screens are small components in `src/components/account/`:
  - Sign in. A 403 `EMAIL_NOT_VERIFIED` means the account is unconfirmed and the server has mailed a new code, so the form moves to the verify screen.
  - Create account (name, email, password with a Show password checkbox, and the Turnstile widget when the bot check is on). The server mails a 6 digit code, so the form moves to the verify screen.
  - Verify email: a code field (`autocomplete="one-time-code"`, numeric keypad), the masked address, errors from the server in plain words, and a resend button with a 60 second cooldown. A correct code confirms the email and signs the person in.
  - Forgot password (email and Turnstile). It always shows the same line, "If that address has an account, a reset link is on its way.", so the screen does not reveal which addresses have accounts. Bot-check failures, rate limits and a service outage are shown as such, because they say nothing about the address.
  - Reset password, opened by the link in the email (`/?view=reset&token=...`): a new password and a confirmation. On success `view` and `token` are removed from the address bar and the sign-in form shows with a confirmation.
  - Signed in: name, email and Sign out.
  - Continue with Google, only when the server has Google set up. Google accounts skip the email code.
- `src/lib/authClient.ts` is the Better Auth browser client with the email code plugin and no base URL, so it calls the same origin (`/api/auth/*`).
- `GET /api/auth-config` (`api/auth-config.ts`) tells the page what is set up: `{ google, captcha: { enabled, siteKey } }`. It never returns a secret, answers 405 to other methods and is never cached. The page asks once on load with a 2 second limit. If the call fails, times out or does not return that JSON (a static host without functions, or `npm run dev` without `.env.auth.local`), the Account section is not rendered at all and the site looks as it did before accounts.
- The Turnstile widget (`TurnstileWidget.tsx`, `src/lib/turnstile.ts`) loads Cloudflare's script once, renders with the site key from the config, resets its token after every attempt (a token works once), and shows a friendly message with a Retry button if the script cannot load or the token expires. If the bot check is on but no site key is set, the forms show "Sign-up is temporarily unavailable." and cannot be submitted.
- The page's content security policy (`src/lib/pageCsp.ts`, used by the build) allows only this site, plus `https://challenges.cloudflare.com` for the Turnstile script and frame. No other host, no inline script and no eval.
- Validation is in `src/lib/authForm.ts`, error wording in `src/lib/authError.ts`, and the reset-link, countdown and masking helpers in `src/lib/authView.ts`, all with tests.

Settings, all in Vercel (Production and Preview) unless noted:

| Variable | Read by | Notes |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | server | At least 32 characters. |
| `BETTER_AUTH_URL` | server | The public address of that environment, https in production. |
| `DATABASE_URL` | server | The pooled Neon URL. |
| `TURNSTILE_SECRET_KEY` | server | Turns the bot check on. Required in production. |
| `TURNSTILE_SITE_KEY` | `/api/auth-config` | Public. Sent to the browser for the widget. Without it the forms refuse to submit while the bot check is on. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | server | Both or neither. Both turn the Google button on. |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | server | Both or neither. Needed in production to send codes and reset links. |
| `ALLOW_NO_CAPTCHA` | server | WARNING: `1` runs production without a bot check, so sign-up is open to scripts. Remove it as soon as the Turnstile keys are set. |
| `NODE_ENV` | server | Vercel sets `production`. Outside Vercel set it yourself, or the server treats itself as a dev machine and may print codes into the logs. |

Testing it locally:

1. Start a local Postgres, create a database and run `db/migrations/0001_models.sql` and `0002_auth.sql` on it.
2. Create `.env.auth.local` (git-ignored) with `BETTER_AUTH_URL=http://localhost:5173`, `DATABASE_URL` for that database and a made-up secret of at least 32 characters. `npm run dev` then serves `/api/auth/*` and `/api/auth-config`.
3. With no Gmail settings the dev server log prints each code and reset link instead of sending mail. Read them there.
4. To try the Turnstile widget add Cloudflare's public test keys to the same file: `TURNSTILE_SITE_KEY=1x00000000000000000000AA` and `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`. They always pass, and the widget needs a network path to `challenges.cloudflare.com`.
5. `npm run preview` serves only static files, so the Account section hides itself there.

Reset links and the address bar: when the page opens from a reset link, the app reads `view` and `token` (and `error`, for a link that is expired or already used) once and removes them from the address bar at once, so the token is not kept in the history entry, a bookmark or a reload. The token then lives only in memory, so reloading the page after opening the link needs a new link. Better Auth redirects the browser to `/?view=reset&token=...`, so the token is also present in the server's request logs for that page request. That is limited by the 1 hour expiry and by the token being single use. An expired or used link comes back as `?view=reset&error=INVALID_TOKEN`, and the page then opens the forgot-password screen with "This reset link is invalid or has expired. Request a new one." A reset also signs the account out on every device (`revokeSessionsOnPasswordReset`). If someone is signed in when they open a reset link, the reset form still shows, and a confirmation appears inside the signed-in card or, if the reset ended their session, on the sign-in form.

The page asks `GET /api/auth-config` with a 5 second limit and tries once more after 1 second on a network error, a timeout or a 5xx, so a cold start does not hide the account area. A definite no (404 or an HTML page) is not retried. While it waits the control panel keeps a blank space the height of the account section, and removes it if the probe fails.

Superseded: the Neon Auth setup (the `VITE_NEON_AUTH_URL` variable, `neon neon-auth domain add`, Neon's shared SMTP and the "Verify email at signup" setting) no longer applies. Test accounts made against the Neon Auth branch (named `claude-test-<timestamp>@example.com`) can be deleted from the Neon Console.

## Implemented: saved models API

One Vercel function, `api/models.ts`, serves every `/api/models/*` path (`vercel.json` rewrites them to `/api/models?__p=<path>`). The logic is in `api/_lib/modelsHandler.ts`, which takes its session lookup, database, S3 and rate limiter as arguments, so the tests run it with fakes. All routes need a signed-in session, answer with `Cache-Control: no-store`, send no CORS headers, and check Origin on anything that changes data.

| Route | What it does |
| --- | --- |
| `GET /api/models` | The caller's models. No user id and no storage key in the answer. |
| `POST /api/models` | Body: `name`, `extension`, `sizeBytes`, `unit`. Adds a `pending` row and returns `{ model, upload: { url, fields } }`. A 6th model gets 409 with `code: "model_limit"`. |
| `POST /api/models/<id>/complete` | No body. Checks the object in S3 (size and content type) and marks the row `ready`. A mismatch marks it `failed`, deletes the object and answers 422. A storage error answers 500 and leaves the row `pending`, so it can be retried. |
| `GET /api/models/<id>/file` | A 60 second download link, only for `ready` models. |
| `PATCH /api/models/<id>` | `name` and `unit` only. |
| `DELETE /api/models/<id>` | Deletes the object, then the row. Also clears a stuck `pending` row. |

Someone else's id, a missing id and a malformed path all answer 404 with the same body. Answers 400 (bad body), 401, 403 (Origin), 405, 413 (body over 4 KB), 429 and 503 (storage or limiter not available) are generic and never repeat what was sent or any error text.

The upload link (a presigned POST) is valid for 60 seconds. The client must call `complete` only after the upload POST has returned, otherwise the check can run before the file is there and the row is marked `failed`. If the check fails, the object is deleted first and the row marked `failed` afterwards; if the delete errors, the answer is 500 and the row stays `pending` so the call can be repeated.

Known limits: for those 60 seconds the owner can still upload again to the same key and replace their own file, and an object can land after a delete if the upload was already under way. Failed and pending rows count toward the 5-model limit until they are deleted. The cleanup job (pending and failed rows older than a day, plus objects with no row) is not built yet.

The browser uploads with `fetch` and a `FormData` built from `upload.fields` (the `file` field last). It must not use an HTML form, because the page policy has `form-action 'none'`.

Rate limits, per user, kept in the `authThrottle` table: list 120 a minute, download 60 a minute, create 20 an hour, complete 40 an hour, update 60 an hour, delete 40 an hour. If the limiter itself fails, the route answers 503.

Settings (server only, never `VITE_`). Vercel keeps `AWS_*` for itself, so these are `S3_*`:

- `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. If any is missing or malformed, the routes answer 503 "not available" after the sign-in check, and one line naming the missing variables (not values) is logged.
- Buckets: `cad-wind-tunnel-prod` and `cad-wind-tunnel-staging`, both in `us-east-2`. Production uses the prod bucket, Preview and Development use staging. The page policy (`src/lib/pageCsp.ts`) lists both exact bucket hosts in `connect-src` and nowhere else. Because the page is built once, both are allowed in every environment; if a bucket is renamed, change that file and these notes together.
- The IAM user behind the key can only do `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on `users/*` of its own bucket. It has no `ListBucket`, so a HEAD on a missing object comes back as 403, and the API treats 403 and 404 the same way.
- Bucket CORS: allow `POST` and `GET` from the exact site origins only: the production address for the prod bucket, and the staging address plus `http://localhost:5173` for the staging bucket. No `*` origin. A multipart POST needs no extra headers. Block all public access.
- Rotating the key: create a second access key for the IAM user, set the new `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` in Vercel, redeploy, check an upload and a download, then deactivate and delete the old key. Do it for staging first. Nothing is stored with the key, so no data changes.

Known gaps: `complete` does not read the first bytes of the file to check its format (the size and content type are checked, and the browser loader still validates the file). The cleanup job for old `pending` rows and for rows whose user is gone is not built; `listPendingOlderThan` in `api/_lib/modelsStore.ts` is there for it.

Tests: `npm test` runs everything except the database test, which needs `AUTH_TEST_DATABASE_URL` pointing at a throwaway Postgres (`api/_lib/models.integration.test.ts`; it applies `0001_models.sql` if the table is missing and removes its own rows).

## Implemented: My models panel

When sign-in is set up and someone is signed in, the account area shows a "My models" section under the account details (`src/components/MyModels.tsx`). Signed out, or with accounts not set up, there is no section. It shows "3 of 5 saved", a Save button, and the list newest first with a status of Saved, Uploading or Upload failed.

Save sends the file that is currently loaded, with the unit selected at that moment. This is the only place a model is uploaded: dropping or browsing for a file never sends anything. The button is disabled, with a short reason, when nothing is loaded or 5 models are saved. Each saved row has Open, Rename, a unit selector and Delete (with a confirm step). Open downloads the file and loads it through the same path as a dropped file, then sets the unit to the saved one, and it replaces any load still running. Rename checks 1 to 200 characters. The unit selector saves the new unit to the model; changing the unit in the tunnel's own panel never changes a saved model. Pending and failed rows can only be deleted. Errors appear in a live region with fixed friendly texts.

The logic is in `src/lib/modelsClient.ts` (the API calls, the direct S3 upload and the cleanup of the row if the upload fails) and `src/lib/modelsView.ts` (labels, limits, ordering, file naming). The panel itself has no component tests; the project has no DOM test setup. The page policy already allows the two bucket hosts in `connect-src`. The buckets' CORS rules must allow `POST` (upload) and `GET` (open) from the site origin.

## Sign-in with Google (superseded, Neon Auth)

Neon provides shared Google credentials so sign-in works with no Google setup. That is for trying things only. Before real users, create our own OAuth client in the Google Cloud console, add one redirect URI per Neon branch that Neon shows, and paste the client id and secret into the Neon Console under the branch's Auth settings. The secret lives only in Neon, never in this repo or in Vercel.

## Tables

`models` has one row per saved file: owner, name, extension, size, unit, the S3 key, a status of `pending`, `ready` or `failed`, and created and updated times. The database enforces the rules itself, so a bug in the API cannot break them:

- At most 5 rows per user, counting `pending` rows. A trigger takes a per-user advisory lock before counting, so two simultaneous saves cannot both take the last slot. `db/tests/race.sh` runs two parallel sessions racing for the 5th slot over many rounds, and exactly one should win each time. The number 5 lives in one function, `models_enforce_limit()`.
- The owner, extension, size, storage key, id and creation time can never change. The status can only move from `pending` to `ready` or `failed`, never back, and the upload time can be set once and never changed. Besides those two completion fields, only `name` and `unit` can be edited, and the edit route accepts nothing else.
- The file size caps (50 MB, 20 MB for STEP and IGES), the extension and unit lists, and the rule that a storage key is built from the owner, the row id and the extension.

`db/tests/models.sql` checks these rules and can be rerun against any throwaway database. A bulk insert of 6 rows for one user also fails with nothing stored, because the count sees the earlier rows of the same statement. `user_id` is text, not a foreign key, so the migration runs on a branch where Neon Auth is not on yet. The API removes a user's rows itself when an account is deleted.

Row level security through Neon's Data API is possible later. For now the API checks ownership on every query (`where user_id = <sub from the verified token>`), which is simpler to test.

## Flows

Saving a model:

1. The browser asks `POST /api/models` with the file name, extension, size and unit and the JWT. It never sends a storage key.
2. The function verifies the JWT (see the requirements below), validates the body, enforces the quotas, inserts a `pending` row and returns a presigned upload for the key `users/<sub>/<model id><extension>`. The server builds that key. The file name the user typed is stored in `models.name` only and never appears in a key, a path or a header.
3. The browser uploads straight to S3.
4. The browser calls `POST /api/models/<id>/complete` with no body. The function loads the row for this user in the `pending` state, checks the object in S3 against the row (see below), and marks it `ready` in one conditional update.

Pending rows older than a day with no upload are cleaned up by a scheduled job.

Opening a saved model: `GET /api/models` lists the user's rows. `GET /api/models/<id>/file` checks ownership and returns a short-lived presigned download URL. The browser fetches it and loads the file through the same loader as a dropped file, so the size, vertex and URL protections still apply.

Editing a model: `PATCH /api/models/<id>` accepts a new `name` and `unit` only, after the ownership check. Any other field in the body is rejected.

Deleting a model removes the S3 object and the row, which frees a slot. The same route also removes a stuck `pending` row, so a failed upload never locks a user at 5. Deleting an account removes all of a user's rows and objects.

At 5 models the Save button is disabled with a short message to delete one first. The API still returns a clear error if the database refuses an insert, because the screen can be out of date.

## Changes to the site's security settings (superseded, Neon Auth)

- `connect-src` in the page policy must list the Neon Auth address and the S3 bucket address, and nothing broader. This is the one place the "never uploaded" protection is deliberately loosened, and only for signed-in saves.
- Sign-in needs no public address setting any more: the page calls its own origin (`/api/auth/*`). The one public value, the Turnstile site key, is read from the server at request time. The database URL and AWS settings are server-only and never get a `VITE_` prefix.
- JWT verification happens only in the API functions. The browser's copy of the token is never trusted for access.

## Open decisions

- None for the first version. Models are kept until the user deletes them, and sharing by link is out of scope.

The 5-model limit is not optional. It is the abuse and cost control for S3, so it is enforced in the database and not just shown on screen. With the 50 MB file cap (20 MB for STEP and IGES) one user can hold at most 250 MB. Rate limits on the API still apply.

## Requirements to carry into the build

Superseded where marked: the sign-in token, bearer header and Neon Auth parts are replaced by the session cookie, `isAllowedRequestOrigin` on every mutating route and the user id read from the session (see "Rules for future routes" above). The upload, bucket, deletion and cleanup requirements still apply.

A security review of this design listed what the build must do. The schema already covers the database parts.

### Verifying the sign-in token (superseded, Neon Auth)

- Verify every token in the API with a maintained library such as `jose`. Never decode a token without verifying it.
- Take the key set address from server configuration only. Ignore `jku`, `x5u` and `jwk` headers inside the token.
- Pin the signing algorithm to the one Neon publishes, and reject `none` and the HMAC family.
- Pick the key by `kid`. Cache the key set with an expiry. On an unknown `kid`, refetch at most once in a short window, so random key ids cannot force a fetch on every request.
- Check `iss` against the exact issuer for this environment's Neon branch, so a staging token fails in production. Check `aud` if Neon sets one. Check `exp`, `nbf` and `iat` with at most 60 seconds of clock skew, and require a non-empty `sub`.
- Accept the token only in the `Authorization: Bearer` header. Never put it in a URL and never log it.
- If the key set cannot be fetched, fail closed, or serve from cache for a short bounded time.
- Return a generic 401 for any failure.
- Confirm in Neon's docs how logout and revocation work. A token stays valid until `exp`, so keep that short.

### Ownership on every route

- `user_id` always comes from the verified token and the row id from the path, never from the body. Validate the id as a UUID before querying.
- Apply one shared ownership helper to every route: complete, file download, edit and delete.
- Return 404, not 403, for a row that is missing or belongs to someone else.
- Write a test that user B gets 404 on every one of user A's routes.

### Uploads

- Presigned POST with a policy is preferred: fixed `key`, fixed `Content-Type`, and `content-length-range` set to the declared size. If a presigned PUT is used, sign the exact `Content-Length` and `Content-Type`, because a PUT cannot enforce a size range any other way.
- Expiry of 60 to 300 seconds, one upload URL per pending row, and never a new one for a row that is already `ready`. Use `If-None-Match: *` on the write so an existing object is never overwritten.
- At `complete`, trust nothing from the client. Run a HEAD on the server-derived key and compare the length and content type to the row. Fetch the first few hundred bytes and sniff them: `glTF` for GLB, `ply` for PLY, `ISO-10303-21` for STEP. If it fails, mark the row `failed` and delete the object.
- Update with `where id = $1 and user_id = $2 and status = 'pending'` and treat zero rows as an error. `ready` and `failed` are final.
- The 5-model limit is enforced by a database trigger that takes a per-user advisory lock, so the API does not need its own count to be race-safe. It may check the count first only to give a friendlier error. Pending rows count toward the 5.
- Validate the body against a strict schema that rejects unknown fields. Take the extension and unit from the allowlists. Strip control characters, path separators and right-to-left overrides from the name, cap its length, and always escape it when shown.

### Bucket and downloads

- Block all public access, disable ACLs, turn on encryption, and deny requests that are not over TLS.
- A lifecycle rule that aborts incomplete multipart uploads. A second rule can expire anything left unfinished.
- The API signs in with static keys (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) of an IAM user. That user gets `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on `arn:aws:s3:::<bucket>/users/*` in its own environment's bucket and nothing else. There is no `ListBucket` on purpose, so S3 answers 403 instead of 404 for a missing object, and the code treats both as missing. OIDC is not used.
- CORS allows only the exact site origins, with separate lists for staging and production. No `*`. Previews use their own bucket or none.
- Download links last 60 seconds and are issued with `response-content-disposition=attachment`. The file is only ever parsed by the browser's model loader, never rendered by a server.
- Turn on access logging or CloudTrail data events for the bucket.

### Account deletion and cleanup

- Deletion goes in order: delete the objects under `users/<sub>/` (paginated), then the rows, then the auth user. It must be safe to retry, so a crash midway leaves a record that a job finishes. Ask for a recent sign-in first.
- Because `user_id` has no foreign key, a user removed straight from the Neon console leaves rows behind. A scheduled job reconciles `models.user_id` against `neon_auth."user"`.
- A cleanup job removes pending rows older than a day together with their objects, handles `failed` rows, and finds objects that have no row. It runs from Vercel Cron, takes a lock so two runs never overlap, and its endpoint requires a secret compared in constant time.

### Page, API and secrets

- The page policy's `connect-src` lists the exact Neon Auth address and the exact bucket host for that environment, not a wildcard. Each environment gets its own policy, so staging never allows a production address.
- API functions are same-origin. Send no `Access-Control-Allow-Origin: *`. Authentication uses the bearer header, not cookies, so cross-site request forgery does not apply. If cookies are ever added, add protection first.
- Add per-user and per-IP rate limits on creating uploads, completing them and downloading, backed by a shared store since serverless memory is not shared. Return 429, and cap request body size.
- Send `Cache-Control: no-store` on authenticated responses, especially those carrying presigned URLs.
- Log the opaque user id, route, status and a request id. Never log tokens, presigned URLs, emails or file names. Return generic database errors to clients. Say in the README what personal data exists (the email and name that Google gives Neon Auth, plus file names) and how long logs are kept.
- Scope Vercel variables per environment. The production database URL and AWS role are available to Production only, marked sensitive, and never to Preview. Nothing secret gets a `VITE_` prefix. Use a dedicated database role for the API with table-level grants, not the owner role.
- Run `npm audit` and a secret scanner such as gitleaks in CI, and pin the versions of `jose`, the AWS SDK and the Neon packages once chosen.

### Google sign-in (superseded, Neon Auth)

- Production must use our own Google OAuth client. Shared credentials are for development only, so using them in production is a release blocker, not a todo.
- Register one exact redirect URI per Neon branch, with no wildcards and no preview URLs. Ask only for the `openid email profile` scopes.
- Confirm in Neon's docs that state and PKCE are on, and let the library handle them. Set the trusted origins in the Auth settings to the exact site origins. If email and password sign-in is not wanted, turn it off.

## What is needed from you (superseded, Neon Auth)

1. A Neon project with Neon Auth turned on for the `production` and `staging` branches, and the sign-in address Neon shows for each.
2. A Google Cloud OAuth client for production, with the redirect URIs from step 1.
3. The AWS account, then the two buckets and IAM roles described in `DEPLOYMENT.md`.

None of these values go into the chat. The `.env.example` file lists the variable names. Set the real values in the Vercel project settings, scoped to Preview, Staging and Production.

## Check against the current Neon docs before building (superseded, Neon Auth)

Neon renamed and rebuilt this product, and the package names in search results disagree (`@neondatabase/auth` and `@neondatabase/neon-js` both appear). Before writing client code, read the current React quick start at neon.com/docs/auth/quick-start/react and the Google guide at neon.com/docs/auth/guides/setup-oauth, and use whichever package and variable names they give. The older Stack Auth version used a `users_sync` table and a different key endpoint, so do not mix its examples in.
