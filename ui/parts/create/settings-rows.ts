import {css} from 'lit';
import {choicesStyles} from '../choices.ts';
import {modelButtonStyles} from './model-picker.ts';
import {sliderStyles} from './slider.ts';

// The settings inside the composer (Image, Video). Every row begins with its name in one column, so the eye runs down the
// names. What is rarely touched is folded and says its present value beside its name.
export const settingsRowStyles=[...modelButtonStyles,choicesStyles,sliderStyles,css`
  .settings-pane fieldset {--name:84px;padding:0 8px 8px}
  .settings-pane label,.settings-pane small {color:var(--create-muted);font-weight:600;font-size:var(--font-size-12)}
  .settings-pane .word {color:var(--create-paper);font-size:var(--font-size-13)}
  .parameters,.pair,.shapes,.line {display:flex;align-items:center}
  .parameters {justify-content:space-between;align-items:start;flex-wrap:wrap;gap:22px 28px;padding:4px 0 20px}
  .parameters>div {display:grid;justify-items:start;gap:5px;min-width:120px}
  .parameters>div>strong,.parameters label.switch {font-size:var(--font-size-20);font-weight:700;color:var(--create-paper)}
  .parameters .pair {display:flex;align-items:start;gap:26px}
  .settings-pane :is(select,.folder,.seed) {height:36px;padding-block:0;padding-left:12px;border:0;border-radius:var(--radius-8);background-color:var(--create-line);color:var(--create-paper);font-size:var(--font-size-13)}
  .parameters .seed {width:170px;text-align:left}
  .parameters small {display:flex;align-items:center;height:26px}
  .parameters .slider {width:118px}
  .parameters .slider label {align-items:center}
  .shapes {gap:4px;margin-left:-6px}
  .shapes button {width:56px;display:grid;justify-items:center;align-items:center;grid-template-rows:26px 18px;gap:1px;font-size:var(--font-size-11);color:var(--create-muted);padding:6px 0;border-radius:var(--radius-12);border:1px solid transparent}
  .shapes i {display:block;border:1px solid currentColor;border-radius:var(--radius-4);width:20px;height:20px}
  [data-value=portrait] i {width:15px;height:24px}
  [data-value=landscape] i {width:24px;height:15px}
  .shapes [aria-pressed=true] {color:var(--color-accent);background:color-mix(in srgb,var(--color-accent) 10%,transparent);border-color:color-mix(in srgb,var(--color-accent) 52%,transparent)}
  .line {flex-wrap:wrap;gap:12px 22px;padding:13px 0;font-size:var(--font-size-13)}
  .line>small:first-child,summary>small {flex:none;width:var(--name)}
  .line label:not(.switch) {display:flex;align-items:center;gap:10px}
  .line label.switch {font-size:var(--font-size-14);color:var(--create-paper)}
  .line select {max-width:260px}
  option {background:var(--create-panel)}
  .settings-pane fieldset>:is(section,details):not(.parameters) {border-top:1px solid var(--create-line)}
  .models .line {padding-bottom:7px}
  .models .line:last-child {padding-bottom:13px}
  .models p {margin:0 0 10px var(--name);padding-left:22px;font-size:var(--font-size-12);color:var(--create-muted)}
  .pick {display:flex;flex-wrap:wrap;gap:12px 22px;padding:6px 0 12px calc(var(--name) + 22px)}
  .pick label {display:grid;gap:7px;width:min(46%,340px)}
  .pick select {width:100%}
  [data-find-lora] {border-radius:var(--radius-pill);background:var(--create-line);height:32px;width:32px}
  [data-find-lora]:hover {background:color-mix(in srgb,var(--create-paper) 16%,transparent)}
  :is(.lora,.inset) {padding-left:calc(var(--name) + 22px)}
  p.inset {margin:4px 0;color:var(--create-muted);font-size:var(--font-size-13)}
  .line:has(+.inset) {padding-bottom:0}
  .lora>button {max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .lora>button[title] {width:180px;text-align:left}
  .line.lora .slider {width:150px}
  .lora .away {width:28px;height:28px;font-size:var(--font-size-16);color:var(--create-muted)}
  .lora .away:hover {color:var(--create-paper)}
  [data-section] {scroll-margin-top:44px}
  .lora img {border-radius:var(--radius-8);object-fit:cover}
  summary {display:flex;align-items:center;gap:22px;min-height:46px;cursor:pointer;list-style:none;font-size:var(--font-size-13);color:var(--create-paper)}
  .files summary {min-height:34px;color:var(--create-muted)}
  summary span {flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  summary:hover {color:var(--create-paper)}
  summary::after {content:'›';color:var(--create-muted);font-size:var(--font-size-16);transition:rotate var(--duration-fast)}
  details[open]>summary::after {rotate:90deg}
  .folder {flex:1;min-width:200px;max-width:420px}
  [data-ci-output-path] {flex-basis:100%;margin:-4px 0 0 calc(var(--name) + 22px);font-size:var(--font-size-12);color:var(--create-muted);overflow-wrap:anywhere}
  details textarea {display:block;width:calc(100% - var(--name) - 22px);min-height:88px;margin:0 0 16px calc(var(--name) + 22px);padding:12px 14px;border:0;background:var(--create-line)}
  .line .slider {width:240px}
`];
