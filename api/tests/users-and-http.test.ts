import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, registerUser, resetDatabase } from "./helpers.js";

const { http } = buildTestApp();

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

describe("PATCH /users/me", () => {
  it("updates allowed fields", async () => {
    const { accessToken } = await registerUser(http);
    const res = await http()
      .patch("/users/me")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ fullName: "New Name", phone: "+216 20 123 456" })
      .expect(200);
    expect(res.body.data).toMatchObject({ fullName: "New Name", phone: "+216 20 123 456" });
  });

  it.each([
    [{ platformRole: "ADMIN" }],
    [{ email: "other@example.com" }],
    [{ passwordHash: "x" }],
    [{ status: "ACTIVE" }],
    [{ emailVerifiedAt: new Date().toISOString() }],
  ])("refuses protected field %j", async (body) => {
    const { accessToken, userId } = await registerUser(http);
    await http().patch("/users/me").set("Authorization", `Bearer ${accessToken}`).send(body).expect(400);

    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.platformRole).toBe("USER");
    expect(user.emailVerifiedAt).toBeNull();
  });
});

describe("HTTP edge cases", () => {
  it("returns 400 for malformed JSON", async () => {
    const res = await http().post("/auth/login").set("Content-Type", "application/json").send("{bad").expect(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });

  it("returns 404 in the standard envelope for unknown routes", async () => {
    const res = await http().get("/nope").expect(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("echoes a request id on every response", async () => {
    const res = await http().get("/health").expect(200);
    expect(res.headers["x-request-id"]).toBeTypeOf("string");
  });

  it("does not advertise the framework", async () => {
    const res = await http().get("/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
