import { useEffect, useRef, useState } from 'react';
import { ExternalLink, KeyRound, X } from 'lucide-react';
import { useStore } from '../store';
import { toast, useUI } from '../ui';
import { checkPassword } from '../server';

/** 第一次用到 AI 時跳出來：說明為什麼要金鑰、去哪裡拿，存好後接著做剛剛的事 */
export function KeySheet() {
  const server = useUI((s) => s.server);
  return server ? <PasswordSheet /> : <ApiKeySheet />;
}

/** 架在伺服器上：金鑰在伺服器，輸入架設的人給的密碼 */
function PasswordSheet() {
  const { keyPending } = useUI();
  const setSettings = useStore((s) => s.setSettings);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dlg.current?.showModal();
  }, []);

  const close = () => useUI.setState({ keyOpen: false, keyPending: null });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const p = pw.trim();
    if (!p) return;
    setBusy(true);
    setErr('');
    try {
      const me = await checkPassword(p);
      setSettings({ serverPassword: p });
      toast(`${me.name}，可以開始用了`);
      const then = keyPending;
      close();
      then?.();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dlg} className="sheet" onClose={close} onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
      <form className="sheet-in" onSubmit={save}>
        <header>
          <h2>
            <KeyRound aria-hidden /> 輸入密碼
          </h2>
          <button type="button" className="icon" aria-label="關閉" onClick={() => dlg.current?.close()}>
            <X />
          </button>
        </header>
        <p>讀文章、整理景點要用 AI。這個網站的 AI 費用由架設的人負擔，輸入他給你的密碼就能用。</p>
        <label>
          密碼
          <input
            type="password"
            autoComplete="current-password"
            placeholder="例如 k7mq-4xra-9vtd"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            aria-invalid={err ? true : undefined}
          />
        </label>
        {err && <p className="warn-text">{err}</p>}
        <p className="hint">密碼只存在這台裝置的瀏覽器裡，換手機要再輸入一次。</p>
        <button className="primary wide" disabled={!pw || busy}>
          {busy ? '確認中…' : keyPending ? '確認，繼續剛剛的動作' : '確認'}
        </button>
      </form>
    </dialog>
  );
}

function ApiKeySheet() {
  const { keyPending } = useUI();
  const setSettings = useStore((s) => s.setSettings);
  const [key, setKey] = useState('');
  const dlg = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dlg.current?.showModal();
  }, []);

  const close = () => useUI.setState({ keyOpen: false, keyPending: null });
  const looksWrong = key.length > 0 && !key.startsWith('sk-ant-');

  function save(e: React.FormEvent) {
    e.preventDefault();
    const k = key.trim();
    if (!k) return;
    setSettings({ apiKey: k });
    const then = keyPending;
    close();
    then?.();
  }

  return (
    <dialog ref={dlg} className="sheet" onClose={close} onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
      <form className="sheet-in" onSubmit={save}>
        <header>
          <h2>
            <KeyRound aria-hidden /> 先設定 AI 金鑰
          </h2>
          <button type="button" className="icon" aria-label="關閉" onClick={() => dlg.current?.close()}>
            <X />
          </button>
        </header>
        <p>讀文章、整理景點要用 Claude。金鑰是你自己的，費用直接算在你的 Claude 帳戶，每篇文章花多少錢都會顯示出來。</p>
        <ol className="steps">
          <li>
            打開{' '}
            <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">
              Claude Console <ExternalLink className="inline-ic" aria-hidden />
            </a>
            ，登入後按「Create Key」。第一次用要先在 Billing 儲值。
          </li>
          <li>複製 sk-ant- 開頭的金鑰，貼在下面。</li>
        </ol>
        <label>
          API 金鑰
          <input
            type="password"
            autoComplete="off"
            placeholder="sk-ant-..."
            value={key}
            onChange={(e) => setKey(e.target.value.trim())}
            aria-invalid={looksWrong || undefined}
          />
        </label>
        {looksWrong && <p className="warn-text">金鑰通常是 sk-ant- 開頭，確認一下有沒有複製完整。</p>}
        <p className="hint">金鑰只存在這台裝置的瀏覽器裡，之後可以在「設定」更換或改用比較便宜的模型。</p>
        <button className="primary wide" disabled={!key}>
          {keyPending ? '儲存，繼續剛剛的動作' : '儲存'}
        </button>
      </form>
    </dialog>
  );
}
