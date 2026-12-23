export const plans = [
  {
    name: "Free",
    price: 0,
    credits: 0,
    days: 0,
    description: "For occasional hiring",
  },
  {
    name: "Pro",
    price: 499000,
    credits: 3,
    days: 7,
    description: "For growing teams",
  },
  {
    name: "Business",
    price: 1499000,
    credits: 12,
    days: 14,
    description: "For high-volume hiring",
  },
];
export const quote = (price: number, months: number) =>
  price * months * (months === 12 ? 0.8 : 1);
export const money = (amount: number) => amount.toLocaleString("en-US") + "₫";
export type Job = {
  id: number;
  title: string;
  location: string;
  until?: string;
};
export type Account = {
  name: string;
  company: string;
  demo: boolean;
  ready: boolean;
  jobs: Job[];
  plan: string;
  left: number;
  expires?: string;
  history: {
    id: string;
    plan: string;
    amount: number;
    months: number;
    paid: string;
  }[];
};
