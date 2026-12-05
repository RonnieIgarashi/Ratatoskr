// サーバー構成（docker-compose・Synapse の必須設定）の書き忘れを防ぐ。
// YAML のライブラリを入れずに、必須の行があるかを文字列で確かめる。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const compose = readFileSync('server/docker-compose.yml', 'utf8');
const overrides = readFileSync('server/synapse/homeserver.overrides.yaml', 'utf8');

/** listeners 節（次のトップレベルのキーまで）を取り出す */
function listenersBlock(): string {
  const m = overrides.match(/^listeners:\n([\s\S]*?)(?=^\S)/m);
  return m ? m[1] : '';
}

test('R-02 どのサーバーとも連携しない（whitelist が空・鍵サーバーなし）', () => {
  assert.match(overrides, /^federation_domain_whitelist: \[\]/m);
  assert.match(overrides, /^trusted_key_servers: \[\]/m);
});

test('PM-20261205-2 R-02 待ち受けは client だけで、連携用の窓口（federation）を開けない', () => {
  const block = listenersBlock();
  assert.ok(block, 'listeners を overrides に書くこと');
  assert.match(block, /names: \[client\]/);
  assert.doesNotMatch(block, /federation/);
});

test('R-02 フェデレーション用の 8448 番を開けない', () => {
  assert.doesNotMatch(compose, /8448:8448/);
});

test('R-01 登録には紹介トークンが必須', () => {
  assert.match(overrides, /^registration_requires_token: true/m);
});

test('R-03 新しい部屋は必ず暗号化', () => {
  assert.match(overrides, /^encryption_enabled_by_default_for_room_type: all/m);
});

test('R-15 統計の送信・リンクのプレビューをしない', () => {
  assert.match(overrides, /^report_stats: false/m);
  assert.match(overrides, /^url_preview_enabled: false/m);
});

test('すべてのポートは 127.0.0.1 だけで待ち受ける', () => {
  const ports = compose.match(/^\s*- "[^"]*:\d+"/gm) ?? [];
  assert.ok(ports.length > 0);
  for (const p of ports) assert.match(p, /"127\.0\.0\.1:/, p);
});

test('PM-20261205-1 Synapse は PostgreSQL が接続を受け付けるまで待ってから起動する', () => {
  assert.match(compose, /healthcheck:[\s\S]*pg_isready/);
  assert.match(compose, /condition: service_healthy/);
});

test('R-01 R-11 Synapse には関所が発行した JWT でログインする（D-08）', () => {
  const m = overrides.match(/^jwt_config:\n([\s\S]*?)(?=^\S|(?![\s\S]))/m);
  assert.ok(m, 'jwt_config を overrides に書くこと');
  assert.match(m[1], /enabled: true/);
  assert.match(m[1], /algorithm: HS256/);
  assert.match(m[1], /issuer: ratatoskr-gate/);
  assert.match(m[1], /- ratatoskr/);
});

test('JWT の合言葉はファイルに書かず、環境変数から入れる', () => {
  assert.doesNotMatch(overrides, /^\s*secret:/m);
  assert.match(compose, /RATA_JWT_SECRET: \$\{RATA_JWT_SECRET:\?/);
});
