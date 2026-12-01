import type { BinaryFileData, BinaryFiles } from '@excalidraw/excalidraw/types';
import { createStore, entries, setMany } from 'idb-keyval';
import { create } from 'zustand';
const store = createStore('excalidraw-db', 'files');
interface FilesState { files: BinaryFiles; getFiles: () => Promise<BinaryFiles>; setFiles: (files: BinaryFiles) => Promise<void> }
export const useExcalidrawFilesStore = create<FilesState>()((set, get) => {
  let loading: Promise<BinaryFiles> | null = null;
  let loaded = false;
  const getFiles = async (): Promise<BinaryFiles> => {
    if (loaded) return get().files;
    if (!loading) loading = entries(store).then(items => {
      const files = { ...Object.fromEntries(items), ...get().files } as BinaryFiles;
      set({ files });
      loaded = true;
      return files;
    }).finally(() => { loading = null; });
    return loading;
  };
  const setFiles = async (files: BinaryFiles) => {
    await getFiles();
    const old = get().files;
    const added = Object.entries(files).filter(([id, file]) => !old[id] || old[id].dataURL !== file.dataURL);
    if (!added.length) return;
    set({ files: { ...old, ...Object.fromEntries(added) } });
    await setMany(added as [string, BinaryFileData][], store);
  };
  return { files: {}, getFiles, setFiles };
});

