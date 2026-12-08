// client/src を client/public/js にまとめる。型の確認は tsc（npm run build が先に走らせる）。
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import * as esbuild from 'esbuild';

const out = 'client/public/js';
rmSync(out, { recursive: true, force: true });
const options = {
  entryPoints: ['client/src/app.ts', 'client/src/gate.ts', 'client/src/check.ts'],
  outdir: out,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  sourcemap: true,
  minify: !process.argv.includes('--watch'),
  define: { global: 'globalThis' },
  logLevel: 'warning',
};
// 暗号の WASM は、まとめた js の隣（js/pkg/）から読み込まれる
mkdirSync(`${out}/pkg`, { recursive: true });
copyFileSync(
  'node_modules/@matrix-org/matrix-sdk-crypto-wasm/pkg/matrix_sdk_crypto_wasm_bg.wasm',
  `${out}/pkg/matrix_sdk_crypto_wasm_bg.wasm`,
);
if (process.argv.includes('--watch')) await (await esbuild.context(options)).watch();
else await esbuild.build(options);
