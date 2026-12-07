'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireOperator } from '@/lib/auth';
import { progress } from '@/lib/onboarding';
import { sendMail, mailConfigured } from '@/lib/mailer';
import { render, stepVars } from '@/lib/onboarding';
import { registerHouseholdTenant } from '@/lib/productActions/householdExpenses';

// Add new automated step actions here, keyed by product_steps.action_key
const ACTIONS = { register_control_plane: registerHouseholdTenant };

const val = (fd, k) => (fd.get(k) ?? '').toString().trim();
const fail = (path, msg) => redirect(`${path}?error=${encodeURIComponent(msg)}`);

// Only REQUIRED steps decide "onboarded". Optional steps (LLM) can stay pending or skipped.
async function refreshStatus(supabase, cpId) {
  const { data: steps } = await supabase.from('onboarding_steps').select('status, product_steps(is_required)').eq('customer_product_id', cpId);
  const done = progress(steps || []).complete;
  const { data: cp } = await supabase.from('customer_products').select('onboarding_completed_at, status').eq('id', cpId).single();
  if (cp.status === 'suspended') return;
  await supabase.from('customer_products').update(
    done ? { status: 'onboarded', onboarding_completed_at: cp.onboarding_completed_at ?? new Date().toISOString() }
         : { status: 'onboarding', onboarding_completed_at: null }
  ).eq('id', cpId);
}

// ---------- customers ----------
export async function createCustomer(fd) {
  const { supabase } = await requireOperator();
  const { data, error } = await supabase.from('customers').insert({
    name: val(fd, 'name'), primary_email: val(fd, 'primary_email').toLowerCase(),
    phone: val(fd, 'phone') || null, company: val(fd, 'company') || null, notes: val(fd, 'notes') || null,
  }).select('customer_id').single();
  if (error) fail('/customers/new', error.message);
  redirect(`/customers/${data.customer_id}`);
}

export async function addProductToCustomer(fd) {
  const { supabase } = await requireOperator();
  const customerId = val(fd, 'customer_id');
  const { data, error } = await supabase.from('customer_products').insert({
    customer_id: customerId, product_id: val(fd, 'product_id'), admin_email: val(fd, 'admin_email').toLowerCase(),
  }).select('id').single();
  if (error) fail(`/customers/${customerId}`, error.message);
  redirect(`/onboarding/${data.id}`);
}

// ---------- products & checklist ----------
export async function createProduct(fd) {
  const { supabase } = await requireOperator();
  let fields = [];
  try { fields = JSON.parse(val(fd, 'config_fields') || '[]'); } catch { fail('/products/new', 'Product details JSON is not valid.'); }
  const { data, error } = await supabase.from('products').insert({
    product_code: val(fd, 'product_code').toLowerCase(), name: val(fd, 'name'),
    description: val(fd, 'description') || null, app_url: val(fd, 'app_url') || null, config_fields: fields,
  }).select('product_id').single();
  if (error) fail('/products/new', error.message);
  await supabase.from('email_templates').insert({
    product_id: data.product_id,
    subject: 'Welcome to {{product_name}}',
    body: 'Hi {{customer_name}},\n\nYour {{product_name}} is ready.\n\n1. Open {{login_url}}\n2. Sign in with {{admin_email}}\n\nRegards,\n{{operator_name}}',
  });
  redirect(`/products/${data.product_id}`);
}

export async function updateProduct(fd) {
  const { supabase } = await requireOperator();
  const id = val(fd, 'product_id');
  let fields;
  try { fields = JSON.parse(val(fd, 'config_fields') || '[]'); } catch { fail(`/products/${id}`, 'Product details JSON is not valid.'); }
  const { error } = await supabase.from('products').update({
    name: val(fd, 'name'), description: val(fd, 'description') || null,
    app_url: val(fd, 'app_url') || null, config_fields: fields,
  }).eq('product_id', id);
  if (error) fail(`/products/${id}`, error.message);
  revalidatePath(`/products/${id}`);
}

export async function addStep(fd) {
  const { supabase } = await requireOperator();
  const id = val(fd, 'product_id');
  const { error } = await supabase.from('product_steps').insert({
    product_id: id, title: val(fd, 'title'),
    step_key: val(fd, 'step_key').toLowerCase().replace(/[^a-z0-9_]+/g, '_'),
    instructions: val(fd, 'instructions'), sort_order: Number(val(fd, 'sort_order')) || 100,
    is_required: fd.get('is_required') === 'on', action_key: val(fd, 'action_key') || null,
  });
  if (error) fail(`/products/${id}`, error.message);
  revalidatePath(`/products/${id}`);
}

export async function updateStep(fd) {
  const { supabase } = await requireOperator();
  const id = val(fd, 'product_id');
  if (val(fd, 'intent') === 'delete') {
    await supabase.from('product_steps').delete().eq('step_id', val(fd, 'step_id'));
  } else {
    await supabase.from('product_steps').update({
      title: val(fd, 'title'), instructions: val(fd, 'instructions'),
      sort_order: Number(val(fd, 'sort_order')) || 100, is_required: fd.get('is_required') === 'on',
    }).eq('step_id', val(fd, 'step_id'));
  }
  revalidatePath(`/products/${id}`);
}

export async function saveEmailTemplate(fd) {
  const { supabase } = await requireOperator();
  const id = val(fd, 'product_id');
  await supabase.from('email_templates').upsert({
    product_id: id, subject: val(fd, 'subject'), body: fd.get('body').toString(), updated_at: new Date().toISOString(),
  });
  revalidatePath(`/products/${id}`);
}

// ---------- onboarding ----------
export async function saveProductDetails(fd) {
  const { supabase } = await requireOperator();
  const cpId = val(fd, 'cp_id');
  const { data: cp } = await supabase.from('customer_products').select('config, products(config_fields)').eq('id', cpId).single();
  const config = { ...(cp.config || {}) };
  for (const f of cp.products.config_fields || []) config[f.key] = val(fd, f.key);
  const { error } = await supabase.from('customer_products').update({
    config, admin_email: val(fd, 'admin_email').toLowerCase(),
  }).eq('id', cpId);
  if (error) fail(`/onboarding/${cpId}`, error.message);
  revalidatePath(`/onboarding/${cpId}`);
}

export async function setStepStatus(fd) {
  const { supabase } = await requireOperator();
  const cpId = val(fd, 'cp_id');
  const status = val(fd, 'status');
  if (!['pending', 'completed', 'skipped'].includes(status)) return;
  await supabase.from('onboarding_steps').update({
    status, notes: val(fd, 'notes') || null, completed_at: status === 'completed' ? new Date().toISOString() : null,
  }).eq('id', val(fd, 'row_id'));
  await refreshStatus(supabase, cpId);
  revalidatePath(`/onboarding/${cpId}`);
}

export async function runStepAction(fd) {
  const { supabase } = await requireOperator();
  const cpId = val(fd, 'cp_id'), rowId = val(fd, 'row_id');
  const { data: row } = await supabase.from('onboarding_steps').select('product_steps(action_key)').eq('id', rowId).single();
  const { data: cp } = await supabase.from('customer_products').select('config, admin_email').eq('id', cpId).single();
  const action = ACTIONS[row?.product_steps?.action_key];
  if (!action) fail(`/onboarding/${cpId}`, 'No automated action is defined for this step.');
  try {
    const message = await action({ config: cp.config, adminEmail: cp.admin_email });
    await supabase.from('onboarding_steps').update({ status: 'completed', notes: message, completed_at: new Date().toISOString() }).eq('id', rowId);
  } catch (e) {
    await supabase.from('onboarding_steps').update({ status: 'pending', notes: `Failed: ${e.message}` }).eq('id', rowId);
  }
  await refreshStatus(supabase, cpId);
  revalidatePath(`/onboarding/${cpId}`);
}

export async function syncChecklist(fd) {
  const { supabase } = await requireOperator();
  const cpId = val(fd, 'cp_id');
  await supabase.rpc('sync_onboarding_steps', { cp_id: cpId });
  await refreshStatus(supabase, cpId);
  revalidatePath(`/onboarding/${cpId}`);
}

export async function markWelcomeSent(fd) {
  const { supabase } = await requireOperator();
  const cpId = val(fd, 'cp_id');
  await supabase.from('customer_products').update({ welcome_email_sent_at: new Date().toISOString() }).eq('id', cpId);
  revalidatePath(`/onboarding/${cpId}`);
}

export async function sendWelcomeEmail(fd) {
  const { supabase, user } = await requireOperator();
  const cpId = val(fd, 'cp_id');
  const path = `/onboarding/${cpId}`;
  if (!mailConfigured()) fail(path, 'Email is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD in the environment.');
  const { data: cp } = await supabase.from('customer_products')
    .select('*, customers(*), products(*), onboarding_steps(status, product_steps(is_required))').eq('id', cpId).single();
  if (!progress(cp.onboarding_steps).complete) fail(path, 'Finish all required steps before sending the welcome email.');
  const { data: tpl } = await supabase.from('email_templates').select('*').eq('product_id', cp.product_id).maybeSingle();
  if (!tpl) fail(path, 'This product has no welcome email template.');
  const vars = { ...stepVars({ customer: cp.customers, product: cp.products, cp }), operator_name: process.env.MAIL_FROM_NAME || user.user_metadata?.full_name || user.email };
  try {
    await sendMail({ to: cp.admin_email, subject: render(tpl.subject, vars), text: render(tpl.body, vars), replyTo: user.email });
  } catch (e) {
    fail(path, `Could not send email: ${e.message}`);
  }
  await supabase.from('customer_products').update({ welcome_email_sent_at: new Date().toISOString() }).eq('id', cpId);
  revalidatePath(path);
}
