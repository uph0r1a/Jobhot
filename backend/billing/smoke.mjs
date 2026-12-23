import assert from "node:assert/strict";
import test from "node:test";
const base = process.env.BILLING_TEST_URL || "http://127.0.0.1:3000";
function browser() {
  let cookie = "";
  return async (body, status = 200) => {
    const res = await fetch(`${base}/api/billing`, {
      method: body ? "POST" : "GET",
      headers: { cookie, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!cookie) cookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
    if (status) assert.equal(res.status, status);
    return status ? res.json() : res.status;
  };
}
test("isolated demo: server prices, serialized purchase and credit spending", async () => {
  const call = browser();
  const start = await call();
  assert.equal(start.demo, true);
  assert.equal(start.plan, "Free");
  const feature = (job) => ({ action: "feature", job });
  await call(feature(1), 403);
  const order = { action: "purchase", plan: "Pro", months: 1, amount: 1 };
  await call({ ...order, months: -1 }, 400);
  assert.deepEqual(
    (await Promise.all([call(order, 0), call(order, 0)])).sort(),
    [200, 409],
  );
  assert.equal((await call()).history[0].amount, 499000);
  await call(feature(9999), 403);
  assert.deepEqual(
    (await Promise.all([call(feature(1), 0), call(feature(1), 0)])).sort(),
    [200, 400],
  );
  await call(feature(2));
  await call(feature(3));
  await call(feature(4), 400);
  const end = await call();
  assert.equal(end.left, 0);
  assert.equal(end.jobs.filter((j) => j.until).length, 3);
  const other = browser();
  assert.equal((await other()).history.length, 0);
  await other({ ...order, months: 12 });
  const yearly = await other();
  assert.equal(yearly.history[0].amount, 4790400);
  assert.equal(yearly.left, 36);
  assert.deepEqual(await (await fetch(`${base}/api/featured`)).json(), []);
});
