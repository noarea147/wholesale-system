import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, db, ownerWithBusiness, PASSWORD, registerUser, registerVerifiedUser, resetDatabase, uniqueEmail } from "./helpers.js";

const testApp = buildTestApp();
const { http, mailer } = testApp;

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function setup() {
  const { owner, businessId } = await ownerWithBusiness(testApp);
  return { owner, businessId, auth: bearer(owner.accessToken), url: `/businesses/${businessId}/invitations` };
}

describe("inviting", () => {
  it("someone without an account can sign up and accept; that verifies their email", async () => {
    const s = await setup();
    const email = uniqueEmail("newhire");
    await http().post(s.url).set(s.auth).send({ email, role: "STAFF" }).expect(201);
    const token = mailer.lastTokenFor(email);
    expect(mailer.sent.at(-1)!.subject).toMatch(/invited you to Shop/);

    const preview = await http().get(`/invitations/preview?token=${token}`).expect(200);
    expect(preview.body.data).toMatchObject({ role: "STAFF", email });

    const newcomer = await registerUser(http, { email });
    const accepted = await http().post("/invitations/accept").set(bearer(newcomer.accessToken)).send({ token }).expect(200);
    expect(accepted.body.data).toMatchObject({ id: s.businessId, myRole: "STAFF" });

    const me = await http().get("/users/me").set(bearer(newcomer.accessToken)).expect(200);
    expect(me.body.data.emailVerified).toBe(true);
    await http().get(`/businesses/${s.businessId}`).set(bearer(newcomer.accessToken)).expect(200);
  });

  it("only the invited address can accept, and only once", async () => {
    const s = await setup();
    const invitee = await registerVerifiedUser(testApp);
    const someoneElse = await registerVerifiedUser(testApp);
    await http().post(s.url).set(s.auth).send({ email: invitee.email, role: "MANAGER" }).expect(201);
    const token = mailer.lastTokenFor(invitee.email);

    const wrong = await http().post("/invitations/accept").set(bearer(someoneElse.accessToken)).send({ token }).expect(403);
    expect(wrong.body.error.code).toBe("INVITATION_EMAIL_MISMATCH");

    await http().post("/invitations/accept").set(bearer(invitee.accessToken)).send({ token }).expect(200);
    await http().post("/invitations/accept").set(bearer(invitee.accessToken)).send({ token }).expect(400);
  });

  it("resending replaces the previous link; revoking kills it", async () => {
    const s = await setup();
    const invitee = await registerVerifiedUser(testApp);
    await http().post(s.url).set(s.auth).send({ email: invitee.email, role: "STAFF" }).expect(201);
    const first = mailer.lastTokenFor(invitee.email);
    const second = (await http().post(s.url).set(s.auth).send({ email: invitee.email, role: "STAFF" }).expect(201)).body.data;
    const secondToken = mailer.lastTokenFor(invitee.email);

    await http().post("/invitations/accept").set(bearer(invitee.accessToken)).send({ token: first }).expect(400);
    expect((await http().get(s.url).set(s.auth).expect(200)).body.data).toHaveLength(1);

    await http().delete(`${s.url}/${second.id}`).set(s.auth).expect(204);
    await http().post("/invitations/accept").set(bearer(invitee.accessToken)).send({ token: secondToken }).expect(400);
  });

  it("expired invitations cannot be used", async () => {
    const s = await setup();
    const invitee = await registerVerifiedUser(testApp);
    await http().post(s.url).set(s.auth).send({ email: invitee.email, role: "STAFF" }).expect(201);
    const token = mailer.lastTokenFor(invitee.email);
    await db.invitation.updateMany({ data: { expiresAt: new Date(0) } });

    await http().get(`/invitations/preview?token=${token}`).expect(400);
    await http().post("/invitations/accept").set(bearer(invitee.accessToken)).send({ token }).expect(400);
  });

  it("an invitation to a suspended business is void", async () => {
    const s = await setup();
    const invitee = await registerVerifiedUser(testApp);
    await http().post(s.url).set(s.auth).send({ email: invitee.email, role: "STAFF" }).expect(201);
    const token = mailer.lastTokenFor(invitee.email);
    await db.business.update({ where: { id: s.businessId }, data: { status: "SUSPENDED" } });
    await http().post("/invitations/accept").set(bearer(invitee.accessToken)).send({ token }).expect(400);
  });

  it("concurrent invitations to the same address leave exactly one open", async () => {
    const s = await setup();
    const email = uniqueEmail("race");
    await Promise.all(Array.from({ length: 5 }, () => http().post(s.url).set(s.auth).send({ email, role: "STAFF" })));
    expect(await db.invitation.count({ where: { email, acceptedAt: null, revokedAt: null } })).toBe(1);
  });

  it("there is no way to add someone without their consent", async () => {
    const s = await setup();
    const person = await registerVerifiedUser(testApp);
    await http().post(`/businesses/${s.businessId}/members`).set(s.auth).send({ email: person.email, role: "STAFF" }).expect(404);
  });

  it("is recorded in the audit log", async () => {
    const s = await setup();
    const invitee = await registerVerifiedUser(testApp);
    await http().post(s.url).set(s.auth).send({ email: invitee.email, role: "STAFF" }).expect(201);
    await http()
      .post("/invitations/accept")
      .set(bearer(invitee.accessToken))
      .send({ token: mailer.lastTokenFor(invitee.email) })
      .expect(200);

    const log = (await http().get(`/businesses/${s.businessId}/audit-log`).set(s.auth).expect(200)).body.data;
    expect(log.map((e: { action: string }) => e.action)).toEqual(["member.joined", "invitation.created"]);
    expect(log[1]).toMatchObject({ actorUserId: s.owner.userId, data: { email: invitee.email, role: "STAFF" } });
  });
});

describe("account email change", () => {
  it("requires the password, confirms from the new mailbox, signs out everywhere and warns the old address", async () => {
    const user = await registerVerifiedUser(testApp);
    const auth = bearer(user.accessToken);
    const newEmail = uniqueEmail("moved");

    await http().post("/auth/email/change").set(auth).send({ newEmail, password: "wrong-password" }).expect(400);
    await http().post("/auth/email/change").set(auth).send({ newEmail, password: PASSWORD }).expect(202);
    const token = mailer.lastTokenFor(newEmail);

    await http().post("/auth/email/change/confirm").send({ token }).expect(200);
    await http().post("/auth/email/change/confirm").send({ token }).expect(400); // single use

    await http().get("/users/me").set(auth).expect(401); // all sessions revoked
    await http().post("/auth/login").send({ email: user.email, password: PASSWORD }).expect(401);
    const login = await http().post("/auth/login").send({ email: newEmail, password: PASSWORD }).expect(200);
    expect(login.body.data.user).toMatchObject({ email: newEmail, emailVerified: true });

    const notice = mailer.sent.find((m) => m.to === user.email && /was changed/.test(m.subject));
    expect(notice?.text).toContain(newEmail);
  });

  it("refuses an address that is taken, at request and at confirmation", async () => {
    const user = await registerVerifiedUser(testApp);
    const other = await registerVerifiedUser(testApp);
    const res = await http()
      .post("/auth/email/change")
      .set(bearer(user.accessToken))
      .send({ newEmail: other.email, password: PASSWORD })
      .expect(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");

    const target = uniqueEmail("contested");
    await http().post("/auth/email/change").set(bearer(user.accessToken)).send({ newEmail: target, password: PASSWORD }).expect(202);
    const token = mailer.lastTokenFor(target);
    await registerUser(http, { email: target }); // someone grabs it in between
    await http().post("/auth/email/change/confirm").send({ token }).expect(409);
  });
});

describe("account deletion", () => {
  it("erases personal data, ends all sessions and frees the email", async () => {
    const user = await registerVerifiedUser(testApp, { fullName: "Leila Trabelsi" });
    const auth = bearer(user.accessToken);

    await http().delete("/users/me").set(auth).send({ password: "wrong-password" }).expect(400);
    await http().delete("/users/me").set(auth).send({ password: PASSWORD }).expect(204);

    await http().get("/users/me").set(auth).expect(401);
    await http().post("/auth/login").send({ email: user.email, password: PASSWORD }).expect(401);

    const row = await db.user.findUniqueOrThrow({ where: { id: user.userId } });
    expect(row).toMatchObject({ status: "DELETED", fullName: "Deleted user", phone: null });
    expect(row.email).not.toContain(user.email.split("@")[0]);
    expect(await db.session.count({ where: { userId: user.userId } })).toBe(0);

    await registerUser(http, { email: user.email }); // the address can be used again
  });

  it("a sole owner must hand over first", async () => {
    const { owner } = await ownerWithBusiness(testApp);
    const res = await http().delete("/users/me").set(bearer(owner.accessToken)).send({ password: PASSWORD }).expect(409);
    expect(res.body.error).toMatchObject({ code: "SOLE_OWNER", details: { businesses: [expect.stringMatching(/^Shop/)] } });
  });
});
