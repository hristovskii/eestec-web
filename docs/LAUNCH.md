# Going live (Phase 1)

The steps from "the code is ready" to a public eestec.mk, in order. Do not skip ahead: each step says how you know it worked.
Decisions behind it: D50 in `docs/ARCHITECTURE.md`. Phase 1 has no member accounts; Phase 2 is a separate decision (end of this page).

Never put a key, a password or a backup into the repository, an issue or a chat: the repository is public.

**Go live only when all five are true**

- [ ] The sample content is removed (step 9).
- [ ] The privacy policy is the board's real text.
- [ ] Two super admins can sign in with 2-step.
- [ ] An e-mail from a form on the site has really arrived.
- [ ] A backup exists.

## 1. Accounts (owner)

1. **Supabase**: a new project on the Free plan, region **Frankfurt (eu-central-1)**. Save the database password in a password manager.
2. **Resend**: add the domain `eestec.mk`, then enter the DNS records it shows at the company where the domain is registered. Make an API key that may only send. _Worked: the domain says "Verified"._
3. **Vercel**: sign in with GitHub on the Hobby plan. **Do not import the repository yet** (step 4).

## 2. Load the database (owner, or Claude after a yes)

Needs Docker, and the project ref: the letters in the address of the Supabase project page.

```bash
pnpm exec supabase login
```

```bash
pnpm exec supabase link --project-ref <project ref>
```

Look first: this only lists what would be done.

```bash
pnpm exec supabase db push --remote --include-seed --dry-run
```

Then load the tables and the sample content:

```bash
pnpm exec supabase db push --remote --include-seed
```

_Worked: in Supabase › Table Editor, `events` has 23 rows._ Load the sample content **only this once**. Later database changes go without `--include-seed`.

## 3. Sign-in settings in Supabase (owner)

The settings in `supabase/config.toml` are for a developer's machine only: these are set by hand, under **Authentication**.

| Where               | Setting                                       | Value                                 |
| ------------------- | --------------------------------------------- | ------------------------------------- |
| Sign In / Providers | Allow new users to sign up                    | **Off** (the site makes the accounts) |
| Sign In / Providers | Allow anonymous sign-ins                      | Off                                   |
| Sign In / Providers | Email › Confirm email                         | On                                    |
| Sign In / Providers | Email › Minimum password length               | 10                                    |
| Multi-Factor        | TOTP (App Authenticator)                      | Enabled                               |
| Rate Limits         | Sign-ups and sign-ins, and token verification | 150 each per 5 minutes                |
| Rate Limits         | Token refreshes                               | 600 per 5 minutes                     |

Why the higher limits: Supabase counts per internet address, and every sign-in comes from our server, so everybody shares one count. Our own rule (5 wrong tries, then a 15-minute pause) still protects each account.

## 4. The site on Vercel (owner)

1. Make the secret for the scheduled jobs and save it in the password manager:

   ```bash
   openssl rand -hex 32
   ```

2. Import the repository. Before pressing Deploy, open **Environment Variables** and add these for **Production only**. Previews of pull requests then stay on made-up data and can never touch the real database.

   | Name                        | Value                                                                          |
   | --------------------------- | ------------------------------------------------------------------------------ |
   | `DATA_SOURCE`               | `supabase`                                                                     |
   | `SUPABASE_URL`              | the project's address, `https://<project ref>.supabase.co`                     |
   | `SUPABASE_ANON_KEY`         | Supabase › Settings › API Keys: the publishable key                            |
   | `SUPABASE_SERVICE_ROLE_KEY` | the secret key, marked **Sensitive**. It opens the whole database              |
   | `RESEND_API_KEY`            | the Resend key, marked **Sensitive**                                           |
   | `MAIL_FROM`                 | `EESTEC LC Skopje <no-reply@eestec.mk>`                                        |
   | `JOBS_SECRET`               | the text from 1, marked **Sensitive**                                          |
   | `NEXT_PUBLIC_SITE_URL`      | the site's Vercel address for now, for example `https://eestec-web.vercel.app` |

   Do not set `FEATURE_FLAGS`: without it the site is Phase 1.

3. Deploy. _Worked: the site opens with the "Preview with sample data" line on top._ If Vercel gave another address than the one entered, correct `NEXT_PUBLIC_SITE_URL` and redeploy.
4. Tell the database where the site is. In Supabase › SQL Editor, with the same secret:

   ```sql
   select vault.create_secret('https://eestec-web.vercel.app', 'site_url');
   select vault.create_secret('<the text of JOBS_SECRET>', 'jobs_secret');
   ```

   _Worked: after the next 17th minute of an hour this shows `200`:_

   ```sql
   select status_code, created from net._http_response order by created desc limit 1;
   ```

## 5. Check the first release (Claude)

```bash
pnpm check:live https://eestec-web.vercel.app --before-purge
```

_Worked: "All good."_ With `SUPABASE_ANON_KEY` set in the shell it also checks that public sign-up is off.

## 6. The first super admins (owner)

Nobody can invite the first one.

1. Supabase › Authentication › Users › **Add user › Create new user**: your e-mail, a long random password (you replace it in 3), **Auto Confirm User** on.
2. SQL Editor, with your e-mail and name:

   ```sql
   insert into public.admin_roles (user_id, role, display_name)
   select id, 'super_admin', 'Name Surname' from auth.users where email = 'you@example.com';
   ```

   _Worked: it says one row was inserted. Zero rows means the e-mail is spelled differently._

3. On the site: `/admin/login` › **Forgot password?**, open the link in the e-mail, choose a password, set up 2-step and **save the ten backup codes**. This is also the first real e-mail test: if nothing arrives within minutes, look at Resend › Emails.
4. Admin › Admin users: invite a **second super admin** at once. Only another super admin can help somebody who lost both phone and backup codes. Then invite the editors.

## 7. Real content (board)

Admin › Settings › **Sample content** lists everything that is left: edit it, or press "Keep as it is" where the text is already right.

- **Write the Macedonian texts.** The sample texts are English in both languages, and Macedonian is what visitors see first. "Keep as it is" on a page keeps the English there too.
- What is known to be invented (quotes, the fee, sponsors, legal numbers): `docs/sample-data.md`.
- Replace the sample photos on Home, Journey, Join Us and For Companies. The page names what still blocks the removal.
- The privacy policy: Admin › Pages › Contact. It should name the services that hold visitors' data: Supabase (database, in Frankfurt), Vercel (the site) and Resend (e-mail). Switch off "This is still a placeholder" only when the text is really written. The switch alone is enough for the removal to go ahead; only `pnpm check:live` notices a placeholder text left behind.

From now on, once a week and before every big change (step 9 shows how): a **backup**.

## 8. Macedonian texts (a native speaker)

Read `docs/i18n-review.md`; it ends with the decisions about style. Claude applies the corrections as a pull request.

## 9. Backup, then remove the sample content (owner)

```bash
pnpm db:backup ~/eestec-backups
```

_Worked: "Saved to …", with the number of files._ It holds everybody's personal data: keep it on an encrypted disk, outside the repository, and delete old ones. To prove that a backup is good, load it on your own machine (this replaces the **local** database only):

```bash
pnpm db:restore-local ~/eestec-backups/<date>
```

Then Admin › Settings › Sample content › **Remove sample content**. _Worked: "No sample content is left", and the "Preview" line is gone from the site._ This cannot be undone.

## 10. The address (owner, Claude)

1. Vercel › Settings › Domains: add `eestec.mk` as the main address and `www.eestec.mk` redirecting to it; enter the DNS records it shows. Leave Resend's records alone.
2. Change `NEXT_PUBLIC_SITE_URL` to `https://eestec.mk` and **redeploy** (it is built into the pages).
3. SQL Editor:

   ```sql
   select vault.update_secret((select id from vault.secrets where name = 'site_url'), 'https://eestec.mk');
   ```

4. Check:

   ```bash
   pnpm check:live https://eestec.mk
   ```

5. Send one message through the contact form and see it arrive in the Inbox and by e-mail.
6. Google Search Console: add the domain and submit `https://eestec.mk/sitemap.xml`.

## After the launch

| When          | What                                                                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every week    | `pnpm db:backup ~/eestec-backups`. The free plan keeps no copies: what was entered since the last one can be lost.                                       |
| Every month   | Supabase › Usage (500 MB database, 1 GB files, 5 GB traffic) and Resend (100 e-mails a day, 3,000 a month).                                              |
| Every release | Database changes first, `pnpm exec supabase db push --remote --dry-run`, then without `--dry-run`; then merge; then `pnpm check:live https://eestec.mk`. |

**If something goes wrong**

- **A release broke the site:** Vercel › Deployments › the previous one › Instant Rollback. It does not undo database changes.
- **The whole site is down:** Supabase pauses a free project after a week without use. Open the project and press Restore.
- **E-mails stop:** Resend › Emails. Without Turnstile a script could use up the day's 100 e-mails; password resets and invites then wait until the next day.
- **Data was lost:** do not experiment on the live project. Try the backup with `pnpm db:restore-local` first. A real restore is a new, empty project loaded with `db push` (without the seed), then the backup's `data.sql` and files; it has only been rehearsed locally.

## Phase 2 (member accounts), later

A separate go. First decide on the e-mails to members about events (D49, point 4), confirm the open points in D40–D49, then set `FEATURE_FLAGS=phase2` for Production and redeploy.
