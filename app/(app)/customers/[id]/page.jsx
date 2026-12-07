import Link from 'next/link';
import { requireOperator } from '@/lib/auth';
import { addProductToCustomer } from '@/app/actions';
import { progress } from '@/lib/onboarding';
import { Err, Progress, StatusBadge } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function Customer({ params, searchParams }) {
  const { id } = await params;
  const { error } = await searchParams;
  const { supabase } = await requireOperator();
  const { data: c } = await supabase.from('customers').select('*').eq('customer_id', id).single();
  const { data: owned } = await supabase.from('customer_products')
    .select('id,status,admin_email,products(name,product_code),onboarding_steps(status,product_steps(is_required))').eq('customer_id', id);
  const { data: all } = await supabase.from('products').select('product_id,name').eq('is_active', true);
  const ownedNames = new Set((owned || []).map((o) => o.products.name));
  const available = (all || []).filter((p) => !ownedNames.has(p.name));
  return (
    <>
      <h1>{c.name}</h1>
      <p className="sub">{c.customer_code} · {c.primary_email}{c.phone ? ` · ${c.phone}` : ''}</p>
      <Err msg={error} />
      <h2>Products</h2>
      {(owned || []).map((o) => (
        <div className="panel row" key={o.id}>
          <div style={{ flex: 1 }}><strong>{o.products.name}</strong> <StatusBadge status={o.status} /><br /><span className="small mute">Admin: {o.admin_email}</span></div>
          <div style={{ width: 220 }}><Progress p={progress(o.onboarding_steps)} /></div>
          <Link className="btn ghost" href={`/onboarding/${o.id}`}>{o.status === 'onboarded' ? 'View' : 'Continue onboarding'}</Link>
        </div>
      ))}
      {!owned?.length && <div className="panel mute">No products added yet.</div>}
      {available.length > 0 && (
        <form action={addProductToCustomer} className="panel">
          <h2 style={{ marginTop: 0 }}>Add a product</h2>
          <input type="hidden" name="customer_id" value={id} />
          <div className="grid2">
            <div><label>Product</label><select name="product_id">{available.map((p) => <option key={p.product_id} value={p.product_id}>{p.name}</option>)}</select></div>
            <div><label>Product admin email</label><input name="admin_email" type="email" defaultValue={c.primary_email} required /></div>
          </div>
          <p className="small mute">This email becomes the admin of the product. Onboarding starts as soon as you add it.</p>
          <button className="btn">Add product and start onboarding</button>
        </form>
      )}
    </>
  );
}
