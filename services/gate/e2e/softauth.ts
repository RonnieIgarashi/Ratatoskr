// 通しテスト用の「ソフトウェアの passkey」。本物の端末（Face ID など）の代わりに、WebAuthn の応答を組み立てる。
// テストのためだけのもの。関所の本体では使わない。
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';

type Cbor = number | string | Uint8Array | Map<number | string, Cbor> | { [k: string]: Cbor };

function head(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n];
  if (n < 0x100) return [(major << 5) | 24, n];
  if (n < 0x10000) return [(major << 5) | 25, n >> 8, n & 0xff];
  return [(major << 5) | 26, (n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** WebAuthn に要る分だけの CBOR（整数・文字列・バイト列・マップ） */
export function cbor(v: Cbor): Uint8Array {
  const out: number[] = [];
  const enc = (x: Cbor): void => {
    if (typeof x === 'number') out.push(...(x >= 0 ? head(0, x) : head(1, -1 - x)));
    else if (typeof x === 'string') { const b = new TextEncoder().encode(x); out.push(...head(3, b.length), ...b); }
    else if (x instanceof Uint8Array) out.push(...head(2, x.length), ...x);
    else {
      const entries = x instanceof Map ? [...x.entries()] : Object.entries(x);
      out.push(...head(5, entries.length));
      for (const [k, val] of entries) { enc(k); enc(val); }
    }
  };
  enc(v);
  return new Uint8Array(out);
}

const b64u = (b: Uint8Array | Buffer) => Buffer.from(b).toString('base64url');
const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest();
const u32 = (n: number) => Buffer.from([(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);

export class SoftAuthenticator {
  private key?: KeyObject;
  private credId = randomBytes(16);
  private userHandle = '';
  private counter = 0;
  constructor(private readonly origin: string, private readonly rpId: string) {}

  get credentialId(): string { return b64u(this.credId); }

  create(o: { challenge: string; user: { id: string } }) {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.key = privateKey;
    this.userHandle = o.user.id;
    const jwk = publicKey.export({ format: 'jwk' });
    const cose = cbor(new Map<number, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')]]));
    const authData = Buffer.concat([
      sha256(this.rpId), Buffer.from([0x45]) /* UP・UV・AT */, u32(this.counter), Buffer.alloc(16) /* AAGUID */,
      Buffer.from([0, this.credId.length]), this.credId, cose,
    ]);
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: o.challenge, origin: this.origin, crossOrigin: false }));
    return {
      id: this.credentialId, rawId: this.credentialId, type: 'public-key' as const,
      response: { clientDataJSON: b64u(clientDataJSON), attestationObject: b64u(cbor({ fmt: 'none', attStmt: {}, authData })), transports: ['internal'] },
      clientExtensionResults: {}, authenticatorAttachment: 'platform' as const,
    };
  }

  get(o: { challenge: string }) {
    if (!this.key) throw new Error('先に create してください');
    this.counter += 1;
    const authData = Buffer.concat([sha256(this.rpId), Buffer.from([0x05]) /* UP・UV */, u32(this.counter)]);
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: o.challenge, origin: this.origin, crossOrigin: false }));
    const signature = sign('sha256', Buffer.concat([authData, sha256(clientDataJSON)]), this.key); // DER 形式
    return {
      id: this.credentialId, rawId: this.credentialId, type: 'public-key' as const,
      response: { clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authData), signature: b64u(signature), userHandle: this.userHandle },
      clientExtensionResults: {}, authenticatorAttachment: 'platform' as const,
    };
  }
}
