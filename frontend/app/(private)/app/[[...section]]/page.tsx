import { Workspace } from "@/src/ui/workspace";
import { notFound } from "next/navigation";

const sections = new Set(["overview", "transactions", "analytics", "family", "goals", "assistant", "settings", "notifications", "admin"]);
export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section = ["overview"] } = await params;
  if (!sections.has(section[0])) notFound();
  return <Workspace key={section.join("/")} section={section} />;
}
