import { requireOperator } from '@/lib/auth';
import { updateProduct, addStep, updateStep, saveEmailTemplate } from '@/app/actions';
import { Err } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function Product({ params, searchParams }) {
  const { id } = await params;
  const { error } = await searchParams;
  const { supabase } = await requireOperator();
  const { data: p } = await supabase.from('products').select('*').eq('product_id', id).single();
  const { data: steps } = await supabase.from('product_steps').select('*').eq('product_id', id).order('sort_order');
  const { data: tpl } = await supabase.from('email_templates').select('*').eq('product_id', id).maybeSingle();
  return (
    <>
      <h1>{p.name}</h1>
      <p className="sub">Product ID {p.product_id} · code {p.product_code}</p>
      <Err msg={error} />

      <h2>Product details</h2>
      <form action={updateProduct} className="panel">
        <input type="hidden" name="product_id" value={id} />
        <div className="grid2">
          <div><label>Name</label><input name="name" defaultValue={p.name} required /></div>
          <div><label>App URL</label><input name="app_url" defaultValue={p.app_url || ''} /></div>
        </div>
        <label>Description</label><textarea name="description" defaultValue={p.description || ''} />
        <label>Details collected during onboarding (JSON)</label>
        <textarea name="config_fields" defaultValue={JSON.stringify(p.config_fields, null, 2)} style={{ fontFamily: 'monospace', minHeight: 160 }} />
        <p><button className="btn">Save product</button></p>
      </form>

      <h2>Onboarding checklist</h2>
      <p className="small mute">Optional steps never block "fully onboarded". Placeholders like {'{{admin_email}}'}, {'{{customer_name}}'}, {'{{app_url}}'}, {'{{login_url}}'} and any detail key work in instructions.</p>
      {(steps || []).map((s) => (
        <form action={updateStep} className="panel" key={s.step_id}>
          <input type="hidden" name="product_id" value={id} /><input type="hidden" name="step_id" value={s.step_id} />
          <div className="grid2">
            <div><label>Title ({s.step_key}{s.action_key ? ` · action: ${s.action_key}` : ''})</label><input name="title" defaultValue={s.title} /></div>
            <div><label>Order</label><input name="sort_order" type="number" defaultValue={s.sort_order} /></div>
          </div>
          <label>Instructions</label><textarea name="instructions" defaultValue={s.instructions} style={{ minHeight: 140 }} />
          <div className="row" style={{ marginTop: 10 }}>
            <label style={{ margin: 0 }}><input type="checkbox" name="is_required" defaultChecked={s.is_required} style={{ width: 'auto' }} /> Required</label>
            <span style={{ flex: 1 }} />
            <button className="btn" name="intent" value="save">Save step</button>
            <button className="btn danger" name="intent" value="delete">Delete</button>
          </div>
        </form>
      ))}
      <form action={addStep} className="panel">
        <h3 style={{ marginTop: 0 }}>Add a step</h3>
        <input type="hidden" name="product_id" value={id} />
        <div className="grid2">
          <div><label>Title</label><input name="title" required /></div>
          <div><label>Key (unique within product)</label><input name="step_key" required /></div>
          <div><label>Order</label><input name="sort_order" type="number" defaultValue={((steps?.length || 0) + 1) * 10} /></div>
          <div><label>Automated action (optional)</label><select name="action_key"><option value="">None - manual step</option><option value="register_control_plane">register_control_plane</option></select></div>
        </div>
        <label>Instructions</label><textarea name="instructions" />
        <label style={{ fontWeight: 400 }}><input type="checkbox" name="is_required" defaultChecked style={{ width: 'auto' }} /> Required to be fully onboarded</label>
        <p><button className="btn">Add step</button></p>
        <p className="small mute">Existing customers get new steps via "Sync checklist" on their onboarding page.</p>
      </form>

      <h2>Welcome email template</h2>
      <form action={saveEmailTemplate} className="panel">
        <input type="hidden" name="product_id" value={id} />
        <label>Subject</label><input name="subject" defaultValue={tpl?.subject || ''} />
        <label>Body</label><textarea name="body" defaultValue={tpl?.body || ''} style={{ minHeight: 280 }} />
        <p className="small mute">Placeholders: {'{{customer_name}} {{product_name}} {{admin_email}} {{app_url}} {{login_url}} {{operator_name}}'}</p>
        <button className="btn">Save template</button>
      </form>
    </>
  );
}
