# Turn on the real version

The local demo (`start.bat`) is separate and needs none of this. It keeps working with sample people.

The real version needs a free Supabase account. Supabase keeps the people, rides and sign-ins.

## 1. Make the project

1. Sign up at supabase.com and create a new project. For the region, pick **Northeast Asia (Seoul)**.
2. It asks for a database password. Keep it to yourself. This project never needs it.

## 2. Add the tables and rules

1. In Supabase, open **SQL Editor** and start a new query.
2. Paste everything from `supabase/migrations/001_init.sql` and press **Run**. Running it twice is safe.

## 3. Add your company

Run this in the SQL Editor. Change the name and the code first. The code must be in capital letters and 4 to 32 characters long.

```sql
insert into companies (name, invite_code, email_domain) values ('[gap]', 'CHANGE-THIS-CODE', null);
```

- `null` lets anyone with the code and any email join. That is fine for testing.
- For a real company, put its email ending instead of `null`, for example `'company.mn'`. Then only that company's work emails can join.
- Choose a code that is hard to guess, and give it only to employees.

## 4. Make the email show a code

By default the email has a link, but the app asks for a 6-digit code.

1. Open **Authentication**, then the email templates.
2. In both **Magic link or OTP** and **Confirm sign up**, replace the text with:

```html
<p>{{ .Token }}</p>
```

You can add your own words around it. Take the link out.

## 5. Connect the app

1. In Supabase, open **Settings**, then **API Keys**. You need the project address (it looks like `https://abcd.supabase.co`) and the **publishable key** (it starts with `sb_publishable_`).
2. Copy the file `.env.live.example`, name the copy `.env.live`, and fill in the two lines.
3. Never use the secret key (`sb_secret_...`) here. Never send it to anyone.
4. Run:

```powershell
npm run live
```

It opens http://127.0.0.1:5199.

## 6. Try it with two people

Supabase's built-in email is only for testing. It sends **2 emails an hour**, and only to people in your Supabase team. So:

1. Invite a second email address you can read to your Supabase team.
2. Join in a normal window with the first email.
3. Join in a private window with the second email.
4. One person offers a ride, the other asks for the seat, the first accepts.

## 7. Make yourself the company contact

The company page shows totals only to the contact. After you have joined, run this with your email:

```sql
update profiles set is_admin = true where id = (select id from auth.users where email = 'YOU@company.mn');
```

## Before real employees use it

- **Email:** connect an email service under Supabase's SMTP settings. Without one, employees will not get their codes.
- **Address:** put the site online. `npm run build:live` makes the files in `dist-live`. Run `npm run build` and `dist` for the demo; do not mix them up.
- **Cost:** the free plan pauses after a week without use. The Pro plan is $25 a month (supabase.com/pricing, checked in December 2026).
- **Lawyer:** see the list in `README.md`. The real version stores names, emails, phone and plate numbers.
- **Reports:** private reports are saved in the `reports` table. Nobody gets a message about them yet, so someone must look there. Who that is, is still [gap].
- **Notifications:** the app shows news only while it is open. It does not send phone notifications.

## Try it without an account

`npm run test:live` runs the same app and the same database rules on this computer only. Open http://127.0.0.1:5200, use the code `TEST-CODE`, any email, and the email code `123456`. For a second person, use a private window. Closing it forgets everything.
