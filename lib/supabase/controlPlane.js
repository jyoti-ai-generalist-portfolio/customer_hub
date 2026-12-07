import { createClient } from '@supabase/supabase-js';

// Secret-key client for the Household Expenses Control-Plane tables in `public`.
// Server-only. Only call this from vetted product actions after requireOperator().
export function controlPlane() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('SUPABASE_SECRET_KEY is not set on the server.');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, key, {
    db: { schema: 'public' },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
