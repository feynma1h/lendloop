import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  CALLBACK_SECRET,
  drill,
  flushScheduled,
  NOW,
  setup,
  signedHeaders,
  signIn,
  TODAY,
  WEBHOOK_SECRET,
  type T,
} from "./testing.helpers";

beforeEach(() => {
  vi.stubEnv("N8N_CALLBACK_SIGNING_SECRET", CALLBACK_SECRET);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Ada lends Bo a drill that was due two days ago. */
async function overdueScenario() {
  const t = setup();
  const ada = await signIn(t, "Ada");
  const bo = await signIn(t, "Bo");
  const toolId = await ada.mutation(api.tools.create, drill);
  const loanId = await bo.mutation(api.loans.request, {
    toolId,
    startDate: TODAY,
    endDate: TODAY,
  });
  await ada.mutation(api.loans.approve, { loanId });
  await t.run((ctx) =>
    ctx.db.patch(loanId, { startDate: "2026-11-30", endDate: "2026-12-02" }),
  );
  await flushScheduled(t);
  return { t, ada, bo, loanId };
}

const getOverdue = async (t: T) =>
  t.fetch("/n8n/overdue-loans", {
    method: "GET",
    headers: await signedHeaders(CALLBACK_SECRET, ""),
  });

async function postActivity(t: T, body: Record<string, unknown>) {
  const raw = JSON.stringify(body);
  const response = await t.fetch("/n8n/activity", {
    method: "POST",
    headers: await signedHeaders(CALLBACK_SECRET, raw),
    body: raw,
  });
  return { status: response.status, body: await response.json() };
}

describe("signature verification on n8n -> Convex endpoints", () => {
  test("rejects unsigned, mis-signed, tampered and stale requests", async () => {
    const { t, loanId } = await overdueScenario();
    const body = JSON.stringify({
      idempotencyKey: `reminder:${loanId}:${TODAY}`,
      loanId,
      kind: "reminder",
      status: "sent",
    });
    const post = (headers: Record<string, string>, raw = body) =>
      t.fetch("/n8n/activity", { method: "POST", headers, body: raw });

    expect((await t.fetch("/n8n/overdue-loans", { method: "GET" })).status).toBe(401);
    expect((await post({ "Content-Type": "application/json" })).status).toBe(401);
    // Signed with the wrong secret — including the *other direction's* secret.
    expect((await post(await signedHeaders("wrong-secret", body))).status).toBe(401);
    expect((await post(await signedHeaders(WEBHOOK_SECRET, body))).status).toBe(401);
    // Valid signature, but for a different body.
    expect(
      (
        await post(
          await signedHeaders(CALLBACK_SECRET, body),
          body.replace("sent", "failed"),
        )
      ).status,
    ).toBe(401);
    // Valid signature, replayed ten minutes later.
    expect(
      (await post(await signedHeaders(CALLBACK_SECRET, body, NOW - 10 * 60 * 1000)))
        .status,
    ).toBe(401);
    // Malformed signature header.
    expect(
      (
        await post({
          ...(await signedHeaders(CALLBACK_SECRET, body)),
          "X-LendLoop-Signature": "sha256=zz",
        })
      ).status,
    ).toBe(401);

    // None of the rejected requests wrote anything.
    expect(await t.run((ctx) => ctx.db.query("automationActivity").collect())).toEqual(
      [],
    );
    // The correctly signed one is accepted.
    expect((await post(await signedHeaders(CALLBACK_SECRET, body))).status).toBe(200);
  });

  test("fails closed when the secret is not configured", async () => {
    const { t } = await overdueScenario();
    vi.stubEnv("N8N_CALLBACK_SIGNING_SECRET", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await getOverdue(t)).status).toBe(503);
  });

  test("validates the body shape", async () => {
    const { t, loanId } = await overdueScenario();
    expect((await postActivity(t, { loanId })).status).toBe(400);
    expect(
      (
        await postActivity(t, {
          idempotencyKey: "reminder:someone-elses-loan:2026-12-04",
          loanId,
          kind: "reminder",
          status: "sent",
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await postActivity(t, {
          idempotencyKey: "reminder:nope:2026-12-04",
          loanId: "nope",
          kind: "reminder",
          status: "sent",
        })
      ).status,
    ).toBe(422);
  });
});

describe("overdue reminders", () => {
  test("lists overdue loans with only the fields a reminder needs", async () => {
    const { t, loanId } = await overdueScenario();
    const response = await getOverdue(t);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      asOf: TODAY,
      loans: [
        {
          loanId,
          idempotencyKey: `reminder:${loanId}:${TODAY}`,
          toolName: "Cordless drill",
          dueDate: "2026-12-02",
          daysOverdue: 2,
          borrower: { firstName: "Bo", email: "bo@example.com" },
        },
      ],
    });
  });

  test("does not list loans that are on time, pending, or returned", async () => {
    const { t, ada, loanId } = await overdueScenario();
    await ada.mutation(api.loans.markReturned, { loanId });
    await flushScheduled(t);
    expect((await (await getOverdue(t)).json()).loans).toEqual([]);
  });

  test("claim -> sent is idempotent: retries never create a second reminder", async () => {
    const { t, bo, loanId } = await overdueScenario();
    const base = {
      idempotencyKey: `reminder:${loanId}:${TODAY}`,
      loanId,
      kind: "reminder",
    };

    // First run claims and may send; a concurrent/duplicate run may not.
    expect((await postActivity(t, { ...base, status: "claimed" })).body).toMatchObject({
      result: "created",
      proceed: true,
    });
    expect((await postActivity(t, { ...base, status: "claimed" })).body).toMatchObject({
      result: "duplicate",
      proceed: false,
    });

    // The write-back is retried by n8n: same result, still one row.
    await postActivity(t, { ...base, status: "sent", channel: "email" });
    expect(
      (await postActivity(t, { ...base, status: "sent", channel: "email" })).body,
    ).toMatchObject({ result: "duplicate" });
    // A late "failed" cannot undo a confirmed send.
    await postActivity(t, { ...base, status: "failed", error: "late" });

    const rows = await t.run((ctx) => ctx.db.query("automationActivity").collect());
    expect(rows).toMatchObject([{ status: "sent", channel: "email" }]);
    expect(rows).toHaveLength(1);

    // Re-running the workflow the same day finds nothing left to do...
    expect((await (await getOverdue(t)).json()).loans).toEqual([]);
    expect((await postActivity(t, { ...base, status: "claimed" })).body.proceed).toBe(
      false,
    );

    // ...and the borrower sees it on the loan.
    const [loan] = await bo.query(api.loans.listMyRequests, { today: TODAY });
    expect(loan.activity).toMatchObject([{ kind: "reminder", status: "sent" }]);
  });

  test("a failed or abandoned send can be claimed again", async () => {
    const { t, loanId } = await overdueScenario();
    const base = {
      idempotencyKey: `reminder:${loanId}:${TODAY}`,
      loanId,
      kind: "reminder",
    };

    await postActivity(t, { ...base, status: "claimed" });
    await postActivity(t, { ...base, status: "failed", error: "SMTP down" });
    expect((await (await getOverdue(t)).json()).loans).toHaveLength(1);
    expect((await postActivity(t, { ...base, status: "claimed" })).body.proceed).toBe(
      true,
    );

    // Claimed but never confirmed (n8n died mid-run): blocked for a while,
    // then released so the reminder is not lost for the day.
    expect((await postActivity(t, { ...base, status: "claimed" })).body.proceed).toBe(
      false,
    );
    vi.setSystemTime(NOW + 11 * 60 * 1000);
    expect((await postActivity(t, { ...base, status: "claimed" })).body.proceed).toBe(
      true,
    );
  });

  test("notification activity must reference an event for the same loan", async () => {
    const { t, loanId } = await overdueScenario();
    const [event] = await t.run((ctx) => ctx.db.query("loanEvents").collect());
    const ok = await postActivity(t, {
      idempotencyKey: `notification:${event._id}`,
      loanId,
      kind: "notification",
      status: "sent",
    });
    expect(ok.status).toBe(200);
    const bad = await postActivity(t, {
      idempotencyKey: `notification:${loanId as unknown as Id<"loanEvents">}`,
      loanId,
      kind: "notification",
      status: "sent",
    });
    expect(bad.status).toBe(422);
  });
});

describe("error reporting", () => {
  test("records each failed n8n execution once", async () => {
    const { t } = await overdueScenario();
    const raw = JSON.stringify({
      executionId: "231",
      workflowName: "LendLoop – Overdue reminders",
      nodeName: "Send reminder",
      message: "connect ECONNREFUSED mailpit:1025",
    });
    const post = async () =>
      (
        await t.fetch("/n8n/errors", {
          method: "POST",
          headers: await signedHeaders(CALLBACK_SECRET, raw),
          body: raw,
        })
      ).json();

    expect(await post()).toEqual({ result: "created" });
    expect(await post()).toEqual({ result: "duplicate" });

    // Ids longer than what we store still de-duplicate.
    const long = JSON.stringify({
      executionId: "x".repeat(300),
      workflowName: "w",
      message: "m",
    });
    const postLong = async () =>
      (
        await t.fetch("/n8n/errors", {
          method: "POST",
          headers: await signedHeaders(CALLBACK_SECRET, long),
          body: long,
        })
      ).json();
    expect(await postLong()).toEqual({ result: "created" });
    expect(await postLong()).toEqual({ result: "duplicate" });
    expect(await t.run((ctx) => ctx.db.query("automationErrors").collect())).toHaveLength(
      2,
    );

    // The same id much later is a different execution (n8n was reset).
    vi.setSystemTime(NOW + 2 * 24 * 60 * 60 * 1000);
    expect(await post()).toEqual({ result: "created" });
  });
});
