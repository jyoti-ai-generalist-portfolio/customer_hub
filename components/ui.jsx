export const Err = ({ msg }) => (msg ? <div className="err">{msg}</div> : null);

export function Progress({ p }) {
  return (
    <div>
      <div className="bar"><i style={{ width: `${p.pct}%` }} /></div>
      <span className="small mute">{p.done} of {p.total} required steps done</span>
    </div>
  );
}

export const StatusBadge = ({ status }) => (
  <span className={`badge ${status === 'onboarded' || status === 'completed' ? 'ok' : status === 'skipped' || status === 'onboarding' ? 'warn' : ''}`}>{status}</span>
);

// Renders instructions: ``` fenced blocks become <pre>, other text keeps line breaks.
export function Instructions({ text }) {
  const parts = text.split(/```\n?/);
  return (
    <div className="prose">
      {parts.map((part, i) => i % 2 ? <pre key={i}>{part.trim()}</pre> : part.trim() ? <p key={i}>{part.trim()}</p> : null)}
    </div>
  );
}
