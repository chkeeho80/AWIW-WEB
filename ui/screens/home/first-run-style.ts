import {css} from 'lit';

export const welcomeStyle=css`
  :host{container:home / inline-size;flex:1;min-height:0;display:flex}
  section{position:relative;flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden;background:var(--color-welcome-ground);color:var(--color-welcome-ink);line-height:1.5}
  .ground{position:absolute;inset:0;pointer-events:none;overflow:hidden}
  .ground::before{content:'';position:absolute;inset:0;background:radial-gradient(circle,color-mix(in srgb,var(--color-welcome-ink) 9%,transparent) 1px,transparent 1.4px) 0 0/30px 30px;
    mask:radial-gradient(ellipse 60% 55% at 50% 48%,currentColor 0,transparent 75%);opacity:.55}
  .ground i{position:absolute;width:900px;height:900px;border-radius:50%;filter:blur(30px)}
  .ground i:first-child{background:radial-gradient(circle,color-mix(in srgb,var(--color-accent) 13%,transparent),transparent 65%);left:5%;top:-25%;animation:drift 26s ease-in-out infinite alternate}
  .ground i:last-child{background:var(--light-welcome-blue);right:-10%;bottom:-35%;animation:drift-back 32s ease-in-out infinite alternate}
  .busy .ground i:first-child{animation-duration:9s}
  @keyframes drift{to{transform:translate(30%,25%) scale(1.15)}}
  @keyframes drift-back{to{transform:translate(-35%,-20%) scale(1.2)}}
  header{position:relative;display:flex;align-items:center;gap:8px;padding:22px 28px 0;min-height:52px}
  .date{margin-right:auto;color:var(--color-welcome-subtle);font-size:var(--font-size-13)}
  .pills{display:flex;gap:8px;flex-wrap:wrap}
  .pill{display:inline-flex;align-items:center;gap:8px;height:30px;padding:0 12px;border-radius:var(--radius-pill);border:1px solid var(--color-welcome-line);background:color-mix(in srgb,var(--color-welcome-card) 85%,transparent);
    font-size:var(--font-size-12);color:var(--color-welcome-muted);white-space:nowrap;animation:drop-in .5s var(--ease-home)}
  b{color:var(--color-welcome-ink);font-weight:600;font-variant-numeric:tabular-nums}
  .pill i{width:8px;height:8px;border-radius:50%;background:var(--color-welcome-subtle);flex:none}
  .pill .done{background:var(--color-success)}
  .pill .running{background:var(--color-accent);animation:pulse 1.4s infinite}
  @keyframes pulse{50%{opacity:.35}}
  @keyframes drop-in{from{opacity:0;transform:translateY(-6px)}}
  button{font:inherit;color:inherit;cursor:pointer}
  .skip{height:30px;padding:0 12px;border:0;border-radius:var(--radius-8);background:none;color:var(--color-welcome-subtle);font-size:var(--font-size-12)}
  .skip:hover{color:var(--color-welcome-ink)}

  .flow{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;justify-content:safe center;width:min(1064px,100% - 56px);margin:0 auto;padding:6px 12px 70px;overflow:auto}
  .past{display:flex;flex-direction:column;gap:6px;margin-bottom:26px}
  .past div{font-size:var(--font-size-13);color:var(--color-welcome-subtle);animation:drop-in .5s var(--ease-home);display:flex;gap:10px;align-items:baseline}
  em{font-style:normal;color:color-mix(in srgb,var(--color-accent) 60%,var(--color-welcome-muted))}
  .now{display:flex;flex-direction:column;transition:opacity .38s,transform .38s}
  .leaving{opacity:0;transform:translateY(-14px)}
  .say{margin:0;font-weight:700;line-height:1.25;font-size:var(--font-size-30);letter-spacing:-.8px}
  .big{font-size:var(--font-size-44);letter-spacing:-1.2px}
  .small{font-size:var(--font-size-18);font-weight:500;color:var(--color-welcome-muted);letter-spacing:-.3px;margin-bottom:10px}
  .letter{display:inline-block;opacity:0;filter:blur(8px);transform:translateY(6px);animation:letter .65s var(--ease-home) forwards}
  @keyframes letter{to{opacity:1;filter:none;transform:none}}
  .sub{margin:14px 0 0;color:var(--color-welcome-muted);font-size:var(--font-size-15);line-height:1.6;max-width:640px;animation:rise .7s .1s var(--ease-home) backwards}
  @keyframes rise{from{opacity:0;transform:translateY(8px)}}
  .actions{display:flex;gap:10px;margin-top:30px;flex-wrap:wrap}
  .button{height:44px;padding:0 20px;border-radius:var(--radius-12);border:1px solid var(--color-welcome-line);background:color-mix(in srgb,var(--color-welcome-card) 85%,transparent);color:var(--color-welcome-ink);
    font-size:var(--font-size-14);animation:rise .6s var(--ease-home) backwards;transition:border-color .2s,transform .2s}
  .button:hover{border-color:var(--color-welcome-edge);transform:translateY(-1px)}
  .main{background:var(--color-accent);color:var(--color-on-accent);border-color:var(--color-accent);font-weight:700}
  .quiet{background:transparent;border-color:transparent;color:var(--color-welcome-muted)}
  .quiet:hover{border-color:transparent;color:var(--color-welcome-ink)}
  .scan{margin-top:26px;height:2px;background:var(--color-welcome-track);overflow:hidden}
  .scan i{display:block;height:100%;width:30%;background:linear-gradient(90deg,transparent,var(--color-accent),transparent);animation:sweep 1.3s ease-in-out infinite}
  @keyframes sweep{from{transform:translateX(-100%)}to{transform:translateX(340%)}}

  .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:14px;margin-top:28px}
  .card{position:relative;display:flex;flex-direction:column;align-items:stretch;text-align:left;border:0;border-radius:var(--radius-16);padding:18px 18px 16px;
    background:color-mix(in srgb,var(--color-welcome-card) 90%,transparent);animation:rise .7s var(--wait,0s) var(--ease-home) backwards}
  .still{cursor:default}
  .card svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
  rect{x:.6px;y:.6px;width:calc(100% - 1.2px);height:calc(100% - 1.2px);rx:16px;fill:none;stroke:var(--color-welcome-edge);stroke-width:1.2;stroke-dasharray:1400;
    animation:trace 1.1s var(--wait,0s) var(--ease-home) backwards;transition:stroke .3s}
  .on rect{stroke:var(--color-accent)}
  @keyframes trace{from{stroke-dashoffset:1400}}
  .card-top{font-size:var(--font-size-11);color:var(--color-welcome-subtle);display:flex;justify-content:space-between;align-items:center;min-height:18px}
  .check{margin-left:auto;width:18px;height:18px;border-radius:var(--radius-4);border:1px solid var(--color-welcome-edge);display:grid;place-items:center;font-size:var(--font-size-11);color:transparent;transition:.2s}
  .on .check{background:var(--color-accent);border-color:var(--color-accent);color:var(--color-on-accent)}
  strong{margin:10px 0 2px;font-size:var(--font-size-16);letter-spacing:-.3px}
  .path{font-family:var(--font-family-mono);font-size:var(--font-size-12);color:var(--color-welcome-subtle);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .about{font-size:var(--font-size-13);color:var(--color-welcome-muted);line-height:1.45}
  .tags{display:flex;gap:6px;flex-wrap:wrap;margin-top:14px}
  .tag{font-size:var(--font-size-12);padding:4px 9px;border-radius:var(--radius-8);background:var(--color-welcome-soft);color:var(--color-welcome-muted)}
  .have{color:var(--color-welcome-ink);background:color-mix(in srgb,var(--color-accent) 22%,var(--color-welcome-soft))}

  .pour{position:relative;margin-top:28px;height:220px;display:flex;align-items:center}
  .counters{display:flex;gap:12px}
  .counters div{width:160px;border-radius:var(--radius-14);border:1px solid var(--color-welcome-line);background:color-mix(in srgb,var(--color-welcome-card) 90%,transparent);padding:16px;font-size:var(--font-size-12);color:var(--color-welcome-muted)}
  .counters b{display:block;font-size:var(--font-size-welcome-count);font-weight:800;letter-spacing:-1px}
  .flying{position:absolute;height:22px;padding:0 8px;border-radius:var(--radius-8);font-size:var(--font-size-11);line-height:22px;white-space:nowrap;pointer-events:none;background:var(--color-welcome-chip);color:var(--color-accent)}

  .field{margin-top:26px;max-width:520px}
  .field[inert]{opacity:.7}
  .wide{max-width:760px}
  label{display:flex;flex-direction:column;gap:8px;font-size:var(--font-size-12);color:var(--color-welcome-muted)}
  input,textarea{border-radius:var(--radius-12);border:1px solid var(--color-welcome-edge);background:var(--color-welcome-card);color:var(--color-welcome-ink)}
  input{height:46px;padding:0 14px;font-family:var(--font-family-mono);font-size:var(--font-size-14);letter-spacing:.5px}
  textarea{padding:12px 14px;font-family:inherit;font-size:var(--font-size-15);line-height:1.5;resize:vertical;min-height:52px}
  .field .actions{margin-top:16px}
  .note{min-height:20px;max-width:760px;margin:12px 0 0;font-size:var(--font-size-13);color:var(--color-welcome-muted)}
  .chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
  .chip{border:1px solid var(--color-welcome-edge);background:transparent;color:var(--color-welcome-muted);border-radius:var(--radius-pill);padding:7px 13px;font-size:var(--font-size-13);transition:color .2s,border-color .2s,background .2s}
  .chip:hover{color:var(--color-welcome-ink);border-color:var(--color-accent)}
  .chip[aria-pressed=true]{background:var(--color-accent);border-color:var(--color-accent);color:var(--color-on-accent)}
  .mine{margin-top:10px}

  .making{margin-top:26px;max-width:560px;font-size:var(--font-size-13);color:var(--color-welcome-muted)}
  .making i{display:block;height:6px;margin-top:10px;border-radius:var(--radius-pill);background:var(--color-welcome-soft);overflow:hidden}
  .making b{display:block;height:100%;background:var(--color-accent);border-radius:var(--radius-pill);transition:width .8s var(--ease-home)}
  .waiting b{min-width:28%;animation:slide 1.6s ease-in-out infinite}
  @keyframes slide{from{transform:translateX(-100%)}to{transform:translateX(360%)}}
  figure{margin:26px 0 6px;width:fit-content;max-width:100%;font-size:var(--font-size-13);animation:rise .9s var(--ease-home) backwards}
  figure img{display:block;max-width:min(640px,100%);max-height:min(52vh,560px);border-radius:var(--radius-16);box-shadow:var(--shadow-welcome-picture)}
  figcaption{margin-top:10px}
  a{color:var(--color-accent);text-decoration:none}
  .review{border:0;background:none;padding:4px 0;margin-top:10px;font-size:var(--font-size-14);color:var(--color-home-review)}
  .review:hover{color:var(--color-home-review-hover)}
  @container home (min-width:2200px){
    .flow{width:min(1264px,100% - 96px)}
    .big{font-size:var(--font-size-welcome-big-wide)}
    .say:not(.big,.small){font-size:var(--font-size-36)}
    .sub{font-size:var(--font-size-16);max-width:720px}
  }
  :host-context([data-motion=reduced]) *{animation-duration:.01ms;animation-iteration-count:1}
`;
