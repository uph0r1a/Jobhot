import "@fontsource-variable/inter";
import "./globals.css";
export const metadata = {
  title: "Plans & billing | JobHot Employer",
  description: "Employer plans, featured job listings and payment history.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
