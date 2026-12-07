import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET(request) {
  const { searchParams, origin } = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host');
  const isLocalEnv = process.env.NODE_ENV === 'development';

  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (!isLocalEnv && forwardedHost ? `https://${forwardedHost}` : origin.replace('0.0.0.0', 'localhost'));

  const code = searchParams.get('code');
  if (!code) return NextResponse.redirect(`${baseUrl}/login?error=failed`);

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(`${baseUrl}/login?error=failed`);

  const { data: ok } = await supabase.rpc('is_operator');
  if (!ok) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${baseUrl}/login?error=not_authorized`);
  }

  return NextResponse.redirect(`${baseUrl}/`);
}
