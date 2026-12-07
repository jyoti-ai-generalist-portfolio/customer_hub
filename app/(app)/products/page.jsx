import Link from 'next/link';
import { requireOperator } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function Products() {
  const { supabase } = await requireOperator();
  const { data } = await supabase.from('products').select('*, product_steps(step_id)').order('created_at');
  return (
    <>
      <div className="row"><h1 style={{ flex: 1 }}>Products</h1><Link className="btn" href="/products/new">Add product</Link></div>
      <table><thead><tr><th>Code</th><th>Name</th><th>Checklist steps</th></tr></thead><tbody>
        {(data || []).map((p) => (
          <tr key={p.product_id}><td>{p.product_code}</td><td><Link href={`/products/${p.product_id}`}>{p.name}</Link></td><td>{p.product_steps.length}</td></tr>
        ))}
      </tbody></table>
    </>
  );
}
