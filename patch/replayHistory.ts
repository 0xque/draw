import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { createStore, get, update } from 'idb-keyval';
import { appendScene, fingerprint, initialHistory, type ReplayHistory } from './replayTimeline';

const store = createStore('draw-replay-v1', 'boards');
const last = new Map<number, string>();
const queues = new Map<number, Promise<void>>();
const memory = new Map<number, ReplayHistory>();

export function recordReplay(tabId: number, scene: readonly ExcalidrawElement[]) {
  const signature = fingerprint(scene);
  if (last.get(tabId) === signature) return;
  last.set(tabId, signature);
  const snapshot = structuredClone(scene);
  const now = Date.now();
  const task = (queues.get(tabId) || Promise.resolve()).then(async () => {
    const next = (old?: ReplayHistory) => old?.schema === 1 ? appendScene(old, snapshot, now) : initialHistory(snapshot);
    try {
      await update<ReplayHistory>(String(tabId), old => {
        const result = next(old || memory.get(tabId));
        memory.set(tabId, result);
        return result;
      }, store);
    } catch {
      memory.set(tabId, next(memory.get(tabId)));
    }
  });
  queues.set(tabId, task);
  void task.finally(() => { if (queues.get(tabId) === task) queues.delete(tabId); });
}

export async function readReplay(tabId: number, scene: readonly ExcalidrawElement[]): Promise<ReplayHistory> {
  recordReplay(tabId, scene);
  await queues.get(tabId);
  try {
    return await get<ReplayHistory>(String(tabId), store) || memory.get(tabId) || initialHistory(scene);
  } catch {
    return memory.get(tabId) || initialHistory(scene);
  }
}
