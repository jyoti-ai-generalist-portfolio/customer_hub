import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export async function requireOperator() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: ok } = await supabase.rpc('is_operator');
  if (!ok) redirect('/login?error=not_authorized');
  return { supabase, user };
}
