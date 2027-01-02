import { create } from 'zustand';
import type { NavSection, ToolEvent, VmTelemetry } from '@/types/hub';

export interface LiveStreamState {
  runId: string;
  phase: string;
  fullText: string;
  tools: ToolEvent[];
  startedAtMs: number;
}

interface HubStore {
  section: NavSection;
  activeTopicId: string;
  mobileNavOpen: boolean;
  wsConnected: boolean;
  readAloud: boolean;
  telemetry: VmTelemetry | null;
  liveByTopic: Record<string, LiveStreamState>;

  setSection: (s: NavSection) => void;
  openTopic: (topicId: string) => void;
  setMobileNavOpen: (open: boolean) => void;
  setWsConnected: (connected: boolean) => void;
  setReadAloud: (enabled: boolean) => void;
  setTelemetry: (t: VmTelemetry) => void;
  startLive: (topicId: string, runId: string) => void;
  updateLivePhase: (topicId: string, runId: string, phase: string) => void;
  updateLiveText: (topicId: string, runId: string, fullText: string) => void;
  upsertLiveTool: (topicId: string, runId: string, tool: ToolEvent) => void;
  clearLive: (topicId: string) => void;
}

export const useHubStore = create<HubStore>((set) => ({
  section: 'command',
  activeTopicId: 'boss',
  mobileNavOpen: false,
  wsConnected: false,
  readAloud: false,
  telemetry: null,
  liveByTopic: {},

  setSection: (section) =>
    set((s) => ({
      section,
      activeTopicId: section === 'command' ? 'boss' : s.activeTopicId,
      mobileNavOpen: false,
    })),

  openTopic: (topicId) =>
    set({
      section: topicId === 'boss' ? 'command' : 'topics',
      activeTopicId: topicId,
      mobileNavOpen: false,
    }),

  setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  setReadAloud: (readAloud) => set({ readAloud }),
  setTelemetry: (telemetry) => set({ telemetry }),

  startLive: (topicId, runId) =>
    set((s) => ({
      liveByTopic: {
        ...s.liveByTopic,
        [topicId]: {
          runId,
          phase: 'Starting agent…',
          fullText: s.liveByTopic[topicId]?.runId === runId ? s.liveByTopic[topicId].fullText : '',
          tools: s.liveByTopic[topicId]?.runId === runId ? s.liveByTopic[topicId].tools : [],
          startedAtMs: s.liveByTopic[topicId]?.runId === runId ? s.liveByTopic[topicId].startedAtMs : Date.now(),
        },
      },
    })),

  updateLivePhase: (topicId, runId, phase) =>
    set((s) => {
      const cur = s.liveByTopic[topicId] ?? {
        runId,
        phase,
        fullText: '',
        tools: [],
        startedAtMs: Date.now(),
      };
      return {
        liveByTopic: {
          ...s.liveByTopic,
          [topicId]: { ...cur, runId, phase },
        },
      };
    }),

  updateLiveText: (topicId, runId, fullText) =>
    set((s) => {
      const cur = s.liveByTopic[topicId] ?? {
        runId,
        phase: 'Responding…',
        fullText: '',
        tools: [],
        startedAtMs: Date.now(),
      };
      return {
        liveByTopic: {
          ...s.liveByTopic,
          [topicId]: { ...cur, runId, fullText, phase: 'Responding…' },
        },
      };
    }),

  upsertLiveTool: (topicId, runId, tool) =>
    set((s) => {
      const cur = s.liveByTopic[topicId] ?? {
        runId,
        phase: `Running ${tool.name}…`,
        fullText: '',
        tools: [],
        startedAtMs: Date.now(),
      };
      const idx = cur.tools.findIndex((t) => t.id === tool.id);
      const nextTools =
        idx >= 0 ? cur.tools.map((t, i) => (i === idx ? tool : t)) : [...cur.tools, tool];
      return {
        liveByTopic: {
          ...s.liveByTopic,
          [topicId]: { ...cur, runId, tools: nextTools },
        },
      };
    }),

  clearLive: (topicId) =>
    set((s) => {
      const next = { ...s.liveByTopic };
      delete next[topicId];
      return { liveByTopic: next };
    }),
}));
