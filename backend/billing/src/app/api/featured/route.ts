import { db } from "@/db";
import { features, orders } from "@/db/schema";
import { and, eq, gt, like } from "drizzle-orm";
import { demo } from "@/billing";
export async function GET() {
  if (demo) return Response.json([]);
  const rows = await db
    .selectDistinct({ id: features.job })
    .from(features)
    .innerJoin(orders, eq(features.orderId, orders.id))
    .where(
      and(
        like(orders.owner, "employer:%"),
        gt(features.expires, new Date()),
        gt(orders.expires, new Date()),
      ),
    );
  return Response.json(rows.map((row) => row.id));
}
