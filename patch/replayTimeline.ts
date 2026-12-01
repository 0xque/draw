import type { ExcalidrawElement, NonDeletedExcalidrawElement } from '@excalidraw/excalidraw/element/types';

export type ReplayEvent = { at: number; changes: ExcalidrawElement[]; removed: string[]; order?: string[] };
export type ReplayHistory = { schema: 1; base: ExcalidrawElement[]; events: ReplayEvent[]; estimated: boolean; trimmed: boolean };
const visible = (scene: readonly ExcalidrawElement[]) => scene.filter(e => !e.isDeleted) as NonDeletedExcalidrawElement[];
const stamp = (e: ExcalidrawElement) => [e.id, e.version, e.versionNonce, e.index, e.isDeleted].join(':');
export const fingerprint = (scene: readonly ExcalidrawElement[]) => scene.map(stamp).join('|');
export function applyEvent(scene: readonly ExcalidrawElement[], event: ReplayEvent) {
  const map = new Map(scene.map(e => [e.id, e]));
  event.removed.forEach(id => map.delete(id));
  event.changes.forEach(e => map.set(e.id, e));
  return event.order ? event.order.flatMap(id => map.has(id) ? [map.get(id)!] : []) : [...map.values()];
}
export function replayHead(history: ReplayHistory) {
  return history.events.reduce(applyEvent, history.base);
}
export function initialHistory(scene: readonly ExcalidrawElement[]): ReplayHistory {
  const elements = visible(scene);
  return { schema: 1, base: [], estimated: elements.length > 0, trimmed: false,
    events: elements.map((e, i) => ({ at: i * 220, changes: [e], removed: [] })) };
}
export function appendScene(history: ReplayHistory, scene: readonly ExcalidrawElement[], at: number): ReplayHistory {
  const prev = replayHead(history);
  const next = visible(scene);
  const old = new Map(prev.map(e => [e.id, e]));
  const ids = new Set(next.map(e => e.id));
  const changes = next.filter(e => !old.has(e.id) || stamp(old.get(e.id)!) !== stamp(e));
  const removed = prev.filter(e => !ids.has(e.id)).map(e => e.id);
  const newOrder = next.map(e => e.id);
  const naturalOrder = [...prev.filter(e => ids.has(e.id)).map(e => e.id), ...changes.filter(e => !old.has(e.id)).map(e => e.id)];
  const order = naturalOrder.join('|') === newOrder.join('|') ? undefined : newOrder;
  if (!changes.length && !removed.length && !order) return history;
  const events = [...history.events, { at, changes, removed, order }];
  let base = history.base;
  let trimmed = history.trimmed;
  // Keep bounded local history. Fold older events into a non-destructive starting frame.
  let size = events.reduce((n, e) => n + JSON.stringify(e).length, 0);
  while (events.length > 400 || (size > 5_000_000 && events.length > 1)) {
    const event = events.shift()!;
    size -= JSON.stringify(event).length;
    base = applyEvent(base, event);
    trimmed = true;
  }
  return { ...history, base, events, trimmed };
}
type Step = { start: number; duration: number; event: ReplayEvent };
export function buildTimeline(history: ReplayHistory) {
  const steps: Step[] = [];
  let time = 0;
  let previous = 0;
  let scene = history.base;
  for (const event of history.events) {
    const ids = new Set(scene.map(e => e.id));
    // A pasted group of strokes should still reveal one pen stroke at a time.
    const split = !event.removed.length && !event.order && event.changes.length > 1 &&
      event.changes.every(e => e.type === 'freedraw' && !ids.has(e.id));
    const parts = split ? event.changes.map(e => ({ at: event.at, changes: [e], removed: [] })) : [event];
    for (const part of parts) {
      const gap = previous && event.at > previous ? event.at - previous : 220;
      const duration = Math.min(650, Math.max(160, gap));
      steps.push({ start: time, duration, event: part });
      time += duration;
      previous = event.at;
    }
    scene = applyEvent(scene, event);
  }
  return { base: history.base, steps, duration: time, final: visible(scene),
    all: visible([...history.base, ...history.events.flatMap(e => e.changes)]) };
}
export type Timeline = ReturnType<typeof buildTimeline>;
export function sceneAt(timeline: Timeline, time: number): NonDeletedExcalidrawElement[] {
  if (time >= timeline.duration) return timeline.final;
  let scene = timeline.base;
  for (const { start, duration, event } of timeline.steps) {
    if (time <= start) break;
    if (time >= start + duration) { scene = applyEvent(scene, event); continue; }
    const fraction = (time - start) / duration;
    const existing = new Set(scene.map(e => e.id));
    const changes = event.changes.flatMap(e => {
      if (!existing.has(e.id) && e.type === 'freedraw' && e.points.length > 1) {
        const count = Math.max(1, Math.ceil(e.points.length * fraction));
        return [{ ...e, points: e.points.slice(0, count), pressures: e.pressures.slice(0, count), lastCommittedPoint: null }];
      }
      return fraction >= 0.65 ? [e] : [];
    });
    scene = applyEvent(scene, { ...event, changes, removed: fraction >= 0.65 ? event.removed : [], order: fraction >= 0.65 ? event.order : undefined });
    break;
  }
  return visible(scene);
}
