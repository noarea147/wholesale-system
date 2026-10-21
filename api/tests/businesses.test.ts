import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { memberPolicy } from "../src/modules/businesses/member-roles.js";
import { slugify } from "../src/lib/slug.js";
import { buildTestApp, db, registerUser, registerVerifiedUser, resetDatabase, addMember } from "./helpers.js";

const testApp = buildTestApp();
const { http } = testApp;

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function createBusiness(token: string, name = "Café Tunis") {
  const res = await http().post("/businesses").set(bearer(token)).send({ name, currency: "tnd" }).expect(201);
  return res.body.data as { id: string; slug: string };
}

/** Owner + a business + one extra user added with `role`. */
async function businessWithMember(role: "OWNER" | "MANAGER" | "STAFF") {
  const owner = await registerVerifiedUser(testApp);
  const member = await registerVerifiedUser(testApp);
  const business = await createBusiness(owner.accessToken);
  await addMember(testApp, bearer(owner.accessToken), business.id, member, role);
  return { owner, member, business };
}

describe("creating a business", () => {
  it("requires a verified email", async () => {
    const user = await registerUser(http);
    const res = await http()
      .post("/businesses")
      .set(bearer(user.accessToken))
      .send({ name: "Shop", currency: "TND" })
      .expect(403);
    expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("makes the creator the owner and normalises the currency", async () => {
    const owner = await registerVerifiedUser(testApp);
    const res = await http()
      .post("/businesses")
      .set(bearer(owner.accessToken))
      .send({ name: "Café Tunis", currency: "tnd" })
      .expect(201);
    expect(res.body.data).toMatchObject({ slug: "cafe-tunis", currency: "TND", myRole: "OWNER" });
  });

  it("gives duplicate names distinct slugs", async () => {
    const owner = await registerVerifiedUser(testApp);
    const first = await createBusiness(owner.accessToken, "Same Name");
    const second = await createBusiness(owner.accessToken, "Same Name");
    expect(first.slug).toBe("same-name");
    expect(second.slug).not.toBe(first.slug);
  });

  it("rejects unknown currencies", async () => {
    const owner = await registerVerifiedUser(testApp);
    await http().post("/businesses").set(bearer(owner.accessToken)).send({ name: "Shop", currency: "XXQ" }).expect(400);
  });
});

describe("tenant isolation", () => {
  it("hides a business from non-members with a 404", async () => {
    const owner = await registerVerifiedUser(testApp);
    const stranger = await registerVerifiedUser(testApp);
    const business = await createBusiness(owner.accessToken);

    await http().get(`/businesses/${business.id}`).set(bearer(stranger.accessToken)).expect(404);
    await http().get(`/businesses/${business.id}/members`).set(bearer(stranger.accessToken)).expect(404);
  });

  it("lists only my businesses", async () => {
    const a = await registerVerifiedUser(testApp);
    const b = await registerVerifiedUser(testApp);
    await createBusiness(a.accessToken, "A shop");
    await createBusiness(b.accessToken, "B shop");

    const res = await http().get("/businesses").set(bearer(a.accessToken)).expect(200);
    expect(res.body.data.map((x: { name: string }) => x.name)).toEqual(["A shop"]);
  });

  it("locks members out of a suspended business", async () => {
    const owner = await registerVerifiedUser(testApp);
    const business = await createBusiness(owner.accessToken);
    await db.business.update({ where: { id: business.id }, data: { status: "SUSPENDED" } });
    await http().get(`/businesses/${business.id}`).set(bearer(owner.accessToken)).expect(404);
  });
});

describe("the public shop directory", () => {
  it("lists active shops by name and address only, searchable and paged", async () => {
    const owner = await registerVerifiedUser(testApp);
    await createBusiness(owner.accessToken, "Huiles du Sud");
    await createBusiness(owner.accessToken, "Garage Nord");
    const hidden = await createBusiness(owner.accessToken, "Huiles Fermées");
    await db.business.update({ where: { id: hidden.id }, data: { status: "SUSPENDED" } });

    const all = await http().get("/shops").expect(200);
    expect(all.body.data.map((s: { name: string }) => s.name).sort()).toEqual(["Garage Nord", "Huiles du Sud"]);
    expect(Object.keys(all.body.data[0]).sort()).toEqual(["name", "slug"]);
    expect((await http().get("/shops?q=huiles").expect(200)).body.data).toEqual([{ name: "Huiles du Sud", slug: expect.any(String) }]);

    const first = await http().get("/shops?limit=1").expect(200);
    expect(first.body.data).toHaveLength(1);
    const second = await http().get(`/shops?limit=1&cursor=${first.body.meta.nextCursor}`).expect(200);
    expect(second.body.data[0].slug).not.toBe(first.body.data[0].slug);
  });
});

describe("member management", () => {
  it("staff cannot invite members", async () => {
    const { member, business } = await businessWithMember("STAFF");
    const someone = await registerVerifiedUser(testApp);
    await http()
      .post(`/businesses/${business.id}/invitations`)
      .set(bearer(member.accessToken))
      .send({ email: someone.email, role: "STAFF" })
      .expect(403);
  });

  it("managers can invite staff but not managers", async () => {
    const { member: manager, business } = await businessWithMember("MANAGER");
    const a = await registerVerifiedUser(testApp);
    const b = await registerVerifiedUser(testApp);
    const url = `/businesses/${business.id}/invitations`;

    await http().post(url).set(bearer(manager.accessToken)).send({ email: a.email, role: "STAFF" }).expect(201);
    await http().post(url).set(bearer(manager.accessToken)).send({ email: b.email, role: "MANAGER" }).expect(403);
  });

  it("rejects inviting someone who is already a member", async () => {
    const { owner, member, business } = await businessWithMember("STAFF");
    const res = await http()
      .post(`/businesses/${business.id}/invitations`)
      .set(bearer(owner.accessToken))
      .send({ email: member.email, role: "STAFF" })
      .expect(409);
    expect(res.body.error.code).toBe("ALREADY_MEMBER");
  });

  it("staff can leave but cannot remove others", async () => {
    const { owner, member, business } = await businessWithMember("STAFF");
    await http()
      .delete(`/businesses/${business.id}/members/${owner.userId}`)
      .set(bearer(member.accessToken))
      .expect(403);
    await http()
      .delete(`/businesses/${business.id}/members/${member.userId}`)
      .set(bearer(member.accessToken))
      .expect(204);
    await http().get(`/businesses/${business.id}`).set(bearer(member.accessToken)).expect(404);
  });

  it("never leaves a business without an owner", async () => {
    const owner = await registerVerifiedUser(testApp);
    const business = await createBusiness(owner.accessToken);
    const base = `/businesses/${business.id}/members/${owner.userId}`;

    const leave = await http().delete(base).set(bearer(owner.accessToken)).expect(422);
    expect(leave.body.error.code).toBe("LAST_OWNER");
    await http().patch(base).set(bearer(owner.accessToken)).send({ role: "STAFF" }).expect(422);
  });

  it("allows handing over ownership, then the old owner can step down", async () => {
    const { owner, member, business } = await businessWithMember("MANAGER");
    const url = (id: string) => `/businesses/${business.id}/members/${id}`;

    await http().patch(url(member.userId)).set(bearer(owner.accessToken)).send({ role: "OWNER" }).expect(200);
    await http().patch(url(owner.userId)).set(bearer(owner.accessToken)).send({ role: "STAFF" }).expect(200);

    const members = await http().get(`/businesses/${business.id}/members`).set(bearer(member.accessToken)).expect(200);
    const roles = Object.fromEntries(members.body.data.map((m: { userId: string; role: string }) => [m.userId, m.role]));
    expect(roles).toEqual({ [owner.userId]: "STAFF", [member.userId]: "OWNER" });
  });

  it("two owners demoting each other at the same time cannot both succeed", async () => {
    const { owner, member, business } = await businessWithMember("OWNER");
    const url = (id: string) => `/businesses/${business.id}/members/${id}`;

    const results = await Promise.all([
      http().patch(url(member.userId)).set(bearer(owner.accessToken)).send({ role: "STAFF" }),
      http().patch(url(owner.userId)).set(bearer(member.accessToken)).send({ role: "STAFF" }),
    ]);

    const owners = await db.membership.count({ where: { businessId: business.id, role: "OWNER" } });
    expect(owners).toBe(1);
    // The loser is refused either as "last owner" (422) or, if already demoted, as no longer allowed (403).
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect([403, 422]).toContain(statuses[1]);
  });

  it("a demoted owner cannot keep acting on their old role", async () => {
    const { owner, member, business } = await businessWithMember("OWNER");
    const someone = await registerVerifiedUser(testApp);

    await http()
      .patch(`/businesses/${business.id}/members/${member.userId}`)
      .set(bearer(owner.accessToken))
      .send({ role: "STAFF" })
      .expect(200);

    await http()
      .post(`/businesses/${business.id}/invitations`)
      .set(bearer(member.accessToken))
      .send({ email: someone.email, role: "OWNER" })
      .expect(403);
  });
});

describe("member policy", () => {
  it("encodes who can manage whom", () => {
    expect(memberPolicy.canAssign("OWNER", "OWNER")).toBe(true);
    expect(memberPolicy.canAssign("MANAGER", "STAFF")).toBe(true);
    expect(memberPolicy.canAssign("MANAGER", "MANAGER")).toBe(false);
    expect(memberPolicy.canAssign("STAFF", "STAFF")).toBe(false);
    expect(memberPolicy.canRemove("MANAGER", "OWNER", false)).toBe(false);
    expect(memberPolicy.canRemove("STAFF", "OWNER", true)).toBe(true);
  });

  it("slugifies names safely", () => {
    expect(slugify("  Épicerie  d'Été !! ")).toBe("epicerie-d-ete");
    expect(slugify("!!!", "business")).toBe("business");
  });
});
