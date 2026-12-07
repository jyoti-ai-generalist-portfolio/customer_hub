# Customer Hub

Operator-side customer management and onboarding (Next.js 15 + Supabase + Google OAuth).

## Setup
1. Use the Supabase project that already holds your Household Control-Plane tables in `public`.
2. Run `supabase/migrations/001_cms.sql` in the SQL Editor. First edit the operator email near the bottom (your Google account, lowercase) and the seeded `app_url`.
3. Dashboard -> Project Settings -> API -> Exposed schemas -> add `cms`.
4. Authentication -> Providers -> Google: enable with your own Google OAuth client. Redirect URI in Google: `https://<ref>.supabase.co/auth/v1/callback`.
5. Authentication -> URL Configuration: Site URL = this app's URL; Redirect URLs include `<this-app>/auth/callback` (and `http://localhost:3000/auth/callback` for dev).
6. `cp .env.example .env.local`, fill in the values (including `GMAIL_USER` and `GMAIL_APP_PASSWORD`), then `pnpm install && pnpm dev`.

All module tables live in the `cms` schema, so the unrelated public tables (customer, orders, products...) are never touched.
Only the "Register the household in the Control Plane" action uses the service role key, and only against the four Household Control-Plane tables.

## Adding a new product
Products -> Add product -> build its checklist (mark steps Required or Optional) -> edit its welcome email template.
For an automated step, add a function in `lib/productActions/` and register it in the `ACTIONS` map in `app/actions.js`.

## Welcome email (Gmail SMTP)
Create a Google App Password (requires 2-Step Verification) and set `GMAIL_USER` and `GMAIL_APP_PASSWORD`. Optionally set `MAIL_FROM_NAME`.
The "Send welcome email" button appears once all required steps are complete and sends the product's template to the product admin email. Replies go to the signed-in operator.
