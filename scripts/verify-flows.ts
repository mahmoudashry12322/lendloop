/**
 * End-to-end check of the rules that matter:
 *   1. the public board leaks nothing
 *   2. role-based access control is enforced in the backend, not the UI
 *   3. the request state machine holds
 *   4. HMAC signatures are verified in both directions and reject tampering
 *   5. retries are idempotent (no duplicate notifications or reminders)
 *
 *   npm run verify
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { previewStore, resetPreview } from "../lib/preview/store";
import { PolicyError, verifyBody } from "../convex/lib/domain";

const SECRET = "test-secret-do-not-use-in-production";
process.env.LENDLOOP_HMAC_SECRET = SECRET;

let failures = 0;
function check(name: string, condition: boolean, detail = "") {
  if (condition) {
    console.log(`  PASS  ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
async function throws(name: string, fn: () => unknown, code: string) {
  try {
    await fn();
    check(name, false, "expected a policy error, nothing was thrown");
  } catch (error) {
    const ok = error instanceof PolicyError && error.code === code;
    check(name, ok, error instanceof Error ? error.message : String(error));
  }
}

const received: Array<{ body: string; timestamp: string; signature: string }> = [];
const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const timestamp = String(req.headers["x-lendloop-timestamp"] ?? "");
    const signature = String(req.headers["x-lendloop-signature"] ?? "");
    const result = await verifyBody(SECRET, { timestamp, signature }, body);
    received.push({ body, timestamp, signature });
    res.writeHead(result.ok ? 200 : 401, { "content-type": "application/json" });
    res.end(JSON.stringify(result));
  });
});

await new Promise<void>((resolve) => server.listen(0, resolve));
const port = (server.address() as { port: number }).port;
process.env.N8N_REQUEST_WEBHOOK_URL = `http://127.0.0.1:${port}/webhook/lendloop/request`;

resetPreview();
const amina = { userId: "u_amina", role: "user" as const };
const youssef = { userId: "u_youssef", role: "user" as const };
const omar = { userId: "u_omar", role: "user" as const };
const layla = { userId: "u_layla", role: "admin" as const };

console.log("\n1. Public board");
const publicTools = previewStore.listPublic();
check("returns tools", publicTools.length > 0);
check(
  "exposes only id, name and category",
  publicTools.every((t) => Object.keys(t).sort().join(",") === "category,id,name"),
);
check("hides the tool that is on loan", !publicTools.some((t) => t.id === "t_drill"));

console.log("\n2. Role-based access control");
await throws("a member cannot edit someone else's listing", () => {
  previewStore.updateTool(youssef, "t_drill", {
    name: "Stolen drill",
    category: "power tools",
    condition: "good",
    description: "x",
  });
}, "forbidden");
await throws("a member cannot read the admin loan table", () => previewStore.allLoans(amina), "forbidden");
await throws("a member cannot grant trusted-lender status", () => previewStore.setTrusted(amina, "u_youssef", true), "forbidden");
await throws(
  "an owner cannot borrow their own tool",
  () => previewStore.createRequest(amina, "t_drill", "2026-12-20", "2026-12-22"),
  "invalid",
);
previewStore.removeTool(layla, "t_hedge");
check("an admin can remove any listing", !previewStore.listPublic().some((t) => t.id === "t_hedge"));
previewStore.setTrusted(layla, "u_youssef", true);
check("an admin can mark a trusted lender", previewStore.listUsers(layla).find((u) => u.id === "u_youssef")?.trustedLender === true);

console.log("\n3. Request lifecycle");
await throws(
  "cannot request a tool that is already on loan",
  () => previewStore.createRequest(omar, "t_drill", "2026-12-20", "2026-12-22"),
  "unavailable",
);

await previewStore.createRequest(youssef, "t_ladder", "2026-12-20", "2026-12-22");
const created = previewStore.myRequests(youssef).find((r) => r.toolName === "Aluminium ladder 3m");
check("request starts as pending", created?.status === "pending");
await throws(
  "the borrower cannot approve their own request",
  () => previewStore.respond(youssef, created!.id, "approved"),
  "forbidden",
);

await previewStore.respond(omar, created!.id, "approved");
check("the tool owner can approve", previewStore.incoming(omar).find((r) => r.id === created!.id)?.status === "approved");
await throws(
  "cannot approve a second pending request on the same tool while it is on loan",
  () => previewStore.respond(omar, "r_pending", "approved"),
  "unavailable",
);
try {
  await previewStore.respond(omar, created!.id, "approved");
  check("approving twice is rejected", false);
} catch (error) {
  check("approving twice is rejected", error instanceof PolicyError && error.code === "invalid_transition");
}
await previewStore.respond(omar, created!.id, "returned");
check("the lender can mark it returned", previewStore.incoming(omar).find((r) => r.id === created!.id)?.status === "returned");

console.log("\n4. Signed n8n webhook");
await new Promise((r) => setTimeout(r, 150));
check("every lifecycle event was delivered", received.length >= 3, `${received.length} received`);
const parsedEvents = received.map((r) => JSON.parse(r.body));
check(
  "request_created notifies the tool owner",
  parsedEvents.find((e) => e.event === "request_created")?.recipientEmail === "omar@example.com",
);
check(
  "request_approved notifies the borrower",
  parsedEvents.find((e) => e.event === "request_approved")?.recipientEmail === "youssef@example.com",
);
const valid = await verifyBody(SECRET, received[0], received[0].body);
check("the receiver accepted the signature", valid.ok, valid.reason);
const tampered = await verifyBody(SECRET, received[0], received[0].body.replace("ladder", "drill"));
check("a tampered body is rejected", !tampered.ok && tampered.reason === "bad_signature");
const stale = await verifyBody(
  SECRET,
  { timestamp: String(Math.floor(Date.now() / 1000) - 3600), signature: received[0].signature },
  received[0].body,
);
check("a replayed timestamp is rejected", !stale.ok && stale.reason === "stale_timestamp");
const wrongSecret = await verifyBody("another-secret", received[0], received[0].body);
check("a wrong secret is rejected", !wrongSecret.ok);

console.log("\n5. Idempotent write-backs");
const key = "r_pending:reminder:2026-12-20";
const first = await previewStore.recordActivity({ requestId: "r_pending", kind: "reminder_sent", detail: "first", idempotencyKey: key });
const second = await previewStore.recordActivity({ requestId: "r_pending", kind: "reminder_sent", detail: "retry", idempotencyKey: key });
check("the first write-back is recorded", first.recorded === true);
check("the retried write-back is dropped", second.recorded === false);

console.log("\n6. Overdue sweep");
const overdue = previewStore.overdueLoans();
check("finds the loan that is past its return date", overdue.some((l) => l.requestId === "r_overdue"));
check("does not include pending requests", overdue.every((l) => l.requestId !== "r_pending"));
check("carries a stable idempotency key", overdue[0]?.idempotencyKey === `r_overdue:reminder:${overdue[0]?.endDate}`);

console.log("\n7. n8n exported workflows");
for (const file of ["n8n/request-notification.json", "n8n/overdue-reminders.json", "n8n/error-handler.json"]) {
  const wf = JSON.parse(readFileSync(file, "utf8"));
  const httpNodes = wf.nodes.filter((n: { type: string }) => n.type === "n8n-nodes-base.httpRequest");
  const allSigned = httpNodes.every((n: any) => {
    const names = (n.parameters?.headerParameters?.parameters ?? []).map((p: any) => p.name);
    return names.includes("x-lendloop-timestamp") && names.includes("x-lendloop-signature");
  });
  check(`${file} signs every HTTP request to Convex`, httpNodes.length > 0 && allSigned);
}

server.close();
console.log(`\n${failures === 0 ? "All checks passed." : `${failures} check(s) failed.`}`);
process.exit(failures === 0 ? 0 : 1);
