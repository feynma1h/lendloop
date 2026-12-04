import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import {
  drill,
  flushScheduled,
  makeAdmin,
  setup,
  signIn,
  withCode,
} from "./testing.helpers";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("authentication", () => {
  test("signed-out callers can only read the public list", async () => {
    const t = setup();
    const ada = await signIn(t, "Ada");
    await ada.mutation(api.tools.create, drill);

    const publicList = await t.query(api.tools.listPublic, {});
    expect(publicList).toHaveLength(1);
    // Data minimisation: exactly these fields, nothing about the owner.
    expect(Object.keys(publicList[0]).sort()).toEqual(["_id", "category", "name"]);

    await expect(t.query(api.tools.list, {})).rejects.toMatchObject(
      withCode("UNAUTHENTICATED"),
    );
    await expect(t.mutation(api.tools.create, drill)).rejects.toMatchObject(
      withCode("UNAUTHENTICATED"),
    );
    await expect(t.query(api.loans.listIncoming, {})).rejects.toMatchObject(
      withCode("UNAUTHENTICATED"),
    );
  });

  test("the signed-in list never exposes owner email or ids", async () => {
    const t = setup();
    const ada = await signIn(t, "Ada");
    await ada.mutation(api.tools.create, drill);
    const bo = await signIn(t, "Bo");

    const [tool] = await bo.query(api.tools.list, {});
    expect(tool.ownerName).toBe("Ada");
    expect(JSON.stringify(tool)).not.toContain("ada@example.com");
    expect(tool).not.toHaveProperty("ownerId");
  });

  test("storing a user cannot be used to escalate privileges", async () => {
    const t = setup();
    const ada = await signIn(t, "Ada");
    await makeAdmin(t, "Ada");
    await ada.mutation(api.users.store, {}); // a later sign-in keeps the role
    expect((await ada.query(api.users.me, {}))?.role).toBe("admin");

    const bo = await signIn(t, "Bo");
    expect(await bo.query(api.users.me, {})).toMatchObject({
      role: "user",
      isTrustedLender: false,
    });
  });
});

describe("profile data", () => {
  test("stores a first name and a verified email only", async () => {
    const t = setup();
    const session = t.withIdentity({
      tokenIdentifier: "https://test.clerk.accounts.dev|mallory",
      name: "Mallory Example",
      email: "Victim@Example.com",
      emailVerified: false,
      pictureUrl: "https://img.example/mallory.png",
      phoneNumber: "+15550100",
    });
    await session.mutation(api.users.store, {});

    const [user] = await t.run((ctx) => ctx.db.query("users").collect());
    expect(Object.keys(user).sort()).toEqual(
      [
        "_creationTime",
        "_id",
        "isTrustedLender",
        "name",
        "role",
        "tokenIdentifier",
      ].sort(),
    );
    expect(user.name).toBe("Mallory");
  });
});

describe("listings", () => {
  test("only the owner can edit; owner or admin can remove", async () => {
    const t = setup();
    const ada = await signIn(t, "Ada");
    const bo = await signIn(t, "Bo");
    const root = await signIn(t, "Root");
    await makeAdmin(t, "Root");
    const toolId = await ada.mutation(api.tools.create, drill);

    await expect(
      bo.mutation(api.tools.update, { toolId, ...drill, name: "Mine now" }),
    ).rejects.toMatchObject(withCode("FORBIDDEN"));
    await expect(bo.mutation(api.tools.remove, { toolId })).rejects.toMatchObject(
      withCode("FORBIDDEN"),
    );
    // Admin may remove any listing, but is not allowed to edit it.
    await expect(
      root.mutation(api.tools.update, { toolId, ...drill, name: "Edited" }),
    ).rejects.toMatchObject(withCode("FORBIDDEN"));

    await ada.mutation(api.tools.update, { toolId, ...drill, name: "Drill (18V)" });
    await root.mutation(api.tools.remove, { toolId });

    expect(await t.query(api.tools.listPublic, {})).toEqual([]);
    const audit = await t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audit).toMatchObject([{ action: "tool.removed_by_admin", targetId: toolId }]);
  });

  test("input is validated on the server", async () => {
    const t = setup();
    const ada = await signIn(t, "Ada");
    await expect(
      ada.mutation(api.tools.create, { ...drill, name: "   " }),
    ).rejects.toMatchObject(withCode("INVALID_INPUT"));
    await expect(
      ada.mutation(api.tools.create, { ...drill, description: "x".repeat(501) }),
    ).rejects.toMatchObject(withCode("INVALID_INPUT"));
  });
});

describe("loans", () => {
  test("only the lender decides and marks returned; only the borrower cancels", async () => {
    const t = setup();
    const ada = await signIn(t, "Ada"); // lender
    const bo = await signIn(t, "Bo"); // borrower
    const eve = await signIn(t, "Eve"); // bystander
    const root = await signIn(t, "Root");
    await makeAdmin(t, "Root");
    const toolId = await ada.mutation(api.tools.create, drill);
    const loanId = await bo.mutation(api.loans.request, {
      toolId,
      startDate: "2026-12-05",
      endDate: "2026-12-07",
    });

    for (const outsider of [bo, eve, root]) {
      await expect(
        outsider.mutation(api.loans.approve, { loanId }),
      ).rejects.toMatchObject(withCode("FORBIDDEN"));
      await expect(
        outsider.mutation(api.loans.decline, { loanId }),
      ).rejects.toMatchObject(withCode("FORBIDDEN"));
    }
    for (const outsider of [ada, eve, root]) {
      await expect(outsider.mutation(api.loans.cancel, { loanId })).rejects.toMatchObject(
        withCode("FORBIDDEN"),
      );
    }

    await ada.mutation(api.loans.approve, { loanId });
    for (const outsider of [bo, eve, root]) {
      await expect(
        outsider.mutation(api.loans.markReturned, { loanId }),
      ).rejects.toMatchObject(withCode("FORBIDDEN"));
    }
    await ada.mutation(api.loans.markReturned, { loanId });

    // A bystander sees none of it.
    expect(await eve.query(api.loans.listMyRequests, {})).toEqual([]);
    expect(await eve.query(api.loans.listIncoming, {})).toEqual([]);
    await flushScheduled(t);
  });
});

describe("admin", () => {
  test("admin functions reject ordinary users", async () => {
    const t = setup();
    const bo = await signIn(t, "Bo");
    const me = await bo.query(api.users.me, {});

    await expect(bo.query(api.admin.listLoans, {})).rejects.toMatchObject(
      withCode("FORBIDDEN"),
    );
    await expect(bo.query(api.admin.listUsers, {})).rejects.toMatchObject(
      withCode("FORBIDDEN"),
    );
    await expect(bo.query(api.admin.automationHealth, {})).rejects.toMatchObject(
      withCode("FORBIDDEN"),
    );
    await expect(
      bo.mutation(api.admin.setTrustedLender, { userId: me!._id, trusted: true }),
    ).rejects.toMatchObject(withCode("FORBIDDEN"));

    const ada = await signIn(t, "Ada");
    const toolId = await ada.mutation(api.tools.create, drill);
    await bo.mutation(api.loans.request, {
      toolId,
      startDate: "2026-12-05",
      endDate: "2026-12-06",
    });
    const [event] = await t.run((ctx) => ctx.db.query("loanEvents").collect());
    await expect(
      bo.mutation(api.admin.retryEvent, { eventId: event._id }),
    ).rejects.toMatchObject(withCode("FORBIDDEN"));
    await flushScheduled(t);
  });

  test("admin can view all loans and grant Trusted Lender (audited)", async () => {
    const t = setup();
    const ada = await signIn(t, "Ada");
    const bo = await signIn(t, "Bo");
    const root = await signIn(t, "Root");
    await makeAdmin(t, "Root");
    const toolId = await ada.mutation(api.tools.create, drill);
    await bo.mutation(api.loans.request, {
      toolId,
      startDate: "2026-12-05",
      endDate: "2026-12-06",
      note: "private note for the lender",
    });

    const loans = await root.query(api.admin.listLoans, {});
    expect(loans).toMatchObject([{ lenderName: "Ada", borrowerName: "Bo", note: null }]);

    const users = await root.query(api.admin.listUsers, {});
    const adaRow = users.find((user) => user.name === "Ada")!;
    expect(adaRow.maskedEmail).toBe("a***@example.com");

    await root.mutation(api.admin.setTrustedLender, {
      userId: adaRow._id,
      trusted: true,
    });
    expect((await ada.query(api.users.me, {}))?.isTrustedLender).toBe(true);
    const audit = await t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audit).toMatchObject([{ action: "user.trusted_lender_granted" }]);
    await flushScheduled(t);
  });

  test("setRole is internal and audited", async () => {
    const t = setup();
    await signIn(t, "Ada");
    await t.mutation(internal.users.setRole, { email: "ADA@example.com", role: "admin" });
    const users = await t.run((ctx) => ctx.db.query("users").collect());
    expect(users[0].role).toBe("admin");
    // By document id too, for users whose token carried no email.
    await t.mutation(internal.users.setRole, { userId: users[0]._id, role: "user" });
    const audit = await t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audit.map((row) => row.detail)).toEqual([
      "user -> admin (via deployment credentials)",
      "admin -> user (via deployment credentials)",
    ]);
    // Not part of the public API surface:
    expect(api.users).not.toHaveProperty("setRole");
  });
});
