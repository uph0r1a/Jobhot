import { cookies } from "next/headers";
import { db } from "@/db";
import { features, orders } from "@/db/schema";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { plans, type Job } from "@/catalog";
import Stripe from "stripe";
export const api = process.env.JOBHOT_API_BASE;
export const demo = !api;
export const origin = process.env.BILLING_ORIGIN;
export const stripe =
  api &&
  origin &&
  process.env.STRIPE_SECRET_KEY &&
  process.env.STRIPE_WEBHOOK_SECRET
    ? new Stripe(process.env.STRIPE_SECRET_KEY)
    : null;
export class Problem extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export async function employer(r: Request) {
  if (demo) {
    const jar = await cookies();
    let id = jar.get("jh_preview")?.value;
    if (!id || !/^[a-f0-9-]{36}$/.test(id)) {
      id = crypto.randomUUID();
      jar.set("jh_preview", id, {
        sameSite: "lax",
        httpOnly: true,
        path: "/",
        maxAge: 2592000,
      });
    }
    return {
      owner: "preview:" + id,
      name: "Minh Nguyen",
      company: "Pixel Studio",
      jobs: [
        {
          id: 1,
          title: "Senior Product Designer",
          location: "Ho Chi Minh City",
        },
        { id: 2, title: "Frontend Developer", location: "Hanoi" },
        { id: 3, title: "Digital Marketing Specialist", location: "Remote" },
        { id: 4, title: "UX Researcher", location: "Da Nang" },
      ] as Job[],
    };
  }
  const authorization = r.headers.get("authorization");
  if (!authorization?.startsWith("Bearer "))
    throw new Problem("Sign in through the JobHot employer dashboard.", 401);
  async function get(path: string) {
    const res = await fetch(api + path, {
      headers: { authorization: authorization! },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok)
      throw new Problem(
        "Could not verify employer account. Sign in again.",
        res.status,
      );
    return res.json();
  }
  const me = await get("/me");
  if (me.role !== "employer" || !Number.isInteger(me.id))
    throw new Problem("Employer access required.", 403);
  const jobs: Job[] = [];
  for (let page = 1; page <= 100; page++) {
    const result = await get(
      "/employer/jobs?status=active&pageSize=100&page=" + page,
    );
    for (const job of result.items)
      if (
        job.status === "active" &&
        (!job.deadline ||
          job.deadline.slice(0, 10) >=
            new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10))
      )
        jobs.push({ id: job.id, title: job.title, location: job.location });
    if (!result.items.length || page * 100 >= result.total) break;
  }
  return {
    owner: "employer:" + me.id,
    name: String(me.name),
    company: String(me.company || "Employer"),
    jobs,
  };
}
export const active = (owner: string) =>
  and(eq(orders.owner, owner), gt(orders.expires, new Date()));
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function lock(tx: Tx, owner: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${owner}))`);
}
export const expiry = (months: number) =>
  new Date(Date.now() + months * 30 * 86400000);
export async function redeem(
  tx: Tx,
  order: typeof orders.$inferSelect,
  job: number,
) {
  const plan = plans.find((p) => p.name === order.plan)!;
  const used = await tx
    .select()
    .from(features)
    .where(eq(features.orderId, order.id));
  if (used.length >= plan.credits * order.months)
    throw new Problem("No featured credits remaining.");
  if (used.some((f) => f.job === job && f.expires > new Date()))
    throw new Problem("This job is already featured.");
  await tx
    .insert(features)
    .values({
      job,
      orderId: order.id,
      expires: new Date(
        Math.min(order.expires!.getTime(), Date.now() + plan.days * 86400000),
      ),
    });
}
export async function fulfill(session: Stripe.Checkout.Session) {
  if (session.payment_status !== "paid" || session.mode !== "payment") return;
  await db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.session, session.id));
    if (
      !order ||
      session.metadata?.order !== order.id ||
      order.amount !== session.amount_total ||
      session.currency !== "vnd"
    )
      throw new Error("Payment mismatch");
    await lock(tx, order.owner);
    await tx
      .update(orders)
      .set({ paid: new Date(), expires: expiry(order.months) })
      .where(and(eq(orders.id, order.id), isNull(orders.paid)));
  });
}
