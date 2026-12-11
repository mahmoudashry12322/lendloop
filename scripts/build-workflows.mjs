/**
 * Generates the n8n workflow exports in n8n/.
 * Keeping them generated (instead of hand-edited JSON) means the signing code
 * stays readable and the three workflows cannot drift apart.
 *
 * Secrets are never written into the JSON: everything reads from $env at runtime.
 */
import { writeFileSync, mkdirSync } from "node:fs";

const HMAC_CODE = `
// Shared helper: HMAC-SHA256 over "<timestamp>.<body>", matching convex/lib/domain.ts
const crypto = require('crypto');
function sign(secret, body) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = crypto.createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
  return { timestamp, signature };
}
`;

const verifyCode = `${HMAC_CODE}
const secret = $env.LENDLOOP_HMAC_SECRET;
const item = $input.first().json;
const headers = item.headers || {};
const raw = typeof item.rawBody === 'string'
  ? item.rawBody
  : (typeof item.body === 'string' ? item.body : JSON.stringify(item.body || {}));
const timestamp = headers['x-lendloop-timestamp'];
const signature = headers['x-lendloop-signature'];

if (!secret || !timestamp || !signature) {
  return [{ json: { ok: false, reason: 'missing_secret_or_headers', body: item.body } }];
}

const expected = crypto.createHmac('sha256', secret).update(timestamp + '.' + raw).digest('hex');
const fresh = Math.abs(Date.now() / 1000 - Number(timestamp)) <= 300;
const same = expected.length === signature.length &&
  crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature.toLowerCase()));

return [{ json: { ok: fresh && same, reason: fresh ? (same ? null : 'bad_signature') : 'stale_timestamp', payload: item.body } }];
`;

const respondCode = `
// Mock delivery: swap this node for Gmail / Slack / Discord in production.
// It logs only the fields the notification needs.
const loan = $json.payload || $json;
console.log('[lendloop] notification', JSON.stringify({
  event: loan.event,
  to: loan.recipientEmail,
  tool: loan.toolName,
  dates: loan.startDate + ' -> ' + loan.endDate,
}));
return [{ json: { delivered: true, to: loan.recipientEmail, event: loan.event, requestId: loan.requestId } }];
`;

const signWriteBack = (bodyExpression) => `${HMAC_CODE}
const body = JSON.stringify(${bodyExpression});
const { timestamp, signature } = sign($env.LENDLOOP_HMAC_SECRET, body);
return [{ json: { body, headers: { 'content-type': 'application/json', 'x-lendloop-timestamp': timestamp, 'x-lendloop-signature': signature } } }];
`;

const signedWriteBackHeaders = {
  parameters: [
    { name: "x-lendloop-timestamp", value: "={{ $json.headers['x-lendloop-timestamp'] }}" },
    { name: "x-lendloop-signature", value: "={{ $json.headers['x-lendloop-signature'] }}" },
  ],
};

const node = (name, type, typeVersion, position, parameters, extra = {}) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  type,
  typeVersion,
  position,
  parameters,
  ...extra,
});

const workflow = (name, nodes, connections) => ({
  name,
  nodes,
  connections,
  active: false,
  settings: { executionOrder: "v1", errorWorkflow: "LendLoop - automation errors" },
  pinData: {},
});

const link = (from, to, index = 0, output = 0) => ({
  [from]: { main: [output === 0 ? [{ node: to, type: "main", index }] : []] },
});

// ---------------------------------------------------------------- workflow 1
const requestNotification = workflow(
  "LendLoop - request notifications",
  [
    node("Webhook", "n8n-nodes-base.webhook", 2, [0, 0], {
      path: "lendloop/request",
      httpMethod: "POST",
      responseMode: "responseNode",
      options: { rawBody: true },
    }, { webhookId: "lendloop-request" }),
    node("Verify signature", "n8n-nodes-base.code", 2, [220, 0], { jsCode: verifyCode }),
    node("Signature valid?", "n8n-nodes-base.if", 2, [440, 0], {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: "strict" },
        conditions: [
          {
            id: "sig-ok",
            leftValue: "={{ $json.ok }}",
            rightValue: true,
            operator: { type: "boolean", operation: "true", singleValue: true },
          },
        ],
        combinator: "and",
      },
    }),
    node("Respond 401", "n8n-nodes-base.respondToWebhook", 1.1, [660, 140], {
      respondWith: "json",
      responseBody: '={{ { "error": $json.reason || "unauthorized" } }}',
      options: { responseCode: 401 },
    }),
    node("Deliver notification (mock)", "n8n-nodes-base.code", 2, [660, -60], { jsCode: respondCode }),
    node("Sign write-back", "n8n-nodes-base.code", 2, [880, -60], {
      jsCode: signWriteBack(`{
  requestId: $json.requestId,
  kind: 'notification_sent',
  detail: 'Delivered ' + $json.event + ' to ' + $json.to,
  idempotencyKey: $json.requestId + ':' + $json.event + ':delivered'
}`),
    }),
    node("Write back to Convex", "n8n-nodes-base.httpRequest", 4.2, [1100, -60], {
      method: "POST",
      url: "={{ $env.LENDLOOP_CONVEX_BASE_URL + '/automation/activity' }}",
      sendHeaders: true,
      headerParameters: signedWriteBackHeaders,
      sendBody: true,
      contentType: "raw",
      rawContentType: "application/json",
      body: "={{ $json.body }}",
      options: {
        timeout: 10000,
      },
    }, {
      retryOnFail: true,
      maxTries: 3,
      waitBetweenTries: 5000,
      onError: "continueErrorOutput",
    }),
    node("Respond 200", "n8n-nodes-base.respondToWebhook", 1.1, [1320, -60], {
      respondWith: "json",
      responseBody: '={{ { "ok": true } }}',
      options: { responseCode: 200 },
    }),
    node("Respond 502", "n8n-nodes-base.respondToWebhook", 1.1, [1320, 140], {
      respondWith: "json",
      responseBody: '={{ { "error": "write_back_failed" } }}',
      options: { responseCode: 502 },
    }),
  ],
  {
    Webhook: { main: [[{ node: "Verify signature", type: "main", index: 0 }]] },
    "Verify signature": { main: [[{ node: "Signature valid?", type: "main", index: 0 }]] },
    "Signature valid?": {
      main: [
        [{ node: "Deliver notification (mock)", type: "main", index: 0 }],
        [{ node: "Respond 401", type: "main", index: 0 }],
      ],
    },
    "Deliver notification (mock)": { main: [[{ node: "Sign write-back", type: "main", index: 0 }]] },
    "Sign write-back": { main: [[{ node: "Write back to Convex", type: "main", index: 0 }]] },
    "Write back to Convex": {
      main: [
        [{ node: "Respond 200", type: "main", index: 0 }],
        [{ node: "Respond 502", type: "main", index: 0 }],
      ],
    },
  },
);

// ---------------------------------------------------------------- workflow 2
const overdueReminders = workflow(
  "LendLoop - overdue reminders",
  [
    node("Daily 09:00", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 0], {
      rule: { interval: [{ field: "days", hours: 9, minutes: 0 }] },
    }),
    node("Sign request", "n8n-nodes-base.code", 2, [220, 0], {
      jsCode: `${HMAC_CODE}
const { timestamp, signature } = sign($env.LENDLOOP_HMAC_SECRET, '');
return [{ json: { 'x-lendloop-timestamp': timestamp, 'x-lendloop-signature': signature } }];`,
    }),
    node("Fetch overdue loans", "n8n-nodes-base.httpRequest", 4.2, [440, 0], {
      method: "GET",
      url: "={{ $env.LENDLOOP_CONVEX_BASE_URL + '/automation/overdue' }}",
      sendHeaders: true,
      headerParameters: { parameters: [{ name: "x-lendloop-timestamp", value: "={{ $json['x-lendloop-timestamp'] }}" }, { name: "x-lendloop-signature", value: "={{ $json['x-lendloop-signature'] }}" }] },
      options: { timeout: 10000 },
    }, { retryOnFail: true, maxTries: 3, waitBetweenTries: 10000, onError: "continueErrorOutput" }),
    node("Split loans", "n8n-nodes-base.code", 2, [660, 0], {
      jsCode: `const loans = ($json.loans || []);
if (loans.length === 0) return [];
return loans.map((loan) => ({ json: loan }));`,
    }),
    node("Send reminder (mock)", "n8n-nodes-base.code", 2, [880, 0], {
      jsCode: `// Mock delivery: swap for Gmail / Slack / Discord in production.
console.log('[lendloop] overdue reminder', JSON.stringify({ to: $json.borrowerEmail, tool: $json.toolName, due: $json.endDate }));
return [{ json: $json }];`,
    }),
    node("Sign reminder write-back", "n8n-nodes-base.code", 2, [1100, 0], {
      jsCode: signWriteBack(`{
  requestId: $json.requestId,
  kind: 'reminder_sent',
  detail: 'Overdue reminder delivered to ' + $json.borrowerEmail,
  idempotencyKey: $json.idempotencyKey
}`),
    }),
    node("Write reminder to Convex", "n8n-nodes-base.httpRequest", 4.2, [1320, 0], {
      method: "POST",
      url: "={{ $env.LENDLOOP_CONVEX_BASE_URL + '/automation/activity' }}",
      sendHeaders: true,
      headerParameters: signedWriteBackHeaders,
      sendBody: true,
      contentType: "raw",
      rawContentType: "application/json",
      body: "={{ $json.body }}",
      options: { timeout: 10000 },
    }, { retryOnFail: true, maxTries: 3, waitBetweenTries: 10000, onError: "continueErrorOutput" }),
  ],
  {
    "Daily 09:00": { main: [[{ node: "Sign request", type: "main", index: 0 }]] },
    "Sign request": { main: [[{ node: "Fetch overdue loans", type: "main", index: 0 }]] },
    "Fetch overdue loans": { main: [[{ node: "Split loans", type: "main", index: 0 }]] },
    "Split loans": { main: [[{ node: "Send reminder (mock)", type: "main", index: 0 }]] },
    "Send reminder (mock)": { main: [[{ node: "Sign reminder write-back", type: "main", index: 0 }]] },
    "Sign reminder write-back": { main: [[{ node: "Write reminder to Convex", type: "main", index: 0 }]] },
  },
);

// ---------------------------------------------------------------- workflow 3
const errorHandler = workflow(
  "LendLoop - automation errors",
  [
    node("Error Trigger", "n8n-nodes-base.errorTrigger", 1, [0, 0], {}),
    node("Sign error write-back", "n8n-nodes-base.code", 2, [220, 0], {
      jsCode: signWriteBack(`{
  kind: 'automation_error',
  detail: (($json.workflow && $json.workflow.name) || 'workflow') + ': ' + (($json.execution && $json.execution.error && $json.execution.error.message) || 'failed'),
  idempotencyKey: 'error:' + (($json.workflow && $json.workflow.id) || 'wf') + ':' + (($json.execution && $json.execution.id) || Date.now())
}`),
    }),
    node("Report failure to Convex", "n8n-nodes-base.httpRequest", 4.2, [440, 0], {
      method: "POST",
      url: "={{ $env.LENDLOOP_CONVEX_BASE_URL + '/automation/activity' }}",
      sendHeaders: true,
      headerParameters: signedWriteBackHeaders,
      sendBody: true,
      contentType: "raw",
      rawContentType: "application/json",
      body: "={{ $json.body }}",
      options: { timeout: 10000 },
    }, { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 }),
  ],
  {
    "Error Trigger": { main: [[{ node: "Sign error write-back", type: "main", index: 0 }]] },
    "Sign error write-back": { main: [[{ node: "Report failure to Convex", type: "main", index: 0 }]] },
  },
);

mkdirSync("n8n", { recursive: true });
writeFileSync("n8n/request-notification.json", JSON.stringify(requestNotification, null, 2) + "\n");
writeFileSync("n8n/overdue-reminders.json", JSON.stringify(overdueReminders, null, 2) + "\n");
writeFileSync("n8n/error-handler.json", JSON.stringify(errorHandler, null, 2) + "\n");
console.log("wrote 3 workflows");
