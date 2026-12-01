import { Excalidraw } from '@excalidraw/excalidraw';
import { useLayoutEffect } from 'react';
import TabBar from './components/TabBar';
import CanvasExtras from './components/CanvasExtras';
import CanvasComments from './components/CanvasComments';
import { useExcalidrawSync } from './hooks/useExcalidrawSync';
import { navigateRoom, parseRoom, reflectTab } from './hooks/roomNavigation';
import { useAppStore } from './store';

function Board({ tabId }: { tabId: number }) {
  const { excalidrawProps, live } = useExcalidrawSync(tabId);
  return <>
    <TabBar live={live} />
    <Excalidraw {...excalidrawProps} />
    <CanvasExtras live={live} />
    <CanvasComments live={live} />
  </>;
}
export default function App() {
  const tabId = useAppStore(s => s.currentTabId);
  useLayoutEffect(() => {
    const navigate = () => {
      const room = parseRoom();
      if (room) navigateRoom(room);
      else reflectTab(useAppStore.getState().currentTabId);
    };
    navigate();
    const unsubscribe = useAppStore.subscribe((state, previous) => {
      if (state.currentTabId !== previous.currentTabId) reflectTab(state.currentTabId);
    });
    window.addEventListener('hashchange', navigate);
    return () => { unsubscribe(); window.removeEventListener('hashchange', navigate); };
  }, []);
  return <Board key={tabId} tabId={tabId} />;
}
