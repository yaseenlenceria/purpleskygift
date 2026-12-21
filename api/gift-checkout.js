import { Resend } from "resend";
import Stripe from "stripe";

const GIFT_TIERS = {
  10: { cents: 1000, label: "Warm Tea for Me & Grandma ($10)" },
  20: { cents: 2000, label: "Sponsor a Comfort Video ($20)" },
  50: { cents: 5000, label: "Christmas Blessing for Purple Sky ($50)" },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CHUNK_SIZE = 500;
const MAX_CHUNKS = 20;

function getStripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error("Stripe is not configured.");
  }
  return new Stripe(key);
}

function packNoteMetadata(note) {
  const meta = {};
  const trimmed = note.slice(0, CHUNK_SIZE * MAX_CHUNKS);
  let count = 0;
  for (let i = 0; i < trimmed.length; i += CHUNK_SIZE) {
    meta[`m${count}`] = trimmed.slice(i, i + CHUNK_SIZE);
    count += 1;
  }
  meta.chunks = String(count);
  return meta;
}

function unpackNoteMetadata(metadata) {
  const count = Number(metadata?.chunks || 0);
  if (!Number.isFinite(count) || count <= 0) return "";
  let out = "";
  for (let i = 0; i < Math.min(count, MAX_CHUNKS); i += 1) {
    out += metadata[`m${i}`] || "";
  }
  return out;
}

async function sendGiftNotification(session) {
  const apiKey = process.env.RESEND_API_KEY;
  const notifyEmail = process.env.NOTIFY_EMAIL;
  const fromEmail = process.env.RESEND_FROM || "onboarding@resend.dev";

  if (!apiKey || !notifyEmail) {
    return;
  }

  const meta = session.metadata || {};
  const senderName = meta.name || "Anonymous";
  const senderLoc = meta.location || "Not provided";
  const senderEmail = meta.email || session.customer_details?.email || session.customer_email || "Not provided";
  const giftLabel = meta.gift_label || "Purple Sky Gift";
  const shoutout = meta.shoutout === "1" ? "Yes — okay to thank by first name & location" : "No — keep private";
  const amountUsd = ((session.amount_total || 0) / 100).toFixed(2);
  const note = unpackNoteMetadata(meta);

  const textBody = [
    "New Silver ARMY Gift — Purple Sky Comfort",
    "=========================================",
    `Name / Nickname: ${senderName}`,
    `Age & Location:  ${senderLoc}`,
    `Email:           ${senderEmail}`,
    `Gift Selected:   ${giftLabel}`,
    `Amount Paid:     $${amountUsd} USD`,
    `Shoutout Choice: ${shoutout}`,
    "",
    "Holiday Note:",
    "-------------",
    note || "(No extra note provided)",
  ].join("\n");

  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send(
    {
      from: fromEmail,
      to: notifyEmail,
      subject: `New Gift ($${amountUsd}) — ${senderName}`,
      text: textBody,
    },
    {
      idempotencyKey: `purple-sky-gift-${session.id}`,
    },
  );

  if (error) {
    console.error("Resend error:", error.message || error);
  }
}

function getOrigin(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `${proto}://${host}`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed." });
  }

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const action = String(body.action || "");
  const attempt = String(body.attempt || "").trim();
  const sessionId = String(body.session_id || "").trim();

  if (!UUID_RE.test(attempt)) {
    return res.status(400).json({ error: "Invalid checkout attempt." });
  }

  let stripe;
  try {
    stripe = getStripeClient();
  } catch (err) {
    return res.status(500).json({ error: err.message || "Stripe is not configured." });
  }

  if (action === "confirm" || action === "cancel") {
    if (!sessionId) {
      return res.status(200).json({ state: action === "cancel" ? "expired" : "pending" });
    }

    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const expectedCents = Number(session.metadata?.expected_cents || 2000);
      if (
        session.payment_status === "paid" &&
        session.amount_total === expectedCents &&
        session.metadata?.attempt === attempt
      ) {
        await sendGiftNotification(session);
        return res.status(200).json({ state: "received" });
      }

      if (action === "cancel" || session.status === "expired") {
        if (session.status === "open") {
          try {
            await stripe.checkout.sessions.expire(sessionId);
          } catch {
            // Ignore if already expired or completed concurrently
          }
        }
        return res.status(200).json({ state: "expired" });
      }

      return res.status(200).json({ state: "pending" });
    } catch (err) {
      console.error("Stripe retrieve error:", err.message || err);
      return res.status(500).json({ error: "Unable to verify gift checkout." });
    }
  }

  if (action !== "start") {
    return res.status(400).json({ error: "Unsupported action." });
  }

  const name = String(body.name || "").trim().slice(0, 120);
  const location = String(body.location || "").trim().slice(0, 160);
  const checkoutEmail = String(body.checkout_email || "").trim().slice(0, 254);
  const note = String(body.message || "").trim().slice(0, 10000);
  const shoutout = Boolean(body.shoutout_consent);

  if (!EMAIL_RE.test(checkoutEmail)) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }

  const tierKey = Number(body.gift_tier || 20);
  const tier = GIFT_TIERS[tierKey] || GIFT_TIERS[20];
  const origin = getOrigin(req);

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: checkoutEmail,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: tier.cents,
            product_data: {
              name: `Purple Sky Comfort — ${tier.label}`,
              description: "Holiday & channel support gift for Purple Sky Comfort",
            },
          },
        },
      ],
      metadata: {
        attempt,
        expected_cents: String(tier.cents),
        gift_label: tier.label,
        name,
        location,
        email: checkoutEmail,
        shoutout: shoutout ? "1" : "0",
        ...packNoteMetadata(note),
      },
      success_url: `${origin}/?checkout=confirm&attempt=${attempt}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?checkout=cancel&attempt=${attempt}&session_id={CHECKOUT_SESSION_ID}`,
    });

    return res.status(200).json({ url: session.url, session_id: session.id, state: "pending" });
  } catch (err) {
    console.error("Stripe gift create error:", err.message || err);
    return res.status(500).json({ error: "Unable to start gift checkout. Please try again." });
  }
}
