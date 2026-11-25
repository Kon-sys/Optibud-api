import { notFound } from "next/navigation";
import { AuthScreen, type AuthMode } from "@/src/ui/auth";

const modes = new Set(["register", "forgot-password", "reset-password", "verify-email", "confirm-email-change", "invitation"]);
export default async function Page({ params, searchParams }: {
  params: Promise<{ mode: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { mode } = await params;
  const { token } = await searchParams;
  if (!modes.has(mode)) notFound();
  return <AuthScreen mode={mode as AuthMode} token={typeof token === "string" ? token : ""} />;
}
