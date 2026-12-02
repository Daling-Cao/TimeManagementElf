// 逗猫玩具窗口：只负责画（位置由主进程带着窗口跑）。
import type { ToyConfig } from './petAPI';

const root = document.getElementById('toy-root') as HTMLElement;

const ART: Record<string, string> = {
  butterfly: `<svg viewBox="0 0 96 96"><g class="swirl">
    <g class="wl"><path d="M48 48 C30 18 6 24 11 45 C14 57 32 59 48 51Z" fill="#7c5cff"/><path d="M48 51 C34 58 21 77 33 79 C44 80 48 63 48 51Z" fill="#b794ff"/><circle cx="24" cy="40" r="5" fill="#ffe27a"/></g>
    <g class="wr"><path d="M48 48 C66 18 90 24 85 45 C82 57 64 59 48 51Z" fill="#7c5cff"/><path d="M48 51 C62 58 75 77 63 79 C52 80 48 63 48 51Z" fill="#b794ff"/><circle cx="72" cy="40" r="5" fill="#ffe27a"/></g>
    <ellipse cx="48" cy="50" rx="3.2" ry="14" fill="#2b2140"/>
    <path d="M47 38 Q42 26 36 23 M49 38 Q54 26 60 23" stroke="#2b2140" stroke-width="1.6" fill="none" stroke-linecap="round"/>
  </g></svg>`,
  feather: `<svg viewBox="0 0 96 96"><g class="sway">
    <path d="M30 80 C32 52 50 28 74 14 C78 42 66 68 36 82Z" fill="#f6b8d0"/>
    <path d="M30 80 C42 58 58 36 74 14" stroke="#c0568a" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <path d="M44 62 L56 60 M50 52 L62 48 M57 42 L67 36" stroke="#e58ab0" stroke-width="1.6" stroke-linecap="round"/>
  </g></svg>`,
  laser: `<svg viewBox="0 0 96 96"><defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".35" stop-color="#ff3030"/><stop offset="1" stop-color="#ff3030" stop-opacity="0"/></radialGradient></defs>
    <g class="jitter"><circle cx="48" cy="48" r="22" fill="url(#g)"/><circle cx="48" cy="48" r="6" fill="#ff1a1a"/></g></svg>`,
  yarn: `<svg viewBox="0 0 96 96"><path d="M64 64 C80 70 84 84 70 88" stroke="#ef5da8" stroke-width="3" fill="none" stroke-linecap="round"/>
    <g class="roll"><circle cx="48" cy="48" r="20" fill="#ef5da8"/>
    <path d="M32 40 C44 34 56 36 66 44 M30 50 C44 44 58 46 68 54 M34 60 C46 54 56 56 62 62" stroke="#ffd0e6" stroke-width="2.2" fill="none" stroke-linecap="round"/></g></svg>`,
  mouse: `<svg viewBox="0 0 96 96"><g class="swirl">
    <path class="tail" d="M70 62 C86 60 90 74 80 80" stroke="#e8a3b4" stroke-width="3" fill="none" stroke-linecap="round"/>
    <ellipse cx="46" cy="58" rx="24" ry="16" fill="#b9bcc6"/><circle cx="30" cy="48" r="9" fill="#b9bcc6"/>
    <circle cx="26" cy="38" r="7" fill="#f2b6c4"/><circle cx="38" cy="38" r="7" fill="#f2b6c4"/>
    <circle cx="27" cy="50" r="1.8" fill="#222"/><circle cx="19" cy="52" r="2.2" fill="#e86f8f"/>
  </g></svg>`,
};

function render(config: ToyConfig) {
  if (config.toy === 'custom' && config.customUrl) {
    root.innerHTML = '';
    const img = document.createElement('img');
    img.src = config.customUrl;
    img.draggable = false;
    img.alt = '';
    root.appendChild(img);
    return;
  }
  root.innerHTML = ART[config.toy ?? 'butterfly'] ?? ART.butterfly;
}

render({ toy: 'butterfly' });
window.toyAPI?.onConfig(render);
