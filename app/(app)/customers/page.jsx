import Link from 'next/link';
import { requireOperator } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function Customers() {
  const { supabase } = await requireOperator();
  const { data } = await supabase.from('customers').select('*, customer_products(id)').order('created_at', { ascending: false });
  return (
    <>
      <div className="row"><h1 style={{ flex: 1 }}>Customers</h1><Link className="btn" href="/customers/new">Register customer</Link></div>
      <table><thead><tr><th>ID</th><th>Name</th><th>Email</th><th>Products</th></tr></thead><tbody>
        {(data || []).map((c) => (
          <tr key={c.customer_id}><td>{c.customer_code}</td><td><Link href={`/customers/${c.customer_id}`}>{c.name}</Link></td><td>{c.primary_email}</td><td>{c.customer_products.length}</td></tr>
        ))}
        {!data?.length && <tr><td colSpan="4" className="mute">No customers yet.</td></tr>}
      </tbody></table>
    </>
  );
}
