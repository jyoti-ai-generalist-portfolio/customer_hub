-- Customer Hub (operator-side) schema. Lives in its own `cms` schema so it never collides with the
-- unrelated public.customer / orders / products tables or the Household Control-Plane tables.
-- After running: Dashboard -> Project Settings -> API -> Exposed schemas -> add `cms`.

create schema if not exists cms;
create sequence if not exists cms.customer_seq start 1001;

-- ---------- operators (who may sign in to this module) ----------
create table if not exists cms.operators (
  email text primary key check (email = lower(email)),
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function cms.is_operator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from cms.operators where email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- ---------- customers ----------
create table if not exists cms.customers (
  customer_id uuid primary key default gen_random_uuid(),
  customer_code text not null unique default ('CUST-' || nextval('cms.customer_seq')),
  name text not null,
  primary_email text not null unique check (primary_email = lower(primary_email)),
  phone text,
  company text,
  notes text,
  created_at timestamptz not null default now()
);

-- ---------- products ----------
create table if not exists cms.products (
  product_id uuid primary key default gen_random_uuid(),
  product_code text not null unique check (product_code ~ '^[a-z0-9-]+$'),
  name text not null,
  description text,
  app_url text,
  config_fields jsonb not null default '[]',   -- product-specific details collected during onboarding
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Checklist template per product
create table if not exists cms.product_steps (
  step_id uuid primary key default gen_random_uuid(),
  product_id uuid not null references cms.products(product_id) on delete cascade,
  step_key text not null,
  title text not null,
  instructions text not null default '',
  sort_order int not null default 100,
  is_required boolean not null default true,    -- optional steps never block "fully onboarded"
  action_key text,                              -- optional automated action implemented in lib/productActions
  unique (product_id, step_key)
);

-- Welcome email template per product (template only; sending is not wired up)
create table if not exists cms.email_templates (
  product_id uuid primary key references cms.products(product_id) on delete cascade,
  subject text not null,
  body text not null,
  updated_at timestamptz not null default now()
);

-- ---------- customer x product ----------
create table if not exists cms.customer_products (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references cms.customers(customer_id) on delete restrict,
  product_id uuid not null references cms.products(product_id) on delete restrict,
  admin_email text not null check (admin_email = lower(admin_email)),
  config jsonb not null default '{}',
  status text not null default 'onboarding' check (status in ('onboarding','onboarded','suspended')),
  onboarding_completed_at timestamptz,
  welcome_email_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (customer_id, product_id)
);

create table if not exists cms.onboarding_steps (
  id uuid primary key default gen_random_uuid(),
  customer_product_id uuid not null references cms.customer_products(id) on delete cascade,
  step_id uuid not null references cms.product_steps(step_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','completed','skipped')),
  notes text,
  completed_at timestamptz,
  unique (customer_product_id, step_id)
);

-- Copy missing checklist steps into a customer's onboarding (idempotent)
create or replace function cms.sync_onboarding_steps(cp_id uuid) returns void
language sql security definer set search_path = '' as $$
  insert into cms.onboarding_steps (customer_product_id, step_id)
  select cp.id, ps.step_id
  from cms.customer_products cp
  join cms.product_steps ps on ps.product_id = cp.product_id
  where cp.id = cp_id and cms.is_operator()
  on conflict do nothing;
$$;

create or replace function cms.on_customer_product_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into cms.onboarding_steps (customer_product_id, step_id)
  select new.id, step_id from cms.product_steps where product_id = new.product_id;
  return new;
end $$;

drop trigger if exists trg_cp_created on cms.customer_products;
create trigger trg_cp_created after insert on cms.customer_products
  for each row execute function cms.on_customer_product_created();

-- ---------- RLS: operators only ----------
do $$
declare t text;
begin
  foreach t in array array['operators','customers','products','product_steps','email_templates','customer_products','onboarding_steps'] loop
    execute format('alter table cms.%I enable row level security', t);
    execute format('drop policy if exists "operators all" on cms.%I', t);
    execute format('create policy "operators all" on cms.%I for all to authenticated using (cms.is_operator()) with check (cms.is_operator())', t);
  end loop;
end $$;

grant usage on schema cms to authenticated, service_role;
grant all on all tables in schema cms to authenticated, service_role;
grant usage, select on all sequences in schema cms to authenticated, service_role;
grant execute on function cms.is_operator() to authenticated;
grant execute on function cms.sync_onboarding_steps(uuid) to authenticated;

-- ---------- FIRST OPERATOR: replace with YOUR Google account email (lowercase) ----------
insert into cms.operators (email, display_name) values ('you@example.com', 'Platform Operator')
on conflict do nothing;

-- ---------- SEED: Product #1 - Household Expenses ----------
with p as (
  insert into cms.products (product_code, name, description, app_url, config_fields) values (
    'household-expenses',
    'Household Expenses App',
    'Private household finance tracker. Each customer gets their own Supabase project, Google OAuth client and (optionally) their own LLM keys.',
    'https://your-app.vercel.app',
    '[
      {"key":"household_name","label":"Household name","required":true,"placeholder":"Smith Household"},
      {"key":"supabase_url","label":"Customer Supabase project URL","required":true,"placeholder":"https://abcdefgh.supabase.co"},
      {"key":"supabase_anon_key","label":"Customer Supabase anon / publishable key","required":true,"placeholder":"eyJ... or sb_publishable_..."},
      {"key":"db_schema","label":"Database schema","required":true,"default":"household_expenses"},
      {"key":"household_id","label":"Household ID (UUID returned by the seed SQL in step 6)","required":true,"placeholder":"Fill after step 6"}
    ]'::jsonb
  ) on conflict (product_code) do nothing returning product_id
)
insert into cms.product_steps (product_id, step_key, title, sort_order, is_required, action_key, instructions)
select p.product_id, s.step_key, s.title, s.sort_order, s.is_required, s.action_key, s.instructions
from p, (values
('supabase_project','Customer creates their Supabase project',10,true,null,
$md$The customer signs up at supabase.com and creates a new project (suggested name: a household name, e.g. `smith-household-expenses`). Pick the region closest to them (e.g. ap-south-1 Mumbai) and save the database password in their password manager.

From **Project Settings -> API** copy the **Project URL** and the **anon / publishable key** into the "Product details" form above.

Important: the customer must NEVER share their secret key (or legacy `service_role` key) with you. You don't need it.$md$),

('apply_migrations','Apply the household_expenses migrations',20,true,null,
$md$In the customer's Supabase project, run every `household_expenses` SQL migration in numeric order (including the AI usage analytics migration).

Option 1 - Supabase CLI:
```
supabase login
supabase link --project-ref {{project_ref}}
supabase db push
```
Option 2 - SQL Editor: paste and run each migration file in order.

Then confirm the tables exist under the `household_expenses` schema (authorized_members, expenses, budgets, ai_chat_usage_logs, ...) and that RLS is enabled on all of them.$md$),

('expose_schema','Expose the household_expenses schema',30,true,null,
$md$In the customer's Supabase: **Project Settings -> API -> Data API Settings -> Exposed schemas** -> add `{{db_schema}}` -> Save.

If this is skipped, every query returns 404 or empty results after login.$md$),

('google_oauth','Create the customer''s Google OAuth client',40,true,null,
$md$In Google Cloud Console (customer's own account) create a project, then:

1. **OAuth consent screen**: User type External. Scopes: `openid`, `userinfo.email`, `userinfo.profile`. Either publish the app, or keep it in Testing and add every family member's Gmail under Test users (up to 100).
2. **Credentials -> Create OAuth client ID -> Web application**:
   - Authorized JavaScript origins: `{{app_url}}`
   - Authorized redirect URI: `https://{{project_ref}}.supabase.co/auth/v1/callback`
3. Copy the Client ID and Client Secret. These stay with the customer and are only pasted into their own Supabase.$md$),

('supabase_auth','Enable Google sign-in in the customer''s Supabase',50,true,null,
$md$In the customer's Supabase:

1. **Authentication -> Providers -> Google**: enable, paste Client ID and Client Secret, Save.
2. **Authentication -> URL Configuration**:
   - Site URL: `{{app_url}}`
   - Redirect URLs: `{{app_url}}/auth/callback`

A wrong Site URL (e.g. still localhost) causes redirects to localhost after Google login.$md$),

('seed_admin','Seed the first admin in the customer''s Supabase',60,true,null,
$md$Run this once in the **customer's** Supabase SQL Editor. The email must be lowercase:
```
insert into household_expenses.authorized_members (household_id, email, display_name, role)
values (gen_random_uuid(), lower('{{admin_email}}'), '{{customer_name}}', 'admin')
returning household_id, email, role;
```
Copy the returned `household_id` into the "Household ID" field in the Product details form above and save it. The same UUID must be used in the next step.$md$),

('register_control_plane','Register the household in the Control Plane',70,true,'register_control_plane',
$md$Click **Run automatically** below. It saves this household into your Control Plane (`public.household_tenants`) and makes sure `{{admin_email}}` is in `public.household_member_directory` as admin, so login routing works.

Requires all Product details above to be filled in. If the email already belongs to another household, the step fails and tells you why.$md$),

('verify_login','Verify sign-in end to end',80,true,null,
$md$Open `{{login_url}}` in a private window and sign in as `{{admin_email}}` with Google.

- You should land on the dashboard with no localhost redirect and no 403.
- Add one test expense, then delete it.
- If something fails, check the troubleshooting table in the Production Deployment Manual (schema not exposed, Site URL, redirect_uri_mismatch, lowercase email in both tables).$md$),

('configure_llm','AI assistant (LLM) - optional',90,false,null,
$md$This step is optional and never blocks onboarding. The assistant already answers direct questions such as "How much did I spend this month?" with zero LLM usage.

The customer's admin can add LLM details later, whenever they want, from inside the app: **Account -> AI / LLM Settings**. They choose a provider and model (Gemini, Groq or OpenRouter), paste their own API key, and save. Keys are encrypted at rest.

You can skip this step now and leave it for the customer. Free keys: aistudio.google.com/apikey (Gemini), console.groq.com/keys (Groq), openrouter.ai/keys (OpenRouter).$md$)
) as s(step_key, title, sort_order, is_required, action_key, instructions);

insert into cms.email_templates (product_id, subject, body)
select product_id, 'Welcome to {{product_name}} - you are all set',
$md$Hi {{customer_name}},

Your {{product_name}} is ready. Here is how to get started:

1. Open {{login_url}}
2. Enter {{admin_email}} and choose "Continue with Google".
3. Sign in with that Google account. You will land on your dashboard.
4. Go to Account to add family members. They can sign in with their own Google accounts.

Optional: to turn on the AI assistant for open-ended questions, go to Account -> AI / LLM Settings and add your own provider key whenever you like. Everyday questions work without it.

Need help? Reply to this email.

Regards,
{{operator_name}}$md$
from cms.products where product_code = 'household-expenses'
on conflict do nothing;
