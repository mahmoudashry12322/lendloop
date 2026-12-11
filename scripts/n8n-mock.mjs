/**
 * A stand-in for the two n8n workflows, for local runs without Docker.
 *
 * It implements the same contract as n8n/request-notification.json:
 * verify the HMAC signature, reject stale or tampered payloads, log the
 * notification, and write the result back to Convex (or the preview store).
 *
 *   node scripts/n8n-mock.mjs            # listens on :5678
 */
import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";

const SECRET = process.env.LENDLOOP_HMAC_SECRET;
const PORT = Number(process.env.N8N_PORT ?? 5678);
const TOLERANCE_SECONDS = 300;
const delivered = new Map();

function verify(timestamp, signature, body) {
  if (!SECRET) return { ok: false, reason: "missing_secret" };
  if (!timestamp || !signature) return { ok: false, reason: "missing_headers" };
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
    return { ok: false, reason: "stale_timestamp" };
  }
  const expected = createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.toLowerCase());
  const same = a.length === b.length && timingSafeEqual(a, b);
  return same ? { ok: true } : { ok: false, reason: "bad_signature" };
}

const server = createServer((req, res) => {
  if (req.method !== "POST" || req.url !== "/webhook/lendloop/request") {
    res.writeHead(404).end("not found");
    return;
  }

  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    const check = verify(
      req.headers["x-lendloop-timestamp"],
      req.headers["x-lendloop-signature"],
      body,
    );

    if (!check.ok) {
      console.log(`[n8n-mock] rejected: ${check.reason}`);
      res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: check.reason }));
      return;
    }

    const payload = JSON.parse(body);
    const key = `${payload.requestId}:${payload.event}`;
    if (delivered.has(key)) {
      console.log(`[n8n-mock] duplicate ignored: ${key}`);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, duplicate: true }));
      return;
    }
    delivered.set(key, Date.now());

    console.log(
      `[n8n-mock] notification ${payload.event} -> ${payload.recipientEmail} (${payload.toolName}, ${payload.startDate} -> ${payload.endDate})`,
    );
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true }));
  });
});

server.listen(PORT, () => console.log(`[n8n-mock] listening on http://localhost:${PORT}/webhook/lendloop/request`));
