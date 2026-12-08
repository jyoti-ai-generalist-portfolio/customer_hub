# Customer Hub — Codebase Knowledge

**Repository snapshot:** `jyoti-ai-generalist-portfolio/customer_hub`
**Snapshot date:** 2026-12-08
**Scope:** Tracked application source, configuration, CI/deployment workflows, and Supabase migrations. Local `.env.local` was intentionally not read. No automated test files were found in the tracked tree.

This document describes the repository as implemented. Where setup documentation and source disagree, the source is treated as authoritative and the discrepancy is called out.

## 1. High-Level Overview

### What the application is

Customer Hub is a private, operator-facing customer relationship and onboarding console. An operator signs in with Google, registers a customer, associates one or more products with that customer, and manages product-specific setup checklists through completion. Its initial seeded product is a household-expenses application.

The Hub is not the household finance application itself: the UI and CMS data are isolated in Supabase's `cms` schema, while a single automated onboarding action provisions household routing records in the existing Control Plane's `public` schema. The Hub can send a product's welcome email through Gmail SMTP after required onboarding steps are complete.

Primary audience: internal platform/operator staff. Product customers are represented and onboarded here but do not use the Hub UI.

### Business capabilities and why they exist

| Capability | Business purpose | Main implementation |
|---|---|---|
| Operator access | Restrict customer and product management to allowlisted Google accounts. | `app/login/page.jsx`, `app/auth/callback/route.js`, `lib/auth.js`, `middleware.js`, `cms.operators` and `cms.is_operator()` |
| Customer registry | Maintain customer identity/contact details and a generated support-facing code. | Customer routes, `createCustomer`, `cms.customers` |
| Product catalog | Define products, onboarding information fields, checklists, and email copy once for reuse. | Product routes/actions, `cms.products`, `cms.product_steps`, `cms.email_templates` |
| Customer-product onboarding | Track a customer's product-specific admin email, configuration, checklist progress, and lifecycle status. | Onboarding route/actions, `cms.customer_products`, `cms.onboarding_steps` |
| Household Control-Plane registration | Make a provisioned household and its admin routable by the separate household application. | `registerHouseholdTenant`, server-only secret-key client, `public.household_tenants`, `public.household_member_directory` |
| Welcome communication | Send each product's customized getting-started instructions after all required setup is complete. | `sendWelcomeEmail`, `lib/mailer.js`, `cms.email_templates` |

These features combine into a repeatable service-delivery workflow: catalog setup defines the reusable service process; customer-product association creates a concrete delivery instance; checklist and automation track setup; Control-Plane registration connects that instance to the deployed household app; and email communicates readiness.

### Technology and architecture

- **Web:** Next.js 15 App Router, React 19, JavaScript/JSX; server components and server actions are the main application runtime.
- **Auth and database:** Supabase Auth and Postgres, using `@supabase/ssr` for cookie-aware server/browser clients and `@supabase/supabase-js` for one privileged server client.
- **Email:** Nodemailer over Gmail SMTP with an App Password.
- **Hosting/development:** Vercel deployment metadata, GitHub Actions for Supabase migration workflows, optional Docker Compose development container.
- **Structure:** route-centric UI under `app/`; server mutations in `app/actions.js`; integrations and reusable domain logic under `lib/`; database setup in `supabase/migrations/`.
- There is no separate API server, ORM, job queue, cache layer, or client-side data store visible in the tracked source.

### Component/data-flow map

```mermaid
flowchart LR
  Operator --> NextApp[Next.js App Router]
  NextApp --> Auth[Supabase Auth / Google OAuth]
  NextApp -->|anon key + user session, cms schema| CMS[(Supabase Postgres: cms)]
  NextApp -->|GMAIL_USER + App Password| Gmail[Gmail SMTP]
  NextApp -->|server-only secret key, one action| CP[(Existing Control Plane: public)]
  CMS -->|reads and writes under RLS| NextApp
  CP -->|tenant and admin directory| HouseholdApp[Household Expenses app]
```

`lib/supabase/server.js` explicitly selects the `cms` schema and uses the public anon/publishable key with the operator session. `lib/supabase/controlPlane.js` selects `public` and uses `SUPABASE_SECRET_KEY`; its intended use is limited to the household registration action. The browser Supabase client in `lib/supabase/browser.js` is used for OAuth sign-in, not ordinary CMS CRUD.

## 2. System Architecture and Data Flow

### Sign-in and authorization

1. `/login` calls `signInWithOAuth({ provider: 'google' })` in the browser and redirects to `/auth/callback`.
2. The callback exchanges the OAuth code for a Supabase session, calls the `is_operator` RPC, signs out a non-operator, and redirects an allowed operator to `/`.
3. Middleware refreshes Supabase cookies and redirects unauthenticated requests to `/login`; `/login*` and `/auth*` are public.
4. The `(app)` layout and individual protected routes call `requireOperator()`. That helper calls `auth.getUser()` and `cms.is_operator()`.
5. The CMS client requests `cms` data with the user's JWT. Row-level security policies enforce `cms.is_operator()` on each CMS table.

The layered checks are intentional: middleware is a session gate, while `requireOperator` and database RLS establish operator authorization. See `middleware.js`, `lib/auth.js`, `lib/supabase/server.js`, `app/auth/callback/route.js`, and the CMS migration.

### Customer-to-onboarding data flow

1. `createCustomer` inserts a lowercased primary email into `cms.customers`; the database generates UUID and `CUST-...` code.
2. `addProductToCustomer` inserts one `cms.customer_products` row with the product admin email.
3. The database trigger `trg_cp_created` copies all current product checklist steps into `cms.onboarding_steps`.
4. The onboarding page joins the customer-product record to customer, product, steps, configuration, and email template. Step instructions are rendered from product fields and instance-specific values.
5. `setStepStatus`, `runStepAction`, and `syncChecklist` update checklist state. `refreshStatus` recalculates the product instance's lifecycle status based on required steps.
6. Once all required steps are completed, the page exposes email preview/send UI if a template exists. Sending uses Gmail SMTP, then records `welcome_email_sent_at`.

The checklist is a snapshot for each customer-product record; `sync_onboarding_steps` idempotently adds steps subsequently created for the product. See `app/actions.js`, `app/(app)/onboarding/[id]/page.jsx`, and the trigger/RPC in `supabase/migrations/20261207091231_001_cms.sql`.

### Automated household registration flow

1. A product step is configured with `action_key = 'register_control_plane'`.
2. `runStepAction` resolves the key through the local `ACTIONS` registry. It fetches the instance's `config` and `admin_email`.
3. `registerHouseholdTenant` validates required config, UUID, Supabase URL, and schema identifier.
4. A server-only Supabase client using `SUPABASE_SECRET_KEY` upserts `public.household_tenants`, then ensures the admin is present in `public.household_member_directory` with role `admin`.
5. Success is written to the checklist step's notes and marked completed; a thrown error is written as `Failed: ...` and the step stays pending.

This integration intentionally crosses schema and privilege boundaries. No other `app/actions.js` action imports the secret-key client.

### Database model

The only non-empty migration in the tracked migration directory creates Customer Hub's `cms` schema and seeds its initial product/checklist/template. Earlier timestamped migration files are empty placeholders in this repository snapshot.

```mermaid
erDiagram
  CUSTOMERS ||--o{ CUSTOMER_PRODUCTS : owns
  PRODUCTS ||--o{ CUSTOMER_PRODUCTS : offered_as
  PRODUCTS ||--o{ PRODUCT_STEPS : defines
  CUSTOMER_PRODUCTS ||--o{ ONBOARDING_STEPS : tracks
  PRODUCT_STEPS ||--o{ ONBOARDING_STEPS : instantiated_as
  PRODUCTS ||--o| EMAIL_TEMPLATES : configures
```

`cms.operators` is intentionally not connected to these entities by a foreign key; it is an authorization allowlist. Entity details are from `supabase/migrations/20261207091231_001_cms.sql`:

| Table | Key fields and constraints | Role |
|---|---|---|
| `cms.operators` | Lowercase email primary key; optional display name. | Allowlist checked by `cms.is_operator()`. |
| `cms.customers` | UUID primary key; unique generated `customer_code`; unique lowercase `primary_email`; name required. | Customer profile and contact record. |
| `cms.products` | UUID primary key; unique code matching lowercase letters/digits/dashes; JSONB `config_fields`; active flag. | Product/onboarding template. |
| `cms.product_steps` | Product FK with cascade; unique `(product_id, step_key)`; order, instructions, `is_required`, optional `action_key`. | Reusable checklist definition. |
| `cms.email_templates` | Product ID is primary key/FK with cascade; required subject/body. | At most one welcome template per product. |
| `cms.customer_products` | Customer/product FKs; unique `(customer_id, product_id)`; lowercase admin email; JSONB config; status constrained to `onboarding`, `onboarded`, `suspended`; completion and email timestamps. | One active delivery/onboarding record per customer-product pair. |
| `cms.onboarding_steps` | Customer-product and product-step FKs; unique pair; status constrained to `pending`, `completed`, `skipped`; notes/completion time. | Per-customer progress instance. |

Deletion behavior matters: deleting a product cascades to its template steps and email template; deleting a product step cascades to corresponding onboarding step rows; deleting a customer-product cascades its onboarding rows. Product/customer references from customer-products use `ON DELETE RESTRICT`.

### External integrations and cross-cutting behavior

- **Google OAuth / Supabase Auth:** OAuth session is cookie-managed by `@supabase/ssr`. Production redirect base URL in the callback can come from `NEXT_PUBLIC_SITE_URL` or forwarded host; local uses request origin with `0.0.0.0` normalized.
- **Supabase Data API:** `cms` must be exposed in the hosted project's API settings, according to `README.md`. `supabase/config.toml` currently lists only `public` and `graphql_public` for local API schemas, so local CLI API behavior may not expose `cms` without config adjustment.
- **Gmail SMTP:** `lib/mailer.js` sends both text and generated HTML over `smtp.gmail.com:465` with TLS. `GMAIL_APP_PASSWORD` whitespace is stripped. `MAIL_FROM_NAME` is optional; replies are directed to the signed-in operator.
- **RLS:** all seven CMS tables have an `operators all` policy for `authenticated`, guarded by `cms.is_operator()`. The migration grants schema/table/sequence use to `authenticated` and `service_role`.
- **Caching:** no explicit application cache is present. Dashboard/list/detail routes are force-dynamic where declared; mutations use `revalidatePath` selectively.
- **Logging/jobs:** no logging framework, background worker, or asynchronous job system is present. Automated actions and email sending are synchronous within server actions.

## 3. Feature-by-Feature Technical Notes

### Operator authentication

- **Entry points:** `app/login/page.jsx`, `app/auth/callback/route.js`, `app/auth/logout/route.js`; shared protection in `middleware.js`, `app/(app)/layout.jsx`, `lib/auth.js`.
- **Mechanism:** Google OAuth through Supabase; session code exchange in callback; `cms.is_operator()` checks the JWT email against the operators table.
- **Business role:** keep the operational console private, independently of end-customer authentication in the household product.
- **Dependencies:** hosted Supabase OAuth provider, redirect URL allowlist, exposed `cms` schema, populated `cms.operators`.
- **Edge behavior:** callback failures become `/login?error=failed`; unauthorized accounts are signed out and shown the `not_authorized` message.

### Customer management

- **Routes:** `/customers`, `/customers/new`, `/customers/[id]`.
- **Actions:** `createCustomer` and `addProductToCustomer` in `app/actions.js`.
- **Data:** `cms.customers` and related `cms.customer_products`; the customer list displays associated product count.
- **Business role:** establish the entity that product delivery and support records attach to.
- **Rules:** primary emails are lowercased before insert and must be unique; customer codes are generated by `cms.customer_seq` starting at 1001. Customers may have multiple products, but the schema allows only one row for each customer/product pair.
- **Notable behavior:** the customer detail page excludes already-owned products by comparing product **names**, while database uniqueness is based on product IDs. It renders available products where `is_active=true`.

### Product catalog and checklist authoring

- **Routes:** `/products`, `/products/new`, `/products/[id]`.
- **Actions:** `createProduct`, `updateProduct`, `addStep`, `updateStep`, `saveEmailTemplate`.
- **Data:** `cms.products`, `cms.product_steps`, `cms.email_templates`.
- **Business role:** make onboarding repeatable and configurable per offering without custom UI per product.
- **Config fields:** stored as JSON objects with keys such as `key`, `label`, `required`, `placeholder`, and `default`. They are rendered as onboarding inputs, but the save action does not validate field shape or enforce the `required` metadata.
- **Checklist:** `step_key` is normalized to lowercase and non-alphanumeric/underscore runs become `_`; database uniqueness is scoped to product. Required status drives overall onboarding completion. `action_key` dispatch is an explicit allowlist in `app/actions.js`, not dynamic code execution.
- **Email templates:** one per product, with placeholders rendered by `lib/onboarding.js`.
- **Update/deletion detail:** step update/delete and template upsert do not check or display returned Supabase errors in `app/actions.js`, unlike several other mutations. Editing/deleting an existing step affects current onboarding rows through the schema's cascade/sync behavior.

### Onboarding execution

- **Route:** `/onboarding/[id]` in `app/(app)/onboarding/[id]/page.jsx`.
- **Actions:** `saveProductDetails`, `setStepStatus`, `runStepAction`, `syncChecklist`, `sendWelcomeEmail`.
- **Data:** `customer_products.config` stores product-specific onboarding values; `onboarding_steps` stores step status/notes/timestamp.
- **Business role:** make service delivery status visible and actionable, including manual steps and the initial automated household-registration step.
- **Progress:** `progress()` counts only required steps with exact status `completed`. `skipped` does not satisfy a required step; skipped optional steps do not block completion. Zero required steps is treated as complete (100%).
- **Lifecycle:** `refreshStatus` sets `onboarded` and completion time when required steps are all completed, otherwise `onboarding` and clears completion time. It preserves `suspended` status. `welcome_email_sent_at` is independent of onboarding status.
- **Sync:** the `sync_onboarding_steps` RPC inserts missing template steps with conflict-ignore semantics; existing step states are retained.
- **Error behavior:** automated-action failures are caught, stored in the step's notes, and leave the step pending. The app does not expose a general exception/logging system.

### Household Control-Plane integration

- **Entry point:** product action `register_control_plane` → `registerHouseholdTenant` in `lib/productActions/householdExpenses.js`.
- **Business role:** make a newly configured tenant addressable in an existing shared Control Plane and associate its admin email with that household.
- **Writes:** upsert into `public.household_tenants` keyed by household UUID, then insert/update `public.household_member_directory` keyed by email as observed by the lookup.
- **Validation:** requires household name, Supabase URL, anon/publishable key, schema, household UUID; URL must be a Supabase project HTTPS URL; schema follows lowercase identifier constraints.
- **Operational caution:** writes are sequential, not transactional. The tenant upsert happens before checking whether the admin email already belongs to a different household. That conflict then causes the action to fail after the tenant upsert has already succeeded. The database involved is external to this repository's CMS transaction.

### Welcome email

- **Entry point:** email form shown on the onboarding page only when all required steps are complete and a template exists.
- **Action:** `sendWelcomeEmail` rechecks mail configuration, completion, and template; renders subject/body; sends to `customer_products.admin_email`; sets reply-to to current operator.
- **Business role:** notify the product admin that setup is ready, using product-specific messaging and onboarding values.
- **Rendering:** `render()` substitutes `{{word}}` variables; absent/falsey values are shown as `<variable>`. `stepVars()` provides customer/product/admin/app/login/project-ref fields; operator name is added by caller.
- **Side effects:** SMTP delivery is synchronous. The `welcome_email_sent_at` update happens after SMTP succeeds, so an email could be delivered even if the subsequent database write fails. The `markWelcomeSent` action also exists, but is not used by the visible onboarding form.

## 4. Things You Must Know Before Changing Code

1. **Keep the schema boundary intact.** CMS work uses `lib/supabase/server.js` with schema `cms`; Control-Plane writes use the privileged `public` client. Do not move the secret key into browser code or use it for ordinary CMS operations.
2. **Authorization exists at multiple layers.** `requireOperator()` is needed for server actions and protected routes, and RLS remains the database safety boundary. Middleware checks authentication but does not check operator allowlisting by itself.
3. **Required-step semantics are strict.** Only required steps in `completed` count. Do not treat skipped as complete unless product behavior and displayed explanatory text are deliberately changed together.
4. **Status has a third state.** `suspended` is preserved by `refreshStatus`; other calculated states are `onboarding` or `onboarded`.
5. **Template changes are operational data changes.** Step deletion cascades into existing onboarding step rows. Existing onboarding does not automatically acquire newly added steps until the sync RPC is called (or the operator uses the sync form).
6. **Server actions trust operator-originated forms but still need validation.** Some actions verify Supabase errors and redirect with an error; others ignore returned errors. Several reads use destructuring without checking errors. Add consistent error handling when modifying related flows.
7. **Product configuration JSON is weakly typed.** Field metadata in `config_fields` controls rendering only; it is not schema-validated or server-enforced for requiredness. Consumers assume object fields and compatible keys.
8. **Control-Plane automation can partially succeed.** It performs two separate writes with a validation/read between them and has no cross-project transaction. Failures after the first upsert can leave partially changed state.
9. **Email send and persistence are not atomic.** SMTP is an external side effect, and its success precedes writing the sent timestamp. Avoid assuming a missing timestamp means no message was delivered.
10. **Product selection and uniqueness use different identifiers.** UI excludes products by name; the database uniqueness constraint is `(customer_id, product_id)`. Renaming or duplicate names can create UI/data inconsistencies.
11. **Several expected files are absent or referenced under stale names.** See the setup and CI caveats below; do not assume generated types, seed SQL, or the README's unversioned migration filename exist.
12. **No test/lint scripts or tracked tests are present.** `package.json` provides `dev`, `build`, and `start`; validate relevant behavior with build plus the Supabase CLI workflow where credentials/CLI are available.
13. **Potential bottleneck:** lists fetch broad nested data without pagination. Dashboard loads all customer-product rows and their nested progress; customers and products similarly fetch all rows. This is likely fine at small operator scale but will grow with customer volume.
14. **No explicit audit trail.** Notes and timestamps capture some operational state, but no immutable event log or actor attribution is modeled for checklist or profile edits.

### Setup, migration, and deployment caveats

- `README.md` says to run `supabase/migrations/001_cms.sql`, but that path is absent. The actual CMS schema/seed is `supabase/migrations/20261207091231_001_cms.sql`.
- That timestamped CMS migration seeds an operator value in source and seeds the household-expenses product, checklist, and email template. Review/edit the operator bootstrap value for a deployment. It also seeds the product `app_url` as `https://localhost:3000`, which should be corrected for a real deployment.
- The six earlier timestamped migration files in `supabase/migrations/` are empty placeholders; this repository does not contain household application table migrations. The Household Control-Plane schema is assumed to exist already.
- `README.md` says `cms` must be added to the hosted project's exposed schemas. Local `supabase/config.toml` currently exposes only `public` and `graphql_public`.
- `supabase/config.toml` enables seed execution and points to `./seed.sql`, but no tracked `supabase/seed.sql` exists.
- `.github/workflows/ci.yaml` generates `types.gen.ts`, which is not tracked, then checks `git diff`. Untracked generated files are not included by ordinary `git diff`; consequently this step does not establish a checked-in generated-types baseline as its label suggests.
- The CI workflow runs the schema checks then deploys migrations on pushes to `main` (and manual dispatch); `.github/workflows/production.yaml` separately provides a manual migration deployment.
- `.github/workflows/ci.yaml` runs `supabase db diff --strict-coverage`. No schema snapshot beyond migrations is present here; verify its behavior against the actual Supabase CLI version and local environment before changing migration layout.
- `.env.example` documents required values: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, server-only `SUPABASE_SECRET_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, and optional `MAIL_FROM_NAME`. `.env.local` is ignored and not part of this document.
- `docker-compose.yml` runs the Next dev server on port 3001 and loads `.env.local`; `Dockerfile.dev` installs with whichever lockfile is present. The normal README flow uses `pnpm dev` on Next's default port.

## 5. Technical Reference

### Route and server-action map

| URL / operation | Implementation | Main reads/writes |
|---|---|---|
| `GET /login` | `app/login/page.jsx` | Starts Google OAuth in browser |
| `GET /auth/callback` | `app/auth/callback/route.js` | Exchanges code, calls `is_operator`, redirects |
| `POST /auth/logout` | `app/auth/logout/route.js` | Signs out |
| `GET /` | `app/(app)/page.jsx` | Reads customer-products and nested progress |
| `GET /customers` | `app/(app)/customers/page.jsx` | Reads customers and associated products |
| `GET /customers/new` | `app/(app)/customers/new/page.jsx` | Form for `createCustomer` |
| `GET /customers/[id]` | `app/(app)/customers/[id]/page.jsx` | Reads customer, subscriptions, active products |
| `GET /products` | `app/(app)/products/page.jsx` | Reads products and step counts |
| `GET /products/new` | `app/(app)/products/new/page.jsx` | Form for `createProduct` |
| `GET /products/[id]` | `app/(app)/products/[id]/page.jsx` | Reads product, checklist and email template |
| `GET /onboarding/[id]` | `app/(app)/onboarding/[id]/page.jsx` | Reads joined customer-product workflow |
| Server actions | `app/actions.js` | Customer/product CRUD, checklist state/actions, email |

No separate REST API endpoints are defined for application CRUD. Mutations are Next.js server actions invoked from forms.

### Key modules and functions

| Module/symbol | Responsibility |
|---|---|
| `lib/auth.js:requireOperator` | Authenticate current Supabase user and enforce CMS operator RPC check. |
| `middleware.js:middleware` | Refresh auth cookies and redirect unauthenticated non-public requests. |
| `lib/supabase/server.js:createClient` | Cookie-bound server Supabase client scoped to `cms`. |
| `lib/supabase/browser.js:createBrowser` | Browser Supabase client used by login OAuth. |
| `lib/supabase/controlPlane.js:controlPlane` | Server-only secret-key client scoped to `public`. |
| `lib/onboarding.js:progress` | Required-step completion counts, percentage, and completion boolean. |
| `lib/onboarding.js:render` | Replaces simple `{{placeholder}}` tokens in instructions and emails. |
| `lib/onboarding.js:stepVars` | Builds customer/product/instance template values. |
| `lib/onboarding.js:projectRef` | Extracts the project ref from a Supabase HTTPS URL. |
| `app/actions.js:refreshStatus` | Recomputes customer-product state and completion timestamp. |
| `app/actions.js:ACTIONS` | Explicit allowlist from `action_key` to server implementation. |
| `lib/productActions/householdExpenses.js:registerHouseholdTenant` | Validates household details and updates Control-Plane tenant/admin records. |
| `lib/mailer.js:mailConfigured` | Checks Gmail environment readiness. |
| `lib/mailer.js:sendMail` | Creates Gmail SMTP transport and sends text plus HTML email. |
| `components/ui.jsx` | Shared error, progress, badge, and instructions rendering components. |

### Server action catalog

- **Customer:** `createCustomer`, `addProductToCustomer`.
- **Product/template:** `createProduct`, `updateProduct`, `addStep`, `updateStep`, `saveEmailTemplate`.
- **Onboarding:** `saveProductDetails`, `setStepStatus`, `runStepAction`, `syncChecklist`, `markWelcomeSent`, `sendWelcomeEmail`.
- Most actions obtain the CMS client through `requireOperator()`. Keep this check when introducing or refactoring action entry points.

### Internal/external API examples

**Internal mutation pattern (conceptual form):**

```jsx
<form action={createCustomer}>
  <input name="name" required />
  <input name="primary_email" type="email" required />
  <button>Register customer</button>
</form>
```

The action receives `FormData`, normalizes email, inserts through the authenticated `cms` client, and redirects to the created record. There is no public JSON request contract for this operation.

**OAuth redirect:** the browser initiates Google sign-in with callback `${window.location.origin}/auth/callback`; Supabase redirects to that route with an authorization code. Callback errors route back to `/login?error=failed`; an authenticated but non-allowlisted user is signed out and sent to `/login?error=not_authorized`.

**External SMTP:** outgoing messages use Gmail SMTP `smtp.gmail.com`, port `465`, TLS; credentials are `GMAIL_USER` and `GMAIL_APP_PASSWORD`. Recipient is the subscription's `admin_email`; `replyTo` is the current operator's email.

**Control-Plane data contract:** `registerHouseholdTenant({ config, adminEmail })` consumes config keys `household_name`, `supabase_url`, `supabase_anon_key`, `db_schema`, and `household_id`. It writes a tenant row and ensures the email directory row has role `admin`. The target tables are in the separate `public` schema and are not defined by the CMS migration.

### Domain glossary

| Term | Meaning in this repository |
|---|---|
| **Operator** | Google-authenticated staff account whose lowercase email appears in `cms.operators`. |
| **Customer** | A business/household identity record in `cms.customers`. It is not necessarily the product's login admin. |
| **Product** | A reusable offering and its configuration/checklist/email template. |
| **Customer-product / CP** | A single delivery instance joining one customer to one product; unique per pair. |
| **Admin email** | The Google account address intended to administer a particular product instance; stored on the customer-product row. |
| **Product step** | Reusable checklist template row in `cms.product_steps`. |
| **Onboarding step** | Per-customer-product copy of a product step, with status and notes. |
| **Required step** | A step counted by `progress()`; must have status `completed` to finish onboarding. |
| **Control Plane** | Existing external-to-this-module `public` tables used for household and member routing. |
| **Config fields / config** | Product-defined field descriptors and the per-instance JSON values collected from the operator. |
| **Action key** | A string on a product step mapped to an allowlisted server function in `app/actions.js`. |

## 6. File Index, Assumptions, and Phase State

The following inventory covers the substantive tracked files reviewed. `HASH8` is the first eight characters of SHA-256 at snapshot time; hashes are snapshot anchors, not stable identifiers after edits. Empty placeholder migrations are listed together.

| Priority | Path | Type | Lines | HASH8 | Notes |
|---:|---|---:|---:|---|---|
| 1 | `app/actions.js` | server actions | 192 | `31c8fef2` | Mutations and onboarding orchestration |
| 1 | `supabase/migrations/20261207091231_001_cms.sql` | SQL migration | 243 | `6057a912` | CMS schema, RLS, seed data |
| 1 | `app/(app)/onboarding/[id]/page.jsx` | route | 100 | `969e4fe2` | Core onboarding UI |
| 1 | `lib/productActions/householdExpenses.js` | integration | 42 | `bcd78614` | Privileged tenant registration |
| 1 | `lib/auth.js` | auth helper | 11 | `afef5c05` | Operator gate |
| 1 | `middleware.js` | middleware | 32 | `0fd662a9` | Session refresh/auth redirect |
| 1 | `lib/supabase/server.js` | client | 20 | `0c37366b` | CMS-scoped server client |
| 1 | `lib/supabase/controlPlane.js` | client | 12 | `f75cc656` | Server-only secret client |
| 1 | `lib/onboarding.js` | domain helper | 28 | `3de1e427` | Progress and placeholder rendering |
| 1 | `app/auth/callback/route.js` | route | 27 | `313efb11` | OAuth callback / allowlist |
| 1 | `app/login/page.jsx` | route | 22 | `b0107715` | Google OAuth entry point |
| 1 | `app/(app)/page.jsx` | route | 37 | `1b091388` | Operator dashboard |
| 1 | `app/(app)/customers/[id]/page.jsx` | route | 47 | `6e52fead` | Customer/subscription detail |
| 1 | `app/(app)/products/[id]/page.jsx` | route | 76 | `07d99fcd` | Product/checklist/template authoring |
| 1 | `lib/mailer.js` | integration | 22 | `5bd92dad` | Gmail transport |
| 2 | `app/(app)/customers/page.jsx` | route | 20 | `55a44d46` | Customer list |
| 2 | `app/(app)/customers/new/page.jsx` | route | 25 | `f33ae049` | Customer form |
| 2 | `app/(app)/products/page.jsx` | route | 19 | `ecb9eb01` | Product list |
| 2 | `app/(app)/products/new/page.jsx` | route | 30 | `24ed7c0d` | Product form |
| 2 | `app/(app)/layout.jsx` | layout | 20 | `df3603da` | Protected navigation/layout |
| 2 | `app/auth/logout/route.js` | route | 8 | `4e037ec9` | Sign-out |
| 2 | `components/ui.jsx` | components | 24 | `0bc4df9b` | Shared UI helpers |
| 2 | `app/layout.jsx` | layout | 7 | `05c9e30f` | Global font and metadata |
| 2 | `app/globals.css` | stylesheet | 29 | `1b2358a6` | Global visual system |
| 2 | `lib/supabase/browser.js` | client | 3 | `70fdc1ce` | Browser OAuth client |
| 2 | `README.md` | docs | 22 | `e0a9dbca` | Setup and operator workflow |
| 2 | `.env.example` | config template | 12 | `3f5781ce` | Environment variable names; no real values documented |
| 2 | `package.json` | manifest | 17 | `95e6b3d5` | Runtime dependencies/scripts |
| 2 | `.github/workflows/ci.yaml` | CI | 53 | `31234b3e` | Schema check and push deployment |
| 2 | `.github/workflows/production.yaml` | deployment | 21 | `592fee71` | Manual migration deployment |
| 2 | `supabase/config.toml` | config | 415 | `a1dafe26` | Local Supabase setup |
| 2 | `Dockerfile.dev` | container | 28 | `80d19351` | Next dev container |
| 2 | `docker-compose.yml` | container | 22 | `363203cd` | Port 3001 development service |
| 2 | `vercel.json` | deployment | 7 | `967ff210` | Production deployment enabled |
| 3 | `next.config.mjs` | config | 1 | `a02f8c2b` | React strict mode |
| 3 | `jsconfig.json` | config | 1 | `56288d17` | `@/*` root alias |
| 3 | `.gitignore` | config | 30 | `f20bc14a` | Ignores env files and local artifacts |
| 3 | `pnpm-lock.yaml` | lockfile | 684 | `393c5b41` | Locked dependency graph |
| 3 | `supabase/migrations/20261127061212_20261126000000_init_ecommerce.sql` | SQL placeholder | 0 | `c54b78ff` | Empty |
| 3 | `supabase/migrations/20261201120914_001_core_expenses.sql` | SQL placeholder | 0 | `c54b78ff` | Empty |
| 3 | `supabase/migrations/20261202080123_subscriptions_and_budgets.sql` | SQL placeholder | 0 | `c54b78ff` | Empty |
| 3 | `supabase/migrations/20261203091537_restrict_app_settings_rls.sql` | SQL placeholder | 0 | `c54b78ff` | Empty |
| 3 | `supabase/migrations/20261204085019_household_settings_and_admin_roles.sql` | SQL placeholder | 0 | `c54b78ff` | Empty |
| 3 | `supabase/migrations/20261204112922_006_ai_chat_usage_analytics.sql` | SQL placeholder | 0 | `c54b78ff` | Empty |

### Assumptions table

| Assumption | Confidence | Basis / how to verify |
|---|---|---|
| The production Supabase project already contains the Household Control-Plane `public` tables and household application infrastructure. | High | `README.md`, `.env.example`, and `lib/productActions/householdExpenses.js` explicitly assume existing shared resources; their definitions are absent here. |
| Customer Hub's intended principal is an internal operator, not the household customer. | High | App navigation, operator allowlist, and all route/action guards. |
| The seeded household-expenses checklist is the default supported workflow, and other products are operator-configured. | High | CMS migration seed plus product editor/action registry. |
| The customer-facing household app's LLM and expense features are outside this repository's runtime scope. | High | Mentioned in seeded instructions only; no such app source is tracked here. |
| Hosted API schema exposure and OAuth redirect settings are managed outside this repository. | High | README setup steps and absence of infrastructure-as-code for hosted Auth settings. |

### STATE BLOCK — Phase 1: Initial Context Scan

```text
INDEX_VERSION: 1
FILE_MAP_SUMMARY: Next.js App Router; app routes/actions; lib auth/Supabase/onboarding/mail; one non-empty CMS migration; Supabase and GitHub deployment configs.
OPEN_QUESTIONS: Actual hosted Supabase configuration and external Control-Plane schema are not present in the repository.
KNOWN_RISKS: README migration path is stale; .env.local exists locally but was not read; do not include local secrets in this document.
GLOSSARY_DELTA: operator, customer, product, customer-product, onboarding step, Control Plane.
```

### STATE BLOCK — Phase 2: Architecture Deep Dive

```text
INDEX_VERSION: 1
FILE_MAP_SUMMARY: Auth uses Google/Supabase SSR; CMS CRUD uses authenticated cms-schema client/RLS; one server-only public-schema secret client; Gmail SMTP is synchronous.
OPEN_QUESTIONS: External household app and Control-Plane table constraints are unspecified.
KNOWN_RISKS: Privileged external writes are sequential; local config omits cms from exposed API schemas.
GLOSSARY_DELTA: config_fields, config, action_key, CMS RLS.
```

### STATE BLOCK — Phase 3: Feature Analysis

```text
INDEX_VERSION: 1
FILE_MAP_SUMMARY: Routes cover dashboard, customers, products, onboarding; actions cover customer/product CRUD, templates, checklist, Control-Plane registration, and welcome email.
OPEN_QUESTIONS: No tests or operational audit/event log found.
KNOWN_RISKS: Required metadata is UI-only; step deletes cascade to instance rows; unchecked Supabase errors remain in several actions.
GLOSSARY_DELTA: required step, admin email, progress, customer-product lifecycle status.
```

### STATE BLOCK — Phases 4–6: Nuances, Reference, Assembly

```text
INDEX_VERSION: 1
FILE_MAP_SUMMARY: Actionable gotchas, schema/route reference, domain glossary, Mermaid component/ER diagrams, file index and assumptions are included above.
OPEN_QUESTIONS: Verify production bootstrap operator, app URL, CI generated-types behavior, and hosted/local schema exposure before deployment changes.
KNOWN_RISKS: No automated app tests; no checked-in generated types; external systems and local secrets intentionally not inspected.
GLOSSARY_DELTA: All terms from the feature, data, and integration sections.
```
