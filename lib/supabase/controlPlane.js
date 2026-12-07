import { createClient } from '@supabase/supabase-js';

// Service-role client for the Household Expenses Control-Plane tables in `public`.
// Server-only. Only call this from vetted product actions after requireOperator().
export function controlPlane() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    db: { schema: 'public' },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
