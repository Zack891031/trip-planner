import type { Icon } from './data';

/** 手繪風的線條小圖示（探索地圖用） */
const PATHS: Record<Icon, string> = {
  snow: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5',
  leaf: 'M5 19c0-8 6-14 14-14 0 8-6 14-14 14zM5 19l8-8',
  tower: 'M12 2v3M10 5h4l1 6H9zM9 11h6l2 10H7zM8 16h8',
  mountain: 'M2 20 9 8l4 6 3-4 6 10zM7.5 10.5 9 12l1.5-1.5',
  torii: 'M3 6h18M5 9h14M7 6v14M17 6v14M4 4c5 1.5 11 1.5 16 0',
  temple: 'M3 10l9-6 9 6M5 10v9h14v-9M9 19v-5h6v5',
  bowl: 'M3 11h18a9 9 0 0 1-18 0zM8 7c0-1 1-2 1-3M12 7c0-1 1-2 1-3M16 7c0-1 1-2 1-3',
  onsen: 'M7 11c-1-2 1-3 0-5M12 11c-1-2 1-3 0-5M17 11c-1-2 1-3 0-5M3 14h18a9 6 0 0 1-18 0z',
  wave: 'M2 10c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 3.5-1.5 5 0M2 16c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 3.5-1.5 5 0',
  castle: 'M4 20h16M6 20v-9h12v9M8 11V8h8v3M10 8V5h4v3M11 20v-4h2v4',
  lantern: 'M9 3h6M8 6h8v9H8zM12 15v4M9 21h6M8 10.5h8',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  house: 'M4 11l8-6 8 6v9H4zM10 20v-5h4v5',
  deer: 'M8 3v3l-2 1M8 6l2 1M16 3v3l2 1M16 6l-2 1M9 9h6l1 4-2 1v6M10 14v6M8 11l-3 2v2',
  bridge: 'M2 16c4-6 16-6 20 0M2 16v4M22 16v4M6 13v7M18 13v7M10 11.5V20M14 11.5V20',
};

export function ExIcon({ name, size = 18, width = 1.7 }: { name: Icon; size?: number; width?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** 日本全圖上的手繪小裝飾 */
export function Doodles() {
  return (
    <svg width="0" height="0" aria-hidden style={{ position: 'absolute' }}>
      <symbol id="dc-fuji" viewBox="0 0 30 20">
        <path d="M2 19 12 5c1-1.4 2.4-1.4 3.4 0L28 19z" fill="var(--ex-paper)" stroke="var(--ex-teal)" strokeWidth="1.3" strokeLinejoin="round" />
        <path
          d="M8.6 10.6 12 5c1-1.4 2.4-1.4 3.4 0l3.6 5.6-2.4-1.2-2.1 1.6-2.2-1.6z"
          fill="var(--plate)"
          stroke="var(--ex-teal)"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
      </symbol>
      <symbol id="dc-tree" viewBox="0 0 26 26">
        <path d="M13 25v-8" stroke="#7a6550" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="13" cy="11" r="8" fill="#b9cba9" stroke="#5f7a3a" strokeWidth="1.2" />
        <path d="M13 7v8M13 11l3-2.5M13 13.5l-3-2.5" stroke="#5f7a3a" strokeWidth="1" fill="none" strokeLinecap="round" />
      </symbol>
      <symbol id="dc-bird" viewBox="0 0 30 14">
        <path d="M2 8c4-5 8-5 11 1 3-6 9-7 15-2" fill="none" stroke="var(--ex-teal)" strokeWidth="1.5" strokeLinecap="round" />
      </symbol>
      <symbol id="dc-cloud" viewBox="0 0 56 22">
        <path
          d="M8 19h40a7 7 0 0 0-3-13 10 10 0 0 0-18-2 8 8 0 0 0-12 4A6 6 0 0 0 8 19z"
          fill="var(--plate)"
          stroke="var(--ex-wave)"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </symbol>
      <symbol id="dc-wave" viewBox="0 0 34 10">
        <path d="M1 7c4-5 8-5 11 0M12 7c4-5 8-5 11 0M23 7c4-5 8-5 10 0" fill="none" stroke="var(--ex-wave)" strokeWidth="1.4" strokeLinecap="round" />
      </symbol>
    </svg>
  );
}
