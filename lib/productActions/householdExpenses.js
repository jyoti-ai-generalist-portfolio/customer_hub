import { controlPlane } from '@/lib/supabase/controlPlane';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Registers the household in the Control-Plane (public.household_tenants) and makes sure the admin
// email is routable (public.household_member_directory). Returns a message, or throws with a reason.
export async function registerHouseholdTenant({ config, adminEmail }) {
  const c = config || {};
  const missing = ['household_name', 'supabase_url', 'supabase_anon_key', 'db_schema', 'household_id'].filter((k) => !c[k]);
  if (missing.length) throw new Error(`Fill these details first: ${missing.join(', ')}`);
  if (!UUID.test(c.household_id)) throw new Error('household_id must be the UUID returned by the seed SQL step.');
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/i.test(c.supabase_url)) throw new Error('Supabase URL must look like https://<ref>.supabase.co');
  if (!/^[a-z_][a-z0-9_]*$/.test(c.db_schema)) throw new Error('DB schema may only contain lowercase letters, digits and underscores.');
  const email = adminEmail.toLowerCase().trim();

  const cp = controlPlane();
  const { error: tErr } = await cp.from('household_tenants').upsert(
    {
      household_id: c.household_id,
      household_name: c.household_name,
      admin_email: email,
      supabase_url: c.supabase_url.replace(/\/$/, ''),
      supabase_anon_key: c.supabase_anon_key,
      db_schema: c.db_schema,
      status: 'active',
    },
    { onConflict: 'household_id' }
  );
  if (tErr) throw new Error(`household_tenants: ${tErr.message}`);

  const { data: dir, error: dErr } = await cp.from('household_member_directory').select('id, household_id, role').eq('email', email).maybeSingle();
  if (dErr) throw new Error(`household_member_directory: ${dErr.message}`);
  if (dir && dir.household_id !== c.household_id) throw new Error(`${email} already belongs to a different household in the directory. One email can only belong to one household.`);
  if (!dir) {
    const { error } = await cp.from('household_member_directory').insert({ household_id: c.household_id, email, role: 'admin' });
    if (error) throw new Error(`household_member_directory insert: ${error.message}`);
  } else if (dir.role !== 'admin') {
    const { error } = await cp.from('household_member_directory').update({ role: 'admin' }).eq('id', dir.id);
    if (error) throw new Error(`household_member_directory update: ${error.message}`);
  }
  return `Registered "${c.household_name}" in the Control Plane with ${email} as admin.`;
}
