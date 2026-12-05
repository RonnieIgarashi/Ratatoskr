// 関所を起動する：npm run gate（リポジトリの直下で）
import { loadConfig } from './config.js';
import { createGate } from './gate.js';

const cfg = loadConfig();
createGate(cfg).listen(cfg.port, '127.0.0.1', () => {
  console.log(`関所：${cfg.origin}（中継先 ${cfg.synapse}）`);
  console.log(`  試しの画面：${cfg.origin}/gate.html`);
});
