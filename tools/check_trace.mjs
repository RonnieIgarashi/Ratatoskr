// 要件とテスト、ふりかえり（ポストモーテム）とテストのつながりを確かめる。
// npm run trace で実行。違反があれば終了コード 1。
//
// 確かめること：
//  1. docs/REQUIREMENTS.md で「実装済み」の要件には、その ID を名前に含むテストが1つ以上ある
//  2. テストに書かれた要件 ID（R-xx）は、すべて docs/REQUIREMENTS.md に存在する
//  3. docs/postmortems/PM-*.md には、その ID を含む再発防止のテストがある
//     （テストで防げない場合は、本文に「テスト不要の理由:」を書く）
//  4. ふりかえりの「再発防止」で、実施した項目に印（- [x]）が1つ以上ある
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const problems = [];

// 要件の表：| R-04 | 内容 | 状態 | ...
const reqText = read('docs/REQUIREMENTS.md');
const reqs = new Map();
for (const line of reqText.split('\n')) {
  const m = line.match(/^\|\s*(R-\d{2})\s*\|[^|]*\|\s*([^|]+?)\s*\|/);
  if (m) reqs.set(m[1], m[2]);
}

const testDir = join(root, 'tests');
const testFiles = readdirSync(testDir).filter((f) => f.endsWith('.test.ts'));
const testText = testFiles.map((f) => readFileSync(join(testDir, f), 'utf8')).join('\n');
const idsInTests = new Set(testText.match(/R-\d{2}/g) ?? []);

for (const [id, status] of reqs) {
  if (status === '実装済み' && !idsInTests.has(id)) problems.push(`${id} は「実装済み」なのに、テストがありません`);
}
for (const id of idsInTests) {
  if (!reqs.has(id)) problems.push(`テストにある ${id} が docs/REQUIREMENTS.md にありません`);
}

const pmDir = join(root, 'docs', 'postmortems');
const pms = existsSync(pmDir) ? readdirSync(pmDir).filter((f) => /^PM-\d{8}-\d+\.md$/.test(f)) : [];
for (const f of pms) {
  const id = f.replace(/\.md$/, '');
  // コメント（<!-- -->）の中の記述は数えない。テンプレートの書きかけを「理由あり」と誤認しないため
  const body = readFileSync(join(pmDir, f), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  if (!testText.includes(id) && !body.includes('テスト不要の理由:')) {
    problems.push(`${id} の再発防止テストがありません（テストで防げないなら「テスト不要の理由:」を書く）`);
  }
  const prevent = body.split(/^## 再発防止/m)[1]?.split(/^## /m)[0] ?? '';
  if (!/^- \[x\]/im.test(prevent)) problems.push(`${id} の「再発防止」に、実施した項目（- [x]）がありません`);
}

const done = [...reqs.values()].filter((s) => s === '実装済み').length;
console.log(`要件 ${reqs.size} 件（実装済み ${done}）／テスト ${testFiles.length} ファイル／ふりかえり ${pms.length} 件`);
if (problems.length) {
  console.error('\n問題：\n' + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
}
console.log('つながりに問題はありません');
