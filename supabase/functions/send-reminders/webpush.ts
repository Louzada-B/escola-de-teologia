// Web Push com VAPID (RFC 8292) e conteúdo criptografado aes128gcm (RFC 8291),
// só com a Web Crypto API nativa. Sem a criptografia, o navegador recebe um push
// vazio e o service worker mostra apenas o texto genérico.

const enc = new TextEncoder();

function b64urlToBytes(s: string): Uint8Array {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const b64 = (s + pad).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function bytesToB64url(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function buildVapidJwt(endpoint: string, vapidPrivRaw: string, vapidPub: string, subject: string): Promise<string> {
  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const header = bytesToB64url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = bytesToB64url(enc.encode(JSON.stringify({ aud, exp, sub: subject })));
  const sigInput = `${header}.${payload}`;

  const pub = b64urlToBytes(vapidPub);
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: bytesToB64url(pub.slice(1, 33)),
    y: bytesToB64url(pub.slice(33, 65)),
    d: vapidPrivRaw,
    key_ops: ["sign"],
  };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(sigInput));
  return `${sigInput}.${bytesToB64url(new Uint8Array(sig))}`;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8);
  return new Uint8Array(bits);
}

/** Criptografa o conteúdo para a assinatura (RFC 8291, um único registro aes128gcm). */
export async function encryptPayload(p256dh: string, auth: string, payload: string): Promise<Uint8Array> {
  const uaPublic = b64urlToBytes(p256dh);
  const authSecret = b64urlToBytes(auth);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new Error("assinatura com chaves inválidas");

  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const as = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));

  const ikm = await hkdf(authSecret, shared, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  // Conteúdo + delimitador do último registro (0x02).
  const plain = concat(enc.encode(payload), new Uint8Array([2]));
  const rs = 4096;
  if (plain.length + 16 > rs) throw new Error("conteúdo grande demais para um push");
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plain));

  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, rs);
  header[20] = 65;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

export class PushGoneError extends Error {}

export async function sendWebPush(opts: {
  endpoint: string;
  p256dh: string;
  auth: string;
  vapidPublicKey: string;
  vapidPrivateKeyRaw: string;
  vapidSubject: string;
  payload: string;
  ttl?: number;
}): Promise<void> {
  const { endpoint, vapidPublicKey, vapidPrivateKeyRaw, vapidSubject } = opts;
  const jwt = await buildVapidJwt(endpoint, vapidPrivateKeyRaw, vapidPublicKey, vapidSubject);
  const body = await encryptPayload(opts.p256dh, opts.auth, opts.payload);

  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${jwt},k=${vapidPublicKey}`,
      TTL: String(opts.ttl ?? 86400),
      Urgency: "normal",
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
    },
    body,
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    // 404/410: a assinatura não existe mais no serviço de push.
    if (resp.status === 404 || resp.status === 410) throw new PushGoneError(`HTTP ${resp.status}: ${text}`);
    throw new Error(`HTTP ${resp.status}: ${text}`);
  }
}
