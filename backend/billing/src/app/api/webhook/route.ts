import { stripe, fulfill } from "@/billing";
export async function POST(r: Request) {
  if (!stripe) return new Response(null, { status: 503 });
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      await r.text(),
      r.headers.get("stripe-signature") ?? "",
      process.env.STRIPE_WEBHOOK_SECRET!,
    );
  } catch {
    return new Response(null, { status: 400 });
  }
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  )
    await fulfill(event.data.object);
  return Response.json({ received: true });
}
