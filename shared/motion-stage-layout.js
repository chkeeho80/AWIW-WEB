// Motion's workbench: where the two frames stand on the stage at each step.
// The reference video and the person picture never leave the stage; between steps they only move and resize,
// so "this person does this movement" reads from the motion itself. At the result the person frame becomes
// the result and the reference narrows to the cut that was followed.
//
// step: 'empty' (an input is missing; the question stands above), 'prep' (both chosen, the stretch is picked
// under the reference), 'running' (same places; the person frame shows the making), 'result' (side by side).
// All numbers are pixels inside the workbench box; the box spans the page above the composer.

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const box = (x, y, w, h) => ({ x: Math.round(x), y: Math.round(y), w: Math.max(0, Math.round(w)), h: Math.max(0, Math.round(h)) });

export const MOTION_STAGE = Object.freeze({ top: 70, helloH: 118, gap: 90, trimH: 112, trimGap: 14, factsH: 44, railW: 232, slimRailW: 56, railX: 22, actsW: 214, transportH: 48 });

/**
 * width, height: the workbench box. aspects: { ref, base, result, prepared } as width / height.
 * takes: whether the takes rail stands on the left; it is a slim column of pictures while preparing and its full width at the result.
 * hasRef / hasBase: which inputs are chosen (a place still open is a pool of light of one narrow shape; no stretch is reserved without a reference).
 * single: the result is shown alone.
 */
export function motionStageLayout({ width=0, height=0, step = 'empty', aspects = {}, takes = false, railLeft = Number(MOTION_STAGE.railX), single = false, hasRef = true, hasBase = true } = {}) {
  const S = MOTION_STAGE, W = Math.max(320, width || 0), H = Math.max(320, height || 0);
  // A place still open (no input yet) is a pool of light, not a frame: both stand the same narrow shape.
  const OPEN = 0.8, arRef = !hasRef ? OPEN : aspects.ref > 0 ? aspects.ref : 16 / 9, arBase = !hasBase ? OPEN : aspects.base > 0 ? aspects.base : 2 / 3;
  // The rail and the action column take room at the sides; the stage stays centred on the composer, so both sides keep the larger margin.
  const railRoom = takes ? railLeft + (step === 'result' ? S.railW : S.slimRailW) + 20 : 36;
  if (step === 'result') {
    const arRes = aspects.result > 0 ? aspects.result : arBase, arPrep = aspects.prepared > 0 ? aspects.prepared : arRes;
    const side = Math.max(railRoom, S.actsW + 52), avail = Math.max(240, W - side * 2);
    const hAvail = H - S.top - S.transportH - 22;
    let hRes = clamp(hAvail, 200, 680), hRef = hRes * 0.8, gap = 36;
    let wRes = hRes * arRes, wRef = single ? 0 : hRef * arPrep;
    const total = () => wRef + (single ? 0 : gap) + wRes;
    if (total() > avail) { const k = avail / total(); hRes *= k; hRef *= k; wRes *= k; wRef *= k; gap *= k; }
    const T = total(), x0 = (W - T) / 2, yRes = S.top + Math.max(0, (hAvail - hRes) / 2);
    const ref = single ? box(x0 - 12, yRes + hRes - hRef, 0, hRef) : box(x0, yRes + hRes - hRef, wRef, hRef);
    const person = box(x0 + (single ? 0 : wRef + gap), yRes, wRes, hRes);
    return { step, ref, person, making: person, flow: box(person.x - 40, yRes + hRes / 2 - 30, 40, 60),
      trim: box(ref.x, ref.y + ref.h + S.trimGap, Math.max(ref.w, 1), S.trimH), facts: box(person.x, person.y + person.h + 12, person.w, S.factsH),
      transport: box(x0, yRes + hRes + 16, T, S.transportH - 12), acts: box(x0 + T + 24, yRes, S.actsW, hRes), hello: box(0, S.top, W, S.helloH) };
  }
  const helloH = step === 'empty' ? S.helloH : 0, hAvail = H - S.top - helloH - 10;
  const avail = Math.max(240, W - railRoom * 2), trimRoom = hasRef ? S.trimH + S.trimGap : 0;
  // The person stands a little taller than the reference so the two blocks (reference + stretch, person + findings) end level;
  // two empty frames stand the same height.
  const lift = hasBase && hasRef ? 1.2 : 1;
  let hRef = Math.min(520, hAvail - trimRoom, (hAvail - S.factsH) / lift);
  let gap = S.gap;
  const fit = (avail - gap) / (arRef + lift * arBase);
  if (hRef > fit) { hRef = fit; gap = Math.max(48, gap * clamp(fit / 400, 0.55, 1)); }
  hRef = Math.max(120, hRef);
  const hPerson = hRef * lift, wRef = hRef * arRef, wPerson = hPerson * arBase;
  const blockH = Math.max(hRef + trimRoom, hPerson + (hasBase ? S.factsH : 0));
  const T = wRef + gap + wPerson, x0 = (W - T) / 2, y0 = S.top + helloH + Math.max(0, (hAvail - blockH) / 2);
  const ref = box(x0, y0, wRef, hRef), person = box(x0 + wRef + gap, y0, wPerson, hPerson);
  return { step, ref, person, making: person, flow: box(ref.x + ref.w, y0 + hRef / 2 - 30, gap, 60),
    trim: box(ref.x, ref.y + ref.h + S.trimGap, ref.w, S.trimH), facts: box(person.x, person.y + person.h + 12, person.w, S.factsH),
    transport: box(ref.x, person.y + person.h + 16, T, S.transportH - 12), acts: box(person.x + person.w + 24, person.y, S.actsW, person.h),
    hello: box(0, S.top + Math.max(0, (hAvail - blockH) / 2) - 6, W, S.helloH) };
}
