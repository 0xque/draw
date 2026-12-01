import { convertToExcalidrawElements, exportToCanvas, getCommonBounds } from '@excalidraw/excalidraw';
import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types';
import type { NonDeletedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { sceneAt, type Timeline } from './replayTimeline';

export function createReplayRenderer(timeline: Timeline, files: BinaryFiles, theme: 'light' | 'dark', background: string) {
  const bounds = timeline.all.length ? getCommonBounds(timeline.all) : [0, 0, 320, 240];
  const [x1, y1, x2, y2] = bounds.every(Number.isFinite) ? bounds : [0, 0, 320, 240];
  const padding = Math.max(24, Math.min(80, Math.max(x2-x1, y2-y1) * .06));
  // A transparent geometry anchor keeps the camera fixed throughout playback.
  const [anchor] = convertToExcalidrawElements([{ type: 'rectangle', x: x1-padding, y: y1-padding,
    width: Math.max(1, x2-x1)+padding*2, height: Math.max(1, y2-y1)+padding*2,
    strokeColor: 'transparent', backgroundColor: 'transparent', opacity: 0, roughness: 0 }]);
  const render = async (time: number, size = 1100) => exportToCanvas({
    elements: [anchor as NonDeletedExcalidrawElement, ...sceneAt(timeline, time)],
    appState: { viewBackgroundColor: background, exportBackground: true, exportWithDarkMode: theme === 'dark' } as Partial<AppState>,
    files, maxWidthOrHeight: size, exportPadding: 0,
  });
  return render;
}

export async function exportReplayGif(render: ReturnType<typeof createReplayRenderer>, duration: number, speed: number,
  progress: (n: number) => void, signal: AbortSignal) {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const gif = GIFEncoder();
  // Bound the amount of work for large boards while preserving the whole sequence.
  const realDuration = Math.max(400, Math.min(15000, duration / speed));
  const frames = Math.max(5, Math.ceil(realDuration / 85));
  const delay = Math.max(30, Math.round(realDuration / frames));
  let surface: HTMLCanvasElement | null = null;
  for (let i=0; i<=frames; i++) {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    const canvas = await render(duration*i/frames, 640);
    if (!surface) { surface = document.createElement('canvas'); surface.width = canvas.width; surface.height = canvas.height; }
    const ctx = surface.getContext('2d', { willReadFrequently: true })!;
    ctx.clearRect(0,0,surface.width,surface.height);
    ctx.drawImage(canvas,0,0,surface.width,surface.height);
    const rgba = ctx.getImageData(0,0,surface.width,surface.height).data;
    const palette = quantize(rgba, 256);
    gif.writeFrame(applyPalette(rgba,palette), surface.width,surface.height, { palette, delay: i === frames ? 900 : delay, repeat: 0 });
    progress(Math.round((i+1)/(frames+1)*100));
    // Yield between frames so the export remains cancellable.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  gif.finish();
  return new Blob([new Uint8Array(gif.bytes()).buffer], {type:'image/gif'});
}
