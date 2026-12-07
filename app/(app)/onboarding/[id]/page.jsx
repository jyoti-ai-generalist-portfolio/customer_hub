import Link from 'next/link';
import { requireOperator } from '@/lib/auth';
import { saveProductDetails, setStepStatus, runStepAction, syncChecklist, sendWelcomeEmail } from '@/app/actions';
import { progress, render, stepVars } from '@/lib/onboarding';
import { mailConfigured } from '@/lib/mailer';
import { Err, Progress, StatusBadge, Instructions } from '@/components/ui';

export const dynamic = 'force-dynamic';

export default async function Onboarding({ params, searchParams }) {
  const { id } = await params;
  const { error } = await searchParams;
  const { supabase, user } = await requireOperator();
  const { data: cp } = await supabase.from('customer_products')
    .select('*, customers(*), products(*), onboarding_steps(*, product_steps(*))').eq('id', id).single();
  const { data: tpl } = await supabase.from('email_templates').select('*').eq('product_id', cp.product_id).maybeSingle();

  const steps = [...cp.onboarding_steps].sort((a, b) => a.product_steps.sort_order - b.product_steps.sort_order);
  const p = progress(steps);
  const vars = { ...stepVars({ customer: cp.customers, product: cp.products, cp }), operator_name: user.user_metadata?.full_name || user.email };
  const fields = cp.products.config_fields || [];

  return (
    <>
      <p className="small"><Link href={`/customers/${cp.customer_id}`}>← {cp.customers.name}</Link></p>
      <h1>{cp.products.name} onboarding</h1>
      <p className="sub">{cp.customers.name} ({cp.customers.customer_code}) · admin {cp.admin_email} · <StatusBadge status={cp.status} /></p>
      <Progress p={p} />
      <Err msg={error} />

      {p.complete
        ? <div className="good">All required steps are complete. This customer is fully onboarded. Optional steps can still be done later.</div>
        : <div className="note">You can skip any step and come back later. The customer counts as onboarded only when every required step is completed.</div>}

      <h2>Product details</h2>
      <form action={saveProductDetails} className="panel">
        <input type="hidden" name="cp_id" value={id} />
        <div className="grid2">
          <div><label>Product admin email</label><input name="admin_email" type="email" defaultValue={cp.admin_email} required /></div>
          {fields.map((f) => (
            <div key={f.key}>
              <label>{f.label}{f.required ? ' *' : ''}</label>
              <input name={f.key} defaultValue={cp.config?.[f.key] ?? f.default ?? ''} placeholder={f.placeholder || ''} />
            </div>
          ))}
        </div>
        <p><button className="btn">Save details</button></p>
      </form>

      <div className="row"><h2 style={{ flex: 1 }}>Checklist</h2>
        <form action={syncChecklist}><input type="hidden" name="cp_id" value={id} /><button className="btn ghost">Sync checklist</button></form></div>

      {steps.map((s, i) => {
        const ps = s.product_steps;
        return (
          <div className={`panel step ${s.status}`} key={s.id}>
            <h3>{i + 1}. {ps.title} <StatusBadge status={s.status} /> {!ps.is_required && <span className="badge">Optional</span>}</h3>
            <Instructions text={render(ps.instructions, vars)} />
            {s.status === 'skipped' && ps.is_required && <div className="note">Skipped, but still required. Come back to finish it.</div>}
            {s.notes && <div className={s.notes.startsWith('Failed') ? 'err' : 'good'}>{s.notes}</div>}
            {ps.action_key && s.status !== 'completed' && (
              <form action={runStepAction} style={{ marginBottom: 10 }}>
                <input type="hidden" name="cp_id" value={id} /><input type="hidden" name="row_id" value={s.id} />
                <button className="btn">Run automatically</button>
              </form>
            )}
            <form action={setStepStatus}>
              <input type="hidden" name="cp_id" value={id} /><input type="hidden" name="row_id" value={s.id} />
              <input name="notes" placeholder="Notes (optional)" defaultValue={s.notes && !s.notes.startsWith('Failed') ? s.notes : ''} />
              <div className="row" style={{ marginTop: 8 }}>
                {s.status !== 'completed' && <button className="btn" name="status" value="completed">Mark complete</button>}
                {s.status !== 'skipped' && <button className="btn ghost" name="status" value="skipped">{ps.is_required ? 'Skip for now' : 'Skip - customer will do it later'}</button>}
                {s.status !== 'pending' && <button className="btn ghost" name="status" value="pending">Reopen</button>}
              </div>
            </form>
          </div>
        );
      })}

      {p.complete && tpl && (
        <>
          <h2>Welcome email</h2>
          <div className="panel">
            <p><strong>To:</strong> {cp.admin_email}<br /><strong>Subject:</strong> {render(tpl.subject, vars)}</p>
            <pre style={{ whiteSpace: 'pre-wrap', background: '#f1f4f2', color: 'inherit' }}>{render(tpl.body, vars)}</pre>
            {!mailConfigured() && <div className="note">Email is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD in the environment and restart.</div>}
            <div className="row">
              <form action={sendWelcomeEmail}>
                <input type="hidden" name="cp_id" value={id} />
                <button className="btn" disabled={!mailConfigured()}>{cp.welcome_email_sent_at ? 'Resend welcome email' : 'Send welcome email'}</button>
              </form>
              {cp.welcome_email_sent_at && <span className="small mute">Last sent {new Date(cp.welcome_email_sent_at).toLocaleString()}</span>}
            </div>
            <p className="small mute">Sent from your Gmail account over SMTP. Edit the wording on the product page.</p>
          </div>
        </>
      )}
    </>
  );
}
