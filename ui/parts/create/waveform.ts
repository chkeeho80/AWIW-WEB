import {css} from 'lit';
import {createMusicWaveformView} from '../../../shared/music-waveform-view.js';

type Range={start:number;end:number};
export function audioWaveform(root:ShadowRoot,name:string,request:(path:string)=>Promise<unknown>,
  text:(key:string)=>string,range?:(v:Range)=>void,waveformPath?:(id:string)=>string){
  const options={...(waveformPath?{waveformPath}:{}),getRoot:()=>root.querySelector('[data-wave="'+name+'"]'),request,
    onRangeChange:(value?:Range)=>{if(value)range?.(value)},
    labels:{waveform:text('waveformLabel'),start:text('waveformStart'),end:text('waveformEnd'),
      preparing:text('waveformPreparing'),unavailable:text('waveformUnavailable'),seek:text('waveformSeek')}};
  return createMusicWaveformView(options);
}

export const waveStyles=css`
  .music-waveform-view{min-width:0;display:grid;gap:6px;color:var(--create-muted);font-size:var(--font-size-12)}
  .music-waveform-plot{position:relative;min-width:0;height:var(--wave-height,96px);overflow:hidden;border-radius:var(--radius-8)}
  .music-waveform-plot canvas{display:block;height:100%;width:100%;color:var(--wave-color,var(--create-paper))}
  .music-waveform-selection,.music-waveform-playhead{position:absolute;top:0;bottom:0;pointer-events:none}
  .music-waveform-selection{border-inline:2px solid var(--color-accent);background:color-mix(in srgb,var(--color-accent) 14%,transparent)}
  .music-waveform-playhead{width:1px;background:var(--create-paper)}
  .music-waveform-times{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}
  .music-waveform-range{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
  .music-waveform-range label{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px;font-variant-numeric:tabular-nums}
  .music-waveform-range input[type=range]{grid-column:1/-1;grid-row:2;width:100%;padding:0;height:24px;accent-color:var(--color-accent)}
`;
