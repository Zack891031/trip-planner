import { useState } from 'react';
import { List as ListIcon, Map as MapIcon, Upload } from 'lucide-react';
import { useStore } from '../store';
import { STATUS_LABEL, type Status } from '../types';
import { toast } from '../ui';
import { List } from './List';
import { MapView } from '../components/MapView';
import { ExportSheet } from '../components/ExportSheet';

/** 景點：同一份景點，用列表或地圖看 */
export function Spots({ initial }: { initial: 'list' | 'map' }) {
  const { spots, setStatus } = useStore();
  const [view, setView] = useState(initial);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Record<Status, boolean>>({ must: true, maybe: true, unsorted: true, skip: false });
  const [exporting, setExporting] = useState(false);

  return (
    <section className={`view spots${view === 'map' ? ' mapview' : ''}`}>
      <div className="modes two" role="tablist" aria-label="怎麼看">
        <button role="tab" aria-selected={view === 'list'} onClick={() => setView('list')}>
          <ListIcon aria-hidden />
          列表
        </button>
        <button role="tab" aria-selected={view === 'map'} onClick={() => setView('map')}>
          <MapIcon aria-hidden />
          地圖
        </button>
      </div>

      {view === 'list' ? (
        <List
          toast={toast}
          showOnMap={(id) => {
            const s = spots.find((x) => x.id === id);
            if (s && !filter[s.status]) setFilter({ ...filter, [s.status]: true });
            setFocusId(id);
            setView('map');
          }}
        />
      ) : (
        <>
          <div className="map-bar">
            <div className="chips" role="group" aria-label="顯示哪些景點">
              {(['must', 'maybe', 'unsorted', 'skip'] as Status[]).map((s) => (
                <button key={s} className="chip" aria-pressed={filter[s]} onClick={() => setFilter({ ...filter, [s]: !filter[s] })}>
                  <i className={`dot s-${s}`} />
                  {STATUS_LABEL[s]}
                  <b>{spots.filter((x) => x.status === s).length}</b>
                </button>
              ))}
            </div>
            <button className="small" disabled={!spots.length} onClick={() => setExporting(true)}>
              <Upload aria-hidden />
              匯出到 Google 地圖
            </button>
          </div>
          <MapView spots={spots.filter((s) => filter[s.status])} onStatus={setStatus} focusId={focusId} fitKey="status" />
          {exporting && <ExportSheet onClose={() => setExporting(false)} toast={toast} />}
        </>
      )}
    </section>
  );
}
