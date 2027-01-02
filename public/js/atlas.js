// What the browser knows about the world: terrain grown from the seed, plus claimed land streamed in chunk by chunk.
import * as W from '../shared/worldgen.js';
import { act } from './net.js';

const KEEP = 900; // chunks of claimed land to remember
export class Atlas {
  constructor() { Object.assign(this, { world: null, season: null, empires: {}, lairs: {}, battles: [], chunks: new Map(), busy: new Map(), version: 0, onLand: () => {}, hold: 0 }); }
  /** Empires, lairs, and the season. Land is left to `need`. */
  async refresh() {
    const m = await act('map', { lite: true }); if (m.gen !== W.GEN) throw new Error('The world is being updated. Please try again in a minute.'); if (this.world?.seed !== m.worldSeed) { this.world = W.worldFor(m.worldSeed); this.chunks.clear(); this.busy.clear(); }
    Object.assign(this, { season: m.season, empires: m.empires, lairs: m.lairs, battles: m.battles || [] }); this.version++; return this;
  }
  setBattles(list) { this.battles = list || []; this.version++; }
  /** The boss whose lair stands on a tile: one of the named lairs, or a wild one out in the frontier. */
  lair(k) { return (Object.hasOwn(this.lairs, k) ? this.lairs[k] : null) || this.world.lair(k); }
  owner(k) { return this.empires[this.chunks.get(W.chunkOf(k))?.tiles[k]] || null; }
  /** Some chunks changed hands, or all of them if the server did not say which. The old picture stays up until the new one arrives. */
  dirty(keys) { for (const k of keys?.length ? keys : this.chunks.keys()) { const c = this.chunks.get(k); if (c) c.stale = true; this.busy.delete(k); } }
  async need(keys) {
    if (Date.now() < this.hold) return; const ask = [...new Set(keys)].filter((k) => !this.busy.has(k) && (!this.chunks.has(k) || this.chunks.get(k).stale)).slice(0, 96); if (!ask.length) return;
    const ticket = {}; for (const k of ask) this.busy.set(k, ticket);
    try {
      const r = await fetch(`/api/world/chunks?chunks=${ask.join(',')}`); if (!r.ok) throw new Error('chunks'); const m = await r.json(); if (m.worldSeed !== this.world.seed || m.gen !== W.GEN) return;
      for (const [k, c] of Object.entries(m.chunks)) if (this.busy.get(k) === ticket) this.chunks.set(k, { tiles: c.tiles, list: Object.entries(c.tiles).map(([t, id]) => ({ k: t, id, x: W.tileOf(t)[0], y: W.tileOf(t)[1] })) });
      for (const [id, e] of Object.entries(m.empires)) this.empires[id] ||= e; this.#forget(keys); this.version++; this.onLand();
    } catch { this.hold = Date.now() + 3000; } finally { for (const k of ask) if (this.busy.get(k) === ticket) this.busy.delete(k); }
  }
  /** The world has no end, but memory does: drop the chunks farthest from the view. */
  #forget(view) {
    if (this.chunks.size <= KEEP) return; const now = new Set(view), [mx, my] = W.parseChunk(view[view.length >> 1]), far = (k) => { const [x, y] = W.parseChunk(k); return Math.hypot(x - mx, y - my); };
    for (const [k] of [...this.chunks.keys()].filter((k) => !now.has(k)).map((k) => [k, far(k)]).sort((a, b) => b[1] - a[1]).slice(0, this.chunks.size - (KEEP >> 1))) this.chunks.delete(k);
  }
}
