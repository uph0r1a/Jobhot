"use client";
import { useState, useEffect, useRef } from "react";
import {
  CircleHelp,
  ChevronDown,
  Check,
  Layers,
  Star,
  ReceiptText,
  ArrowRight,
  X,
  Plus,
  Sparkles,
  BriefcaseBusiness,
  ArrowLeft,
  Download,
} from "lucide-react";
import { plans, money, quote, type Account, type Job } from "@/catalog";
const tabs = ["Plans", "Featured listings", "Billing history"];
const icons = [Layers, Star, ReceiptText];
const date = (s: string) =>
  new Date(s).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const faq = [
  [
    "How do featured listings work?",
    "Spend one credit to move an active job above standard listings in matching JobHot search results. It gets a featured badge for 7 days on Pro or 14 days on Business, or until your plan ends, whichever comes first.",
  ],
  [
    "Can I change my plan later?",
    "You can buy a new plan when your current term ends. There is no automatic renewal. You return to Free and your standard jobs stay posted.",
  ],
  [
    "What payment methods do you accept?",
    "Card payments are processed by Stripe Checkout in Vietnamese đồng. In the demo workspace, all payments are simulated and no card details are collected.",
  ],
  [
    "How long are my credits valid?",
    "Monthly plans last 30 days. Yearly plans include 12 periods of 30 days with all credits available upfront. Unused credits expire at the end of your plan.",
  ],
];
async function request(body?: object) {
  const token = localStorage.getItem("token");
  const res = await fetch("/api/billing", {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Please try again");
  return data;
}
function Modal({
  children,
  close,
}: {
  children: React.ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-label="Billing details">
      <button className="close" onClick={close} aria-label="Close">
        <X />
      </button>
      {children}
    </dialog>
  );
}
export default function Page() {
  const [account, set] = useState<Account>();
  const [tab, go] = useState(0);
  const [annual, year] = useState(false);
  const [menu, toggle] = useState(false);
  const [plan, choose] = useState<(typeof plans)[number]>();
  const [job, select] = useState<Job>();
  const [receipt, show] = useState<Account["history"][number]>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [note, notify] = useState("");
  const months = annual ? 12 : 1;
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const payment = new URLSearchParams(location.search).get("payment");
    async function load(attempt = 0) {
      try {
        const data: Account = await request();
        if (disposed) return;
        set(data);
        if (payment === "cancel")
          notify("Checkout cancelled. Your plan has not changed.");
        if (payment === "return") {
          if (data.expires) notify("Payment verified. Your plan is active.");
          else {
            notify(
              "Waiting for payment confirmation. Check billing history shortly.",
            );
            if (attempt < 8) timer = setTimeout(() => load(attempt + 1), 2500);
          }
        }
      } catch (e) {
        fail((e as Error).message);
      }
    }
    void load();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, []);
  function close() {
    if (!busy) {
      choose(undefined);
      select(undefined);
      show(undefined);
      fail("");
    }
  }
  function change(i: number) {
    go(i);
    toggle(false);
    notify("");
    if (account) fail("");
  }
  async function submit() {
    wait(true);
    fail("");
    try {
      const data = await request(
        job
          ? { action: "feature", job: job.id }
          : { action: "purchase", plan: plan?.name, months },
      );
      if (data.url) {
        location.assign(data.url);
        return;
      }
      set(await request());
      change(1);
      notify(
        job
          ? `${job.title} is now featured.`
          : `Your ${plan?.name} plan is active. Choose a listing to feature.`,
      );
      close();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const current = account?.plan ?? "Free";
  const activePlan = plans.find((p) => p.name === current)!;
  const message = error && <p role="alert">{error}</p>;
  return (
    <>
      <header>
        <div className="bar">
          <div className="brand">
            <svg width="33" height="39" viewBox="0 0 34 40" aria-hidden="true">
              <path
                fill="#ff601b"
                d="M15 1c2 9-7 10-6 19-3-2-3-5-3-6C-6 30 8 40 17 39c13 0 22-14 10-28 0 4-1 6-3 7C26 10 21 4 15 1Z"
              />
              <path fill="white" d="M16 37c-8-4-2-10 2-16 0 5 10 11 0 16Z" />
            </svg>
            Job<span>Hot</span>
          </div>
          <div className="portal">Employer Center</div>
          <button
            className="help"
            onClick={() =>
              document
                .getElementById("faq")
                ?.scrollIntoView({ behavior: "smooth" })
            }
          >
            <CircleHelp /> <span>Help center</span>
          </button>
          <div className="profile">
            <button aria-expanded={menu} onClick={() => toggle(!menu)}>
              <b>
                {(account?.name ?? "Minh Nguyen")
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")}
              </b>
              <span>
                {account?.name ?? "Minh Nguyen"}
                <small>{account?.company ?? "Pixel Studio"}</small>
              </span>
              <ChevronDown size={16} />
            </button>
            {menu && (
              <>
                <button
                  aria-label="Dismiss menu"
                  className="cover"
                  onClick={() => toggle(false)}
                />
                <aside>
                  <strong>{account?.company}</strong>
                  <small>
                    {account?.demo ? "Demo workspace" : "Employer account"} ·{" "}
                    {current}
                  </small>
                  {tabs.map((t, i) => (
                    <button key={t} onClick={() => change(i)}>
                      {t}
                    </button>
                  ))}
                  {account && !account.demo && (
                    <a href="/employer">
                      <ArrowLeft /> Employer dashboard
                    </a>
                  )}
                </aside>
              </>
            )}
          </div>
        </div>
      </header>
      <main>
        <h1>Plans & billing</h1>
        <p>Manage your hiring plan, featured listings, and payments.</p>
        <div className="tools">
          <nav>
            {tabs.map((t, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={t}
                  onClick={() => change(i)}
                  aria-pressed={tab === i}
                >
                  <Icon />
                  {t}
                </button>
              );
            })}
          </nav>
          {tab === 0 && (
            <div className="cycle">
              <button aria-pressed={!annual} onClick={() => year(false)}>
                Monthly
              </button>
              <button aria-pressed={annual} onClick={() => year(true)}>
                Yearly <em>Save 20%</em>
              </button>
            </div>
          )}
        </div>
        {note && (
          <div className="notice" role="status">
            {note}
            <button onClick={() => notify("")} aria-label="Dismiss">
              <X />
            </button>
          </div>
        )}
        {!plan && !job && message}
        {tab === 0 ? (
          <>
            {account?.expires && (
              <div className="notice">
                {current} active until {date(account.expires)} · {account.left}{" "}
                credits left
                <button onClick={() => change(1)}>
                  Manage listings <ArrowRight />
                </button>
              </div>
            )}
            <section className="cards">
              {plans.map((p, i) => {
                const selected = p.name === current;
                const credits = p.credits * months;
                const list = i
                  ? [
                      `${credits} featured listings per ${annual ? "year" : "month"}`,
                      `${p.days} days of visibility per listing`,
                      "Top placement in search results",
                      "Featured badge on job cards",
                    ]
                  : [
                      "Standard job listings",
                      "Company profile",
                      "Applicant management",
                      "Basic hiring dashboard",
                    ];
                return (
                  <article key={p.name} className={i === 1 ? "pro" : ""}>
                    {i === 1 && (
                      <div className="popular">
                        <Sparkles />
                        Most popular
                      </div>
                    )}
                    <div className="intro">
                      <h2>{p.name}</h2>
                      <p>{p.description}</p>
                      <img src={`/plan${i}.webp`} alt="" />
                    </div>
                    <div className="price">
                      {money(quote(p.price, months) / months)}
                      <small>/ month</small>
                    </div>
                    <button
                      className={
                        "action " +
                        (selected ? "selected" : i === 1 ? "primary" : "")
                      }
                      disabled={selected || !account || !!account.expires}
                      onClick={() => choose(p)}
                    >
                      {selected ? (
                        <>
                          <Check />
                          Current plan
                        </>
                      ) : account?.expires ? (
                        "Available after expiry"
                      ) : (
                        <>
                          Upgrade to {p.name}
                          <ArrowRight />
                        </>
                      )}
                    </button>
                    <div className="benefits">
                      <strong>
                        {i === 0
                          ? "What's included"
                          : i === 1
                            ? "Everything in Free, plus"
                            : "Everything in Pro, with"}
                      </strong>
                      {list.map((x) => (
                        <div key={x}>
                          <Check />
                          {x}
                        </div>
                      ))}
                    </div>
                  </article>
                );
              })}
            </section>
          </>
        ) : tab === 1 ? (
          <section className="panel">
            <h2>Featured listings</h2>
            <p>
              {account?.left ?? 0} credits available · {current} plan
            </p>
            {!account?.expires && (
              <div className="notice">
                Upgrade to Pro or Business to feature a job.
                <button onClick={() => change(0)}>
                  View plans <ArrowRight />
                </button>
              </div>
            )}
            {account?.jobs.length === 0 && (
              <p>
                No active listings. Publish a job from your employer dashboard
                first.
              </p>
            )}
            {account?.jobs.map((j) => (
              <div key={j.id} className="row">
                <BriefcaseBusiness />
                <div>
                  <strong>{j.title}</strong>
                  <small>{j.location}</small>
                </div>
                {j.until ? (
                  <em>Featured until {date(j.until)}</em>
                ) : (
                  <button
                    disabled={!!account.expires && !account.left}
                    onClick={() => (account.expires ? select(j) : change(0))}
                  >
                    <Star /> Feature job
                  </button>
                )}
              </div>
            ))}
          </section>
        ) : (
          <section className="panel">
            <h2>Billing history</h2>
            <p>
              {account?.demo
                ? "Demo transactions · No real charges"
                : "Payments and receipts"}
            </p>
            {!account?.history.length && (
              <div className="empty">
                <ReceiptText size={34} />
                No payments yet
                <button onClick={() => change(0)}>
                  View plans <ArrowRight />
                </button>
              </div>
            )}
            {account?.history.map((h) => (
              <div key={h.id} className="row">
                <div>
                  <strong>
                    {h.plan} · {h.months * 30} days
                  </strong>
                  <small>{date(h.paid)}</small>
                </div>
                <b>{money(h.amount)}</b>
                <button onClick={() => show(h)}>
                  Receipt <ArrowRight />
                </button>
              </div>
            ))}
          </section>
        )}
        <section id="faq">
          <h2>Frequently asked questions</h2>
          {faq.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <Plus />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </section>
      </main>
      {(plan || job) && (
        <Modal close={close}>
          <h2>{job ? "Feature listing" : "Review your plan"}</h2>
          <p>
            {job
              ? job.title
              : `${plan?.name} · ${annual ? "Yearly" : "Monthly"}`}
          </p>
          {job ? (
            <>
              <div className="row">
                Duration <strong>Up to {activePlan.days} days</strong>
              </div>
              <p>
                Featuring uses one credit and ends no later than{" "}
                {account?.expires && date(account.expires)}. Credits cannot be
                returned.
              </p>
            </>
          ) : (
            plan && (
              <>
                <div className="row">
                  {plan.credits * months} featured credits{" "}
                  <strong>{months * 30} days</strong>
                </div>
                <div className="row">
                  Total due today
                  <strong>{money(quote(plan.price, months))}</strong>
                </div>
                <p>One-time purchase. No automatic renewal.</p>
              </>
            )
          )}
          {account?.demo && (
            <div className="notice">
              Demo workspace ·{" "}
              {job
                ? "Only visible in this preview."
                : "Simulated payment, no real charge."}
            </div>
          )}
          {!account?.ready && !job && (
            <p role="alert">Stripe payments are not configured.</p>
          )}
          {message}
          <button
            className="action primary"
            disabled={busy || (!job && !account?.ready)}
            onClick={submit}
          >
            {busy
              ? "Processing…"
              : job
                ? "Use 1 credit"
                : account?.demo
                  ? "Confirm demo payment"
                  : "Continue to Stripe"}
            <ArrowRight />
          </button>
        </Modal>
      )}
      {receipt && (
        <Modal close={close}>
          <h2>JobHot · Receipt</h2>
          <p>
            {account?.company} · {date(receipt.paid)}
          </p>
          <div className="row">
            {receipt.plan} · {receipt.months * 30} days
            <strong>{money(receipt.amount)}</strong>
          </div>
          <p>{account?.demo ? "Simulated payment" : "Paid via Stripe"}</p>
          <small>{receipt.id}</small>
          <button className="action" onClick={() => window.print()}>
            <Download />
            Print or save PDF
          </button>
        </Modal>
      )}
    </>
  );
}
