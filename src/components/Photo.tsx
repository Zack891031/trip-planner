import { useState } from 'react';
import type { Spot } from '../types';

/** 景點照片（維基百科）；沒有照片或載入失敗就不顯示 */
export function Photo({ s, className = '', credit = false }: { s: Spot; className?: string; credit?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!s.photo || broken === s.photo.src) return null;
  return (
    <figure className={`photo ${className}`}>
      <img src={s.photo.src} alt="" loading="lazy" decoding="async" onError={() => setBroken(s.photo!.src)} />
      {credit && (
        <figcaption>
          <a href={s.photo.page} target="_blank" rel="noopener">
            照片：維基百科
          </a>
        </figcaption>
      )}
    </figure>
  );
}
