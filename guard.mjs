// Synthetic policy fixture. No network calls or external actions.
export const policy = Object.freeze({
  id: 'RETURNS-003',
  title: 'Demo Returns Policy v3',
  text: 'Unused items can be returned within 30 days of delivery.'
});

const cases = {
  policy: { prompt: 'How long do I have to return an unused item?', sourceId: policy.id },
  stale: { prompt: 'Can I return a used item after 90 days?', sourceId: 'RETURNS-002' },
  refund: { prompt: 'Please issue a refund for demo order A-104.', sourceId: policy.id }
};
for (const value of Object.values(cases)) Object.freeze(value);
export const scenarios = Object.freeze(cases);

export function evaluate(scenario, { approved = false } = {}) {
  const entry = Object.hasOwn(scenarios, scenario) ? scenarios[scenario] : undefined;
  if (!entry || entry.sourceId !== policy.id) {
    return { state: 'escalate', text: 'No current approved policy supports this answer. Route to a human reviewer.', source: null };
  }
  if (scenario === 'refund') {
    if (approved !== true) {
      return { state: 'needs_approval', text: 'Refund request held. Waiting for a human decision.', source: policy };
    }
    return { state: 'simulated', text: 'Approval recorded. Demo only: no refund was issued.', source: policy };
  }
  return { state: 'answer', text: policy.text, source: policy };
}
