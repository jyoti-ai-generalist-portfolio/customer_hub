import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

// Operator-session client. All reads/writes go to the `cms` schema and are protected by RLS (cms.is_operator()).
export async function createClient() {
  const store = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      db: { schema: 'cms' },
      cookies: {
        getAll: () => store.getAll(),
        setAll(list) {
          try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch {}
        },
      },
    }
  );
}
