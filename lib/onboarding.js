// Only REQUIRED steps count toward "fully onboarded". Optional steps (e.g. LLM setup) never block completion.
export function progress(steps = []) {
  const req = steps.filter((s) => s.product_steps?.is_required);
  const done = req.filter((s) => s.status === 'completed').length;
  return { done, total: req.length, pct: req.length ? Math.round((done / req.length) * 100) : 100, complete: done === req.length };
}

export function render(text = '', vars = {}) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] ? String(vars[k]) : `<${k}>`));
}

export function projectRef(url = '') {
  const m = url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/i);
  return m ? m[1] : '';
}

export function stepVars({ customer, product, cp }) {
  const c = cp.config || {};
  return {
    ...c,
    customer_name: customer.name,
    product_name: product.name,
    admin_email: cp.admin_email,
    app_url: product.app_url || '',
    login_url: product.app_url ? product.app_url.replace(/\/$/, '') + '/login' : '',
    project_ref: projectRef(c.supabase_url),
  };
}
