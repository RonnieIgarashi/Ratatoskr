// 画面を開いたとき、Matrix の窓口の応答から何を出すかを決める。

export type StartMode = 'demo' | 'matrix' | 'offline';

/** status は /_matrix/client/versions の応答。届かなかったら null */
export function startMode(demoRequested: boolean, status: number | null): StartMode {
  if (demoRequested || status === 404) return 'demo';
  return status !== null && status >= 200 && status < 300 ? 'matrix' : 'offline';
}
