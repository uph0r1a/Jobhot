import { db } from "@/db";
import { orders, features } from "@/db/schema";
import { eq, and, isNotNull, isNull, desc, gt } from "drizzle-orm";
import {
  active,
  employer,
  lock,
  Problem,
  redeem,
  expiry,
  stripe,
  demo,
  origin,
} from "@/billing";
import { plans, quote } from "@/catalog";
async function handle(r: Request) {
  try {
    const { owner, ...user } = await employer(r);
    if (r.method === "GET") {
      const history = await db
        .select({
          id: orders.id,
          plan: orders.plan,
          months: orders.months,
          amount: orders.amount,
          paid: orders.paid,
          expires: orders.expires,
        })
        .from(orders)
        .where(and(eq(orders.owner, owner), isNotNull(orders.paid)))
        .orderBy(desc(orders.paid));
      const order = history.find((h) => h.expires && h.expires > new Date());
      const used = order
        ? await db.select().from(features).where(eq(features.orderId, order.id))
        : [];
      const plan = plans.find((p) => p.name === order?.plan) ?? plans[0];
      const jobs = user.jobs
        .map((j) => ({
          ...j,
          until: used.find((f) => f.job === j.id && f.expires > new Date())
            ?.expires,
        }))
        .sort((a, b) => Number(!!b.until) - Number(!!a.until));
      return Response.json(
        {
          ...user,
          jobs,
          history,
          demo,
          ready: !!stripe || demo,
          plan: plan.name,
          expires: order?.expires,
          left: plan.credits * (order?.months ?? 1) - used.length,
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (r.headers.get("content-type") !== "application/json")
      throw new Problem("Expected JSON");
    const body = await r.json();
    const result = await db.transaction(async (tx) => {
      await lock(tx, owner);
      const [current] = await tx.select().from(orders).where(active(owner));
      if (body.action === "feature") {
        if (!current || !user.jobs.some((j) => j.id === body.job))
          throw new Problem("An active job and paid plan are required.", 403);
        await redeem(tx, current, body.job);
        return { ok: true };
      }
      const plan = plans.find((p) => p.name === body.plan && p.price > 0);
      const months = body.months;
      if (body.action !== "purchase" || !plan || ![1, 12].includes(months))
        throw new Problem("Invalid selection");
      if (current) throw new Problem("You already have an active plan.", 409);
      const id = crypto.randomUUID();
      const amount = quote(plan.price, months);
      const values = { id, owner, amount, plan: plan.name, months };
      if (demo) {
        await tx
          .insert(orders)
          .values({ ...values, paid: new Date(), expires: expiry(months) });
        return { ok: true };
      }
      if (!stripe) throw new Problem("Payments are not configured.", 503);
      const [pending] = await tx
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.owner, owner),
            isNull(orders.paid),
            gt(orders.created, new Date(Date.now() - 86400000)),
          ),
        )
        .orderBy(desc(orders.created))
        .limit(1);
      if (pending?.session) {
        const old = await stripe.checkout.sessions.retrieve(pending.session);
        if (old.status === "complete")
          throw new Problem("Payment is being verified. Refresh shortly.", 409);
        if (old.status === "open") {
          if (pending.amount === amount) return { url: old.url };
          await stripe.checkout.sessions.expire(old.id);
        }
      }
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        allowed_payment_method_types: ["card"],
        metadata: { order: id },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "vnd",
              unit_amount: amount,
              product_data: {
                name: `JobHot ${plan.name} · ${months * 30} days`,
              },
            },
          },
        ],
        success_url: `${origin}/billing?payment=return`,
        cancel_url: `${origin}/billing?payment=cancel`,
      });
      await tx.insert(orders).values({ ...values, session: session.id });
      return { url: session.url };
    });
    return Response.json(result);
  } catch (e) {
    if (e instanceof Problem)
      return Response.json({ error: e.message }, { status: e.status });
    return Response.json(
      { error: "Billing unavailable. Please try again." },
      { status: 503 },
    );
  }
}
export { handle as GET, handle as POST };
