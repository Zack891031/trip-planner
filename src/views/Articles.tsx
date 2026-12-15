import { useRef, useState } from 'react';
import { ChevronDown, ClipboardPaste, ExternalLink, FileText, Images, Link2, LoaderCircle, Plus, RotateCw, Trash2 } from 'lucide-react';
import { twd } from '../cost';
import { useStore } from '../store';
import { toast, useUI } from '../ui';
import { findUrl } from '../reader';
import { importImages, importLink, importText, retryArticle } from '../importer';

type Mode = 'link' | 'images' | 'text';
const MODES: [Mode, string, typeof Link2][] = [
  ['link', '貼連結', Link2],
  ['images', '傳截圖', Images],
  ['text', '貼全文', FileText],
];

/**
 * 加入文章。已經有卡片要分類時收成一行，不搶分類的位置；
 * 處理中可以繼續分類，好了新卡片會直接排進來。
 */
export function AddArticle({ compact }: { compact: boolean }) {
  const job = useUI((s) => s.job);
  const articles = useStore((s) => s.articles);
  const [open, setOpen] = useState(!compact);
  const [mode, setMode] = useState<Mode>('link');
  const [link, setLink] = useState('');
  const [text, setText] = useState('');
  const [textUrl, setTextUrl] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const expanded = open || !compact;
  const jobTitle = job && articles.find((a) => a.id === job.id)?.title;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (job) return;
    if (mode === 'link') {
      const url = findUrl(link);
      if (!url) return toast('找不到網址，請確認貼上的是文章連結', 'err');
      if (!importLink(url)) return setMode('images');
      setLink('');
    } else if (mode === 'text') {
      const body = text.trim();
      // 貼上的其實只是一個連結
      const onlyUrl = findUrl(body);
      if (onlyUrl && body.length < onlyUrl.length + 60) {
        if (!importLink(onlyUrl)) return setMode('images');
      } else importText(body, textUrl.trim() || undefined);
      setText('');
      setTextUrl('');
    } else {
      importImages(files);
      setFiles([]);
      if (fileInput.current) fileInput.current.value = '';
    }
    if (compact) setOpen(false);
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

  const canSubmit = !job && (mode === 'link' ? !!link.trim() : mode === 'text' ? !!text.trim() : files.length > 0);
  const isAndroid = /Android/i.test(navigator.userAgent);

  const progress = job && (
    <p className="job" role="status">
      <LoaderCircle className="spin" aria-hidden />
      <span>
        <b>{job.stage}</b>
        <small>
          {jobTitle ? `${jobTitle}，` : ''}約 20~60 秒{compact ? '，可以先繼續分類' : ''}
        </small>
      </span>
    </p>
  );

  if (!expanded)
    return (
      <div className="add-bar">
        {progress ?? (
          <button className="add-open" onClick={() => setOpen(true)}>
            <Plus aria-hidden />
            再加一篇文章
          </button>
        )}
      </div>
    );

  return (
    <form className="paste" onSubmit={submit}>
      <header className="paste-head">
        <h2>加入旅遊文章</h2>
        {compact && (
          <button type="button" className="ghost small" onClick={() => setOpen(false)}>
            收起
          </button>
        )}
      </header>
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
          <p className="hint">適用任何 App（Dcard、小紅書、IG）。用長截圖或連續截幾張，一次選起來上傳，AI 會看圖找景點。截圖不會被保存。</p>
          <label className="drop">
            <input ref={fileInput} type="file" accept="image/*" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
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

      {progress ?? (
        <button className="primary" disabled={!canSubmit}>
          {mode === 'link' ? '讀取並整理景點' : '整理景點'}
        </button>
      )}
    </form>
  );
}

/** 已加入的文章：平常收起來，要重試、刪除時再打開 */
export function ArticleList() {
  const { articles, settings, removeArticle } = useStore();
  const job = useUI((s) => s.job);
  if (!articles.length) return null;
  const failed = articles.filter((a) => a.error).length;

  return (
    <details className="articles-box" open={failed > 0 || undefined}>
      <summary>
        <span>
          已加入的文章（{articles.length}）{failed > 0 && <em className="err">，{failed} 篇失敗</em>}
        </span>
        <ChevronDown aria-hidden />
      </summary>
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
              {job?.id === a.id ? (
                job.stage
              ) : a.error ? (
                <span className="err">失敗：{a.error}</span>
              ) : a.extractedAt ? (
                <>
                  <span>{a.spotCount} 個地點</span>
                  <span>{a.kind === 'images' ? `截圖 ${a.imageCount ?? ''} 張` : a.kind === 'link' ? '連結' : '全文'}</span>
                  <span>{new Date(a.extractedAt).toLocaleDateString('zh-TW')}</span>
                </>
              ) : (
                '尚未整理'
              )}
              {a.costUsd ? <b className="cost">{twd(a.costUsd, settings.usdTwd)}</b> : null}
            </div>
            <div className="row">
              {a.kind !== 'images' && (
                <button disabled={!!job} onClick={() => retryArticle(a)}>
                  <RotateCw aria-hidden />
                  {a.error ? '重試' : '重新整理'}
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
    </details>
  );
}
