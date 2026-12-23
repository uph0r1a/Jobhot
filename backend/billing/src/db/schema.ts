import { pgTable, text, integer, timestamp, index } from "drizzle-orm/pg-core";
export const orders = pgTable(
  "billing_orders",
  {
    id: text().primaryKey(),
    owner: text().notNull(),
    plan: text().notNull(),
    months: integer().notNull(),
    amount: integer().notNull(),
    session: text().unique(),
    paid: timestamp({ withTimezone: true }),
    expires: timestamp({ withTimezone: true }),
    created: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("orders_owner").on(t.owner)],
);
export const features = pgTable(
  "billing_features",
  {
    id: integer().generatedAlwaysAsIdentity().primaryKey(),
    orderId: text()
      .references(() => orders.id)
      .notNull(),
    job: integer().notNull(),
    expires: timestamp({ withTimezone: true }).notNull(),
    created: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("features_order").on(t.orderId),
    index("features_expiry").on(t.expires),
  ],
);
