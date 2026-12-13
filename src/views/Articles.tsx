import { useState } from 'react';
import { useStore } from '../store';
import { describeError, extractSpots } from '../ai';
import { SAMPLE_SPOTS } from '../sample';

export function Articles({ toast, goTriage }: { toast: (t: string, k?: 'ok' | 'err') => void; goTriage: () => void }) {
  const { articles, settings, spots, addArticle, updateArticle, removeArticle, mergeSpots } = useStore();
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  async function run(articleId: string, body: string, link?: string) {
    setBusy(articleId);
    try {
      const out = await extractSpots({
        apiKey: settings.apiKey,
        model: settings.model,
        articleId,
        text: body,
        url: link,
        existing: useStore.getState().spots,
      });
      const r = mergeSpots(out.spots);
      updateArticle(articleId, { title: out.title, extractedAt: Date.now(), spotCount: out.spots.length, error: undefined });
      toast(`找到 ${out.spots.length} 個地點：新增 ${r.added} 個，${r.merged} 個與既有景點合併`);
    } catch (e) {
      const msg = describeError(e);
      updateArticle(articleId, { error: msg });
      toast(msg, 'err');
    } finally {
      setBusy(null);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    const link = url.trim() || undefined;
    if (!body && !link) return;
    if (!settings.apiKey) {
      toast('請先到「設定」輸入 Claude API 金鑰', 'err');
      return;
    }
    const id = addArticle({ title: link ? link.replace(/^https?:\/\//, '').slice(0, 40) : body.slice(0, 24), url: link, text: body });
    setText('');
    setUrl('');
    await run(id, body, link);
  }

  const loadSample = () => {
    const r = mergeSpots(SAMPLE_SPOTS);
    toast(`已載入 ${r.added} 個示範景點`);
    goTriage();
  };

  return (
    <section className="view articles">
      <form className="paste" onSubmit={submit}>
        <h2>貼上旅遊文章</h2>
        <p className="hint">
          從 Dcard、PTT、部落格複製整篇文章貼上，AI 會找出提到的景點、餐廳和店家，並與之前的文章合併。
        </p>
        <label htmlFor="url">文章網址（選填，方便之後回頭看）</label>
        <input id="url" type="url" inputMode="url" placeholder="https://www.dcard.tw/f/travel/p/..." value={url} onChange={(e) => setUrl(e.target.value)} />
        <label htmlFor="body">文章內容</label>
        <textarea
          id="body"
          rows={8}
          placeholder="把文章全文貼在這裡。只填網址、不貼內容也可以試試，但 Dcard 等網站常擋外部讀取，貼內容最穩。"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="row">
          <button className="primary" disabled={!!busy || (!text.trim() && !url.trim())}>
            {busy ? 'AI 閱讀中…（約 20~60 秒）' : '萃取景點'}
          </button>
          <span className="count">{text.length ? `${text.length} 字` : ''}</span>
        </div>
      </form>

      {articles.length === 0 && spots.length === 0 && (
        <div className="empty">
          <p>還沒有文章。想先看看效果？</p>
          <button onClick={loadSample}>載入京都大阪示範景點</button>
        </div>
      )}

      {articles.length > 0 && (
        <>
          <h3>已讀取的文章（{articles.length}）</h3>
          <ul className="alist">
            {articles.map((a) => (
              <li key={a.id}>
                <div className="atitle">
                  <b>{a.title}</b>
                  {a.url && (
                    <a href={a.url} target="_blank" rel="noopener">
                      原文
                    </a>
                  )}
                </div>
                <div className="ameta">
                  {busy === a.id
                    ? 'AI 閱讀中…'
                    : a.error
                      ? <span className="err">失敗：{a.error}</span>
                      : a.extractedAt
                        ? `找到 ${a.spotCount} 個地點 · ${new Date(a.extractedAt).toLocaleDateString('zh-TW')}`
                        : '尚未萃取'}
                </div>
                <div className="row">
                  <button disabled={!!busy} onClick={() => run(a.id, a.text, a.url)}>
                    {a.error ? '重試' : '重新萃取'}
                  </button>
                  <button
                    className="ghost"
                    onClick={() => {
                      removeArticle(a.id);
                      toast('已刪除文章（已分類的景點會保留）');
                    }}
                  >
                    刪除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
