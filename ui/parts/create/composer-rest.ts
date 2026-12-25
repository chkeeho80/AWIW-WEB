import {css} from 'lit';

// The composer grows while the person writes. Once there is a result to look at it goes back to one line and leaves the
// room to the stage, until the person clicks into the words again. A screen says what counts as something to look at.
export class ComposerRest{
  private writing=false;
  private repaint:()=>void;
  constructor(repaint:()=>void){this.repaint=repaint}
  wake=()=>{if(!this.writing){this.writing=true;this.repaint()}};
  /** Generate was pressed, the stage was clicked or another work was opened. */
  settle(root:ShadowRoot){
    const field=root.querySelector<HTMLTextAreaElement>('.prompt');
    field?.blur();if(field)field.scrollTop=0;
    if(this.writing){this.writing=false;this.repaint()}
  }
  resting(something:boolean){return something&&!this.writing}
}
export const restStyles=css`
  .prompt {transition:max-height var(--duration-slow) var(--ease-motion)}
  .dock[data-resting] .prompt {max-height:var(--prompt-line,32px);overflow:hidden;cursor:pointer;mask-image:linear-gradient(90deg,var(--create-paper) 88%,transparent)}
  :host-context([data-motion=reduced]) .prompt {transition:none}
`;
