import { useState } from 'react';
import { useStore } from '../store';
import { MODELS } from '../ai';
import { PACE_LABEL, type Pace } from '../types';

export function Settings({ toast }: { toast: (t: string, k?: 'ok' | 'err') => void }) {
  const { settings, setSettings, trip, setTrip, importAll, reset } = useStore();
  const [show, setShow] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const exportJson = () => {
    const { trip, articles, spots } = useStore.getState();
    const blob = new Blob([JSON.stringify({ app: 'trip-planner', version: 1, trip, articles, spots }, null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${trip.name || 'trip'}-${new Date().toLocaleDateString('sv')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (f: File) => {
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== 'trip-planner' || !Array.isArray(d.spots)) throw new Error('不是這個 App 匯出的檔案');
      importAll({ trip: d.trip, articles: d.articles ?? [], spots: d.spots });
      toast(`已匯入 ${d.spots.length} 個景點`);
    } catch (e) {
      toast('匯入失敗：' + (e instanceof Error ? e.message : String(e)), 'err');
    }
  };

  return (
    <section className="view settings">
      <h2>旅行設定</h2>
      <div className="grid">
        <label>
          旅行名稱
          <input value={trip.name} onChange={(e) => setTrip({ name: e.target.value })} />
        </label>
        <label>
          出發日期（還沒決定可以先空著）
          <input type="date" value={trip.startDate} onChange={(e) => setTrip({ startDate: e.target.value })} />
        </label>
        <label>
          天數
          <input type="number" min={1} max={30} value={trip.days} onChange={(e) => setTrip({ days: Math.max(1, Number(e.target.value) || 1) })} />
        </label>
        <label>
          旅行節奏
          <select value={trip.pace} onChange={(e) => setTrip({ pace: e.target.value as Pace })}>
            {(Object.keys(PACE_LABEL) as Pace[]).map((p) => (
              <option key={p} value={p}>
                {PACE_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <h2>Claude API</h2>
      <p className="hint">
        萃取景點和周邊推薦會呼叫 Claude API，費用由你的帳號支付；一篇文章約台幣 1~5 元。到{' '}
        <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">
          Claude Console
        </a>{' '}
        建立金鑰。金鑰只存在這台裝置的瀏覽器裡，不要把載入金鑰的網址或裝置借給別人。
      </p>
      <div className="grid">
        <label>
          API 金鑰
          <span className="row">
            <input
              type={show ? 'text' : 'password'}
              autoComplete="off"
              placeholder="sk-ant-..."
              value={settings.apiKey}
              onChange={(e) => setSettings({ apiKey: e.target.value.trim() })}
            />
            <button type="button" onClick={() => setShow(!show)}>
              {show ? '隱藏' : '顯示'}
            </button>
          </span>
        </label>
        <label>
          模型
          <select value={settings.model} onChange={(e) => setSettings({ model: e.target.value })}>
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <h2>讀取連結</h2>
      <label className="check">
        <input type="checkbox" checked={settings.useJina} onChange={(e) => setSettings({ useJina: e.target.checked })} />
        <span>
          先用 Jina Reader 讀取網頁（免費、較快、也較能讀到 Dcard）。文章網址會送到 r.jina.ai 這個第三方服務；關閉後改由 Claude 自己讀，費用稍高、成功率較低。
        </span>
      </label>

      <h2>資料</h2>
      <p className="hint">資料存在這台裝置的瀏覽器裡。換手機或清除瀏覽器前，記得先匯出備份。</p>
      <div className="row">
        <button onClick={exportJson}>匯出備份</button>
        <label className="btn">
          匯入備份
          <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
        </label>
        {confirmReset ? (
          <>
            <button
              className="danger"
              onClick={() => {
                reset();
                setConfirmReset(false);
                toast('已清除所有文章和景點');
              }}
            >
              確定清除
            </button>
            <button className="ghost" onClick={() => setConfirmReset(false)}>
              取消
            </button>
          </>
        ) : (
          <button className="ghost" onClick={() => setConfirmReset(true)}>
            清除所有資料
          </button>
        )}
      </div>
    </section>
  );
}
