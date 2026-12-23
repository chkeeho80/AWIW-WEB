import {css,html} from 'lit';

// Shell icons are black SVG files. Keep the dark theme's treatment inside each shadow root.
export const iconStyle=css`
  .icon { width:19px; height:19px; flex:none; opacity:.7; filter:invert(1); }
`;
export const symbol=(url:string)=>html`<img class="icon" alt="" src=${url} draggable="false">`;
export const iconPath=(name:string)=>`/public/icons/${name}.svg`;
