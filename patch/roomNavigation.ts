import { useAppStore } from '../store';

const prefix = 'draw-room-tab:';
export const parseRoom = () => {
  const id = new URLSearchParams(location.hash.slice(1)).get('room');
  return id && /^[a-f0-9]{32}$/.test(id) ? id : null;
};
export const roomForTab = (tabId: number): string | null => {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix) && localStorage.getItem(key) === String(tabId)) {
      const room = key.slice(prefix.length);
      if (/^[a-f0-9]{32}$/.test(room)) return room;
    }
  }
  return null;
};
export function reflectTab(tabId: number) {
  const room = roomForTab(tabId);
  const hash = room ? '#room=' + room : '#local';
  if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
}
export function navigateRoom(room: string) {
  const store = useAppStore.getState();
  const saved = localStorage.getItem(prefix + room);
  let id = saved === null ? NaN : Number(saved);
  if (!store.tabs.some(t => t.id === id) || (roomForTab(id) !== room)) {
    id = store.createTab();
    localStorage.setItem(prefix + room, String(id));
    store.updateTab(id, { title: 'Shared board' });
  }
  store.setCurrentTabId(id);
  reflectTab(id);
}
export function bindRoom(room: string, tabId: number) {
  localStorage.setItem(prefix + room, String(tabId));
  reflectTab(tabId);
}
export function unbindRoom(room: string, tabId: number) {
  if (localStorage.getItem(prefix + room) === String(tabId)) localStorage.removeItem(prefix + room);
  reflectTab(tabId);
}
