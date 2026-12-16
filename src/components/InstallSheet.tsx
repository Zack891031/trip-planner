import { useEffect, useRef } from 'react';
import { Copy, Ellipsis, EllipsisVertical, ExternalLink, Share, Smartphone, SquarePlus, X } from 'lucide-react';
import { canPrompt, isLine, promptInstall, snoozeInstall, where } from '../install';
import { useStore } from '../store';
import { toast, useUI } from '../ui';

/** 圖示做成小按鈕的樣子，跟手機上看到的一樣 */
const Key = ({ icon: Icon, label }: { icon: typeof Share; label?: string }) => (
  <span className="key-ic">
    <Icon aria-hidden />
    {label}
  </span>
);

/** 加入主畫面的教學：依 iPhone、Android、LINE 等 App 裡的瀏覽器給不同步驟 */
export function InstallSheet() {
  useUI((s) => s.installTick);
  const hasSpots = useStore((s) => s.spots.some((x) => x.source !== 'sample'));
  const dlg = useRef<HTMLDialogElement>(null);
  const w = where();
  const direct = w === 'android' && canPrompt();

  useEffect(() => {
    dlg.current?.showModal();
  }, []);

  const close = () => {
    snoozeInstall();
    useUI.setState({ installOpen: false });
  };
  const link = location.origin + location.pathname;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast('已複製網址，貼到 Safari 或 Chrome 打開');
    } catch {
      toast(`複製不了，請手動輸入 ${link}`, 'err');
    }
  };

  const inApp = w === 'in-app';
  return (
    <dialog ref={dlg} className="sheet install-sheet" onClose={close} onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
      <div className="sheet-in">
        <header>
          <h2>
            <Smartphone aria-hidden /> {inApp ? '請用 Safari 或 Chrome 打開' : '加到主畫面'}
          </h2>
          <button type="button" className="icon" aria-label="關閉" onClick={() => dlg.current?.close()}>
            <X />
          </button>
        </header>

        {inApp ? (
          <>
            <p>LINE、Facebook 這類 App 裡的瀏覽器沒辦法加入主畫面，關掉後收藏的東西也可能不見。</p>
            {isLine() ? (
              <button className="primary wide" onClick={() => location.assign(`${link}?openExternalBrowser=1`)}>
                <ExternalLink aria-hidden />
                用手機的瀏覽器打開
              </button>
            ) : (
              <ol className="steps install-steps">
                <li>
                  點右上角的 <Key icon={Ellipsis} />
                </li>
                <li>選「用瀏覽器開啟」或「在 Safari 中打開」</li>
              </ol>
            )}
            <button className="wide" onClick={copy}>
              <Copy aria-hidden />
              複製網址
            </button>
          </>
        ) : direct ? (
          <>
            <p>加到主畫面後，從圖示打開就像一般 App：全螢幕、沒有網址列，離線也看得到已收藏的景點。</p>
            <button className="primary wide" onClick={() => promptInstall()}>
              <SquarePlus aria-hidden />
              加入主畫面
            </button>
          </>
        ) : (
          <>
            <p>加到主畫面後，從圖示打開就像一般 App：全螢幕、沒有網址列，離線也看得到已收藏的景點。</p>
            {w === 'android' ? (
              <ol className="steps install-steps">
                <li>
                  點 Chrome 右上角的 <Key icon={EllipsisVertical} />
                </li>
                <li>
                  選 <Key icon={SquarePlus} label="加入主畫面" /> 或「安裝應用程式」
                </li>
                <li>按「安裝」，之後從主畫面的 Trip Planner 打開</li>
              </ol>
            ) : (
              <ol className="steps install-steps">
                <li>
                  {w === 'ios-other' ? (
                    <>
                      點網址列右邊的 <Key icon={Share} label="分享" />
                    </>
                  ) : (
                    <>
                      點 Safari 的 <Key icon={Share} label="分享" />
                      <small>在下方或上方的工具列；找不到的話先點 <Key icon={Ellipsis} /></small>
                    </>
                  )}
                </li>
                <li>
                  往下滑，選 <Key icon={SquarePlus} label="加入主畫面" />
                </li>
                <li>按右上角的「加入」，之後從主畫面的 Trip Planner 打開</li>
              </ol>
            )}
            {(w === 'ios' || w === 'ios-other') && (
              <p className="hint">
                iPhone 上，主畫面的 App 和瀏覽器分開存資料：在這裡收藏的景點不會帶過去，密碼也要再輸入一次，所以建議現在就加。
                {hasSpots && '已經收了不少景點的話，先到「設定」匯出備份，再到主畫面的 App 匯入。'}
              </p>
            )}
          </>
        )}

        <button className="ghost wide" onClick={() => dlg.current?.close()}>
          之後再說
        </button>
      </div>
    </dialog>
  );
}
