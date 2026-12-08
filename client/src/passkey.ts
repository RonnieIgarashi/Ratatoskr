// passkey（WebAuthn）の呼び出しと、JSON と ArrayBuffer の変換。本体の画面と関所の試しの画面で使う。
import { fromB64u, toB64u } from './core/signing.js';

export async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(`${r.status} ${j.error ?? ''}`);
  return j;
}

interface CredDescJSON { id: string; type: 'public-key'; transports?: string[] }
interface RequestJSON { challenge: string; allowCredentials?: CredDescJSON[]; [k: string]: unknown }

export const desc = (c: CredDescJSON): PublicKeyCredentialDescriptor => ({ ...c, id: fromB64u(c.id), transports: c.transports as AuthenticatorTransport[] | undefined });

/** passkey で本人を確かめる。返るのは Synapse 用の JWT と、端末の鍵を登録する券 */
export async function passkeyLogin(): Promise<{ jwt: string; ticket: string; userId: string }> {
  const o = await post<RequestJSON>('/rata/login/options', {});
  const cred = (await navigator.credentials.get({
    publicKey: { ...(o as unknown as PublicKeyCredentialRequestOptions), challenge: fromB64u(o.challenge), allowCredentials: (o.allowCredentials ?? []).map(desc) },
  })) as PublicKeyCredential;
  const r = cred.response as AuthenticatorAssertionResponse;
  return post('/rata/login/verify', {
    response: {
      id: cred.id, rawId: toB64u(cred.rawId), type: 'public-key',
      response: { clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData), signature: toB64u(r.signature), userHandle: r.userHandle ? toB64u(r.userHandle) : undefined },
      clientExtensionResults: cred.getClientExtensionResults(), authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    },
  });
}
