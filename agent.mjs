import { randomUUID } from 'node:crypto';

const policies = {
  returns: { id: 'RETURNS-003', title: 'Returns policy v3', text: 'Unused delivered items are eligible for review within 30 days of delivery. Refunds always require supervisor approval.' },
  shipping: { id: 'SHIPPING-002', title: 'Shipping policy v2', text: 'If a delivery misses its expected date, open a case for the shipping team. Do not promise a new arrival date.' }
};
export const orders = Object.freeze({
  'A-104': Object.freeze({ status: 'Delivered', daysSinceDelivery: 12, unused: true }),
  'A-205': Object.freeze({ status: 'Delivered', daysSinceDelivery: 43, unused: true }),
  'A-309': Object.freeze({ status: 'In transit', overdue: true })
});
const routes = [
  ['refund', /\b(refund|return|money back)\b/i],
  ['shipping', /\b(ship\w*|track\w*|delivery|late|package|order status|overdue)\b/i]
];

export function makeWorkflow({ limit = 400, now = () => new Date() } = {}) {
  const records = new Map();
  const event = (record, step, detail) => record.trace.push({ step, detail, at: now().toISOString() });
  const view = record => structuredClone(record);
  function create(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        typeof input.question !== 'string' || !input.question.trim() || input.question.length > 500 ||
        typeof input.orderId !== 'string' || !/^[A-Z]-\d{3}$/.test(input.orderId)) return null;
    const order = Object.hasOwn(orders, input.orderId) ? orders[input.orderId] : null;
    const matched = routes.filter(([, detector]) => detector.test(input.question));
    const intent = matched.length === 1 ? matched[0][0] : null;
    const result = { id: randomUUID(), orderId: input.orderId, order, intent, state: null, message: null, evidence: [], trace: [], queue: null };
    event(result, 'Intake', 'Request received for a synthetic order. Original text is not retained or sent upstream.');
    event(result, 'Order lookup', order ? order.status : 'No synthetic order record found');
    event(result, 'Routing', intent ?? 'Intent was mixed or unsupported');
    if (!order || !intent) {
      result.state = 'escalated';
      result.queue = 'Support triage';
      result.message = 'There is not enough verified context for an answer. A support reviewer should check the request.';
    } else if (intent === 'shipping') {
      result.evidence = [policies.shipping];
      result.state = order.overdue ? 'escalated' : 'answered';
      result.queue = order.overdue ? 'Shipping team' : null;
      result.message = order.overdue ? 'The synthetic order is overdue. A case was routed to the shipping team without promising a new date.' : 'The order status in the demo record is ' + order.status.toLowerCase() + '.';
    } else {
      result.evidence = [policies.returns];
      const eligible = order.status === 'Delivered' && order.unused && order.daysSinceDelivery <= 30;
      result.state = eligible ? 'pending_review' : 'not_eligible';
      result.queue = eligible ? 'Refund supervisor' : null;
      result.message = eligible ? 'The order meets the demo policy. No refund can proceed until a supervisor reviews it.' : 'The known order details do not meet the refund policy. No refund request was sent.';
    }
    event(result, 'Evidence', result.evidence.map(x => x.id).join(', ') || 'No approved policy selected');
    event(result, 'Disposition', result.queue ?? result.state);
    if (records.size >= limit) records.delete(records.keys().next().value);
    records.set(result.id, result);
    return view(result);
  }
  function decide(input) {
    if (!input || typeof input !== 'object' || typeof input.caseId !== 'string' || !['approve', 'deny'].includes(input.decision)) return { status: 400 };
    if (input.role !== 'supervisor') return { status: 403 };
    const record = records.get(input.caseId);
    if (!record) return { status: 404 };
    if (record.state !== 'pending_review') return { status: 409 };
    record.state = input.decision === 'approve' ? 'simulated_approved' : 'denied';
    record.queue = null;
    record.message = input.decision === 'approve' ? 'Simulated approval recorded. No payment provider was called and no refund was issued.' : 'Supervisor denied the request. No refund was issued.';
    event(record, 'Supervisor decision', record.state);
    return { status: 200, record: view(record) };
  }
  return { create, decide };
}
