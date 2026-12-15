// 骨骼动画原型：读小白猫的 GIF → 绑骨骼 → 按动作生成每一帧 → 写 GIF 和对照图。
//   node scripts/rig-proto/run.mjs <小白猫 GIF 文件夹> <输出文件夹> [动作 id…]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACTIONS } from './actions.mjs';
import { contactSheet, readGifFrame, writeGif, writePng } from './image-io.mjs';
import { buildRig } from './rig.mjs';
import * as RIGS from './rigs.mjs';

const [srcDir, outDir, ...only] = process.argv.slice(2);
if (!srcDir || !outDir) {
  console.error('用法: node scripts/rig-proto/run.mjs <GIF 文件夹> <输出文件夹> [动作 id…]');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const rigCache = new Map();
function rigFor(name) {
  if (!rigCache.has(name)) {
    const def = RIGS[name];
    const img = readGifFrame(readFileSync(join(srcDir, def.source.file)), def.source.frame);
    const rig = buildRig(img, def);
    writeFileSync(join(outDir, `_parts-${name}.png`), writePng(rig.partsPreview()));
    rigCache.set(name, rig);
  }
  return rigCache.get(name);
}

for (const action of ACTIONS) {
  if (only.length && !only.includes(action.id)) continue;
  const rig = rigFor(action.rig);
  const t0 = Date.now();
  const frames = [];
  for (let i = 0; i < action.frames; i++) frames.push(rig.render(action.pose(i / action.frames, i)));
  writeFileSync(join(outDir, `${action.id}.gif`), writeGif(frames, action.delay));
  writeFileSync(join(outDir, `_sheet-${action.id}.png`), writePng(contactSheet(frames, Math.min(frames.length, 6), 1)));
  console.log(`${action.id}: ${action.frames} 帧, ${Date.now() - t0} ms`);
}
