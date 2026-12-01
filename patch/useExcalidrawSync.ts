import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../store';
import { useExcalidrawFilesStore } from '../store/excalidrawFiles';
import { useLiveRoom } from './useLiveRoom';
import { recordReplay } from './replayHistory';

export const useExcalidrawSync = (tabId: number) => {
  const theme = useAppStore(s => s.theme);
  const updateTab = useAppStore(s => s.updateTab);
  const { setFiles, getFiles } = useExcalidrawFilesStore();
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [ready, setReady] = useState(false);
  const initial = useRef(useAppStore.getState().tabs.find(t => t.id === tabId));
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const initialized = useRef(false);
  const loaded = useRef(false);
  const live = useLiveRoom(ready ? api : null, tabId);
  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); }, [theme]);

  // This callback belongs to a single mounted canvas. Late events from a
  // previous canvas cannot write into a different tab, even during hydration.
  const onChange = useCallback((elements: readonly OrderedExcalidrawElement[], state: AppState, files: BinaryFiles) => {
    if (!mounted.current || useAppStore.getState().currentTabId !== tabId || !loaded.current || state.isLoading) return;
    if (!initialized.current) {
      const expected = initial.current?.elements.filter(e => !e.isDeleted) || [];
      const ids = new Set(elements.map(e => e.id));
      if (expected.some(e => !ids.has(e.id))) return;
      initialized.current = true;
      setReady(true);
    }
    const scene = api?.getSceneElementsIncludingDeleted() || elements;
    updateTab(tabId, {
      elements: scene,
      appState: { viewBackgroundColor: state.viewBackgroundColor, zoom: state.zoom, scrollX: state.scrollX, scrollY: state.scrollY }
    });
    if (state.cursorButton === "up" && !state.newElement && !state.editingTextElement && !state.multiElement) recordReplay(tabId, scene);
    void setFiles(files);
    live.sceneChanged(scene, files);
    live.sendView(state);
  }, [tabId, api, updateTab, setFiles, live.sceneChanged, live.sendView]);
  const onPointerUpdate = useCallback(
    ({ pointer }: { pointer: { x: number; y: number } }) => live.sendPointer(pointer),
    [live.sendPointer],
  );
  const initialData = useCallback(async () => {
    const tab = initial.current;
    const all = await getFiles();
    const files = Object.fromEntries((tab?.elements || []).flatMap(e =>
      e.type === 'image' && e.fileId && all[e.fileId] ? [[e.fileId, all[e.fileId]]] : []));
    loaded.current = true;
    return { elements: tab?.elements || [], appState: { viewBackgroundColor: '#ffffff', scrollX: 0, scrollY: 0, zoom: { value: 1 }, ...tab?.appState, theme } as Partial<AppState>, files };
  }, [theme, getFiles]);
  const excalidrawProps = useMemo(() => ({
    excalidrawAPI: setApi, theme, onChange, onPointerUpdate, initialData,
  }), [theme, onChange, onPointerUpdate, initialData]);
  return { live, excalidrawProps };
};
