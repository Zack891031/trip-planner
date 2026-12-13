import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, ExternalLink, FileText, Images, Link2, RotateCw, Trash2 } from 'lucide-react';
import { twd } from '../cost';
import { useStore } from '../store';
import { UNREADABLE, describeError, extractSpots } from '../ai';
import { ReadError, findUrl, needsScreenshot, prepareScreenshots, readViaJina } from '../reader';
import { SAMPLE_SPOTS } from '../sample';
import type { Article } from '../types';

type Mode = 'link' | 'images' | 'text';
const MODES: [Mode, string, typeof Link2][] = [
  ['link', '貼連結', Link2],
  ['images', '傳截圖', Images],
  ['text', '貼全文', FileText],
];

const shortUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48);
const SCREENSHOT_TIP = '這個網站擋下了讀取。請在手機上把文章截圖（可用長截圖），改用「傳截圖」。';

export function Articles({
  toast,
  goTriage,
  shared,
  clearShared,
}: {
  toast: (t: string, k?: 'ok' | 'err') => void;
  goTriage: () => void;
  shared: string | null;
  clearShared: () => void;
}) {
  const { articles, settings, spots, addArticle, updateArticle, removeArticle, mergeSpots, addUsage } = useStore();
  const [mode, setMode] = useState<Mode>('link');
  const [link, setLink] = useState('');
  const [text, setText] = useState('');
  const [textUrl, setTextUrl] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<{ id: string; stage: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const existing = () => useStore.getState().spots;

  /** 記錄這次匯入的每一次 API 呼叫，並累計花費給完成訊息使用 */
  function meter(id: string) {
    const m = {
      usd: 0,
      onUsage: (u: { model: string; input: number; output: number; usd: number }) => {
        m.usd += u.usd;
        const title = useStore.getState().articles.find((a) => a.id === id)?.title ?? '文章';
        addUsage({ ...u, kind: 'extract', articleId: id, label: title });
      },
    };
    return m;
  }

  function finish(id: string, out: Awaited<ReturnType<typeof extractSpots>>, usd: number, patch: Partial<Article> = {}) {
    const r = mergeSpots(out.spots);
    updateArticle(id, { title: out.title, extractedAt: Date.now(), spotCount: out.spots.length, error: undefined, ...patch });
    toast(
      out.spots.length
        ? `找到 ${out.spots.length} 個地點：新增 ${r.added} 個${r.merged ? `，合併 ${r.merged} 個` : ''}，花費 ${twd(usd, settings.usdTwd)}`
        : `這篇文章裡沒有找到具體地點，花費 ${twd(usd, settings.usdTwd)}`,
    );
  }

  function fail(id: string, msg: string) {
    updateArticle(id, { error: msg });
    toast(msg, 'err');
  }

  function needKey() {
    if (settings.apiKey) return false;
    toast('請先到「設定」輸入 Claude API 金鑰', 'err');
    return true;
  }

  /** 網址 → 先用 Jina Reader 讀，讀不到再請 Claude 自己讀，都失敗就建議截圖 */
  async function importLink(url: string, articleId?: string) {
    if (needsScreenshot(url)) {
      toast('小紅書、IG、FB 需要登入才看得到內容，請改用「傳截圖」', 'err');
      setMode('images');
      return;
    }
    const id = articleId ?? addArticle({ title: shortUrl(url), url, text: '', kind: 'link' });
    const m = meter(id);
    try {
      let text = '';
      if (settings.useJina) {
        setBusy({ id, stage: '讀取網頁中…' });
        try {
          const r = await readViaJina(url);
          text = r.text;
          updateArticle(id, { text, title: r.title || shortUrl(url), fetchedBy: 'jina' });
        } catch (e) {
          if (!(e instanceof ReadError) && !(e instanceof TypeError)) throw e;
        }
      }
      setBusy({ id, stage: text ? 'AI 萃取景點中…' : 'AI 讀取網頁並萃取中…' });
      let out = await extractSpots({ apiKey: settings.apiKey, model: settings.model, articleId: id, text, url, fetchUrl: !text, existing: existing(), onUsage: m.onUsage });
      let fetchedBy: Article['fetchedBy'] = text ? 'jina' : 'claude';
      if (out.title === UNREADABLE && text) {
        // 讀取服務拿到的是驗證頁之類的內容，換 Claude 自己讀一次
        setBusy({ id, stage: 'AI 讀取網頁並萃取中…' });
        out = await extractSpots({ apiKey: settings.apiKey, model: settings.model, articleId: id, url, fetchUrl: true, existing: existing(), onUsage: m.onUsage });
        fetchedBy = 'claude';
        updateArticle(id, { text: '' });
      }
      if (out.title === UNREADABLE) return fail(id, SCREENSHOT_TIP);
      finish(id, out, m.usd, { fetchedBy });
    } catch (e) {
      fail(id, describeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function importText(body: string, url?: string, articleId?: string) {
    const id = articleId ?? addArticle({ title: body.slice(0, 24), url, text: body, kind: 'text' });
    setBusy({ id, stage: 'AI 萃取景點中…' });
    const m = meter(id);
    try {
      const out = await extractSpots({ apiKey: settings.apiKey, model: settings.model, articleId: id, text: body, url, existing: existing(), onUsage: m.onUsage });
      finish(id, out, m.usd);
    } catch (e) {
      fail(id, describeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function importImages(list: File[]) {
    const id = addArticle({ title: `${list.length} 張截圖`, text: '', kind: 'images' });
    setBusy({ id, stage: '處理截圖中…' });
    const m = meter(id);
    try {
      const images = await prepareScreenshots(list);
      updateArticle(id, { imageCount: images.length });
      setBusy({ id, stage: `AI 看圖萃取中（${images.length} 張）…` });
      const out = await extractSpots({ apiKey: settings.apiKey, model: settings.model, articleId: id, images, existing: existing(), onUsage: m.onUsage });
      if (out.title === UNREADABLE) return fail(id, '截圖裡看不出是旅遊文章，請確認截到的是文章內容');
      finish(id, out, m.usd);
    } catch (e) {
      fail(id, describeError(e));
    } finally {
      setBusy(null);
    }
  }

  // 從其他 App 分享進來的連結：有金鑰就直接開始
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!shared || handled.current === shared) return;
    handled.current = shared;
    clearShared();
    setMode('link');
    setLink(shared);
    if (!busy && !needKey()) {
      setLink('');
      importLink(shared);
    }
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || needKey()) return;
    if (mode === 'link') {
      const url = findUrl(link);
      if (!url) return toast('找不到網址，請確認貼上的是文章連結', 'err');
      setLink('');
      await importLink(url);
    } else if (mode === 'text') {
      const body = text.trim();
      // 貼上的其實只是一個連結
      const onlyUrl = findUrl(body);
      if (onlyUrl && body.length < onlyUrl.length + 60) {
        setText('');
        return importLink(onlyUrl);
      }
      setText('');
      setTextUrl('');
      await importText(body, textUrl.trim() || undefined);
    } else {
      const list = files;
      setFiles([]);
      if (fileInput.current) fileInput.current.value = '';
      await importImages(list);
    }
  }

  async function pasteClipboard() {
    try {
      const t = await navigator.clipboard.readText();
      const url = findUrl(t);
      if (url) setLink(url);
      else toast('剪貼簿裡沒有網址', 'err');
    } catch {
      toast('無法讀取剪貼簿，請長按輸入框貼上', 'err');
    }
  }

  function retry(a: Article) {
    if (busy || needKey()) return;
    if (a.text) importText(a.text, a.url, a.id);
    else if (a.url) importLink(a.url, a.id);
  }

  const loadSample = () => {
    const r = mergeSpots(SAMPLE_SPOTS);
    toast(`已載入 ${r.added} 個示範景點`);
    goTriage();
  };

  const canSubmit = !busy && (mode === 'link' ? !!link.trim() : mode === 'text' ? !!text.trim() : files.length > 0);
  const isAndroid = /Android/i.test(navigator.userAgent);

  return (
    <section className="view articles">
      <form className="paste" onSubmit={submit}>
        <h2>加入旅遊文章</h2>
        <div className="modes" role="tablist">
          {MODES.map(([m, label, Icon]) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}>
              <Icon aria-hidden />
              {label}
            </button>
          ))}
        </div>

        {mode === 'link' && (
          <>
            <p className="hint">
              {isAndroid
                ? '在 Dcard、瀏覽器按「分享」→ 選這個 App，就會自動開始。也可以複製連結貼在這裡。'
                : '在 Dcard 或瀏覽器按「分享」→「拷貝連結」，再回來按「貼上」。'}
              部落格、PTT 大多讀得到；Dcard 有時會擋，擋到時再改傳截圖。
            </p>
            <div className="row nowrap">
              <input
                type="text"
                inputMode="url"
                aria-label="文章連結"
                placeholder="https://www.dcard.tw/f/travel/p/..."
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
              <button type="button" onClick={pasteClipboard}>
                <ClipboardPaste aria-hidden />
                貼上
              </button>
            </div>
          </>
        )}

        {mode === 'images' && (
          <>
            <p className="hint">
              適用任何 App（Dcard、小紅書、IG）。用長截圖或連續截幾張，一次選起來上傳，AI 會看圖找景點。截圖不會被保存。
            </p>
            <label className="drop">
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => setFiles([...(e.target.files ?? [])])}
              />
              <span>{files.length ? `已選 ${files.length} 張截圖` : '點這裡選擇截圖'}</span>
            </label>
          </>
        )}

        {mode === 'text' && (
          <>
            <p className="hint">電腦上可以直接複製整篇文章貼上，最穩定。</p>
            <input type="url" inputMode="url" aria-label="文章網址（選填）" placeholder="文章網址（選填）" value={textUrl} onChange={(e) => setTextUrl(e.target.value)} />
            <textarea rows={8} aria-label="文章內容" placeholder="把文章全文貼在這裡" value={text} onChange={(e) => setText(e.target.value)} />
          </>
        )}

        <div className="row">
          <button className="primary" disabled={!canSubmit}>
            {busy ? busy.stage : mode === 'link' ? '讀取並萃取景點' : '萃取景點'}
          </button>
          {busy && <span className="count">約 20~60 秒</span>}
        </div>
      </form>

      {articles.length === 0 && spots.length === 0 && (
        <section className="intro" aria-labelledby="intro-h">
          <h2 id="intro-h">從文章到行程</h2>
          {/* 像路線圖一樣，四站依序走 */}
          <ol className="route">
            <li className="here">
              <b>加入文章</b>
              <span>貼 Dcard、部落格的連結或截圖，AI 抓出裡面的景點</span>
            </li>
            <li>
              <b>分類</b>
              <span>一張張看，決定必去、可去、不去</span>
            </li>
            <li>
              <b>排行程</b>
              <span>自動分到每一天，估好交通時間和疲勞度</span>
            </li>
            <li>
              <b>出發</b>
              <span>每段路都能直接開 Google 地圖導航</span>
            </li>
          </ol>
          <div className="intro-try">
            <span>想先看看效果？</span>
            <button onClick={loadSample}>載入京都大阪示範景點</button>
          </div>
        </section>
      )}

      {articles.length > 0 && (
        <>
          <h3>已加入的文章（{articles.length}）</h3>
          <ul className="alist">
            {articles.map((a) => (
              <li key={a.id}>
                <div className="atitle">
                  <b>{a.title}</b>
                  {a.url && (
                    <a className="src" href={a.url} target="_blank" rel="noopener" aria-label="開啟原文">
                      <ExternalLink aria-hidden />
                    </a>
                  )}
                </div>
                <div className="ameta">
                  {busy?.id === a.id ? (
                    busy.stage
                  ) : a.error ? (
                    <span className="err">失敗：{a.error}</span>
                  ) : a.extractedAt ? (
                    <>
                      <span>{a.spotCount} 個地點</span>
                      <span>{a.kind === 'images' ? `截圖 ${a.imageCount ?? ''} 張` : a.kind === 'link' ? '連結' : '全文'}</span>
                      <span>{new Date(a.extractedAt).toLocaleDateString('zh-TW')}</span>
                    </>
                  ) : (
                    '尚未萃取'
                  )}
                  {a.costUsd ? <b className="cost">{twd(a.costUsd, settings.usdTwd)}</b> : null}
                </div>
                <div className="row">
                  {a.kind !== 'images' && (
                    <button disabled={!!busy} onClick={() => retry(a)}>
                      <RotateCw aria-hidden />
                      {a.error ? '重試' : '重新萃取'}
                    </button>
                  )}
                  {a.error && a.kind === 'link' && (
                    <button
                      onClick={() => {
                        setMode('images');
                        removeArticle(a.id);
                        scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      改傳截圖
                    </button>
                  )}
                  <button
                    className="ghost"
                    onClick={() => {
                      removeArticle(a.id);
                      toast('已刪除文章（已分類的景點會保留）');
                    }}
                  >
                    <Trash2 aria-hidden />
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
