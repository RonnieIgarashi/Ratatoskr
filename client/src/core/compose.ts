// R-14 入力欄の Enter の扱い。
// 日本語入力の変換確定の Enter では絶対に送信しない。Enter で送信か、Ctrl+Enter で送信かを選べる。

export type SendKey = 'enter' | 'ctrl-enter';

export interface KeyInput {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  /** KeyboardEvent.isComposing */
  isComposing: boolean;
  /** 古い Safari は変換中に keyCode 229 を返す */
  keyCode?: number;
}

export type KeyAction = 'send' | 'newline' | 'default';

export function keyAction(e: KeyInput, setting: SendKey): KeyAction {
  if (e.key !== 'Enter') return 'default';
  if (e.isComposing || e.keyCode === 229) return 'default';
  const mod = e.ctrlKey || e.metaKey;
  if (setting === 'enter') {
    if (e.shiftKey) return 'newline';
    return mod ? 'newline' : 'send';
  }
  return mod ? 'send' : 'newline';
}
