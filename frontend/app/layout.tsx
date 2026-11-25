import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "OptiBud · Семейные финансы", template: "%s · OptiBud" },
  description: "Семейный бюджет, операции и финансовые цели в BYN.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="ru"><body>{children}</body></html>;
}
