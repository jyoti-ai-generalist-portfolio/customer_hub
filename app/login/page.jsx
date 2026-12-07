'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { createBrowser } from '@/lib/supabase/browser';

function Inner() {
  const error = useSearchParams().get('error');
  const signIn = () =>
    createBrowser().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  return (
    <main style={{ maxWidth: 420, marginTop: 80 }}>
      <h1>Customer Hub</h1>
      <p className="sub">Operator sign-in. Only allowlisted Google accounts can enter.</p>
      {error && <div className="err">{error === 'not_authorized' ? 'This Google account is not on the operator list. Add it to cms.operators.' : 'Sign-in failed. Try again.'}</div>}
      <button className="btn" onClick={signIn}>Continue with Google</button>
    </main>
  );
}
export default function Login() { return <Suspense><Inner /></Suspense>; }
