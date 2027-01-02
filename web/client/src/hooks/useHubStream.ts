import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useHubStore } from '@/store/useHubStore';
import type { HubWsEvent } from '@/types/hub';

export function useHubStream(enabled: boolean): void {
  const qc = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let retryTimer: number | null = null;
    let backoffMs = 1000;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);

      ws.onopen = () => {
        backoffMs = 1000;
        useHubStore.getState().setWsConnected(true);
      };

      ws.onmessage = (ev) => {
        let msg: HubWsEvent;
        try {
          msg = JSON.parse(String(ev.data)) as HubWsEvent;
        } catch {
          return;
        }
        const st = useHubStore.getState();

        switch (msg.type) {
          case 'telemetry':
            st.setTelemetry(msg.data);
            break;
          case 'run_started':
            st.startLive(msg.data.topicId, msg.data.run.id);
            void qc.invalidateQueries({ queryKey: ['topics'] });
            void qc.invalidateQueries({ queryKey: ['topic', msg.data.topicId] });
            break;
          case 'run_status':
            st.updateLivePhase(msg.data.topicId, msg.data.runId, msg.data.phase);
            break;
          case 'run_delta':
            st.updateLiveText(msg.data.topicId, msg.data.runId, msg.data.fullText);
            break;
          case 'run_tool':
            st.upsertLiveTool(msg.data.topicId, msg.data.runId, msg.data.tool);
            break;
          case 'run_finished': {
            st.clearLive(msg.data.topicId);
            void qc.invalidateQueries({ queryKey: ['topics'] });
            void qc.invalidateQueries({ queryKey: ['topic', msg.data.topicId] });
            void qc.invalidateQueries({ queryKey: ['inbox'] });
            if (
              st.readAloud &&
              msg.data.assistantMessage?.content &&
              typeof window !== 'undefined' &&
              'speechSynthesis' in window
            ) {
              try {
                window.speechSynthesis.cancel();
                const utter = new SpeechSynthesisUtterance(
                  msg.data.assistantMessage.content.slice(0, 600)
                );
                window.speechSynthesis.speak(utter);
              } catch {
                // ignore speech synthesis errors
              }
            }
            break;
          }
          case 'inbox_updated':
            void qc.invalidateQueries({ queryKey: ['inbox'] });
            void qc.invalidateQueries({ queryKey: ['topics'] });
            break;
          case 'topic_updated':
            void qc.invalidateQueries({ queryKey: ['topics'] });
            void qc.invalidateQueries({ queryKey: ['topic', msg.data.id] });
            break;
        }
      };

      ws.onclose = () => {
        useHubStore.getState().setWsConnected(false);
        if (!closed) {
          retryTimer = window.setTimeout(connect, backoffMs);
          backoffMs = Math.min(10_000, backoffMs * 1.5);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [enabled, qc]);
}
