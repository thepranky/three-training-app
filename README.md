# Three

Personal iPhone training app for the Olympic-distance race at the London T100 (22 August 2027).
Expo (React Native) + TypeScript. Product brief, screens and design system live in Claude artifacts.

## Layout

- `src/app/` — screens (Expo Router). `(tabs)/` holds Today, Plan, Progress, Log.
- `src/components/` — the design system's components: GlassCard, Pill and Chip, Separator, StatRow, ProgressBar, WorkoutShape, WeekStrip, TabBar, plus AppText, PhotoBackground and Screen.
- `src/theme/` — `tokens.json` copied unchanged from the design system; `index.ts` turns it into colours, type, spacing, radii and blur. Styling uses these only.
- `src/app/session/[id].tsx` — session detail; `src/app/sign-in.tsx` — sign in with an emailed link.
- `src/data/` — data model types; `rows.ts` maps database rows to them; `source.ts` loads from Supabase (or sample data when no backend is set); `usePlan.ts` is the screens' hook; `cache.ts` keeps Today's last data for offline use.
- `src/lib/` — plain, tested logic (dates, formats, workout shape, week strip, plan days, month grid, season bar).

## Commands

```bash
npm test            # unit tests
npm run typecheck
npm run lint
npx expo start --web   # quick look in a browser (no glass blur fidelity, no HealthKit)
```

## Backend (Supabase)

- `supabase/migrations/` — the data model from the brief: race, phase, monthly_goal, activity_type, session, session_change, workout, log, recovery, prediction. Every table is private to its owner (row-level security). Every create, update and delete of a session is logged to `session_change` with before and after, so the original plan is never lost.
- `supabase/seed.sql` — a local user, `dev@example.com`, with the starting plan.
- `start_plan_for(user)` (a migration) — the starting plan: the race, the draft phases, the class library, December's goal and a session every day of December 2026 (the week drawn on the Today design, until the plan and the Setup steps are designed). It does nothing for an account that already has a plan, and the app can't call it.
- `supabase/tests/` — applies the migrations and seed to an in-memory Postgres and checks the rules, and that January goes in: `npm run test:db` (no Docker needed).

### The season, a month at a time

- `src/lib/season.ts` — the season from 1 January 2027 to race day as data: each month's dates, hours, focus, goal and hard-session cap. Months are whole weeks, so June's starts on 24 May.
- `src/lib/block.ts` — `buildBlock` turns one month into sessions, following the training preferences. April and the race block aren't built yet.
- `build_block(...)` (a migration) — saves a month's sessions and goal together or not at all, and only once (`plan_block` remembers).
- `set_season(user)` (a migration) — sets an account's race date and phases to the season's. Run by hand.
- `npm run --silent build:block -- january --list` lists a month to read. Without `--list` it prints the SQL that puts it in.
- **Training preferences** (`plan_preferences`, `src/lib/preferences.ts`) — one file of how you like to train: settings each new month is built from, notes, and what you've changed in the plan lately, which is worked out from the plan rather than stored. Claude updates it with `update_training_preferences`; the app shows it from Plan.

Running the full local stack needs Docker Desktop and about 10 GB of free disk:

```bash
npm run db:start    # local Supabase; prints the API URL and keys
npm run db:reset    # re-applies migrations and seed
```

Then copy `.env.example` to `.env.local`, fill in the URL and publishable key, and restart `npx expo start`. Sign in as `dev@example.com`: the link arrives in Mailpit at http://127.0.0.1:54324; open it in the same browser. On a phone, use the Mac's network address instead of `127.0.0.1`.

Without `.env.local` the app runs on sample data and says "Sample data" at the top of each screen.

## Running on the iPhone

Two ways. Both need `.env.local` in place, as its values are built into the app.

### From the Mac, with a free Apple account

Needs Xcode 26.4 or later with iOS support. Apple's free account covers Apple Health and App Groups, but an install stops opening after 7 days; run the last command again to renew it. The data is in Supabase, so nothing is lost.

Once:

1. In Xcode's settings, add your Apple Account. Connect the iPhone by cable, tap Trust, and turn on Developer Mode (Settings, Privacy & Security).
2. Install CocoaPods and generate the Xcode project:

   ```bash
   brew install cocoapods
   npx expo prebuild -p ios
   open ios/Three.xcworkspace
   ```

3. In Xcode, select the Three target, then Signing & Capabilities, and pick your Personal Team. If it says the bundle identifier isn't available, change `ios.bundleIdentifier` in `app.json` to one of your own and generate the project again with `npx expo prebuild -p ios --clean`.

Then, and every 7 days:

```bash
npx expo run:ios --device --configuration Release
```

A Release build runs on its own, without the Mac. Leave out `--configuration Release` for a development build that loads from `npx expo start`. The first time, the iPhone may ask you to trust the developer in Settings, General, VPN & Device Management.

`ios/` is generated and git-ignored: change `app.json`, not the files in it. `--clean` also clears the team you picked.

### In Expo's cloud, with the paid Apple Developer Program

Needs a free Expo account and a paid membership, but no Xcode.

```bash
npx eas-cli@latest login
npx eas-cli@latest build:configure        # links the project to your Expo account
npx eas-cli@latest device:create          # registers the iPhone (open the link on the phone)
npx eas-cli@latest build --profile development --platform ios
```

Install the build from the link EAS gives you, then run `npx expo start` on the Mac and open the app on the phone; it connects to the dev server over the same Wi-Fi.

## Background photos

`assets/photos/` holds three black-and-white photos each for swim, bike, run, strength and rest, numbered as the app shows them. Today shows one for that day's session (classes that mix sports count as strength), and moves to the next each time the app is reopened (`src/lib/photo.ts`, `src/data/photo.ts`). Plan, Progress and Log show the same photo blurred and darker. Each is 1170 x 1560, framed so its subject sits above Today's first card.

They're cropped and turned black and white from photos on Unsplash, under the [Unsplash licence](https://unsplash.com/license). By Unsplash username:

- **Swim:** [oscarsalgado](https://unsplash.com/photos/qZo6stmBpuY), [markusspiske](https://unsplash.com/photos/XcvocqxlQ-A), [toddquackenbush](https://unsplash.com/photos/E9PJO_vL3E8)
- **Bike:** [gogo_atx](https://unsplash.com/photos/OlSIZV0AeAw), [kirsten_frank](https://unsplash.com/photos/EWdxx8m1uh4), [maxwbender](https://unsplash.com/photos/YOk0D5sz3e4)
- **Run:** [jor9en](https://unsplash.com/photos/BomU_atAAKQ), [pierreantoinef](https://unsplash.com/photos/W2pBsQaT6FQ), [matreding](https://unsplash.com/photos/MiRyAuFhepg)
- **Strength:** [wolfart32](https://unsplash.com/photos/78E-sY8mVsM), [reddfrancisco](https://unsplash.com/photos/t9DxAo7VOCg), [mehedi012](https://unsplash.com/photos/zQFDkw30nQ0)
- **Rest:** [redzeppelin](https://unsplash.com/photos/Xed5NXffYX4), [hoachld](https://unsplash.com/photos/5DJqsjAYlmk), [elegeo](https://unsplash.com/photos/jjHK9SxF_bo)

## Apple Health

Workouts come from Apple Health (read only), through `@kingstinct/react-native-healthkit`. It needs a build on the iPhone, as above; in the browser and Expo Go, Apple Health reads as "Not on this device".

- After the first sign-in, the Connect screen asks for access and imports the last 8 weeks of workouts.
- After that, new workouts are imported each time the app opens or comes back to the front.
- Several apps can save the same workout (Hevy, WHOOP, Strava, a watch). All copies are stored, but only one counts, with the heart rate and distance filled in from the others (`cleanWorkouts`). Recordings over five hours are left out.
- Each workout is matched to a planned session on the same day and sport (`src/lib/workouts.ts`), and that session is marked done. Unmatched workouts show in the Plan week as "Extra"; tap one to mark one of that day's sessions done instead.

## Predicted finish, Progress and Log

The predictor (`src/lib/predictor.ts`) adds an estimate for each leg plus T1 and T2. Each effort is scaled to the race distance with Riegel's formula, and the range narrows with better data.

- **Swim, bike, run:** the newest test in the last 8 weeks, else the best 3 swims of 400 m, rides of 20 km or runs of 5 km or more, else your own estimate. The run is slowed by the fatigue factor for running off the bike.
- **Tests** are sessions of type "test" (swim 400 m, bike 20 km, run 5 km), planned from the change sheet or Add activity. The workout that completes one gives its time.
- **When it updates:** after each Apple Health sync, a workout added by hand, a workout assigned to a session, and a change of the predictor's inputs (tap the predicted finish on Progress). A new estimate is saved only when it moves by half a minute or more; Progress charts them.
- **Monthly goals** fill in their current best from the month's workouts (`goalBest` in `src/lib/progress.ts`).
- **Log:** rate the latest workout (effort 1 to 10 and a note), tap any recent one to rate it or to say why a session was skipped, and add a workout Apple Health didn't record.

## WHOOP

Recovery, HRV, resting heart rate, sleep and day strain come from WHOOP's v2 API through four edge functions in `supabase/functions/`. The WHOOP tokens stay in the database (`whoop_connection`) where only those functions can read them; the app sees only `whoop_status()`.

- `whoop-connect` gives the app WHOOP's sign-in link. The app opens it in a sign-in sheet (a popup on the web).
- `whoop-callback` is the redirect URL in WHOOP's dashboard. It saves the connection, syncs the last 30 days and sends the sheet back to the app.
- `whoop-sync` brings recovery up to date: for you when the app opens, and for everyone every hour (`cron.job` `whoop-sync-hourly`).
- `whoop-webhook` syncs as soon as WHOOP scores a night. It checks WHOOP's signature.

Each night becomes one row in `recovery`, for the day you wake up (`supabase/functions/_shared/whoop.ts`, tested in `src/lib/__tests__/whoop.test.ts`).

### Setting up a hosted project

Sign in (`supabase login`) and enter the secrets in steps 2 and 4 yourself; they shouldn't pass through anyone else. The database password isn't needed once the CLI is signed in.

1. Link the project and apply the migrations (the seed is for the local dev user only, so it isn't pushed):
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push --remote --dry-run   # lists the migrations; without --remote it targets the local database
   npx supabase db push --remote
   npx supabase functions deploy
   ```
2. Put WHOOP's details in `supabase/functions/.env.local` (git ignores it), then send them:
   ```
   WHOOP_CLIENT_ID=...
   WHOOP_CLIENT_SECRET=...
   WHOOP_REDIRECT_URI=https://<ref>.supabase.co/functions/v1/whoop-callback
   ```
   ```bash
   npx supabase secrets set --env-file supabase/functions/.env.local
   ```
3. In WHOOP's developer dashboard: the redirect URL is the `WHOOP_REDIRECT_URI` above, and the webhook URL is `https://<ref>.supabase.co/functions/v1/whoop-webhook` with model version v2.
4. For the hourly sync, in the dashboard's SQL editor, store the project URL and a secret key (Settings, API Keys) in Vault:
   ```sql
   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
   select vault.create_secret('<secret key>', 'secret_key');
   ```
5. Sign-in emails a link that opens the app. In Authentication, URL Configuration, add the redirect URLs `three://**` and `http://localhost:8081/**`; a link to anywhere else is sent to the Site URL instead. Supabase's built-in email needs no other setup, but it can't be customised without your own SMTP server, only reaches members of the Supabase project's team, and sends two emails an hour. The link works once, in the browser or on the phone that asked for it.
6. Point the app at it: in `.env.local`, set `EXPO_PUBLIC_SUPABASE_URL` to `https://<ref>.supabase.co` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the project's publishable key.
7. The app signs in existing accounts only. In Authentication, Users, choose Add user, Create new user, with your email and Auto Confirm User on (its password isn't used). Then turn off new sign-ups in Authentication, Sign In / Providers, and give your account the starting plan in the SQL editor:
   ```sql
   select public.start_plan_for((select id from auth.users where email = '<your email>'));
   select public.set_season((select id from auth.users where email = '<your email>'));
   ```

After linking, `npm run db:start` can fail because the hosted project's PostgREST version isn't published as a local image. Put a published one in `supabase/.temp/rest-version` (git ignores it), for example `v16.6`.

Locally, the functions run with `npx supabase functions serve --env-file supabase/functions/.env.local`. Signing in to WHOOP needs a redirect WHOOP can reach, so that part only works on the hosted project.

## Claude connector

Claude reads and edits the plan by chat, through a remote MCP server at `https://<ref>.supabase.co/functions/v1/mcp` (`supabase/functions/mcp`). Its nine tools are `get_plan`, `get_recent_training`, `get_recovery`, `get_prediction`, `upsert_session`, `move_session`, `delete_session`, `set_monthly_goal` and `update_training_preferences`.

- **Same rules as the app:** the tools are `src/connector/tools.ts`, built on `src/lib`. After changing either, run `npm run build:connector` to rebundle them for the function; `npm run test:connector` fails if you forgot.
- **Sign-in:** Supabase's OAuth server, with your own account. It sends the browser to the app's consent screen (`src/app/oauth/consent.tsx`) at the Site URL, so the app must be open and signed in there.
- **Undo:** every change is logged in `connector_change` with the row before and after, and listed in Plan under "changes by Claude". Undo refuses if the row has changed again since.
- **Limits:** Claude's tokens can read what you can, but can't write to the tables directly, change a done session or mark one done.

### Adding it to Claude

1. Apply the migrations and deploy: `npx supabase db push --remote`, then `npx supabase functions deploy`.
2. In Supabase, Authentication, OAuth Server: turn it on, set the authorization path to `/oauth/consent`, and allow dynamic client registration (Claude registers itself).
3. In Authentication, URL Configuration, set the Site URL to where the app runs in a browser: `http://localhost:8081` while it's only on your Mac.
4. Start the app (`npx expo start --web`) and sign in. Then in Claude on the same Mac, add a custom connector with the URL above and allow it on the consent screen. Claude keeps its access after that, on your phone too, without the app running.
