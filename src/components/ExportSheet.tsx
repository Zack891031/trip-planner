import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useStore } from '../store';
import { STATUS_LABEL, type Status } from '../types';
import { saveFile, toKml } from '../maps';

/** 匯出成 KML，再匯入 Google 我的地圖：手機的 Google 地圖 App 就能看到整份清單 */
export function ExportSheet({ onClose, toast }: { onClose: () => void; toast: (t: string, k?: 'ok' | 'err') => void }) {
  const { spots, trip } = useStore();
  const [pick, setPick] = useState<Record<Status, boolean>>({ must: true, maybe: true, unsorted: false, skip: false });
  const dlg = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dlg.current?.showModal();
  }, []);

  const chosen = (Object.keys(pick) as Status[]).filter((s) => pick[s]);
  const count = spots.filter((s) => pick[s.status]).length;

  async function run() {
    const name = `${trip.name || '旅行'}.kml`;
    const r = await saveFile(name, toKml(trip.name || '旅行', spots, chosen), 'application/vnd.google-earth.kml+xml');
    if (r !== 'cancelled') toast(`已匯出 ${count} 個景點，接著照下方步驟匯入`);
  }

  return (
    <dialog ref={dlg} className="sheet" onClose={onClose} onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
      <div className="sheet-in">
        <header>
          <h2>匯出到 Google 地圖</h2>
          <button className="icon" aria-label="關閉" onClick={() => dlg.current?.close()}>
            <X />
          </button>
        </header>
        <p className="hint">Google 沒有開放直接寫入「已儲存清單」，所以要用「我的地圖」中轉，存好後手機的 Google 地圖 App 就看得到。</p>
        <fieldset>
          <legend>要匯出哪些</legend>
          {(['must', 'maybe', 'unsorted'] as Status[]).map((s) => (
            <label key={s} className="check">
              <input type="checkbox" checked={pick[s]} onChange={(e) => setPick({ ...pick, [s]: e.target.checked })} />
              <span>
                {STATUS_LABEL[s]}（{spots.filter((x) => x.status === s).length}）
              </span>
            </label>
          ))}
        </fieldset>
        <button className="primary wide" disabled={!count} onClick={run}>
          <Download aria-hidden />
          匯出 {count} 個景點（KML 檔）
        </button>
        <ol className="steps">
          <li>
            用電腦打開{' '}
            <a href="https://www.google.com/maps/d/" target="_blank" rel="noopener">
              Google 我的地圖
            </a>
            ，按「建立新地圖」。手機版網頁不能匯入，要用電腦。
          </li>
          <li>在左側圖層按「匯入」，選剛剛的 KML 檔（在手機上匯出可以先存到 Google 雲端硬碟，匯入時從雲端硬碟選）。</li>
          <li>匯入後幫地圖取個名字，例如「{trip.name}」。</li>
          <li>手機打開 Google 地圖 App →「你」或「已儲存」→「地圖」，就能看到這張地圖並從任一點開始導航。</li>
        </ol>
      </div>
    </dialog>
  );
}
