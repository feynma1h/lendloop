import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { drill, flushScheduled, setup, signIn, TODAY, withCode } from "./testing.helpers";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function scenario() {
  const t = setup();
  const ada = await signIn(t, "Ada");
  const bo = await signIn(t, "Bo");
  const cy = await signIn(t, "Cy");
  const toolId = await ada.mutation(api.tools.create, drill);
  return { t, ada, bo, cy, toolId };
}

describe("requesting", () => {
  test("rejects invalid requests", async () => {
    const { ada, bo, toolId } = await scenario();
    const request = (who: typeof bo, startDate: string, endDate: string) =>
      who.mutation(api.loans.request, { toolId, startDate, endDate });

    await expect(request(ada, "2026-12-05", "2026-12-06")).rejects.toMatchObject(
      withCode("INVALID_INPUT"), // your own tool
    );
    await expect(request(bo, "2026-12-01", "2026-12-06")).rejects.toMatchObject(
      withCode("INVALID_INPUT"), // in the past
    );
    await expect(request(bo, "2026-12-08", "2026-12-06")).rejects.toMatchObject(
      withCode("INVALID_INPUT"), // ends before it starts
    );
    await expect(request(bo, "2026-12-05", "2027-02-01")).rejects.toMatchObject(
      withCode("INVALID_INPUT"), // too long
    );
    await expect(request(bo, "2026-13-45", "not-a-date")).rejects.toMatchObject(
      withCode("INVALID_INPUT"),
    );
  });

  test("one pending request per borrower per tool", async () => {
    const { t, bo, toolId } = await scenario();
    const args = { toolId, startDate: "2026-12-05", endDate: "2026-12-06" };
    await bo.mutation(api.loans.request, args);
    await expect(bo.mutation(api.loans.request, args)).rejects.toMatchObject(
      withCode("CONFLICT"),
    );
    await flushScheduled(t);
  });
});

describe("lifecycle", () => {
  test("request -> approve -> returned, with availability and events", async () => {
    const { t, ada, bo, toolId } = await scenario();
    const loanId = await bo.mutation(api.loans.request, {
      toolId,
      startDate: TODAY,
      endDate: "2026-12-06",
      note: "  Hanging shelves  ",
    });

    expect(await ada.query(api.loans.listIncoming, { today: TODAY })).toMatchObject([
      { status: "pending", borrowerName: "Bo", note: "Hanging shelves" },
    ]);
    expect((await bo.query(api.tools.list, { today: TODAY }))[0]).toMatchObject({
      hasMyPendingRequest: true,
      availability: { status: "available" },
    });

    await ada.mutation(api.loans.approve, { loanId });
    expect((await bo.query(api.tools.list, { today: TODAY }))[0].availability).toEqual({
      status: "on_loan",
      dueDate: "2026-12-06",
      isOverdue: false,
    });
    // On loan, so no longer on the public "available" board.
    expect(await t.query(api.tools.listPublic, { today: TODAY })).toEqual([]);
    // State machine: an approved request cannot be approved or declined again.
    await expect(ada.mutation(api.loans.approve, { loanId })).rejects.toMatchObject(
      withCode("CONFLICT"),
    );
    await expect(ada.mutation(api.loans.decline, { loanId })).rejects.toMatchObject(
      withCode("CONFLICT"),
    );

    // Once the due date passes it shows as overdue to both sides.
    vi.setSystemTime(Date.UTC(2026, 11, 9, 12));
    expect((await bo.query(api.loans.listMyRequests, {}))[0].isOverdue).toBe(true);
    expect((await bo.query(api.tools.list, {}))[0].availability).toMatchObject({
      status: "on_loan",
      isOverdue: true,
    });

    await ada.mutation(api.loans.markReturned, { loanId });
    expect(await t.query(api.tools.listPublic, {})).toHaveLength(1);

    // One outbox event per transition, addressed to the other party.
    const events = await t.run((ctx) => ctx.db.query("loanEvents").collect());
    expect(events.map((event) => event.type)).toEqual([
      "request.created",
      "request.approved",
      "loan.returned",
    ]);
    await flushScheduled(t);
  });

  test("approving declines overlapping requests and blocks double-booking", async () => {
    const { t, ada, bo, cy, toolId } = await scenario();
    const first = await bo.mutation(api.loans.request, {
      toolId,
      startDate: "2026-12-10",
      endDate: "2026-12-12",
    });
    await cy.mutation(api.loans.request, {
      toolId,
      startDate: "2026-12-12",
      endDate: "2026-12-14",
    });

    await ada.mutation(api.loans.approve, { loanId: first });
    expect(await cy.query(api.loans.listMyRequests, {})).toMatchObject([
      { status: "declined" },
    ]);

    // Overlapping dates are refused; adjacent dates are fine.
    await expect(
      cy.mutation(api.loans.request, {
        toolId,
        startDate: "2026-12-11",
        endDate: "2026-12-13",
      }),
    ).rejects.toMatchObject(withCode("CONFLICT"));
    await cy.mutation(api.loans.request, {
      toolId,
      startDate: "2026-12-13",
      endDate: "2026-12-14",
    });
    await flushScheduled(t);
  });

  test("an overdue tool cannot be booked until it is returned", async () => {
    const { t, ada, bo, cy, toolId } = await scenario();
    const loanId = await bo.mutation(api.loans.request, {
      toolId,
      startDate: TODAY,
      endDate: TODAY,
    });
    await ada.mutation(api.loans.approve, { loanId });

    vi.setSystemTime(Date.UTC(2026, 11, 8, 12)); // four days later, still out
    const args = { toolId, startDate: "2026-12-08", endDate: "2026-12-09" };
    await expect(cy.mutation(api.loans.request, args)).rejects.toMatchObject(
      withCode("CONFLICT"),
    );
    // Nobody knows when it is coming back, so later dates are blocked too.
    await expect(
      cy.mutation(api.loans.request, {
        toolId,
        startDate: "2026-12-20",
        endDate: "2026-12-21",
      }),
    ).rejects.toMatchObject(withCode("CONFLICT"));
    await ada.mutation(api.loans.markReturned, { loanId });
    await cy.mutation(api.loans.request, args);
    await flushScheduled(t);
  });

  test("a request whose dates have passed cannot be approved", async () => {
    const { t, ada, bo, toolId } = await scenario();
    const loanId = await bo.mutation(api.loans.request, {
      toolId,
      startDate: "2026-12-05",
      endDate: "2026-12-06",
    });
    vi.setSystemTime(Date.UTC(2026, 11, 20, 12));
    await expect(ada.mutation(api.loans.approve, { loanId })).rejects.toMatchObject(
      withCode("CONFLICT"),
    );
    await ada.mutation(api.loans.decline, { loanId });
    await flushScheduled(t);
  });

  test("an approved loan can be cancelled by either party until it starts", async () => {
    const { t, ada, bo, cy, toolId } = await scenario();
    const book = async (who: typeof bo, startDate: string, endDate: string) => {
      const loanId = await who.mutation(api.loans.request, {
        toolId,
        startDate,
        endDate,
      });
      await ada.mutation(api.loans.approve, { loanId });
      return loanId;
    };
    const byBorrower = await book(bo, "2026-12-10", "2026-12-11");
    const byLender = await book(bo, "2026-12-14", "2026-12-15");
    const started = await book(bo, TODAY, "2026-12-05");

    await expect(
      cy.mutation(api.loans.cancel, { loanId: byBorrower }),
    ).rejects.toMatchObject(withCode("FORBIDDEN"));
    await bo.mutation(api.loans.cancel, { loanId: byBorrower });
    await ada.mutation(api.loans.cancel, { loanId: byLender });
    // Already out: it has to be returned, not cancelled.
    for (const who of [ada, bo]) {
      await expect(
        who.mutation(api.loans.cancel, { loanId: started }),
      ).rejects.toMatchObject(withCode("CONFLICT"));
    }

    // The dates are free again, and the other party is told each time.
    await cy.mutation(api.loans.request, {
      toolId,
      startDate: "2026-12-10",
      endDate: "2026-12-11",
    });
    const cancelled = await t.run(async (ctx) => {
      const events = await ctx.db.query("loanEvents").collect();
      const users = await ctx.db.query("users").collect();
      return events
        .filter((event) => event.type === "loan.cancelled")
        .map((event) => users.find((user) => user._id === event.recipientId)?.name);
    });
    expect(cancelled).toEqual(["Ada", "Bo"]);
    await flushScheduled(t);
  });

  test("a caller cannot shift 'today' to change what looks available", async () => {
    const { t, ada, bo, toolId } = await scenario();
    const loanId = await bo.mutation(api.loans.request, {
      toolId,
      startDate: TODAY,
      endDate: TODAY,
    });
    await ada.mutation(api.loans.approve, { loanId });
    expect(await t.query(api.tools.listPublic, { today: "1970-01-01" })).toEqual([]);
    await flushScheduled(t);
  });

  test("removing a listing declines pending requests; owners cannot remove a lent tool", async () => {
    const { t, ada, bo, cy, toolId } = await scenario();
    const approved = await bo.mutation(api.loans.request, {
      toolId,
      startDate: TODAY,
      endDate: "2026-12-05",
    });
    await ada.mutation(api.loans.approve, { loanId: approved });
    await cy.mutation(api.loans.request, {
      toolId,
      startDate: "2026-12-20",
      endDate: "2026-12-21",
    });

    await expect(ada.mutation(api.tools.remove, { toolId })).rejects.toMatchObject(
      withCode("CONFLICT"),
    );
    await ada.mutation(api.loans.markReturned, { loanId: approved });
    await ada.mutation(api.tools.remove, { toolId });

    expect(await cy.query(api.loans.listMyRequests, {})).toMatchObject([
      { status: "declined" },
    ]);
    await expect(
      bo.mutation(api.loans.request, { toolId, startDate: TODAY, endDate: TODAY }),
    ).rejects.toMatchObject(withCode("NOT_FOUND"));
    await flushScheduled(t);
  });
});
