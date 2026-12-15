"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Buildings,
  ChartBar,
  ChatText,
  CheckSquare,
  ClockCounterClockwise,
  FolderSimple,
  GearSix,
  Lightning,
  List,
  ShieldCheck,
  SignOut,
  SquaresFour,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import { cn, formatLabel } from "@/lib/utils";
import { Badge, Button } from "@/components/ui/primitives";
import type { AuthenticatedActor } from "@/lib/domain/types";

interface NavItem {
  label: string;
  href: string;
  icon: typeof SquaresFour;
}

const NAV_ITEMS: readonly NavItem[] = [
  { label: "Overview", href: "/", icon: SquaresFour },
  { label: "AI Assistant", href: "/assistant", icon: ChatText },
  { label: "Projects", href: "/projects", icon: FolderSimple },
  { label: "Tasks", href: "/tasks", icon: CheckSquare },
  { label: "Team", href: "/team", icon: UsersThree },
  { label: "Clients", href: "/clients", icon: Buildings },
  { label: "Automations", href: "/automations", icon: Lightning },
  { label: "Reports", href: "/reports", icon: ChartBar },
  { label: "Activity", href: "/activity", icon: ClockCounterClockwise },
  { label: "Settings", href: "/settings", icon: GearSix },
];

export function DashboardShell({
  actor,
  children,
}: {
  actor: AuthenticatedActor;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/signout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  function isActivePath(href: string): boolean {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <div className="min-h-screen bg-[#181818] text-white">
      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between bg-[#181818]/95 px-4 py-3 backdrop-blur-md lg:hidden">
        <Link href="/" className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-500/40 bg-blue-600/20 text-blue-400">
            <ShieldCheck size={18} weight="bold" />
          </div>
          <span className="title-4 text-white">ASpread AI</span>
        </Link>
        <button
          type="button"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#313131] bg-[#1F1F1F] text-white transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          {mobileOpen ? <X size={18} /> : <List size={18} />}
        </button>
      </header>

      {/* Mobile Full Height Navigation Drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-40 flex flex-col justify-between bg-[#181818]/95 p-4 backdrop-blur-xl transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] lg:hidden"
          role="dialog"
          aria-label="Mobile Navigation"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck size={18} className="text-blue-400" weight="bold" />
                <span className="title-3 text-white">{actor.organizationName}</span>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#313131] bg-[#1F1F1F] text-white"
              >
                <X size={18} />
              </button>
            </div>

            <nav aria-label="Main Navigation" className="grid gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isActivePath(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "title-4 flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                      active
                        ? "border-blue-500/50 bg-blue-600/15 text-white"
                        : "border-transparent text-neutral-300 hover:border-[#313131] hover:bg-[#1F1F1F] hover:text-white"
                    )}
                  >
                    <Icon
                      size={18}
                      weight={active ? "fill" : "regular"}
                      className={active ? "text-blue-400" : "text-neutral-400"}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="rounded-2xl border border-[#313131] bg-[#1F1F1F] p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="body-5 truncate text-white">{actor.fullName}</p>
                <p className="caption-5 truncate text-neutral-400">{actor.email}</p>
              </div>
              <Badge tone="blue">{formatLabel(actor.role)}</Badge>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={handleSignOut}
              disabled={signingOut}
            >
              <SignOut size={16} />
              {signingOut ? "Signing out..." : "Sign Out"}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mx-auto flex max-w-[1440px] gap-4 p-3 sm:p-4 lg:p-6">
        {/* Desktop Floating Sidebar Card */}
        <aside className="hidden w-64 shrink-0 lg:block">
          <div className="sticky top-6 flex h-[calc(100vh-3rem)] flex-col justify-between rounded-2xl border border-[#313131] bg-[#1F1F1F] p-4">
            <div className="space-y-6">
              <Link href="/" className="flex items-center gap-3 px-1">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-blue-500/40 bg-blue-600/20 text-blue-400">
                  <ShieldCheck size={20} weight="bold" />
                </div>
                <div className="min-w-0">
                  <p className="title-4 truncate text-white">ASpread AI</p>
                  <p className="caption-5 truncate text-neutral-400">
                    {actor.organizationName}
                  </p>
                </div>
              </Link>

              <nav aria-label="Sidebar Navigation" className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isActivePath(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "title-4 flex items-center gap-3 rounded-xl border px-3 py-2 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                        active
                          ? "border-blue-500/40 bg-blue-600/15 text-white"
                          : "border-transparent text-neutral-400 hover:border-[#313131] hover:bg-[#272727] hover:text-white"
                      )}
                    >
                      <Icon
                        size={18}
                        weight={active ? "fill" : "regular"}
                        className={active ? "text-blue-400" : "text-neutral-400"}
                      />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-3 rounded-xl border border-[#313131] bg-[#272727] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="body-5 truncate text-white">{actor.fullName}</p>
                  <p className="caption-5 truncate text-neutral-400">
                    {actor.jobTitle ?? actor.email}
                  </p>
                </div>
                <Badge tone="blue">{formatLabel(actor.role)}</Badge>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={handleSignOut}
                disabled={signingOut}
              >
                <SignOut size={15} />
                {signingOut ? "Signing out..." : "Sign Out"}
              </Button>
            </div>
          </div>
        </aside>

        {/* Main Workspace Surface */}
        <main id="main-content" className="min-w-0 flex-1 space-y-6">
          {children}
        </main>
      </div>
    </div>
  );
}
