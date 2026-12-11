import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { SIGNATURE_HEADERS, verifyBody } from "./lib/domain";

const http = httpRouter();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * GET /automation/overdue — called by the daily n8n sweep.
 * The request itself is signed (empty body), so the endpoint is not public.
 */
http.route({
  path: "/automation/overdue",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const check = await verifyBody(
      process.env.LENDLOOP_HMAC_SECRET ?? "",
      {
        timestamp: request.headers.get(SIGNATURE_HEADERS.timestamp),
        signature: request.headers.get(SIGNATURE_HEADERS.signature),
      },
      "",
    );
    if (!check.ok) return json({ error: "unauthorized", reason: check.reason }, 401);

    const today = new Date().toISOString().slice(0, 10);
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
    return json({ today, loans });
  }),
});

/**
 * POST /automation/activity — the write-back from n8n.
 * Signed body + idempotencyKey: a retried delivery records nothing twice.
 */
http.route({
  path: "/automation/activity",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const raw = await request.text();
    const check = await verifyBody(
      process.env.LENDLOOP_HMAC_SECRET ?? "",
      {
        timestamp: request.headers.get(SIGNATURE_HEADERS.timestamp),
        signature: request.headers.get(SIGNATURE_HEADERS.signature),
      },
      raw,
    );
    if (!check.ok) return json({ error: "unauthorized", reason: check.reason }, 401);

    let payload: any;
    try {
      payload = JSON.parse(raw);
    } catch {
      return json({ error: "invalid_json" }, 400);
    }

    if (typeof payload.idempotencyKey !== "string" || payload.idempotencyKey.length > 200) {
      return json({ error: "idempotency_key_required" }, 400);
    }

    const result = await ctx.runMutation(internal.automation.recordActivity, {
      requestId: payload.requestId,
      kind: String(payload.kind ?? "automation_event").slice(0, 60),
      detail: String(payload.detail ?? "").slice(0, 400),
      idempotencyKey: payload.idempotencyKey,
      at: typeof payload.at === "number" ? payload.at : undefined,
    });

    // 200 on a duplicate on purpose: n8n should stop retrying a delivery that landed.
    return json({ recorded: result.recorded });
  }),
});

export default http;
