import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import Stripe from 'stripe';
import prisma from '../lib/prisma.js';

const router = Router();

// GET /api/payments — router root. This router mounts only POST routes
// (checkout, gated; the Stripe webhook, public by design and protected by
// Stripe signature verification), so a bare GET /api/payments fell through
// to the /api catch-all in index.ts and answered anonymous callers
// `200 []`. Gate the root with `authenticate` like sibling routers; a GET
// route cannot affect the POST webhook.
router.get('/', authenticate, async (_req: any, res) => {
  return res.json([]);
});
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2025-01-27' as any,
}) : null;

/**
 * POST /api/payments/create-checkout-session
 * Create a Stripe checkout session for purchasing tokens or premium
 */
router.post('/create-checkout-session', authenticate, async (req: any, res) => {
  if (!stripe) {
    return res.status(500).json({ message: 'Stripe is not configured' });
  }

  try {
    const { priceId, successUrl, cancelUrl } = req.body;
    const userId = BigInt(req.user.id);

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      mode: 'payment',
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: {
        userId: userId.toString(),
      },
    });

    res.json({ id: session.id, url: session.url });
  } catch (error: any) {
    console.error('[Stripe] Session Error:', error.message);
    res.status(500).json({ message: error.message });
  }
});

/**
 * POST /api/payments/webhook
 * Handle Stripe webhooks
 */
router.post('/webhook', async (req: any, res) => {
  if (!stripe) return res.sendStatus(500);

  const sig = req.headers['stripe-signature'];
  let event;

  try {
    // Stripe signature verification must run over the exact raw bytes;
    // index.ts stashes them on req._rawBody before express.json() parses.
    event = stripe.webhooks.constructEvent(
      (req as any)._rawBody ?? req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET || ''
    );
  } catch (err: any) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Idempotency: Stripe retries deliveries, and a redelivered
  // checkout.session.completed would otherwise credit/grant twice.
  // Record each processed event id; duplicates ack without re-applying.
  const already = await (prisma as any).stripe_webhook_events
    .findUnique({ where: { event_id: event.id } })
    .catch(() => null);
  if (already) {
    return res.json({ received: true, duplicate: true });
  }

  // Handle the event. Dispatch on the checkout metadata each creation
  // route stamps: premium and boost purchases must grant what was bought;
  // only generic token checkouts fall through to the token credit.
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.metadata?.userId;
      if (!userId) break;
      const uid = BigInt(userId);
      console.log(`[Stripe] Payment completed for user ${userId}`);

      if (session.metadata?.type === 'premium_upgrade') {
        // Mirror the token-purchase grant in routes/premium.ts exactly.
        const days = session.metadata.planId === 'yearly' ? 365 : 30;
        await prisma.users.update({
          where: { id: uid },
          data: {
            tier: 'gold' as any,
            unlimited_swipes: true,
            tier_expires_at: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
          },
        });
      } else if (session.metadata?.boostType) {
        // Mirror the token-purchase activation in routes/boosts.ts exactly.
        const durationMinutes = Number(session.metadata.durationMinutes || 30);
        const expiresAt = new Date(Date.now() + durationMinutes * 60 * 1000);
        await prisma.boosts.create({
          data: {
            user_id: uid,
            boost_type: session.metadata.boostType as any,
            status: 'active',
            started_at: new Date(),
            expires_at: expiresAt,
          },
        });
      } else {
        // Generic token checkout. NOTE: flat 100 regardless of amount —
        // flagged for Robert's product call (HANDOFF v2.3.100); unchanged.
        // F6: this credit previously wrote NO ledger row anywhere, so the
        // buyer's wallet history could never sum to their balance.
        await prisma.users.update({
          where: { id: uid },
          data: {
            token_balance: { increment: 100 }
          }
        });
        try {
          await prisma.wallet_transactions.create({
            data: {
              user_id: uid,
              amount: 100,
              type: 'purchase',
              description: 'Token purchase (Stripe checkout)',
              created_at: new Date(),
            },
          });
        } catch { /* ledger write must never fail the webhook ack */ }
      }
      break;
    }
    default:
      console.log(`[Stripe] Unhandled event type ${event.type}`);
  }

  // Mark processed AFTER successful handling so a failed grant still
  // gets retried by Stripe instead of being swallowed as a duplicate.
  await (prisma as any).stripe_webhook_events
    .create({ data: { event_id: event.id, type: event.type } })
    .catch(() => {});

  res.json({ received: true });
});

export default router;
