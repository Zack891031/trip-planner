/** 每天一個路線顏色，像地鐵路線圖 */
// 避開分類用的朱（必去）、山吹（可去）、空色（未分類），免得第 1 天看起來像「必去」
// 若竹、藤、浅葱、茶、桃、鶯、鉄紺、紅梅、青竹
export const DAY_COLORS = ['#2f9e5a', '#7b52b8', '#0f97a6', '#9a6234', '#cf4f8c', '#6b7f1f', '#4a5d7a', '#b44a6a', '#2d7f73'];
export const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length];
