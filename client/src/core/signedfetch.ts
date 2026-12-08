// R-11：Matrix の SDK が出す要求に、端末の鍵の署名を付ける。SDK の通信関数（fetchFn）をこれに差し替える。
// どの要求に署名が要るかは、関所と同じ classify で決める。
import { classify, signRequest } from './signing.js';

async function bodyBytes(body: RequestInit['body']): Promise<Uint8Array<ArrayBuffer>> {
  if (body === undefined || body === null) return new Uint8Array();
  if (typeof body === 'string') return new TextEncoder().encode(body);
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body)) return new Uint8Array(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
  throw new Error('署名できない形の本文です');
}

export function signingFetch(privateKey: CryptoKey, base: typeof fetch, now: () => number = () => Date.now()): typeof fetch {
  return (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const path = url.pathname + url.search;
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    if (classify(method, path, headers.has('authorization')) !== 'sign') return base(input, init);
    // 署名した中身と送る中身がずれないように、バイト列にしてから両方に使う
    const body = await bodyBytes(init.body);
    for (const [k, v] of Object.entries(await signRequest(privateKey, method, path, body, now()))) headers.set(k, v);
    return base(input, { ...init, headers, body });
  }) as typeof fetch;
}
