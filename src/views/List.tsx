import { useState } from 'react';
import { ChevronDown, Footprints, Map as MapIcon, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { useStore } from '../store';
import { STATUS_LABEL, type Spot, type Status } from '../types';
import { Facts, Highlights, MapActions, Quotes, Tips, mentionCount, stayText } from '../components/SpotInfo';
import { Gallery } from '../components/Gallery';
import { ExportSheet } from '../components/ExportSheet';
import { Photo } from '../components/Photo';
import { describeError, suggestNearby } from '../ai';
import { MAX_ROUTE_STOPS, gmRoute, orderByNearest } from '../maps';
import { twd } from '../cost';

const FILTERS: (Status | 'all')[] = ['all', 'must', 'maybe', 'unsorted', 'skip'];

export function List({ toast, showOnMap }: { toast: (t: string, k?: 'ok' | 'err') => void; showOnMap: (id: string) => void }) {
  const { spots, articles, settings, setStatus, removeSpot, mergeSpots, addUsage } = useStore();
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [exporting, setExporting] = useState(false);

  const must = spots.filter((s) => s.status === 'must');
  const shown = spots
    .filter((s) => filter === 'all' || s.status === filter)
    .filter((s) => !q || (s.nameZh + s.nameJa + s.area + s.city + s.category).includes(q));

  // 依城市 → 區域分組，每個區域畫成一條路線，看出哪些可以排在同一天
  const groups = new Map<string, Map<string, Spot[]>>();
  for (const s of shown) {
    const c = groups.get(s.city) ?? new Map();
    c.set(s.area, [...(c.get(s.area) ?? []), s]);
    groups.set(s.city, c);
  }
  const order: Record<Status, number> = { must: 0, maybe: 1, unsorted: 2, skip: 3 };

  async function nearby() {
    if (!settings.apiKey) return toast('請先到「設定」輸入 Claude API 金鑰', 'err');
    if (!must.length) return toast('先把至少一個景點標成「必去」', 'err');
    setBusy(true);
    let usd = 0;
    try {
      const out = await suggestNearby({
        apiKey: settings.apiKey,
        model: settings.model,
        must,
        known: spots,
        perSpot: must.length > 8 ? 2 : 3,
        onUsage: (u) => {
          usd += u.usd;
          addUsage({ ...u, kind: 'nearby', label: `周邊推薦（${must.length} 個必去）` });
        },
      });
      const r = mergeSpots(out);
      toast(`新增 ${r.added} 個周邊推薦，花費 ${twd(usd, settings.usdTwd)}，到「分類」決定要不要去`);
    } catch (e) {
      toast(describeError(e), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="view list">
      <div className="toolbar">
        <div className="chips scroll" role="tablist" aria-label="篩選">
          {FILTERS.map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={`chip f-${f}`} onClick={() => setFilter(f)}>
              {f !== 'all' && <i className={`dot s-${f}`} />}
              {f === 'all' ? '全部' : STATUS_LABEL[f]}
              <b>{f === 'all' ? spots.length : spots.filter((s) => s.status === f).length}</b>
            </button>
          ))}
        </div>
        <div className="search">
          <Search aria-hidden />
          <input type="search" aria-label="搜尋" placeholder="搜尋景點、區域、類型" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <div className="actions-bar">
        <button className="primary small" disabled={busy || !must.length} onClick={nearby}>
          <Sparkles aria-hidden />
          {busy ? '尋找中…' : '必去景點周邊推薦'}
        </button>
        <button className="small" disabled={!spots.length} onClick={() => setExporting(true)}>
          <Upload aria-hidden />
          匯出到 Google 地圖
        </button>
      </div>

      {shown.length === 0 && <p className="empty">{spots.length ? '沒有符合的景點。' : '還沒有景點，先到「文章」加入旅遊文章。'}</p>}

      {[...groups].map(([city, areas]) => (
        <div key={city} className="city">
          <h3>{city}</h3>
          {[...areas].map(([area, list]) => {
            const going = orderByNearest(list.filter((s) => s.status === 'must' || s.status === 'maybe'));
            const mins = going.reduce((t, s) => t + s.stayMinutes, 0);
            return (
              <div key={area} className="line">
                <div className="line-head">
                  <h4>{area}</h4>
                  {going.length > 0 && <span className="line-meta">去 {going.length} 個，約 {stayText(mins)}</span>}
                  {going.length > 1 && (
                    <a className="btn small" href={gmRoute(going)} target="_blank" rel="noopener" title={going.length > MAX_ROUTE_STOPS ? `只會帶入前 ${MAX_ROUTE_STOPS} 個` : undefined}>
                      <Footprints aria-hidden />
                      步行串連
                    </a>
                  )}
                </div>
                <ul className={`stations${settings.photos ? ' with-photos' : ''}`}>
                  {list
                    .sort((a, b) => order[a.status] - order[b.status] || mentionCount(b) - mentionCount(a))
                    .map((s) => (
                      <li key={s.id} className={`station s-${s.status}`}>
                        <button className="st-head" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                          <span className="nm">{s.nameZh}</span>
                          <span className="meta">
                            {s.category}
                            {mentionCount(s) > 1 && `，${mentionCount(s)} 篇推薦`}
                            {s.source === 'nearby' && '，周邊推薦'}
                            {(s.reservation || s.closedDays) && <em>，需注意</em>}
                          </span>
                        </button>
                        <span className={`st-pick s-${s.status}`}>
                          <select aria-label={`${s.nameZh} 分類`} value={s.status} onChange={(e) => setStatus(s.id, e.target.value as Status)}>
                            {(['must', 'maybe', 'unsorted', 'skip'] as Status[]).map((st) => (
                              <option key={st} value={st}>
                                {STATUS_LABEL[st]}
                              </option>
                            ))}
                          </select>
                          <ChevronDown aria-hidden />
                        </span>
                        <Photo s={s} className="thumb" />
                        {open === s.id && (
                          <div className="detail">
                            <Gallery s={s} className="wide-photo" />
                            <div className="ja" lang="ja">
                              {s.nameJa}
                            </div>
                            <p>{s.summary}</p>
                            <Highlights s={s} />
                            <Quotes s={s} articles={articles} />
                            <Tips s={s} />
                            <Facts s={s} />
                            {s.geo === 'ai' && s.geoChecked && <p className="warn-text">位置是 AI 估計的，地圖資料裡找不到可核對的點。</p>}
                            <div className="row">
                              <MapActions s={s} />
                              <button onClick={() => showOnMap(s.id)}>
                                <MapIcon aria-hidden />
                                在地圖上看
                              </button>
                              <button className="ghost" onClick={() => removeSpot(s.id)}>
                                <Trash2 aria-hidden />
                                刪除
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                </ul>
              </div>
            );
          })}
        </div>
      ))}
      {exporting && <ExportSheet onClose={() => setExporting(false)} toast={toast} />}
    </section>
  );
}
