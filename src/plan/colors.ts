/** 每天一個路線顏色，像地鐵路線圖 */
export const DAY_COLORS = ['#e1462a', '#1c7fcf', '#2f9e5a', '#8a4fbf', '#e0a01a', '#0f97a6', '#d6457a', '#6d7d1c', '#c2571a', '#4a5bd4'];
export const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length];
