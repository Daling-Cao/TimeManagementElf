/** 内置角色小白猫的闲置 GIF（相对 pet.html）：素材坏了或还没有角色时显示它。 */
export const FALLBACK_URL = './figures/xiaobai/idle.gif';

interface PetViewProps {
  /** 动作的文件地址（actionSource）；null = 没有可用文件，显示内置小猫。 */
  url: string | null;
  pixelated: boolean;
  /** 显示大小（px） */
  size: number;
  alt: string;
  /** 文件加载失败（调用方记下这个地址，以后改用内置小猫）。 */
  onImageError?: (url: string) => void;
  /** 已知坏掉的地址：改用内置小猫。 */
  brokenUrls?: ReadonlySet<string>;
}

const PetView = ({ url, pixelated, size, alt, onImageError, brokenUrls }: PetViewProps) => {
  const fallback = !url || brokenUrls?.has(url);
  const src = fallback ? FALLBACK_URL : url;
  // GIF / APNG / 动态 WebP 自己会动。key 让换动作（或文件）时重新加载，动画从头播放。
  return (
    <img
      key={src}
      className={`pet-theme-img${fallback || pixelated ? ' pet-theme-img--pixelated' : ''}`}
      src={src}
      alt={alt}
      draggable={false}
      style={{ width: size, height: size }}
      onError={() => {
        if (!fallback && url) onImageError?.(url);
      }}
    />
  );
};

export default PetView;
