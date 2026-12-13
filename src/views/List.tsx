import { useState } from 'react';
import { useStore } from '../store';
import { STATUS_LABEL, type Spot, type Status } from '../types';
import { Facts, MapLink, Quotes, mentionCount } from '../components/SpotInfo';
import { describeError, suggestNearby } from '../ai';

const FILTERS: (Status | 'all')[] = ['all', 'must', 'maybe', 'unsorted', 'skip'];

export function List({ toast, showOnMap }: { toast: (t: string, k?: 'ok' | 'err') => void; showOnMap: (id: string) => void }) {
  const { spots, articles, settings, setStatus, removeSpot, mergeSpots } = useStore();
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');

  const must = spots.filter((s) => s.status === 'must');
  const shown = spots
    .filter((s) => filter === 'all' || s.status === filter)
    .filter((s) => !q || (s.nameZh + s.nameJa + s.area + s.city + s.category).includes(q));

  // 依城市 → 區域分組，讓你一眼看出哪些景點可以排在同一天
  const groups = new Map<string, Map<string, Spot[]>>();
  for (const s of shown) {
    const c = groups.get(s.city) ?? new Map();
    const a = c.get(s.area) ?? [];
    a.push(s);
    c.set(s.area, a);
    groups.set(s.city, c);
  }
  const order: Record<Status, number> = { must: 0, maybe: 1, unsorted: 2, skip: 3 };

  async function nearby() {
    if (!settings.apiKey) return toast('請先到「設定」輸入 Claude API 金鑰', 'err');
    if (!must.length) return toast('先把至少一個景點標成「必去」', 'err');
    setBusy(true);
    try {
      const out = await suggestNearby({
        apiKey: settings.apiKey,
        model: settings.model,
        must,
        known: spots,
        perSpot: must.length > 8 ? 2 : 3,
      });
      const r = mergeSpots(out);
      toast(`新增 ${r.added} 個周邊推薦，請到「分類」決定要不要去`);
    } catch (e) {
      toast(describeError(e), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="view list">
      <div className="toolbar">
        <div className="chips" role="tablist">
          {FILTERS.map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={`chip f-${f}`} onClick={() => setFilter(f)}>
              {f === 'all' ? '全部' : STATUS_LABEL[f]} {f === 'all' ? spots.length : spots.filter((s) => s.status === f).length}
            </button>
          ))}
        </div>
        <input type="search" placeholder="搜尋景點、區域、類型" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="nearby">
        <div>
          <b>必去景點的周邊推薦</b>
          <p>AI 依你的 {must.length} 個必去景點，推薦順路值得去的地方。</p>
        </div>
        <button className="primary" disabled={busy || !must.length} onClick={nearby}>
          {busy ? '尋找中…' : '幫我找'}
        </button>
      </div>

      {shown.length === 0 && <p className="empty">沒有符合的景點。</p>}

      {[...groups].map(([city, areas]) => (
        <div key={city} className="city">
          <h3>{city}</h3>
          {[...areas].map(([area, list]) => (
            <div key={area} className="area">
              <h4>
                {area} <span>{list.length}</span>
              </h4>
              <ul>
                {list
                  .sort((a, b) => order[a.status] - order[b.status] || mentionCount(b) - mentionCount(a))
                  .map((s) => (
                    <li key={s.id} className={`item s-${s.status}`}>
                      <button className="item-head" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                        <span className="dot" />
                        <span className="nm">{s.nameZh}</span>
                        <span className="meta">
                          {s.category}
                          {mentionCount(s) > 1 && ` · ${mentionCount(s)} 篇`}
                          {s.source === 'nearby' && ' · AI 推薦'}
                          {(s.reservation || s.closedDays) && ' · ⚠'}
                        </span>
                      </button>
                      <div className="seg" role="group" aria-label="分類">
                        {(['must', 'maybe', 'skip'] as Status[]).map((st) => (
                          <button key={st} className={`st-${st}`} aria-pressed={s.status === st} onClick={() => setStatus(s.id, st)}>
                            {STATUS_LABEL[st]}
                          </button>
                        ))}
                      </div>
                      {open === s.id && (
                        <div className="detail">
                          <div className="ja">{s.nameJa}</div>
                          <p>{s.summary}</p>
                          <Facts s={s} />
                          <Quotes s={s} articles={articles} />
                          {s.geo === 'ai' && <p className="warn-text">位置為 AI 估計，未能用地圖資料核對。</p>}
                          <div className="row">
                            <button onClick={() => showOnMap(s.id)}>在地圖上看</button>
                            <MapLink s={s} />
                            <button className="ghost" onClick={() => removeSpot(s.id)}>
                              刪除
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}
