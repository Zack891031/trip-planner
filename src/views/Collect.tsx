import { CalendarDays, Check, Compass, Sparkles, Undo2 } from 'lucide-react';
import { useStore } from '../store';
import { go, useUI } from '../ui';
import { SAMPLE_SPOTS } from '../sample';
import { toast } from '../ui';
import { findNearby } from '../importer';
import { goPlan } from '../actions';
import { AddArticle, ArticleList } from './Articles';
import { TriageDeck } from './Triage';
import { CapacityMeter } from '../components/CapacityMeter';

/**
 * 收集：加文章和分類在同一頁。
 * 有卡片就先分類（加文章收成一行），分完了就帶到排行程。
 */
export function Collect() {
  const { spots, articles, mergeSpots } = useStore();
  const unsorted = spots.filter((s) => s.status === 'unsorted').length;
  const fresh = spots.length === 0 && articles.length === 0;

  const loadSample = () => {
    const r = mergeSpots(SAMPLE_SPOTS);
    toast(`已載入 ${r.added} 個示範景點，開始分類吧`);
  };

  if (fresh)
    return (
      <section className="view collect">
        <AddArticle key="full" compact={false} />
        <Intro onSample={loadSample} />
      </section>
    );

  return (
    <section className="view collect">
      <AddArticle key="bar" compact={spots.length > 0} />
      <CapacityMeter />
      {unsorted > 0 ? <TriageDeck /> : <AllSorted />}
      <ArticleList />
    </section>
  );
}

function Intro({ onSample }: { onSample: () => void }) {
  return (
    <section className="intro" aria-labelledby="intro-h">
      <h2 id="intro-h">從文章到行程</h2>
      {/* 沒有在看遊記的人：從地圖挑景點 */}
      <button className="intro-explore" onClick={() => go('explore')}>
        <span>
          <b>還沒有想去的地方？</b>
          <small>到「探索」看日本地圖，各地的季節、城市和必去景點都整理好了</small>
        </span>
        <Compass aria-hidden />
      </button>
      {/* 像路線圖一樣，依序走 */}
      <ol className="route">
        <li className="here">
          <b>加入文章</b>
          <span>貼 Dcard、部落格的連結或截圖，AI 抓出裡面的景點</span>
        </li>
        <li>
          <b>分類</b>
          <span>一張張看照片和網友評價，決定必去、可去、不去；上面會顯示還塞不塞得下</span>
        </li>
        <li>
          <b>排行程</b>
          <span>自動分到每一天，估好交通、疲勞度，建議住哪一區</span>
        </li>
        <li>
          <b>出發</b>
          <span>每段路都能直接開 Google 地圖導航</span>
        </li>
      </ol>
      <div className="intro-try">
        <span>想先看看效果？</span>
        <button onClick={onSample}>載入京都大阪示範景點</button>
      </div>
    </section>
  );
}

/** 都分好了：下一步就是排行程；也可以再找順路的景點 */
function AllSorted() {
  const { spots, undo, history, plan } = useStore();
  const nearbyBusy = useUI((s) => s.nearbyBusy);
  const must = spots.filter((s) => s.status === 'must').length;
  const maybe = spots.filter((s) => s.status === 'maybe').length;
  const nearbyDone = spots.some((s) => s.source === 'nearby');

  return (
    <div className="terminal">
      <Check className="big-ic" aria-hidden />
      <h2>都分好了</h2>
      <p className="tally">
        <span className="c-must">必去 {must}</span>
        <span className="c-maybe">可去 {maybe}</span>
      </p>
      {must + maybe > 0 ? (
        <>
          <button className="primary big" onClick={goPlan}>
            <CalendarDays aria-hidden />
            {plan ? '看行程' : '排行程'}
          </button>
          {must > 0 && (
            <button onClick={() => findNearby()} disabled={nearbyBusy}>
              <Sparkles aria-hidden />
              {nearbyBusy ? '正在找順路的景點…' : nearbyDone ? '再找一次必去附近的景點' : '找必去景點附近順路的地方'}
            </button>
          )}
        </>
      ) : (
        <p>還沒有標成必去或可去的景點，再加一篇文章看看。</p>
      )}
      {history.length > 0 && (
        <button className="link" onClick={undo}>
          <Undo2 aria-hidden />
          復原上一個
        </button>
      )}
    </div>
  );
}
