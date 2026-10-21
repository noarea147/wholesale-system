import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "../src/lib/logger.js";
import { RealtimeGateway } from "../src/realtime/gateway.js";
import { buildTestApp, db, env, ownerWithBusiness, registerUser, resetDatabase } from "./helpers.js";

const testApp = buildTestApp();
const { http, container, pushSender } = testApp;
const push = container.jobs.push;

beforeEach(async () => {
  await resetDatabase();
  pushSender.sent.length = 0;
  pushSender.nextResult = { ok: true, invalidToken: false };
});
afterAll(() => db.$disconnect());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const deliverTo = { type: "DELIVERY", address: "12 Rue de Marseille", city: "Tunis", latitude: 36.84, longitude: 10.2 };
const EXPO_TOKEN = "ExponentPushToken[abcdefghijklmnop]";

/** A shop with one point of sale holding stock, so checkouts succeed. */
async function shop() {
  const { owner, businessId, shopSlug } = await ownerWithBusiness(testApp);
  const auth = bearer(owner.accessToken);
  const base = `/businesses/${businessId}`;
  const pos = (
    await http()
      .post(`${base}/locations`)
      .set(auth)
      .send({ type: "POINT_OF_SALE", name: "Tunis", code: "TUN", addressLine: "Rue 1", city: "Tunis", country: "TN", latitude: 36.8, longitude: 10.18 })
      .expect(201)
  ).body.data;
  const product = (
    await http()
      .post(`${base}/products`)
      .set(auth)
      .send({ name: "Oil", variants: [{ sku: "OIL", name: "1 L", price: 45_000 }] })
      .expect(201)
  ).body.data;
  await http().patch(`${base}/products/${product.id}`).set(auth).send({ status: "ACTIVE" }).expect(200);
  const variantId = product.variants[0].id as string;
  await http().post(`${base}/locations/${pos.id}/stock/receipts`).set(auth).send({ lines: [{ variantId, quantity: 50 }] }).expect(204);

  const order = async (token?: string) => {
    const req = http().post(`/shops/${shopSlug}/checkout`).set("Idempotency-Key", randomUUID());
    if (token) req.set(bearer(token));
    const res = await req.send({ contact: { name: "Amira", phone: "+216 20 123 456" }, lines: [{ variantId, quantity: 1 }], fulfilment: deliverTo }).expect(201);
    return res.body.data.order.id as string;
  };
  return { owner, auth, base, shopSlug, order };
}

describe("inbox", () => {
  it("lists my notifications with an unread count and marks them read", async () => {
    const s = await shop();
    await s.order();
    await s.order();
    const me = bearer(s.owner.accessToken);

    const list = await http().get("/me/notifications").set(me).expect(200);
    expect(list.body.meta.unread).toBe(2);
    expect(list.body.data[0]).toMatchObject({ type: "ORDER_ASSIGNED", title: "New order #2", read: false });

    await http().post(`/me/notifications/${list.body.data[0].id}/read`).set(me).expect(204);
    expect((await http().get("/me/notifications?unreadOnly=true").set(me).expect(200)).body.data).toHaveLength(1);

    await http().post("/me/notifications/read-all").set(me).expect(204);
    expect((await http().get("/me/notifications").set(me).expect(200)).body.meta.unread).toBe(0);
  });

  it("nobody can read or mark someone else's notifications", async () => {
    const s = await shop();
    await s.order();
    const stranger = await registerUser(http);
    const mine = (await http().get("/me/notifications").set(bearer(s.owner.accessToken)).expect(200)).body.data;

    expect((await http().get("/me/notifications").set(bearer(stranger.accessToken)).expect(200)).body.data).toEqual([]);
    await http().post(`/me/notifications/${mine[0].id}/read`).set(bearer(stranger.accessToken)).expect(404);
  });

  it("signed-in customers hear about the shop's changes, not about their own actions", async () => {
    const s = await shop();
    const buyer = await registerUser(http);
    const first = await s.order(buyer.accessToken);
    await http().post(`${s.base}/orders/${first}/confirm`).set(s.auth).send({}).expect(200);

    const second = await s.order(buyer.accessToken);
    await http().post(`/me/orders/${second}/cancel`).set(bearer(buyer.accessToken)).send({}).expect(200);

    const inbox = (await http().get("/me/notifications").set(bearer(buyer.accessToken)).expect(200)).body.data;
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ type: "ORDER_STATUS_CHANGED", body: "Your order has been confirmed" });
  });
});

describe("push delivery", () => {
  it("sends to registered devices and marks the notification sent", async () => {
    const s = await shop();
    await http().post("/me/push-devices").set(bearer(s.owner.accessToken)).send({ token: EXPO_TOKEN, platform: "android" }).expect(204);
    await s.order();

    expect(await push.deliverDue()).toBe(1);
    expect(pushSender.sent).toMatchObject([{ to: EXPO_TOKEN, title: "New order #1" }]);
    expect((await db.notification.findFirstOrThrow()).pushStatus).toBe("SENT");
    expect(await push.deliverDue()).toBe(0); // nothing sent twice
  });

  it("skips users without a device", async () => {
    const s = await shop();
    await s.order();
    await push.deliverDue();
    expect((await db.notification.findFirstOrThrow()).pushStatus).toBe("SKIPPED");
  });

  it("retries with backoff when the push service is down, then gives up", async () => {
    const s = await shop();
    await http().post("/me/push-devices").set(bearer(s.owner.accessToken)).send({ token: EXPO_TOKEN, platform: "ios" }).expect(204);
    await s.order();
    pushSender.nextResult = "THROW";

    let now = new Date();
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect(await push.deliverDue(now)).toBe(1);
      const n = await db.notification.findFirstOrThrow();
      expect(n.pushAttempts).toBe(attempt);
      if (attempt < 5) {
        expect(n.pushStatus).toBe("PENDING");
        expect(await push.deliverDue(now)).toBe(0); // backing off
        now = new Date(n.nextPushAt.getTime() + 1);
      } else {
        expect(n.pushStatus).toBe("FAILED");
      }
    }
  });

  it("forgets devices whose app was uninstalled", async () => {
    const s = await shop();
    await http().post("/me/push-devices").set(bearer(s.owner.accessToken)).send({ token: EXPO_TOKEN, platform: "ios" }).expect(204);
    await s.order();
    pushSender.nextResult = { ok: false, invalidToken: true };

    await push.deliverDue();
    expect(await db.pushDevice.count()).toBe(0);
  });

  it("a device token follows whoever registered it last, and only Expo tokens are accepted", async () => {
    const a = await registerUser(http);
    const b = await registerUser(http);
    await http().post("/me/push-devices").set(bearer(a.accessToken)).send({ token: EXPO_TOKEN, platform: "ios" }).expect(204);
    await http().post("/me/push-devices").set(bearer(b.accessToken)).send({ token: EXPO_TOKEN, platform: "ios" }).expect(204);
    expect((await db.pushDevice.findUniqueOrThrow({ where: { token: EXPO_TOKEN } })).userId).toBe(b.userId);

    await http().post("/me/push-devices").set(bearer(a.accessToken)).send({ token: "not-a-token", platform: "ios" }).expect(400);
    await http().delete("/me/push-devices").set(bearer(a.accessToken)).send({ token: EXPO_TOKEN }).expect(204);
    expect(await db.pushDevice.count()).toBe(1); // a cannot remove b's device
  });
});

describe("realtime", () => {
  let server: Server;
  let gateway: RealtimeGateway;
  let url: string;
  const sockets: Socket[] = [];

  beforeEach(async () => {
    server = createServer(testApp.app);
    gateway = new RealtimeGateway(server, {
      databaseUrl: env.DATABASE_URL,
      corsOrigins: env.CORS_ORIGINS,
      logger: createLogger(env),
      ...container.realtime,
    });
    await gateway.start();
    await new Promise<void>((resolve) => server.listen(0, resolve));
    url = `http://localhost:${(server.address() as AddressInfo).port}`;
    return async () => {
      sockets.splice(0).forEach((socket) => socket.close());
      await gateway.stop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    };
  });

  function open(token?: string): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const socket = connect(url, { auth: token ? { token } : {}, transports: ["websocket"], reconnection: false });
      sockets.push(socket);
      socket.on("connect", () => resolve(socket));
      socket.on("connect_error", (error) => reject(error));
    });
  }

  function nextNotification(socket: Socket, timeoutMs = 3000): Promise<{ type: string; title: string } | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), timeoutMs);
      socket.once("notification", (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  }

  it("refuses sockets without a valid token", async () => {
    await expect(open()).rejects.toThrow("UNAUTHORIZED");
    await expect(open("garbage")).rejects.toThrow("UNAUTHORIZED");
  });

  it("pushes a new order to the shop's people only — no broadcast", async () => {
    const s = await shop();
    const stranger = await registerUser(http);
    const ownerSocket = await open(s.owner.accessToken);
    const strangerSocket = await open(stranger.accessToken);

    const [forOwner, forStranger] = await Promise.all([
      nextNotification(ownerSocket),
      nextNotification(strangerSocket, 1500),
      s.order(),
    ]);
    expect(forOwner).toMatchObject({ type: "ORDER_ASSIGNED", title: "New order #1" });
    expect(forStranger).toBeNull();
  });

  it("a socket stops being accepted once its session is logged out", async () => {
    const user = await registerUser(http);
    await http().post("/auth/logout").send({ refreshToken: user.refreshToken }).expect(204);
    await expect(open(user.accessToken)).rejects.toThrow("UNAUTHORIZED");
  });
});
