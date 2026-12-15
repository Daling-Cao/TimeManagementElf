// 把生成好的 GIF 打成角色包 zip（可以在桌宠里“导入角色包”），并做一个对照预览页。
//   node scripts/rig-proto/pack.mjs <GIF 输出文件夹> <小白猫原 GIF 文件夹> <zip 和预览页的输出文件夹>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ACTIONS } from './actions.mjs';

const require = createRequire(import.meta.url);
const { zip } = require('../../electron/zip.cjs');
const { readPackage } = require('../../electron/figure-package.cjs');
const catFigure = JSON.parse(readFileSync(new URL('../../public/figures/cat/figure.json', import.meta.url), 'utf8'));

const [genDir, origDir, outDir] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });

// 坐姿、睡姿是正面 / 对称的，朝左朝右用同一个文件；站立的猫朝右，朝左由程序镜像
const actions = {};
for (const a of ACTIONS) actions[a.id] = { name: a.name, files: { r: `${a.id}.gif` }, motion: 'none' };

const figure = {
  schemaVersion: 1,
  id: 'xiaobai-rig',
  name: '小白猫 · 骨骼原型',
  version: '0.1.0',
  author: '',
  description: '用骨骼动画从 3 张姿势图自动生成的动作（原型）',
  pixelated: true,
  size: 190,
  texts: { noun: '小白猫', feedMenu: '🍖 喂猫', teaseMenu: '🦋 逗猫模式' },
  actions,
  slots: {
    walk: ['walk'], run: ['run'],
    jumpstart: ['jumpstart'], jumpair: ['jumpair'], jumpland: ['jumpland'],
    sit: ['sit'], fidget: ['play'], sleep: ['sleep'],
    teasewatch: ['teasewatch'], teasecrouch: ['teasecrouch'],
    pouncestart: ['jumpstart'], pounceair: ['jumpair'], pounceland: ['jumpland'],
    drag: ['drag'],
  },
  behavior: {
    idle: ['idle'], focus: ['sit'], paused: [], break: [],
    celebrate: { actions: ['play'], seconds: 6 },
    random: [{ actions: ['play'], minMinutes: 30, maxMinutes: 45, seconds: 6 }],
    schedule: [{ from: '22:00', to: '07:00', actions: ['sleep'] }],
  },
  foods: catFigure.foods,
};

const entries = new Map([['figure.json', Buffer.from(JSON.stringify(figure, null, 2))]]);
for (const a of ACTIONS) entries.set(`${a.id}.gif`, readFileSync(join(genDir, `${a.id}.gif`)));
const zipBytes = zip(entries);
// 用应用自己的安装校验读一遍，确认能装
const pkg = readPackage(zipBytes);
const zipPath = join(outDir, `${figure.id}-${figure.version}.zip`);
writeFileSync(zipPath, zipBytes);
console.log(`角色包：${zipPath}（${(zipBytes.length / 1024 / 1024).toFixed(1)} MB，${pkg.files.size} 个动画，校验通过）`);

// 对照预览页：左边是自动生成的，右边是原来手画的（有的话）
const ORIGINAL = { idle: null, walk: '向右走.gif', run: '向右跑.gif', jumpstart: '下蹲蓄力.gif', jumpair: '空中.gif', jumpland: '落地.gif', sit: '坐着.gif', sleep: '睡觉.gif', play: '调皮.gif' };
const dataUrl = (buf) => `data:image/gif;base64,${buf.toString('base64')}`;
const cards = ACTIONS.map((a) => {
  const gen = dataUrl(readFileSync(join(genDir, `${a.id}.gif`)));
  const origFile = ORIGINAL[a.id] && join(origDir, ORIGINAL[a.id]);
  const orig = origFile && existsSync(origFile) ? `<figure><img src="${dataUrl(readFileSync(origFile))}" alt=""><figcaption>原来手画的</figcaption></figure>` : '';
  return `<section><h2>${a.name} <small>${a.id} · ${a.frames} 帧</small></h2><div class="row"><figure><img src="${gen}" alt=""><figcaption>骨骼自动生成</figcaption></figure>${orig}</div></section>`;
}).join('\n');
writeFileSync(join(outDir, 'preview.html'), `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>小白猫骨骼动画原型</title>
<style>body{font-family:system-ui,'Microsoft YaHei UI',sans-serif;background:#f3f4f6;margin:24px;color:#111827}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:16px}
section{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:12px 16px}h2{font-size:16px;margin:0 0 8px}small{color:#6b7280;font-weight:400}
.row{display:flex;gap:12px}figure{margin:0;text-align:center}figcaption{font-size:12px;color:#6b7280}
img{width:190px;height:190px;object-fit:contain;image-rendering:pixelated;background:#dbe5ef;border-radius:8px}</style>
<h1 style="font-size:20px">小白猫骨骼动画原型</h1><main>${cards}</main></html>`);
console.log(`预览页：${join(outDir, 'preview.html')}`);
