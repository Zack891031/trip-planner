import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, Search, Sparkles, X } from 'lucide-react';
import { REGIONS, type ExCity, type ExRegion, type ExSpot } from './data';
import { ExIcon } from './icons';
import { cityOf, iconOf } from './where';
import SEARCH from './search.json';
import { useStore } from '../store';
import { useShared, type SharedPlace } from '../shared';
import { aiSearch } from '../importer';
import { STATUS_LABEL, type Spot } from '../types';

/** 搜尋結果點下去要去哪 */
export type Hit =
  | { type: 'region'; region: ExRegion }
  | { type: 'city'; region: ExRegion; city: ExCity }
  | { type: 'curated'; region: ExRegion; city: ExCity; sp: ExSpot }
  | { type: 'mine'; spot: Spot }
  | { type: 'shared'; place: SharedPlace };

const EN = SEARCH as Record<string, string>;
/** 比對用：小寫、去掉空白和中間點；平假名轉片假名（「まつもと」也找得到「マツモト」） */
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\s・･·\-_'’]/g, '')
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

/** 符合的分數：開頭符合比中間符合前面；0 = 不符合 */
function score(q: string, fields: (string | undefined)[]) {
  let best = 0;
  for (const f of fields) {
    if (!f) continue;
    const n = norm(f);
    if (n === q) return 3;
    if (n.startsWith(q)) best = Math.max(best, 2);
    else if (n.includes(q)) best = Math.max(best, 1);
  }
  return best;
}
const top = <T,>(xs: { s: number; x: T }[], n: number) =>
  xs
    .filter((a) => a.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((a) => a.x);

export function ExploreSearch({ onPick, onClose }: { onPick: (h: Hit) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const [ai, setAi] = useState<{ q: string; found: Spot[] | null; busy: boolean } | null>(null);
  const spots = useStore((s) => s.spots);
  const shared = useShared((s) => s.places);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [onClose]);

  const q = norm(text.trim());
  const res = useMemo(() => {
    if (!q) return null;
    type Place = Extract<Hit, { type: 'region' | 'city' }>;
    const places = top<Place>(
      REGIONS.flatMap((region): { s: number; x: Place }[] => [
        { s: score(q, [region.name, region.kana, EN[`r_${region.id}`]]), x: { type: 'region' as const, region } },
        ...region.cities.map((city) => ({
          s: score(q, [city.name, ...city.name.split('・'), city.kana, EN[`c_${city.id}`]]),
          x: { type: 'city' as const, region, city },
        })),
      ]),
      5,
    );
    const curated = top(
      REGIONS.flatMap((region) =>
        region.cities.flatMap((city) =>
          city.spots.map((sp) => ({ s: score(q, [sp.zh, sp.ja, EN[`s_${sp.id}`], sp.line]), x: { type: 'curated' as const, region, city, sp } })),
        ),
      ),
      8,
    );
    // AI 剛找到的另外列，不在這裡重複
    const fresh = new Set(ai?.found?.map((s) => s.id));
    const mine = top(
      spots
        .filter((s) => s.status !== 'skip' && !fresh.has(s.id))
        .map((spot) => ({ s: score(q, [spot.nameZh, spot.nameJa, spot.city, spot.area]), x: { type: 'mine' as const, spot } })),
      8,
    );
    const others = top(
      shared
        .filter((p) => !spots.some((s) => s.nameJa === p.ja || s.nameZh === p.zh))
        .map((place) => ({ s: score(q, [place.zh, place.ja]), x: { type: 'shared' as const, place } })),
      6,
    );
    return { places, curated, mine, others };
  }, [q, spots, shared, ai]);

  const empty = res && !res.places.length && !res.curated.length && !res.mine.length && !res.others.length;
  const askAi = () => {
    const query = text.trim();
    if (!query) return;
    setAi({ q: query, found: null, busy: true });
    aiSearch(query, (found) => setAi({ q: query, found, busy: false }));
  };
  const where = (lat: number, lng: number) => cityOf({ lat, lng })?.city.name;

  return createPortal(
    <div className="ex-search" role="dialog" aria-modal="true" aria-label="搜尋">
      <form
        className="ex-search-bar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          input.current?.blur();
        }}
      >
        <label>
          <Search aria-hidden />
          <input
            ref={input}
            type="search"
            enterKeyHint="search"
            placeholder="城市、景點、日文名都可以"
            aria-label="搜尋城市或景點"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {text && (
            <button type="button" className="ex-search-clear" aria-label="清除" onClick={() => (setText(''), input.current?.focus())}>
              <X aria-hidden />
            </button>
          )}
        </label>
        <button type="button" className="ex-search-cancel" onClick={onClose}>
          取消
        </button>
      </form>

      <div className="ex-search-body">
        {!res && <p className="ex-search-hint">例如：松本、清水寺、きよみずでら、Kiyomizu、拉麵、夜景</p>}

        {res && res.places.length > 0 && (
          <Group title="地方和城市">
            {res.places.map((h) => (
              <Row key={h.type === 'city' ? h.city.id : h.region.id} icon={h.type === 'city' ? h.city.icon : h.region.icon} onClick={() => onPick(h)}>
                <b>{h.type === 'city' ? h.city.name : h.region.name}</b>
                <small>{h.type === 'city' ? `${h.region.name}・${h.city.short}` : h.region.desc}</small>
              </Row>
            ))}
          </Group>
        )}
        {res && res.curated.length > 0 && (
          <Group title="探索裡的景點">
            {res.curated.map((h) => (
              <Row key={h.sp.id} icon={h.sp.icon} onClick={() => onPick(h)}>
                <b>{h.sp.zh}</b>
                <small>
                  {h.city.name}・{h.sp.line}
                </small>
              </Row>
            ))}
          </Group>
        )}
        {res && res.mine.length > 0 && (
          <Group title="你清單裡的">
            {res.mine.map((h) => (
              <Row key={h.spot.id} icon={iconOf(h.spot.category)} onClick={() => onPick(h)}>
                <b>{h.spot.nameZh}</b>
                <small>
                  {where(h.spot.lat, h.spot.lng) ?? h.spot.city}・{STATUS_LABEL[h.spot.status]}
                </small>
              </Row>
            ))}
          </Group>
        )}
        {res && res.others.length > 0 && (
          <Group title="大家也去">
            {res.others.map((h) => (
              <Row key={h.place.ja} icon={iconOf(h.place.cat)} onClick={() => onPick(h)}>
                <b>{h.place.zh}</b>
                <small>
                  {where(h.place.lat, h.place.lng) ?? h.place.cat}・{h.place.count} 人收藏
                </small>
              </Row>
            ))}
          </Group>
        )}

        {ai && ai.q === text.trim() && ai.found && ai.found.length > 0 && (
          <Group title="AI 找到的（已加進收集）">
            {ai.found.map((spot) => (
              <Row key={spot.id} icon={iconOf(spot.category)} onClick={() => onPick({ type: 'mine', spot })}>
                <b>{spot.nameZh}</b>
                <small>
                  {where(spot.lat, spot.lng) ?? spot.city}・{spot.category}
                </small>
              </Row>
            ))}
          </Group>
        )}

        {res && (
          <div className="ex-search-ai">
            {empty && !ai?.found?.length && <p>探索和你的清單裡都沒有「{text.trim()}」。</p>}
            {ai && ai.q === text.trim() && ai.found && !ai.found.length && <p>AI 也沒有找到，換個說法試試看。</p>}
            <button onClick={askAi} disabled={!!ai?.busy}>
              <Sparkles aria-hidden />
              {ai?.busy ? 'AI 找地點中…' : `請 AI 找「${text.trim()}」`}
            </button>
            <small>會用一次 AI。找到的地點會加進「收集」等你分類，標成必去、可去後也會出現在城市頁。</small>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ex-search-group">
      <h3>{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function Row({ icon, onClick, children }: { icon: ExSpot['icon']; onClick: () => void; children: ReactNode }) {
  return (
    <li>
      <button className="ex-search-row" onClick={onClick}>
        <span className="ex-search-ic">{icon ? <ExIcon name={icon} size={18} width={1.6} /> : <MapPin aria-hidden />}</span>
        <span>{children}</span>
      </button>
    </li>
  );
}
