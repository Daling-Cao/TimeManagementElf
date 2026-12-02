// 宠物整体缩放：用户自己的显示偏好（localStorage['pet-scale']），叠加在角色的 size 上，不写进角色包。

const SCALE_KEY = 'pet-scale';
export const DEFAULT_PET_SCALE = 0.5;

/** 用户选的整体缩放（默认 50%）。 */
export function loadPetScale(): number {
  try {
    const v = Number(localStorage.getItem(SCALE_KEY));
    if (v >= 0.2 && v <= 2) return v;
  } catch {
    /* ignore */
  }
  return DEFAULT_PET_SCALE;
}

export function savePetScale(scale: number): void {
  try {
    localStorage.setItem(SCALE_KEY, String(scale));
  } catch {
    /* ignore */
  }
}
