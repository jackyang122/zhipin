import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  guideApi,
  type GuideBootstrap,
  type GuideProduct,
  type GuideSession,
  type OrbConfig,
  type RedlineRule,
} from './api';
import type { RecommendationBlock } from './parse';

export interface LatestRecommendation {
  block: RecommendationBlock;
  question: string;
  answer: string;
  sessionId: number | null;
}

interface GuideContextValue {
  data: GuideBootstrap | null;
  loadError: string;
  reload: () => Promise<void>;
  products: GuideProduct[];
  productBySku: Map<string, GuideProduct>;
  setProducts: (updater: (prev: GuideProduct[]) => GuideProduct[]) => void;
  setRedlines: (items: RedlineRule[]) => void;
  orb: OrbConfig | null;
  setOrb: (orb: OrbConfig) => void;
  orbDraft: OrbConfig | null;
  setOrbDraft: (orb: OrbConfig | null) => void;
  sceneSku: string;
  setSceneSku: (sku: string) => void;
  sessions: GuideSession[];
  refreshSessions: () => Promise<void>;
  latest: LatestRecommendation | null;
  setLatest: (value: LatestRecommendation | null) => void;
  typing: boolean;
  setTyping: (value: boolean) => void;
}

const GuideContext = createContext<GuideContextValue | null>(null);

export function GuideProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<GuideBootstrap | null>(null);
  const [loadError, setLoadError] = useState('');
  const [sessions, setSessions] = useState<GuideSession[]>([]);
  const [sceneSku, setSceneSku] = useState('LJ-B5-30');
  const [orbDraft, setOrbDraft] = useState<OrbConfig | null>(null);
  const [latest, setLatest] = useState<LatestRecommendation | null>(null);
  const [typing, setTyping] = useState(false);

  const reload = useCallback(async () => {
    try {
      setData(await guideApi.bootstrap());
      setLoadError('');
    } catch {
      setLoadError('商家数据加载失败，请刷新重试');
    }
  }, []);

  const refreshSessions = useCallback(async () => {
    try {
      setSessions((await guideApi.sessions()).items);
    } catch {
      // keep the last known list
    }
  }, []);

  useEffect(() => {
    void reload();
    void refreshSessions();
  }, [reload, refreshSessions]);

  const value = useMemo<GuideContextValue>(() => {
    const products = data?.products ?? [];
    return {
      data,
      loadError,
      reload,
      products,
      productBySku: new Map(products.map((item) => [item.sku, item])),
      setProducts: (updater) => setData((prev) => (prev ? { ...prev, products: updater(prev.products) } : prev)),
      setRedlines: (items) => setData((prev) => (prev ? { ...prev, redlines: items } : prev)),
      orb: data?.orb ?? null,
      setOrb: (orb) => setData((prev) => (prev ? { ...prev, orb } : prev)),
      orbDraft,
      setOrbDraft,
      sceneSku,
      setSceneSku,
      sessions,
      refreshSessions,
      latest,
      setLatest,
      typing,
      setTyping,
    };
  }, [data, loadError, reload, orbDraft, sceneSku, sessions, refreshSessions, latest, typing]);

  return <GuideContext.Provider value={value}>{children}</GuideContext.Provider>;
}

export function useGuide(): GuideContextValue {
  const ctx = useContext(GuideContext);
  if (!ctx) throw new Error('useGuide must be used inside GuideProvider');
  return ctx;
}
