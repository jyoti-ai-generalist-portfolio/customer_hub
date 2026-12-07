import { requireOperator } from '@/lib/auth';
import { createCustomer } from '@/app/actions';
import { Err } from '@/components/ui';

export default async function NewCustomer({ searchParams }) {
  await requireOperator();
  const { error } = await searchParams;
  return (
    <>
      <h1>Register customer</h1>
      <p className="sub">A unique customer ID is generated automatically. Add products on the next screen.</p>
      <Err msg={error} />
      <form action={createCustomer} className="panel">
        <div className="grid2">
          <div><label>Customer name</label><input name="name" required /></div>
          <div><label>Primary email (Google account)</label><input name="primary_email" type="email" required /></div>
          <div><label>Phone</label><input name="phone" /></div>
          <div><label>Company / household</label><input name="company" /></div>
        </div>
        <label>Notes</label><textarea name="notes" />
        <p><button className="btn">Register customer</button></p>
      </form>
    </>
  );
}
