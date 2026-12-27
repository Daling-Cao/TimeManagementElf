// 台历上的画：克利夫兰艺术博物馆 Open Access（CC0）藏品，裁去装裱后缩小。
// 文件在 public/desk/paintings/cma-<id>.jpg，原件见 https://clevelandart.org/art/<馆藏编号>。
import type { Season } from './daily';

export interface Painting {
  season: Season;
  id: number;
  title: string;
  artist: string;
}

export const PAINTINGS: readonly Painting[] = [
  { season: 'spring', id: 143248, title: '梅枝栖鸟', artist: '清 · 张若霭' },
  { season: 'spring', id: 149619, title: '桃花小鸟', artist: '明 · 陈洪绶' },
  { season: 'spring', id: 132924, title: '春耕图', artist: '清 · 查士标' },
  { season: 'spring', id: 132925, title: '春水泛舟', artist: '清 · 查士标' },
  { season: 'spring', id: 145419, title: '花鸟图', artist: '元 · 钱选' },
  { season: 'spring', id: 143243, title: '牡丹', artist: '清 · 张若霭' },
  { season: 'summer', id: 143246, title: '理羽图', artist: '清 · 张若霭' },
  { season: 'summer', id: 143242, title: '石竹', artist: '清 · 张若霭' },
  { season: 'summer', id: 149612, title: '荷石图', artist: '明 · 陈洪绶' },
  { season: 'summer', id: 144998, title: '水乡夏日', artist: '清 · 龚贤' },
  { season: 'summer', id: 151031, title: '观鱼图', artist: '清 · 华喦' },
  { season: 'summer', id: 151032, title: '竹下高卧', artist: '清 · 华喦' },
  { season: 'autumn', id: 149615, title: '菊石图', artist: '明 · 陈洪绶' },
  { season: 'autumn', id: 149622, title: '秋菊', artist: '明 · 陈洪绶' },
  { season: 'autumn', id: 132928, title: '秋山行旅', artist: '清 · 查士标' },
  { season: 'autumn', id: 152551, title: '桃枝双鸟', artist: '宋 · 佚名' },
  { season: 'autumn', id: 132923, title: '待月图', artist: '清 · 查士标' },
  { season: 'autumn', id: 129861, title: '秋郊归雁', artist: '宋 · 马麟' },
  { season: 'winter', id: 132922, title: '雪景山水', artist: '清 · 查士标' },
  { season: 'winter', id: 136758, title: '雪汀寒禽', artist: '宋 · 佚名' },
  { season: 'winter', id: 149393, title: '月下梅花', artist: '元 · 颜辉' },
  { season: 'winter', id: 160128, title: '月下把杯', artist: '宋 · 马远' },
  { season: 'winter', id: 151024, title: '松下高士', artist: '清 · 华喦' },
  { season: 'winter', id: 680373, title: '花蝶图', artist: '清 · 佚名' },
];
