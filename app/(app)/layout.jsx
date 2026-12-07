import Link from 'next/link';
import { requireOperator } from '@/lib/auth';

export default async function AppLayout({ children }) {
  const { user } = await requireOperator();
  return (
    <>
      <header className="nav">
        <strong>Customer Hub</strong>
        <Link href="/">Dashboard</Link>
        <Link href="/customers">Customers</Link>
        <Link href="/products">Products</Link>
        <span className="sp" />
        <span className="small">{user.email}</span>
        <form action="/auth/logout" method="post"><button>Sign out</button></form>
      </header>
      <main>{children}</main>
    </>
  );
}
