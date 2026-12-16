import DATA from './curated.json';
import type { Photo } from '../photos';

/**
 * 精選照片：從維基共享資源的「精選圖片」「優質圖片」裡挑過的（作者、授權照標）。
 * p = 檔案在 upload.wikimedia.org 的路徑（已編碼），pos = 裁切時要對準的位置。
 */
interface Raw {
  p: string;
  by: string;
  lic: string;
  pos?: string;
}
const BASE = 'https://upload.wikimedia.org/wikipedia/commons/thumb/';
const ALL = DATA as Record<string, Raw[]>;

/** 縮圖寬度用維基的標準尺寸，才會有快取 */
export function curated(key: string, w: 500 | 960 = 960): Photo[] {
  return (ALL[key] ?? []).map((r) => {
    const name = r.p.slice(r.p.lastIndexOf('/') + 1);
    return { src: `${BASE}${r.p}/${w}px-${name}`, page: `https://commons.wikimedia.org/wiki/File:${name}`, credit: `${r.by}（${r.lic}）`, pos: r.pos };
  });
}
