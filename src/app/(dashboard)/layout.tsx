import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedActor } from "@/lib/auth/session";
import { DashboardShell } from "@/components/layout/DashboardShell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const actor = await getAuthenticatedActor();
  if (!actor) {
    redirect("/login");
  }

  return <DashboardShell actor={actor}>{children}</DashboardShell>;
}
