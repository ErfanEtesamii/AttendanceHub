import { notFound } from "next/navigation";
import { requireUser, serverApiGet } from "../../lib/server-auth";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { access } = await requireUser("/platform");
  const response = await serverApiGet("/platform/settings", access);
  if (!response?.ok) notFound();
  return children;
}
