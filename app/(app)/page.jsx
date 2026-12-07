import Link from 'next/link';
import { requireOperator } from '@/lib/auth';
import { progress } from '@/lib/onboarding';
import { Progress, StatusBadge } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function Dashboard() {
  const { supabase } = await requireOperator();
  const { data: rows } = await supabase.from('customer_products')
    .select('id,status,customers(name,customer_code),products(name),onboarding_steps(status,product_steps(is_required))')
    .order('created_at', { ascending: false });
  const pending = (rows || []).filter((r) => r.status !== 'onboarded');
  return (
    <>
      <h1>Dashboard</h1>
      <p className="sub">{rows?.length || 0} customer-product subscriptions, {pending.length} still onboarding.</p>
      <div className="row" style={{ marginBottom: 16 }}>
        <Link className="btn" href="/customers/new">Register customer</Link>
        <Link className="btn ghost" href="/products/new">Add product</Link>
      </div>
      <h2>Onboarding in progress</h2>
      {pending.length === 0 ? <div className="panel mute">Nothing pending. Register a customer to start onboarding.</div> : (
        <table><thead><tr><th>Customer</th><th>Product</th><th>Progress</th><th /></tr></thead><tbody>
          {pending.map((r) => (
            <tr key={r.id}>
              <td>{r.customers.name}<br /><span className="small mute">{r.customers.customer_code}</span></td>
              <td>{r.products.name}</td>
              <td style={{ minWidth: 180 }}><Progress p={progress(r.onboarding_steps)} /></td>
              <td><Link href={`/onboarding/${r.id}`}>Continue</Link></td>
            </tr>
          ))}
        </tbody></table>
      )}
    </>
  );
}
