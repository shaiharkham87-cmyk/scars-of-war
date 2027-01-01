// Pure facing-to-view mapping for 3D multi-view character sprites (front, side, back, mirrored side).
// All *_side.png sprites are painted facing RIGHT.

export const TURN_ANGLES = [
  { view: 'front', mirror: false, label: 'Front' },
  { view: 'side', mirror: false, label: 'Side' },
  { view: 'back', mirror: false, label: 'Back' },
  { view: 'side', mirror: true, label: 'Side' },
];

/** Map a 2D screen-space facing vector (fx, fy) to { view: 'front'|'side'|'back', mirror: boolean }. */
export function facingToView(fx = 0, fy = 0) {
  const ax = Math.abs(fx || 0), ay = Math.abs(fy || 0);
  if (ax < 1e-4 && ay < 1e-4) return { view: 'front', mirror: false };
  if (ay > ax || (ay >= 0.7 && ay >= ax)) {
    return { view: fy < 0 ? 'back' : 'front', mirror: false };
  }
  return { view: 'side', mirror: fx < 0 };
}

/** Return the asset URL for a given view ('front' | 'side' | 'back'). */

/** Characters that currently have real painted _side.png and _back.png sprites on disk (prevents 404 requests). */
export const MULTI_VIEWS = new Set(["bosses/grubnok","bosses/kaelvhorr","bosses/madrigal","bosses/oruvaal","bosses/vesska","monsters/ashdrake","monsters/cragwurm","monsters/galehawk","monsters/mirefang","monsters/stonegolem","monsters/thornbeast","units/almoner","units/ballista","units/bellward","units/bloomqueen","units/bogmaw","units/boilerwright","units/bramblehold","units/brasshold","units/candlecap","units/chainedbarrow","units/chorister","units/cinderdrake","units/coralregent","units/crownless","units/dawnchanter","units/dawnwing","units/ditchgoblin","units/drummer","units/dunecaller","units/duskblade","units/eclipse","units/emberacolyte","units/everember","units/falconer","units/fenwatch","units/firstdawn","units/foundrywalker","units/frostjarl","units/galewright","units/gatewarden","units/gorehelm","units/gryphoneer","units/harpooner","units/harpstring","units/harrower","units/hedgespear","units/hedgewitch","units/hexweaver","units/hoarfrost","units/hornmarshal","units/houndmaster","units/ironbriar","units/kegbelly","units/kestrel","units/lantern","units/logtrundler","units/moonwell","units/mossmender","units/outrider","units/pikeline","units/pridewall","units/prismwyrm","units/quiltcoat","units/ramhorn","units/reedbow","units/reedmere","units/rimewing","units/ringblade","units/rubblecart","units/seraphine","units/slagforge","units/slinger","units/stormfist","units/stormroc","units/sunforged","units/sunlance","units/thistle","units/tollkeeper","units/unburied","units/undertow","units/veilstalker","units/vowblade","units/wargrider","units/worldroot","units/wyrmling"]);

/** Check whether a front asset URL like '/assets/units/vowblade.png' has real side/back sprites. */
export function hasMultiView(frontSrc) {
  const m = String(frontSrc || '').match(/\/assets\/(units|monsters|bosses)\/([^/.]+)\.png$/i);
  return !!(m && MULTI_VIEWS.has(`${m[1]}/${m[2]}`));
}

export function viewSrc(frontSrc, view = 'front') {
  if (view === 'side' || view === 'back') return frontSrc.replace(/\.png$/i, `_${view}.png`);
  return frontSrc;
}

/**
 * Track a short smooth horizontal squeeze (140ms) whenever a sprite switches view or mirror,
 * swapping the displayed view at the narrowest midpoint.
 */
export function stepTurn(state, next, nowMs, calm = false) {
  const key = `${next.view}:${next.mirror ? 1 : 0}`;
  if (!state._tvKey) {
    state._tvKey = key; state._tvCur = next; state._tvNext = next; state._tvAt = -1e9;
    return { view: next.view, mirror: next.mirror, sx: 1 };
  }
  if (key !== state._tvKey) {
    state._tvKey = key;
    if (calm) {
      state._tvCur = next; state._tvNext = next; state._tvAt = -1e9;
      return { view: next.view, mirror: next.mirror, sx: 1 };
    }
    state._tvCur = state._tvShown || state._tvCur || next;
    state._tvNext = next;
    state._tvAt = nowMs;
  }
  const dt = nowMs - (state._tvAt || -1e9), dur = 140;
  if (dt >= dur || dt < 0) {
    state._tvShown = state._tvNext;
    return { view: state._tvNext.view, mirror: state._tvNext.mirror, sx: 1 };
  }
  const p = dt / dur;
  const shown = p < 0.5 ? state._tvCur : state._tvNext;
  state._tvShown = shown;
  const sx = 0.35 + 0.65 * Math.abs(1 - p * 2);
  return { view: shown.view, mirror: shown.mirror, sx };
}
