import { useEffect, useRef, useState } from 'react';
import type { BinaryFiles } from '@excalidraw/excalidraw/types';
import { useAppStore } from '../store';
import { useExcalidrawFilesStore } from '../store/excalidrawFiles';
import { readReplay } from '../hooks/replayHistory';
import { buildTimeline, type ReplayHistory } from '../hooks/replayTimeline';
import { createReplayRenderer, exportReplayGif } from '../hooks/replayRender';
import './replay.css';

type Playback = { history: ReplayHistory; files: BinaryFiles; title: string; background: string; theme: 'light' | 'dark' };
const timeLabel = (ms:number) => (ms/1000).toFixed(1)+'s';
function ReplayDialog({ tabId, close }: { tabId: number; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const cancelExport = useRef<AbortController | null>(null);
  const [data, setData] = useState<Playback | null>(null);
  const [timeline, setTimeline] = useState<ReturnType<typeof buildTimeline> | null>(null);
  const [renderer, setRenderer] = useState<ReturnType<typeof createReplayRenderer> | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const current = useRef(0);
  const frame = useRef({ busy: false, wanted: 0, shown: -1, cancelled: false });

  useEffect(() => {
    dialog.current?.showModal();
    let cancelled = false;
    const state = useAppStore.getState();
    const tab = state.tabs.find(t => t.id === tabId);
    if (!tab) { setError('This canvas could not be found.'); return; }
    void Promise.all([readReplay(tabId, tab.elements), useExcalidrawFilesStore.getState().getFiles()]).then(([history,files])=>{
      if(cancelled) return;
      const value = { history, files, title: tab.title, background: tab.appState.viewBackgroundColor || '#ffffff', theme: state.theme };
      const next = buildTimeline(history);
      setData(value); setTimeline(next);
      setRenderer(() => createReplayRenderer(next, files, value.theme, value.background));
      setPlaying(next.duration > 0);
    }).catch(()=>{ if(!cancelled) setError('Unable to prepare the replay.'); });
    return () => { cancelled = true; cancelExport.current?.abort(); };
  }, [tabId]);

  const duration = timeline?.duration || 0;
  useEffect(() => {
    if (!playing || duration <= 0) return;
    let id = 0, last = performance.now(), previousPaint = 0;
    const tick = (now:number) => {
      current.current = Math.min(duration, current.current+(now-last)*speed);
      last = now;
      if (now-previousPaint >= 55 || current.current >= duration) {
        previousPaint = now; setTime(current.current);
      }
      if(current.current>=duration) setPlaying(false); else id=requestAnimationFrame(tick);
    };
    id=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(id);
  }, [playing,duration,speed]);

  // Paint only the most recent requested frame. Slow image/shape rendering
  // cannot create an unbounded queue, and never touches the editing canvas.
  useEffect(()=>{
    const state=frame.current; state.cancelled=false;
    return()=>{state.cancelled=true;};
  },[]);
  useEffect(()=>{
    if(!renderer) return;
    const state=frame.current; state.wanted=time;
    if(state.busy) return;
    state.busy=true;
    void (async()=>{
      try {
        while(!state.cancelled && state.wanted!==state.shown){
          const target=state.wanted;
          const canvas=await renderer(target);
          if(state.cancelled) break;
          canvas.className='draw-replay-canvas';
          surface.current?.replaceChildren(canvas);
          state.shown=target;
        }
      } catch { if(!state.cancelled) setError('A replay frame could not be rendered.'); }
      finally { state.busy=false; }
    })();
  },[time,renderer]);

  function seek(value:number) { current.current=Math.max(0,Math.min(duration,value)); setTime(current.current); }
  function toggle(){if(playing) setPlaying(false); else {if(current.current>=duration) seek(0); setPlaying(true);}}
  async function download(){
    if(!renderer || !data || progress!==null) return;
    setPlaying(false); setError('');
    const abort=new AbortController(); cancelExport.current=abort;setProgress(0);
    try {
      const blob=await exportReplayGif(renderer,duration,speed,n=>{if(!abort.signal.aborted)setProgress(n);},abort.signal);
      if(abort.signal.aborted)return;
      const url=URL.createObjectURL(blob); const link=document.createElement('a');
      link.href=url;link.download=(data.title.replace(/[^a-zA-Z0-9_-]+/g,'-')||'drawing')+'-replay.gif';
      document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'GIF export failed.');}
    finally {if(cancelExport.current===abort){cancelExport.current=null;setProgress(null);}}
  }
  const empty=timeline && !timeline.steps.length && !timeline.final.length;
  return <dialog ref={dialog} className="draw-replay-dialog" aria-label="Drawing replay" onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>e.stopPropagation()}>
    <div className="draw-replay-shell">
      <header className="draw-replay-header">
        <div><div className="draw-replay-kicker">DRAW / REPLAY</div><h2>{data?.title || 'Drawing replay'}</h2>
          <p>{data?.history.trimmed?'Recent recorded history · older steps condensed':data?.history.estimated?'Older strokes reconstructed · new edits recorded locally':'Recorded drawing history · local to this browser'}</p></div>
        <button type="button" className="draw-replay-icon" aria-label="Close replay" onClick={close}>×</button>
      </header>
      <div className="draw-replay-stage">
        <div ref={surface} className="draw-replay-surface" data-testid="replay-surface"/>
        {!data && !error && <div className="draw-replay-message">Preparing your drawing…</div>}
        {empty && <div className="draw-replay-message">This canvas is empty. Draw something first.</div>}
        {error && <div className="draw-replay-message" role="alert">{error}</div>}
      </div>
      <footer className="draw-replay-footer">
        <div className="draw-replay-track">
          <span>{timeLabel(time)}</span>
          <input aria-label="Replay timeline" type="range" min={0} max={duration||1} step={1} value={time} disabled={!duration||progress!==null}
            onChange={e=>{setPlaying(false);seek(Number(e.target.value));}} style={{accentColor:'var(--color-primary)'}}/>
          <span>{timeLabel(duration)}</span>
        </div>
        <div className="draw-replay-actions">
          <button type="button" className="draw-replay-icon" aria-label="Restart replay" disabled={!duration||progress!==null} onClick={()=>seek(0)}>↤</button>
          <button type="button" className="draw-replay-primary" aria-label={playing?'Pause replay':'Play replay'} disabled={!duration||progress!==null} onClick={toggle}>{playing?'Ⅱ Pause':'▶ Play'}</button>
          <button type="button" className="draw-replay-icon" aria-label="End replay" disabled={!duration||progress!==null} onClick={()=>{setPlaying(false);seek(duration);}}>↦</button>
          <label className="draw-replay-speed">Speed <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))} disabled={progress!==null}>
            {[.5,1,2,4].map(n=><option value={n} key={n}>{n}×</option>)}</select></label>
          <span className="draw-replay-spacer"/>
          {progress===null?<button className="draw-replay-export" type="button" disabled={!duration||!renderer} onClick={()=>void download()}>↓ Export GIF</button>:
          <button className="draw-replay-export" type="button" onClick={()=>cancelExport.current?.abort()}>Encoding {progress}% · Cancel</button>}
        </div>
      </footer>
    </div>
  </dialog>;
}
export default function ReplayControl() {
  const tabId=useAppStore(s=>s.currentTabId);
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="draw-replay-trigger" onClick={()=>setOpen(true)} title="Replay drawing" aria-label="Replay drawing">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 1 1 2 6"/><path d="M4 5v6h6"/><path d="m11 9 5 3-5 3z"/></svg><span>Replay</span>
    </button>
    {open&&<ReplayDialog key={tabId} tabId={tabId} close={()=>setOpen(false)}/>}
  </>;
}
