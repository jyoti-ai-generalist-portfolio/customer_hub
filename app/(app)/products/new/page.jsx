import { requireOperator } from '@/lib/auth';
import { createProduct } from '@/app/actions';
import { Err } from '@/components/ui';

const EXAMPLE = `[
  {"key":"workspace_url","label":"Workspace URL","required":true,"placeholder":"https://..."}
]`;

export default async function NewProduct({ searchParams }) {
  await requireOperator();
  const { error } = await searchParams;
  return (
    <>
      <h1>Add product</h1>
      <p className="sub">Create the product first, then build its onboarding checklist on the next screen.</p>
      <Err msg={error} />
      <form action={createProduct} className="panel">
        <div className="grid2">
          <div><label>Product name</label><input name="name" required /></div>
          <div><label>Product code (unique, lowercase, dashes)</label><input name="product_code" pattern="[a-z0-9-]+" required /></div>
        </div>
        <label>Description</label><textarea name="description" />
        <label>App URL (used in emails and instructions)</label><input name="app_url" placeholder="https://..." />
        <label>Details to collect during onboarding (JSON list of fields)</label>
        <textarea name="config_fields" defaultValue={EXAMPLE} style={{ fontFamily: 'monospace', minHeight: 120 }} />
        <p><button className="btn">Create product</button></p>
      </form>
    </>
  );
}
