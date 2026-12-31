import crypto from "node:crypto";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { getStoredJson, setStoredJson } from "./server-settings";

type VapidKeys = {
  publicKey: string; // base64url uncompressed P-256 point (65 bytes)
  privateKey: string; // base64url scalar d
};

export type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function getVapidKeys(): VapidKeys {
  const stored = getStoredJson<VapidKeys | null>("push_vapid", null);
  if (stored && stored.publicKey && stored.privateKey) return stored;
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const keys: VapidKeys = {
    publicKey: ecdh.getPublicKey().toString("base64url"),
    privateKey: ecdh.getPrivateKey().toString("base64url"),
  };
  setStoredJson("push_vapid", keys);
  return keys;
}

export function getVapidPublicKey(): string {
  return getVapidKeys().publicKey;
}

function privateKeyObject(keys: VapidKeys): crypto.KeyObject {
  const pub = Buffer.from(keys.publicKey, "base64url");
  const x = pub.subarray(1, 33).toString("base64url");
  const y = pub.subarray(33, 65).toString("base64url");
  return crypto.createPrivateKey({
    key: { kty: "EC", crv: "P-256", x, y, d: keys.privateKey },
    format: "jwk",
  });
}

function createVapidAuth(endpoint: string): string {
  const keys = getVapidKeys();
  const url = new URL(endpoint);
  const header = b64url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const payload = b64url(
    JSON.stringify({
      aud: url.origin,
      exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
      sub: "mailto:admin@kibon.local",
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signature = crypto.sign("sha256", Buffer.from(signingInput), {
    key: privateKeyObject(keys),
    dsaEncoding: "ieee-p1363",
  });
  const jwt = `${signingInput}.${signature.toString("base64url")}`;
  return `vapid t=${jwt}, k=${keys.publicKey}`;
}

export type EncryptedPush = {
  body: Buffer;
  salt: Buffer;
  serverPublicKey: Buffer;
  cek: Buffer;
  nonce: Buffer;
};

/** RFC 8291 aes128gcm encryption (single record). Exported for unit tests. */
export function encryptPushPayload(
  plaintext: string,
  p256dhBase64Url: string,
  authBase64Url: string,
): EncryptedPush {
  const uaPublic = Buffer.from(p256dhBase64Url, "base64url");
  const authSecret = Buffer.from(authBase64Url, "base64url");
  if (uaPublic.length !== 65) throw new Error("잘못된 p256dh 키입니다.");
  if (authSecret.length !== 16) throw new Error("잘못된 auth 키입니다.");

  const ephemeral = crypto.createECDH("prime256v1");
  ephemeral.generateKeys();
  const asPublic = ephemeral.getPublicKey();
  const sharedSecret = ephemeral.computeSecret(uaPublic);

  const authInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", sharedSecret, authSecret, authInfo, 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const padded = Buffer.concat([Buffer.from(plaintext, "utf8"), Buffer.from([2])]);
  const ciphertext = Buffer.concat([cipher.update(padded), cipher.final()]);
  const tag = cipher.getAuthTag();

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  const header = Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic]);
  return {
    body: Buffer.concat([header, ciphertext, tag]),
    salt,
    serverPublicKey: asPublic,
    cek,
    nonce,
  };
}

export async function subscribePush(subscription: PushSubscriptionInput, userAgent?: string | null): Promise<void> {
  const endpoint = String(subscription?.endpoint ?? "").trim();
  const p256dh = String(subscription?.keys?.p256dh ?? "").trim();
  const auth = String(subscription?.keys?.auth ?? "").trim();
  if (!endpoint || !/^https?:\/\//i.test(endpoint)) throw new Error("잘못된 push endpoint입니다.");
  if (!p256dh || !auth) throw new Error("push 키가 없습니다.");
  try {
    if (Buffer.from(p256dh, "base64url").length !== 65) throw new Error("p256dh");
    if (Buffer.from(auth, "base64url").length !== 16) throw new Error("auth");
  } catch {
    throw new Error("push 키 형식이 올바르지 않습니다.");
  }

  const existing = db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.endpoint, endpoint)).get();
  if (existing) {
    db.update(schema.pushSubscriptions)
      .set({ p256dh, auth, userAgent: userAgent ?? existing.userAgent })
      .where(eq(schema.pushSubscriptions.endpoint, endpoint))
      .run();
    return;
  }
  db.insert(schema.pushSubscriptions)
    .values({
      id: randomUUID(),
      endpoint,
      p256dh,
      auth,
      userAgent: userAgent ?? null,
      createdAt: new Date(),
    })
    .run();
}

export function unsubscribePush(endpoint: string): boolean {
  const existing = db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.endpoint, endpoint)).get();
  if (!existing) return false;
  db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.endpoint, endpoint)).run();
  return true;
}

export function listPushSubscriptions() {
  return db.select().from(schema.pushSubscriptions).all();
}

export function pushSubscriptionCount(): number {
  return db.select({ id: schema.pushSubscriptions.id }).from(schema.pushSubscriptions).all().length;
}

export async function sendPushToSubscription(
  sub: Pick<typeof schema.pushSubscriptions.$inferSelect, "endpoint" | "p256dh" | "auth">,
  payload: { title: string; body: string; url?: string },
): Promise<{ ok: boolean; expired?: boolean; error?: string; status?: number }> {
  try {
    let data = JSON.stringify({
      title: payload.title.slice(0, 120),
      body: payload.body.slice(0, 1200),
      url: payload.url || "/",
      timestamp: Date.now(),
    });
    if (Buffer.byteLength(data) > 3600) {
      // keep under the ~4KB Web Push payload limit
      data = JSON.stringify({
        title: payload.title.slice(0, 80),
        body: payload.body.slice(0, 500),
        url: payload.url || "/",
        timestamp: Date.now(),
      });
    }
    const encrypted = encryptPushPayload(data, sub.p256dh, sub.auth);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: createVapidAuth(sub.endpoint),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "120",
        Urgency: "normal",
      },
      body: new Uint8Array(encrypted.body),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404 || res.status === 410) return { ok: false, expired: true, status: res.status };
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, status: res.status, error: text.slice(0, 300) || `HTTP ${res.status}` };
    }
    return { ok: true, status: res.status };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function sendPushToAll(payload: {
  title: string;
  body: string;
  url?: string;
}): Promise<{ sent: number; failed: number; removed: number }> {
  const subs = listPushSubscriptions();
  let sent = 0;
  let failed = 0;
  let removed = 0;
  for (const sub of subs) {
    const result = await sendPushToSubscription(sub, payload);
    if (result.ok) {
      sent += 1;
    } else {
      failed += 1;
      if (result.expired) {
        unsubscribePush(sub.endpoint);
        removed += 1;
      }
    }
  }
  return { sent, failed, removed };
}
