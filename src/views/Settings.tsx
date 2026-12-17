import { useEffect, useState } from 'react';
import { Download, Eye, EyeOff, FileUp, GraduationCap, Settings2, Smartphone, Trash2 } from 'lucide-react';
import { startTour } from '../tour';
import { isStandalone, where } from '../install';
import { openTrip, useUI } from '../ui';
import { checkPassword } from '../server';
import { useStore } from '../store';
import { MODELS } from '../ai';
import { twd } from '../cost';
import { saveFile } from '../maps';

const MODEL_SHORT: Record<string, string> = {
  'claude-opus-5-5': 'Opus 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-haiku-5-5': 'Haiku 5.5',
};

export function Settings({ toast }: { toast: (t: string, k?: 'ok' | 'err') => void }) {
  const { settings, setSettings, importAll, reset, usage, clearUsage } = useStore();
  const [show, setShow] = useState(false);
  const server = useUI((x) => x.server);
  const me = useUI((x) => x.me);
  // 打開設定時更新這個月的用量
  useEffect(() => {
    const pw = useStore.getState().settings.serverPassword;
    if (server && pw) checkPassword(pw).catch(() => useUI.setState({ me: null }));
  }, [server]);
  const [confirm, setConfirm] = useState<'reset' | 'usage' | null>(null);
  const rate = settings.usdTwd;

  const total = usage.reduce((t, u) => t + u.usd, 0);
  const now = new Date();
  const month = usage.filter((u) => {
    const d = new Date(u.at);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });
  const monthUsd = month.reduce((t, u) => t + u.usd, 0);
  const byKind = (k: 'extract' | 'nearby') => usage.filter((u) => u.kind === k);
  const extractRuns = new Set(byKind('extract').map((u) => u.articleId)).size;
  const recent = [...usage].reverse().slice(0, 15);

  const exportJson = async () => {
    const { trip, articles, spots, usage, plan, stays } = useStore.getState();
    await saveFile(
      `${trip.name || 'trip'}-${new Date().toLocaleDateString('sv')}.json`,
      JSON.stringify({ app: 'trip-planner', version: 1, trip, articles, spots, usage, plan, stays }, null, 2),
      'application/json',
    );
  };

  const importJson = async (f: File) => {
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== 'trip-planner' || !Array.isArray(d.spots)) throw new Error('不是這個 App 匯出的檔案');
      importAll({ trip: d.trip, articles: d.articles ?? [], spots: d.spots, plan: d.plan, stays: d.stays });
      toast(`已匯入 ${d.spots.length} 個景點`);
    } catch (e) {
      toast('匯入失敗：' + (e instanceof Error ? e.message : String(e)), 'err');
    }
  };

  // 手機瀏覽器裡（還沒加到主畫面）才顯示
  const [canInstall] = useState(() => !isStandalone() && where() !== 'desktop');

  return (
    <section className="view settings">
      {canInstall && (
        <div className="panel">
          <h2>加到主畫面</h2>
          <p className="hint">從主畫面的圖示打開，就像一般 App：全螢幕、沒有網址列。</p>
          <button className="small" onClick={() => useUI.setState({ installOpen: true })}>
            <Smartphone aria-hidden />
            怎麼加入主畫面
          </button>
        </div>
      )}
      <div className="panel">
        <h2>AI 花費</h2>
        <div className="fare">
          <div>
            <span>累計</span>
            <b>{twd(total, rate)}</b>
            <small>US${total.toFixed(3)}</small>
          </div>
          <div>
            <span>本月</span>
            <b>{twd(monthUsd, rate)}</b>
            <small>{month.length} 次呼叫</small>
          </div>
          <div>
            <span>平均每篇文章</span>
            <b>{extractRuns ? twd(byKind('extract').reduce((t, u) => t + u.usd, 0) / extractRuns, rate) : '—'}</b>
            <small>{extractRuns} 篇</small>
          </div>
        </div>
        {recent.length > 0 && (
          <table className="ledger">
            <thead>
              <tr>
                <th>時間</th>
                <th>項目</th>
                <th>模型</th>
                <th>花費</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((u) => (
                <tr key={u.id}>
                  <td>{new Date(u.at).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="lbl">{u.label}</td>
                  <td>{MODEL_SHORT[u.model] ?? u.model}</td>
                  <td className="num">{twd(u.usd, rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="hint">
          依每次回應的實際 token 用量和官方定價換算，跟帳單可能有幾毛錢的差異；以{' '}
          <a href="https://platform.claude.com/settings/billing" target="_blank" rel="noopener">
            Claude Console 帳單
          </a>{' '}
          為準。網頁讀取（Jina Reader）免費。
        </p>
        <div className="row">
          <label className="inline">
            匯率 1 美元 =
            <input type="number" min={1} step={0.1} inputMode="decimal" value={rate} onChange={(e) => setSettings({ usdTwd: Number(e.target.value) || 32 })} />
            台幣
          </label>
          {usage.length > 0 &&
            (confirm === 'usage' ? (
              <>
                <button
                  className="danger"
                  onClick={() => {
                    clearUsage();
                    setConfirm(null);
                  }}
                >
                  確定清除紀錄
                </button>
                <button className="ghost" onClick={() => setConfirm(null)}>
                  取消
                </button>
              </>
            ) : (
              <button className="ghost" onClick={() => setConfirm('usage')}>
                清除花費紀錄
              </button>
            ))}
        </div>
      </div>

      <div className="panel">
        <h2>使用教學</h2>
        <p className="hint">一步步帶你看探索、收集、景點和行程怎麼用，大約一分鐘。</p>
        <button className="small" onClick={startTour}>
          <GraduationCap aria-hidden />
          再看一次使用教學
        </button>
      </div>

      <div className="panel">
        <h2>旅行</h2>
        <p className="hint">名稱、日期、天數、機票、節奏和交通方式，都在「旅行設定」裡。</p>
        <button className="small" onClick={() => openTrip()}>
          <Settings2 aria-hidden />
          打開旅行設定
        </button>
        <label className="inline">
          匯率 1 日圓 =
          <input type="number" min={0.01} step={0.01} inputMode="decimal" value={settings.jpyTwd ?? 0.21} onChange={(e) => setSettings({ jpyTwd: Number(e.target.value) || 0.21 })} />
          台幣（換算交通費用）
        </label>
        <label className="check">
          <input type="checkbox" checked={settings.photos} onChange={(e) => setSettings({ photos: e.target.checked })} />
          <span>
            顯示景點照片
            <br />
            <small className="hint">從維基百科找照片，會把景點名稱送到 wikipedia.org。餐廳、小店通常找不到。</small>
          </span>
        </label>
        <p className="hint">
          電車時間用 App 內建的全日本鐵路網估算（車站資料來自「駅データ.jp」2018 年版，新幹線另外補上），包含走到車站、等車和轉乘，但沒有時刻表；實際班次請用「導航」看 Google 地圖。2018 年以後才開通的車站可能沒有。
        </p>
      </div>

      <div className="panel">
        <h2>{server ? 'AI' : 'Claude API'}</h2>
        {server ? (
          <div className="server-ai">
            <p className="hint">這個網站的 AI 由伺服器提供，費用由架設的人負擔，每個人每月有額度。</p>
            {me && settings.serverPassword ? (
              <p>
                <b>{me.name}</b>，{me.month.replace('-', ' 年 ')} 月用了 US${me.usedUsd.toFixed(2)}
                {me.limitUsd != null && `（上限 US$${me.limitUsd}）`}
              </p>
            ) : (
              <p className="warn-text">{settings.serverPassword ? '密碼不對或伺服器連不上，請重新輸入。' : '還沒輸入密碼。'}</p>
            )}
            <div className="row">
              <button className="small" onClick={() => useUI.setState({ keyOpen: true, keyPending: null })}>
                {settings.serverPassword ? '換密碼' : '輸入密碼'}
              </button>
              {settings.serverPassword && (
                <button
                  className="small"
                  onClick={() => {
                    setSettings({ serverPassword: '' });
                    useUI.setState({ me: null });
                  }}
                >
                  登出
                </button>
              )}
            </div>
            <label className="check">
              <input type="checkbox" checked={settings.share !== false} onChange={(e) => setSettings({ share: e.target.checked })} />
              <span>
                分享我收藏的地點
                <br />
                <small className="hint">
                  標成必去、可去的地點會出現在其他人探索頁的「大家也去」，至少 2 個人收藏才會顯示，也不會顯示是誰收藏的。只送地點和 AI 寫的介紹，不送文章原句、旅行日期和筆記。關掉後你的清單會從伺服器上拿掉。
                </small>
              </span>
            </label>
          </div>
        ) : (
          <p className="hint">
            到{' '}
            <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">
              Claude Console
            </a>{' '}
            建立金鑰。金鑰只存在這台裝置的瀏覽器裡。
          </p>
        )}
        <div className="grid">
          {!server && (
            <label>
              API 金鑰
              <span className="row nowrap">
                <input
                  type={show ? 'text' : 'password'}
                  autoComplete="off"
                  placeholder="sk-ant-..."
                  value={settings.apiKey}
                  onChange={(e) => setSettings({ apiKey: e.target.value.trim() })}
                />
                <button type="button" className="icon" aria-label={show ? '隱藏金鑰' : '顯示金鑰'} onClick={() => setShow(!show)}>
                  {show ? <EyeOff /> : <Eye />}
                </button>
              </span>
            </label>
          )}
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
        <label className="check">
          <input type="checkbox" checked={settings.useJina} onChange={(e) => setSettings({ useJina: e.target.checked })} />
          <span>先用 Jina Reader 讀取連結（免費，較能讀到 Dcard）。文章網址會送到 r.jina.ai；關閉後改由 Claude 自己讀，費用稍高。</span>
        </label>
      </div>

      <div className="panel">
        <h2>資料</h2>
        <p className="hint">資料存在這台裝置的瀏覽器裡。換手機或清除瀏覽器前，先匯出備份。</p>
        <div className="row">
          <button onClick={exportJson}>
            <Download aria-hidden />
            匯出備份
          </button>
          <label className="btn">
            <FileUp aria-hidden />
            匯入備份
            <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
          </label>
          {confirm === 'reset' ? (
            <>
              <button
                className="danger"
                onClick={() => {
                  reset();
                  setConfirm(null);
                  toast('已清除所有文章和景點');
                  openTrip('setup');
                }}
              >
                確定清除
              </button>
              <button className="ghost" onClick={() => setConfirm(null)}>
                取消
              </button>
            </>
          ) : (
            <button className="ghost" onClick={() => setConfirm('reset')}>
              <Trash2 aria-hidden />
              清除所有文章和景點
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
