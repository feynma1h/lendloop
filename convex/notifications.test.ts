import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { verifySignature } from "./lib/hmac";
import { MAX_ATTEMPTS } from "./notifications";
import {
  drill,
  flushScheduled,
  makeAdmin,
  NOW,
  setup,
  signIn,
  WEBHOOK_SECRET,
} from "./testing.helpers";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function configureWebhook() {
  vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/lendloop/loan-events");
  vi.stubEnv("N8N_WEBHOOK_SIGNING_SECRET", WEBHOOK_SECRET);
}

async function requestDrill() {
  const t = setup();
  const ada = await signIn(t, "Ada");
  const bo = await signIn(t, "Bo");
  const toolId = await ada.mutation(api.tools.create, drill);
  await bo.mutation(api.loans.request, {
    toolId,
    startDate: "2026-12-05",
    endDate: "2026-12-07",
    note: "this note must never leave Convex",
  });
  return { t, ada, bo };
}

const events = (t: Awaited<ReturnType<typeof requestDrill>>["t"]) =>
  t.run((ctx) => ctx.db.query("loanEvents").collect());

describe("Convex -> n8n webhook", () => {
  test("sends a signed, minimal payload and marks the event delivered", async () => {
    configureWebhook();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const { t } = await requestDrill();
    await flushScheduled(t);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://n8n.test/webhook/lendloop/loan-events");
    const headers = init.headers as Record<string, string>;
    const rawBody = init.body as string;

    // The receiver can verify the signature over the exact bytes sent.
    expect(
      await verifySignature({
        secret: WEBHOOK_SECRET,
        rawBody,
        timestampHeader: headers["X-LendLoop-Timestamp"],
        signatureHeader: headers["X-LendLoop-Signature"],
        nowMs: Date.now(),
      }),
    ).toEqual({ ok: true });

    const payload = JSON.parse(rawBody);
    expect(payload).toEqual({
      eventId: expect.any(String),
      type: "request.created",
      occurredAt: expect.any(String),
      recipient: { firstName: "Ada", email: "ada@example.com" }, // the lender
      actorFirstName: "Bo",
      loan: {
        id: expect.any(String),
        toolName: "Cordless drill",
        startDate: "2026-12-05",
        endDate: "2026-12-07",
      },
    });
    // Only the recipient's address is shared; the borrower's is not.
    expect(rawBody).not.toContain("bo@example.com");
    expect(rawBody).not.toContain("never leave Convex");

    expect(await events(t)).toMatchObject([{ status: "delivered", attempts: 1 }]);
  });

  test("retries with backoff, then parks the event as failed for admins", async () => {
    configureWebhook();
    const fetchMock = vi.fn(async () => new Response("nope", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { t, ada } = await requestDrill();
    await flushScheduled(t);

    expect(fetchMock).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    expect(await events(t)).toMatchObject([
      {
        status: "failed",
        attempts: MAX_ATTEMPTS,
        lastError: expect.stringContaining("503"),
      },
    ]);

    // Visible to admins, and retryable once n8n is back.
    await makeAdmin(t, "Ada");
    const health = await ada.query(api.admin.automationHealth, {});
    expect(health.eventProblems).toMatchObject([
      { problem: "failed", type: "request.created", toolName: "Cordless drill" },
    ]);

    fetchMock.mockImplementation(async () => new Response("{}", { status: 200 }));
    await ada.mutation(api.admin.retryEvent, { eventId: health.eventProblems[0]._id });
    await flushScheduled(t);
    expect(await events(t)).toMatchObject([{ status: "delivered" }]);
  });

  test("recovers when a retry succeeds", async () => {
    configureWebhook();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED"))
      .mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const { t } = await requestDrill();
    await flushScheduled(t);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await events(t)).toMatchObject([{ status: "delivered", attempts: 2 }]);
  });

  test("is skipped (not failed) when n8n is not configured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { t, ada } = await requestDrill();
    await flushScheduled(t);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await events(t)).toMatchObject([{ status: "skipped" }]);
    expect(warn).toHaveBeenCalled();

    // Skipped is visible to admins and can be replayed once n8n is set up.
    await makeAdmin(t, "Ada");
    const health = await ada.query(api.admin.automationHealth, {});
    expect(health.eventProblems).toMatchObject([{ problem: "skipped" }]);

    configureWebhook();
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    await ada.mutation(api.admin.retryEvent, { eventId: health.eventProblems[0]._id });
    await flushScheduled(t);
    expect(await events(t)).toMatchObject([{ status: "delivered" }]);
  });

  test("a delivery that n8n never confirms, or that gets stuck, is surfaced", async () => {
    configureWebhook();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const { t, ada } = await requestDrill();
    await flushScheduled(t);
    await makeAdmin(t, "Ada");
    // Just delivered: give n8n time before calling it a problem.
    expect((await ada.query(api.admin.automationHealth, {})).eventProblems).toEqual([]);

    vi.setSystemTime(NOW + 20 * 60 * 1000);
    expect((await ada.query(api.admin.automationHealth, {})).eventProblems).toMatchObject(
      [{ problem: "unconfirmed" }],
    );

    // Simulate a delivery action that died before recording its outcome.
    const [event] = await events(t);
    await t.run((ctx) => ctx.db.patch(event._id, { status: "pending" }));
    expect((await ada.query(api.admin.automationHealth, {})).eventProblems).toMatchObject(
      [{ problem: "stuck" }],
    );
    expect(await t.mutation(internal.notifications.sweepStuck, {})).toBe(1);
    await flushScheduled(t);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await events(t)).toMatchObject([{ status: "delivered" }]);
  });
});
