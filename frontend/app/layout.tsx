import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./immersive.css";
import "./premium.css";
import { InterfaceEffects } from "@/src/ui/immersive/motion";

export const metadata: Metadata = {
  title: { default: "OptiBud · Семейные финансы", template: "%s · OptiBud" },
  description: "Семейный бюджет, операции и финансовые цели в BYN.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="ru"><body><InterfaceEffects/>{children}</body></html>;
}
