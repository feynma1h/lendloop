import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { toIsoDate } from "./lib/dates";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "./lib/hmac";

/**
 * n8n -> Convex endpoints. Served from the deployment's `.convex.site` URL.
 *
 *   GET  /n8n/overdue-loans   loans that need a reminder today
 *   POST /n8n/activity        idempotent claim / sent / failed write-back
 *   POST /n8n/errors          failed executions, from the n8n error workflow
 *
 * Every request must carry a valid HMAC signature (see lib/hmac.ts) made
 * with N8N_CALLBACK_SIGNING_SECRET — a different secret from the one Convex
 * uses to sign outgoing webhooks, so a message signed for one direction can
 * never be replayed in the other.
 */

const MAX_BODY_BYTES = 16 * 1024;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

type Handler = (ctx: ActionCtx, rawBody: string) => Promise<Response>;

/** Wrap a handler so it only runs for correctly signed requests. */
function signed(handler: Handler) {
  return httpAction(async (ctx, request) => {
    const secret = process.env.N8N_CALLBACK_SIGNING_SECRET;
    if (!secret) {
      console.error("N8N_CALLBACK_SIGNING_SECRET is not set; rejecting n8n request.");
      return json(503, { error: "Automation endpoint is not configured." });
    }

    const rawBody = await request.text();
    if (rawBody.length > MAX_BODY_BYTES) {
      return json(413, { error: "Payload too large." });
    }

    const verdict = await verifySignature({
      secret,
      rawBody,
      timestampHeader: request.headers.get(TIMESTAMP_HEADER),
      signatureHeader: request.headers.get(SIGNATURE_HEADER),
      nowMs: Date.now(),
    });
    if (!verdict.ok) {
      // Log the reason for operators; tell the caller nothing useful.
      console.warn(
        `Rejected n8n request to ${new URL(request.url).pathname}: ${verdict.reason}`,
      );
      return json(401, { error: "Invalid signature." });
    }
    return await handler(ctx, rawBody);
  });
}

function parseObject(rawBody: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(rawBody);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const isString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 1000;
const optionalString = (value: unknown): string | undefined =>
  isString(value) ? value : undefined;

const http = httpRouter();

http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: signed(async (ctx) => {
    const today = toIsoDate(Date.now());
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
    return json(200, { asOf: today, loans });
  }),
});

http.route({
  path: "/n8n/activity",
  method: "POST",
  handler: signed(async (ctx, rawBody) => {
    const body = parseObject(rawBody);
    if (
      body === null ||
      !isString(body.idempotencyKey) ||
      !isString(body.loanId) ||
      (body.kind !== "notification" && body.kind !== "reminder") ||
      (body.status !== "claimed" && body.status !== "sent" && body.status !== "failed")
    ) {
      return json(400, { error: "Invalid body." });
    }
    const outcome = await ctx.runMutation(internal.automation.recordActivity, {
      idempotencyKey: body.idempotencyKey,
      loanId: body.loanId,
      kind: body.kind,
      status: body.status,
      channel: optionalString(body.channel),
      error: optionalString(body.error),
    });
    return outcome.ok ? json(200, outcome) : json(422, { error: outcome.error });
  }),
});

http.route({
  path: "/n8n/errors",
  method: "POST",
  handler: signed(async (ctx, rawBody) => {
    const body = parseObject(rawBody);
    if (
      body === null ||
      !isString(body.executionId) ||
      !isString(body.workflowName) ||
      !isString(body.message)
    ) {
      return json(400, { error: "Invalid body." });
    }
    const outcome = await ctx.runMutation(internal.automation.recordError, {
      executionId: body.executionId,
      workflowName: body.workflowName,
      nodeName: optionalString(body.nodeName),
      message: body.message,
    });
    return json(200, outcome);
  }),
});

export default http;
