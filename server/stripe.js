// Purchased gems go to `boughtGems`, which can never be wagered.
// Optional Stripe Checkout using Node's fetch. Entirely dormant until keys are configured.
import crypto from 'node:crypto';
import { GEM_BUNDLES } from '../public/shared/data.js';
import { data, saveNow } from './db.js';

const key = () => process.env.STRIPE_SECRET_KEY || '';
const hook = () => process.env.STRIPE_WEBHOOK_SECRET || '';

// `ready` also needs the webhook secret: without it a payment could succeed but never deliver gems.
export const status = () => ({ enabled: Boolean(key()), ready: Boolean(key() && hook()), testMode: key().startsWith('sk_test_') || key().startsWith('rk_test_') });

export async function checkout(player, bundleId, origin) {
  if (!status().ready) return [503, { error: 'Payments not enabled' }];
  const b = typeof bundleId === 'string' && Object.prototype.hasOwnProperty.call(GEM_BUNDLES, bundleId) ? GEM_BUNDLES[bundleId] : null;
  if (!player) return [401, { error: 'Sign in again, then retry' }];
  if (!b) return [400, { error: 'Unknown gem bundle' }];
  const form = new URLSearchParams({
    mode: 'payment', success_url: `${origin}/?purchase=success`, cancel_url: `${origin}/?purchase=cancelled`, client_reference_id: player.pid,
    'metadata[pid]': player.pid, 'metadata[bundle]': bundleId, 'metadata[gems]': String(b.gems),
    'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': String(b.cents),
    'line_items[0][price_data][product_data][name]': `${b.name} (${b.gems} Gems)`,
  });
  try {
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST', headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form, signal: AbortSignal.timeout(15000),
    });
    const j = await r.json();
    if (!r.ok) { console.error('[stripe]', j.error?.message); return [502, { error: 'Stripe could not start the checkout. Nothing was charged.' }]; }
    return [200, { url: j.url }];
  } catch (e) { console.error('[stripe]', e.message); return [502, { error: 'Stripe is unreachable. Nothing was charged.' }]; }
}

export function verifySignature(raw, header, secret, now = Date.now()) {
  const parts = String(header || '').split(',').map((s) => s.trim().split('='));
  const ts = parts.find(([k]) => k === 't')?.[1];
  if (!ts || !(Math.abs(now / 1000 - Number(ts)) <= 300)) return false;
  const want = Buffer.from(crypto.createHmac('sha256', secret).update(`${ts}.`).update(raw).digest('hex'));
  return parts.some(([k, v]) => { if (k !== 'v1' || !v) return false; const got = Buffer.from(v); return got.length === want.length && crypto.timingSafeEqual(got, want); });
}

/** Returns [status, body, pidToNotify?]. Gems are saved to disk before Stripe gets its 200. */
export function webhook(raw, header) {
  if (!hook()) return [503, { error: 'Payments not enabled' }];
  if (!verifySignature(raw, header, hook())) return [400, { error: 'Bad signature' }];
  let ev;
  try { ev = JSON.parse(raw.toString('utf8')); } catch { return [400, { error: 'Bad payload' }]; }
  if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(ev.type)) return [200, { received: true }];
  const s = ev.data?.object || {}, db = data(), pid = s.metadata?.pid, gems = Number(s.metadata?.gems);
  if (s.payment_status !== 'paid' || !s.id || !pid || !(gems > 0) || db.payments[s.id]) return [200, { received: true }];
  db.payments[s.id] = { pid, gems, at: Date.now(), bundle: s.metadata.bundle };
  if (db.players[pid]) db.players[pid].boughtGems = (db.players[pid].boughtGems || 0) + gems;
  else db.pendingGems[pid] = (db.pendingGems[pid] || 0) + gems; // delivered at the player's next login
  saveNow();
  return [200, { received: true }, pid, gems];
}
