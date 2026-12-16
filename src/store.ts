import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Article, Plan, Settings, Spot, Status, Trip } from './types';
import type { UsageEntry } from './cost';
import type { Stay } from './plan/hubs';
import { DEFAULT_TRANSPORT, type Mode } from './plan/transport';
import { distanceKm, normalizeName } from './geo';
import { autoName, timesFromFlight } from './plan/flight';
import type { Visit } from './plan/today';

const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** 同一個地方：日文名正規化後相同，或 250 公尺內且名稱互相包含 */
export function isSamePlace(a: Pick<Spot, 'nameJa' | 'nameZh' | 'lat' | 'lng'>, b: Pick<Spot, 'nameJa' | 'nameZh' | 'lat' | 'lng'>) {
  const na = normalizeName(a.nameJa);
  const nb = normalizeName(b.nameJa);
  if (na && na === nb) return true;
  if (normalizeName(a.nameZh) === normalizeName(b.nameZh)) return true;
  const near = distanceKm(a, b) < 0.25;
  return near && (na.includes(nb) || nb.includes(na));
}

interface State {
  trip: Trip;
  settings: Settings;
  articles: Article[];
  spots: Spot[];
  history: { id: string; prev: Status }[];
  usage: UsageEntry[];
  addUsage: (u: Omit<UsageEntry, 'id' | 'at'>) => void;
  clearUsage: () => void;

  setTrip: (t: Partial<Trip>) => void;
  setSettings: (s: Partial<Settings>) => void;
  addArticle: (a: Omit<Article, 'id' | 'addedAt'>) => string;
  updateArticle: (id: string, patch: Partial<Article>) => void;
  removeArticle: (id: string) => void;
  /** 加入景點並與既有景點合併，回傳新增數與合併數 */
  mergeSpots: (incoming: Omit<Spot, 'id' | 'createdAt' | 'status' | 'geo'>[]) => { added: number; merged: number };
  setStatus: (id: string, status: Status) => void;
  undo: () => void;
  updateSpot: (id: string, patch: Partial<Spot>) => void;
  removeSpot: (id: string) => void;
  /** 從探索加入：已經有同一個地方就只改分類，沒有就新增；回傳景點 id */
  addExplore: (spot: Omit<Spot, 'id' | 'createdAt' | 'status'>, status: Status) => string;
  plan: Plan | null;
  setPlan: (p: Plan | null) => void;
  /** 把景點移到第 day 天的第 index 個位置；day = -1 代表移出行程。pin = 同時固定在那天 */
  moveInPlan: (id: string, day: number, index?: number, pin?: boolean) => void;
  /** 固定在第 day 天；null = 取消固定 */
  pinSpot: (id: string, day: number | null) => void;
  clearChanges: () => void;
  setDay: (day: number, ids: string[]) => void;
  /** 指定某段路的交通方式；null = 恢復自動 */
  setLegMode: (key: string, mode: Mode | null) => void;
  /** 每晚住哪（第 n 晚 = 第 n+1 天晚上）；null = 還沒決定 */
  stays: (Stay | null)[];
  setStays: (s: (Stay | null)[]) => void;
  setStayNight: (n: number, s: Stay | null) => void;
  /** 旅途中每一站的進度，key 是「第幾天:景點 id」 */
  visits: Record<string, Visit>;
  setVisit: (key: string, v: Visit | null) => void;
  clearVisits: (day: number) => void;
  importAll: (data: Pick<State, 'trip' | 'articles' | 'spots'> & { plan?: Plan | null; stays?: (Stay | null)[] }) => void;
  reset: () => void;
}

const defaultTrip: Trip = { name: '我的日本旅行', startDate: '', days: 5, pace: 'normal', arriveTime: '14:00', leaveTime: '12:00', transport: DEFAULT_TRANSPORT };

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      trip: defaultTrip,
      settings: { apiKey: '', model: 'claude-opus-5-5', useJina: true, usdTwd: 32, jpyTwd: 0.21, photos: true },
      articles: [],
      spots: [],
      history: [],
      usage: [],
      plan: null,
      stays: [],
      visits: {},

      setVisit: (key, v) => {
        const visits = { ...get().visits };
        if (v) visits[key] = v;
        else delete visits[key];
        set({ visits });
      },
      clearVisits: (day) => set({ visits: Object.fromEntries(Object.entries(get().visits).filter(([k]) => !k.startsWith(`${day}:`))) }),
      setStays: (stays) => set({ stays }),
      setStayNight: (n, s) => {
        const stays = [...get().stays];
        while (stays.length <= n) stays.push(null);
        stays[n] = s;
        set({ stays });
      },
      setPlan: (plan) => set({ plan }),
      moveInPlan: (id, day, index, pin) => {
        const plan = get().plan;
        if (!plan) return;
        const days = plan.days.map((d) => d.filter((x) => x !== id));
        // 天數加長後，新的日子還沒有陣列
        while (day >= 0 && days.length <= day) days.push([]);
        if (day >= 0) days[day].splice(index ?? days[day].length, 0, id);
        const pins = { ...plan.pins };
        if (day < 0) delete pins[id];
        else if (pin) pins[id] = day;
        else if (pins[id] !== undefined) pins[id] = day;
        set({ plan: { ...plan, days, pins } });
      },
      pinSpot: (id, day) => {
        const plan = get().plan;
        if (!plan) return;
        const pins = { ...plan.pins };
        if (day === null) delete pins[id];
        else pins[id] = day;
        set({ plan: { ...plan, pins } });
      },
      clearChanges: () => {
        const plan = get().plan;
        if (plan?.changes?.length) set({ plan: { ...plan, changes: [] } });
      },
      setLegMode: (key, mode) => {
        const plan = get().plan;
        if (!plan) return;
        const legModes = { ...plan.legModes };
        if (mode) legModes[key] = mode;
        else delete legModes[key];
        set({ plan: { ...plan, legModes } });
      },
      setDay: (day, ids) => {
        const plan = get().plan;
        if (!plan) return;
        const days = [...plan.days];
        while (days.length <= day) days.push([]);
        days[day] = ids;
        set({ plan: { ...plan, days } });
      },

      addUsage: (u) => {
        set({ usage: [...get().usage, { ...u, id: uid(), at: Date.now() }] });
        if (u.articleId) {
          set({
            articles: get().articles.map((a) => (a.id === u.articleId ? { ...a, costUsd: (a.costUsd ?? 0) + u.usd } : a)),
          });
        }
      },
      clearUsage: () => set({ usage: [], articles: get().articles.map((a) => ({ ...a, costUsd: undefined })) }),

      // 機票時間改了就重算第一天、最後一天的時間；名稱沒自己改過就跟著目的地和天數
      setTrip: (t) => {
        const next = { ...get().trip, ...t };
        if ('flight' in t) Object.assign(next, timesFromFlight(next.flight));
        if (t.name !== undefined) next.nameCustom = !!t.name.trim() && t.name !== autoName(next);
        if (!next.nameCustom) next.name = autoName(next);
        set({ trip: next });
      },
      setSettings: (s) => set({ settings: { ...get().settings, ...s } }),

      addArticle: (a) => {
        const id = uid();
        set({ articles: [{ ...a, id, addedAt: Date.now() }, ...get().articles] });
        return id;
      },
      updateArticle: (id, patch) =>
        set({ articles: get().articles.map((a) => (a.id === id ? { ...a, ...patch } : a)) }),
      removeArticle: (id) =>
        set({
          articles: get().articles.filter((a) => a.id !== id),
          // 移除這篇文章的提及；沒有其他來源、也還沒分類的文章景點一併移除
          spots: get()
            .spots.map((s) => ({ ...s, mentions: s.mentions.filter((m) => m.articleId !== id) }))
            .filter((s) => s.mentions.length > 0 || s.source !== 'article' || s.status !== 'unsorted'),
        }),

      mergeSpots: (incoming) => {
        const spots = [...get().spots];
        let added = 0;
        let merged = 0;
        for (const inc of incoming) {
          const i = spots.findIndex((s) => isSamePlace(s, inc));
          if (i >= 0) {
            const cur = spots[i];
            const newMentions = inc.mentions.filter((m) => !cur.mentions.some((c) => c.articleId === m.articleId));
            spots[i] = {
              ...cur,
              mentions: [...cur.mentions, ...newMentions],
              reservation: cur.reservation ?? inc.reservation,
              closedDays: cur.closedDays ?? inc.closedDays,
              bestTime: cur.bestTime ?? inc.bestTime,
              ticket: cur.ticket ?? inc.ticket,
              // 多篇文章的看點、小撇步合在一起（去掉重複）
              highlights: uniq([...(cur.highlights ?? []), ...(inc.highlights ?? [])]).slice(0, 5),
              tips: uniq([...(cur.tips ?? []), ...(inc.tips ?? [])]).slice(0, 6),
            };
            merged++;
          } else {
            spots.push({ ...inc, id: uid(), createdAt: Date.now(), status: 'unsorted', geo: 'ai' });
            added++;
          }
        }
        set({ spots });
        return { added, merged };
      },

      setStatus: (id, status) => {
        const s = get().spots.find((x) => x.id === id);
        if (!s) return;
        set({
          spots: get().spots.map((x) => (x.id === id ? { ...x, status } : x)),
          history: [...get().history.slice(-49), { id, prev: s.status }],
        });
      },
      undo: () => {
        const h = get().history;
        const last = h[h.length - 1];
        if (!last) return;
        set({
          spots: get().spots.map((x) => (x.id === last.id ? { ...x, status: last.prev } : x)),
          history: h.slice(0, -1),
        });
      },
      updateSpot: (id, patch) => set({ spots: get().spots.map((x) => (x.id === id ? { ...x, ...patch } : x)) }),
      removeSpot: (id) => set({ spots: get().spots.filter((x) => x.id !== id) }),
      addExplore: (inc, status) => {
        const cur = get().spots.find((s) => isSamePlace(s, inc));
        if (cur) {
          if (cur.status !== status) get().setStatus(cur.id, status);
          return cur.id;
        }
        const id = uid();
        set({ spots: [...get().spots, { ...inc, id, createdAt: Date.now(), status }] });
        return id;
      },

      importAll: (data) =>
        set({ trip: { ...defaultTrip, setup: true, ...data.trip }, articles: data.articles, spots: data.spots, plan: data.plan ?? null, stays: data.stays ?? [], history: [] }),
      reset: () => set({ trip: { ...defaultTrip, setup: false }, articles: [], spots: [], plan: null, stays: [], visits: {}, history: [] }),
    }),
    {
      name: 'trip-planner-v1',
      version: 1,
      partialize: (s) => ({ trip: s.trip, settings: s.settings, articles: s.articles, spots: s.spots, usage: s.usage, plan: s.plan, stays: s.stays, visits: s.visits }),
      // 舊版資料缺少的新欄位，補上預設值
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>;
        const trip = { ...current.trip, ...p.trip };
        // 舊版沒有「建立旅行」：已經有資料的就不再問
        if (trip.setup === undefined) trip.setup = !!(p.spots?.length || p.articles?.length);
        if (trip.nameCustom === undefined) trip.nameCustom = trip.name !== defaultTrip.name;
        return { ...current, ...p, settings: { ...current.settings, ...p.settings }, trip };
      },
    },
  ),
);
