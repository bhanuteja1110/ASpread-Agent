"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Buildings,
  CaretRight,
  ChartBar,
  ChatText,
  CheckSquare,
  ClockCounterClockwise,
  Command,
  FolderSimple,
  GearSix,
  Lightning,
  List,
  MagnifyingGlass,
  Robot,
  ShieldCheck,
  SidebarSimple,
  SignOut,
  SquaresFour,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import type { AuthenticatedActor } from "@/lib/domain/types";
import { formatISTDateTime } from "@/lib/domain/dates";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { safeFetchJson } from "@/lib/http/client";
import { cn, formatLabel } from "@/lib/utils";
import { Badge, Button, buttonClasses, Input } from "@/components/ui/primitives";
import { ModalDialog, ToastProvider } from "@/components/ui/overlays";
import type { GlobalSearchResultItem } from "@/app/api/search/route";

export interface ShellNotificationItem {
  id: string;
  tone: "amber" | "red" | "blue";
  title: string;
  subtitle: string;
  timestamp: string;
  href: string;
}

interface NavItem {
  label: string;
  href: string;
  icon: typeof SquaresFour;
  description: string;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    label: "Overview",
    href: "/",
    icon: SquaresFour,
    description: "Metrics and priorities",
  },
  {
    label: "Assistant",
    href: "/assistant",
    icon: ChatText,
    description: "Workspace chat and commands",
  },
  {
    label: "Projects",
    href: "/projects",
    icon: FolderSimple,
    description: "Deliverables and milestones",
  },
  {
    label: "Tasks",
    href: "/tasks",
    icon: CheckSquare,
    description: "Assignments and blockers",
  },
  {
    label: "Team",
    href: "/team",
    icon: UsersThree,
    description: "Members and Telegram links",
  },
  {
    label: "Clients",
    href: "/clients",
    icon: Buildings,
    description: "Enquiries and follow up tracking",
  },
  {
    label: "Automations",
    href: "/automations",
    icon: Lightning,
    description: "Workflows and schedules",
  },
  {
    label: "Reports",
    href: "/reports",
    icon: ChartBar,
    description: "Daily and weekly summaries",
  },
  {
    label: "Activity",
    href: "/activity",
    icon: ClockCounterClockwise,
    description: "Audit trail and delivery logs",
  },
  {
    label: "Settings",
    href: "/settings",
    icon: GearSix,
    description: "Workspace, integrations, and access",
  },
];

function resolvePageMeta(pathname: string): {
  title: string;
  crumb: string;
} {
  if (pathname === "/") return { title: "Overview", crumb: "Overview" };
  if (pathname.startsWith("/projects/")) {
    return { title: "Project Workspace", crumb: "Projects / Detail" };
  }
  if (pathname.startsWith("/tasks/")) {
    return { title: "Task Workspace", crumb: "Tasks / Detail" };
  }
  const match = NAV_ITEMS.find(
    (item) =>
      item.href !== "/" &&
      (pathname === item.href || pathname.startsWith(`${item.href}/`))
  );
  if (match) {
    return { title: match.label, crumb: match.label };
  }
  return { title: "Workspace", crumb: "Workspace" };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AS";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function subscribeSidebarStore(callback: () => void) {
  window.addEventListener("aspread:sidebar", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("aspread:sidebar", callback);
    window.removeEventListener("storage", callback);
  };
}

function getSidebarCollapsedSnapshot(): boolean {
  try {
    return window.localStorage.getItem("aspread.sidebar.collapsed") === "1";
  } catch {
    return false;
  }
}

export function DashboardShell({
  actor,
  attentionCount = 0,
  notifications = [],
  children,
}: {
  actor: AuthenticatedActor;
  attentionCount?: number;
  notifications?: ShellNotificationItem[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const collapsed = useSyncExternalStore(
    subscribeSidebarStore,
    getSidebarCollapsedSnapshot,
    () => false
  );
  const [signingOut, setSigningOut] = useState(false);

  // Command palette state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedQuery = useDebouncedValue(searchQuery, 180);
  const [liveResults, setLiveResults] = useState<GlobalSearchResultItem[]>([]);
  const [resolvedQuery, setResolvedQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Notification centre popover
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const pageMeta = useMemo(() => resolvePageMeta(pathname), [pathname]);

  function closeSearch() {
    setSearchOpen(false);
    setSearchQuery("");
    setLiveResults([]);
    setResolvedQuery("");
  }

  function toggleCollapsed() {
    try {
      window.localStorage.setItem(
        "aspread.sidebar.collapsed",
        collapsed ? "0" : "1"
      );
      window.dispatchEvent(new Event("aspread:sidebar"));
    } catch {
      // Ignore storage write errors
    }
  }

  // Global keyboard shortcut Cmd/Ctrl + K for quick search
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => {
          if (prev) {
            setSearchQuery("");
            setLiveResults([]);
            setResolvedQuery("");
          }
          return !prev;
        });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const timer = setTimeout(() => searchInputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [searchOpen]);

  // Close notification popover on outside click or Escape
  useEffect(() => {
    if (!notifOpen) return;
    function handleOutside(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setNotifOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [notifOpen]);

  // Fetch debounced live workspace search items (async state updates only)
  const trimmedQuery = debouncedQuery.trim();
  const searching = Boolean(trimmedQuery) && resolvedQuery !== trimmedQuery;
  const visibleResults = trimmedQuery ? liveResults : [];

  useEffect(() => {
    if (!searchOpen || !trimmedQuery) {
      return;
    }

    const controller = new AbortController();
    fetch(`/api/search?q=${encodeURIComponent(trimmedQuery)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : { results: [] }))
      .then((data: { results?: GlobalSearchResultItem[] }) => {
        setLiveResults(data.results ?? []);
        setResolvedQuery(trimmedQuery);
      })
      .catch(() => {
        // Ignore abort errors cleanly
      });

    return () => controller.abort();
  }, [trimmedQuery, searchOpen]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await safeFetchJson("/api/auth/signout", { method: "POST" });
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

  const filteredRoutes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return NAV_ITEMS;
    return NAV_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  function navigateTo(href: string) {
    closeSearch();
    setNotifOpen(false);
    setMobileOpen(false);
    router.push(href);
  }

  const isFixedWorkspace = pathname === "/assistant";

  return (
    <ToastProvider>
      <div
        className={cn(
          "bg-[#181818] text-white",
          isFixedWorkspace
            ? "flex h-[100dvh] flex-col overflow-hidden"
            : "min-h-screen"
        )}
      >
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-30 flex shrink-0 items-center justify-between border-b border-[#313131] bg-[#181818]/90 px-4 py-3 backdrop-blur-md lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link href="/" className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-500/40 bg-blue-600/20 text-blue-400">
                <ShieldCheck size={18} weight="bold" />
              </div>
              <span className="title-4 text-white">ASpread AI</span>
            </Link>
            <span className="text-neutral-600">/</span>
            <span className="caption-4 truncate text-neutral-300">
              {pageMeta.title}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Open global search"
              onClick={() => setSearchOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#313131] bg-[#1F1F1F] text-neutral-300 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] hover:text-white cursor-pointer"
            >
              <MagnifyingGlass size={17} />
            </button>
            <button
              type="button"
              aria-label={
                mobileOpen ? "Close navigation menu" : "Open navigation menu"
              }
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((prev) => !prev)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#313131] bg-[#1F1F1F] text-white transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
            >
              {mobileOpen ? <X size={18} /> : <List size={18} />}
            </button>
          </div>
        </header>

        {/* Mobile Full-Height Navigation Drawer */}
        {mobileOpen ? (
          <div
            className="fixed inset-0 z-40 flex flex-col justify-between overflow-y-auto bg-[#181818]/95 p-4 backdrop-blur-xl lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile Navigation"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#313131] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-500/40 bg-blue-600/20 text-blue-400">
                    <ShieldCheck size={18} weight="bold" />
                  </div>
                  <div>
                    <p className="title-4 text-white">ASpread AI</p>
                    <p className="caption-5 text-neutral-400">
                      {actor.organizationName}
                    </p>
                  </div>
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
                {NAV_ITEMS.map((item, idx) => {
                  const Icon = item.icon;
                  const active = isActivePath(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setMobileOpen(false)}
                      style={{
                        animationDelay: `${Math.min(idx * 35, 320)}ms`,
                      }}
                      className={cn(
                        "animate-aspread-enter title-4 flex items-center justify-between rounded-xl border px-3 py-2.5 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                        active
                          ? "border-blue-500/50 bg-blue-600/15 text-white"
                          : "border-transparent text-neutral-300 hover:border-[#313131] hover:bg-[#1F1F1F] hover:text-white"
                      )}
                    >
                      <span className="flex items-center gap-3">
                        <Icon
                          size={18}
                          weight={active ? "fill" : "regular"}
                          className={active ? "text-blue-400" : "text-neutral-400"}
                        />
                        <span>{item.label}</span>
                      </span>
                      <span className="caption-5 text-neutral-500">
                        {item.description}
                      </span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="mt-6 space-y-3 rounded-2xl border border-[#313131] bg-[#1F1F1F] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#313131] bg-[#272727] font-mono text-xs text-white">
                    {getInitials(actor.fullName)}
                  </div>
                  <div className="min-w-0">
                    <p className="body-5 truncate text-white">{actor.fullName}</p>
                    <p className="caption-5 truncate text-neutral-400">
                      {actor.email}
                    </p>
                  </div>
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

        <div
          className={cn(
            "mx-auto flex w-full max-w-[1440px] gap-4 p-3 sm:p-4 lg:gap-5 lg:p-6",
            isFixedWorkspace && "min-h-0 flex-1 overflow-hidden"
          )}
        >
          {/* Desktop Collapsible Floating Sidebar */}
          <aside
            className={cn(
              "hidden shrink-0 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:block",
              collapsed ? "w-[76px]" : "w-64"
            )}
          >
            <div
              className={cn(
                "flex flex-col justify-between rounded-2xl border border-[#313131] bg-[#1F1F1F] p-3",
                isFixedWorkspace
                  ? "h-full"
                  : "sticky top-6 h-[calc(100vh-3rem)]"
              )}
            >
              <div className="space-y-5">
                <div
                  className={cn(
                    "flex items-center",
                    collapsed ? "justify-center" : "justify-between gap-2 px-1"
                  )}
                >
                  <Link
                    href="/"
                    className={cn(
                      "flex min-w-0 items-center gap-3",
                      collapsed && "justify-center"
                    )}
                    title="ASpread AI Overview"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-500/40 bg-blue-600/20 text-blue-400">
                      <ShieldCheck size={20} weight="bold" />
                    </div>
                    {!collapsed ? (
                      <div className="min-w-0">
                        <p className="title-4 truncate text-white">ASpread AI</p>
                        <p className="caption-5 truncate text-neutral-400">
                          {actor.organizationName}
                        </p>
                      </div>
                    ) : null}
                  </Link>

                  {!collapsed ? (
                    <button
                      type="button"
                      onClick={toggleCollapsed}
                      aria-label="Collapse sidebar"
                      title="Collapse sidebar"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-neutral-400 transition-colors duration-200 hover:border-[#313131] hover:bg-[#272727] hover:text-white cursor-pointer"
                    >
                      <SidebarSimple size={16} />
                    </button>
                  ) : null}
                </div>

                {collapsed ? (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={toggleCollapsed}
                      aria-label="Expand sidebar"
                      title="Expand sidebar"
                      className="flex h-8 w-10 items-center justify-center rounded-lg border border-[#313131] bg-[#272727] text-neutral-300 transition-colors duration-200 hover:text-white cursor-pointer"
                    >
                      <SidebarSimple size={16} />
                    </button>
                  </div>
                ) : null}

                <nav aria-label="Sidebar Navigation" className="space-y-1">
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = isActivePath(item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          "group relative title-4 flex items-center rounded-xl border transition-[colors,background-color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                          collapsed
                            ? "justify-center px-2 py-2.5"
                            : "gap-3 px-3 py-2",
                          active
                            ? "border-blue-500/40 bg-blue-600/15 text-white"
                            : "border-transparent text-neutral-400 hover:border-[#313131] hover:bg-[#272727] hover:text-white"
                        )}
                      >
                        <Icon
                          size={18}
                          weight={active ? "fill" : "regular"}
                          className={cn(
                            "shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105",
                            active ? "text-blue-400" : "text-neutral-400"
                          )}
                        />
                        {!collapsed ? (
                          <span className="truncate">{item.label}</span>
                        ) : (
                          <span
                            role="tooltip"
                            className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg border border-[#313131] bg-[#272727] px-2.5 py-1 caption-4 text-white opacity-0 shadow-lg transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 z-50"
                          >
                            {item.label}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </nav>
              </div>

              {collapsed ? (
                <div className="flex flex-col items-center gap-2 border-t border-[#313131] pt-3">
                  <div
                    title={`${actor.fullName} (${formatLabel(actor.role)})`}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#313131] bg-[#272727] font-mono text-xs text-white"
                  >
                    {getInitials(actor.fullName)}
                  </div>
                  <button
                    type="button"
                    title="Sign Out"
                    aria-label="Sign Out"
                    onClick={handleSignOut}
                    disabled={signingOut}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#313131] bg-[#272727] text-neutral-300 transition-colors duration-200 hover:text-white disabled:opacity-50 cursor-pointer"
                  >
                    <SignOut size={16} />
                  </button>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-[#313131] bg-[#272727] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#404040] bg-[#1F1F1F] font-mono text-xs text-white">
                        {getInitials(actor.fullName)}
                      </div>
                      <div className="min-w-0">
                        <p className="body-5 truncate text-white">
                          {actor.fullName}
                        </p>
                        <p className="caption-5 truncate text-neutral-400">
                          {actor.jobTitle ?? actor.email}
                        </p>
                      </div>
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
              )}
            </div>
          </aside>

          {/* Main Workspace Column */}
          <div
            className={cn(
              "min-w-0 flex-1",
              isFixedWorkspace
                ? "flex min-h-0 flex-col gap-5 overflow-hidden"
                : "space-y-5"
            )}
          >
            {/* Compact Sticky Top Utility Bar (Desktop & Tablet) */}
            <div className="sticky top-4 z-20 hidden shrink-0 items-center justify-between gap-3 rounded-2xl border border-[#313131] bg-[#1F1F1F]/90 px-4 py-2.5 backdrop-blur-md lg:flex">
              <div className="flex min-w-0 items-center gap-2">
                <span className="caption-4 text-neutral-400">
                  {actor.organizationName}
                </span>
                <CaretRight size={12} className="text-neutral-600" />
                <span className="title-4 truncate text-white">
                  {pageMeta.crumb}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {/* Global Search Button */}
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  className="flex items-center gap-2.5 rounded-xl border border-[#313131] bg-[#181818] px-3 py-1.5 text-neutral-400 transition-colors duration-200 hover:border-[#404040] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
                >
                  <MagnifyingGlass size={14} />
                  <span className="caption-4">Search workspace...</span>
                  <span className="ml-2 inline-flex items-center gap-0.5 rounded border border-[#313131] bg-[#272727] px-1.5 py-0.5 font-mono text-[10px] text-neutral-300">
                    <Command size={10} />K
                  </span>
                </button>

                {/* Notification Centre Popover */}
                <div ref={notifRef} className="relative">
                  <button
                    type="button"
                    aria-label="Open notifications"
                    aria-expanded={notifOpen}
                    onClick={() => setNotifOpen((prev) => !prev)}
                    className="relative flex h-8 w-8 items-center justify-center rounded-xl border border-[#313131] bg-[#181818] text-neutral-300 transition-colors duration-200 hover:border-[#404040] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
                  >
                    <Bell size={16} />
                    {attentionCount > 0 ? (
                      <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 font-mono text-[10px] font-semibold tabular-nums text-white">
                        {attentionCount}
                      </span>
                    ) : null}
                  </button>

                  {notifOpen ? (
                    <div
                      role="region"
                      aria-label="Notification Centre"
                      className="animate-aspread-scale absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-[#313131] bg-[#1F1F1F] shadow-2xl z-40"
                    >
                      <div className="flex items-center justify-between border-b border-[#313131] px-4 py-2.5">
                        <span className="title-4 text-white">
                          Notification Centre
                        </span>
                        <Link
                          href="/activity"
                          onClick={() => setNotifOpen(false)}
                          className="caption-4 text-blue-400 hover:underline"
                        >
                          View all
                        </Link>
                      </div>
                      <div className="max-h-80 divide-y divide-[#313131] overflow-y-auto">
                        {notifications.length === 0 ? (
                          <div className="p-4 text-center caption-4 text-neutral-400">
                            No recent approvals, failures, or alerts.
                          </div>
                        ) : (
                          notifications.map((n) => (
                            <Link
                              key={n.id}
                              href={n.href}
                              onClick={() => setNotifOpen(false)}
                              className="block px-4 py-2.5 transition-colors duration-200 hover:bg-[#272727]"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="caption-3 truncate text-white">
                                  {n.title}
                                </span>
                                <span
                                  className={cn(
                                    "h-2 w-2 shrink-0 rounded-full",
                                    n.tone === "red"
                                      ? "bg-red-400"
                                      : n.tone === "amber"
                                        ? "bg-amber-400"
                                        : "bg-blue-400"
                                  )}
                                />
                              </div>
                              <p className="caption-5 mt-0.5 truncate text-neutral-400">
                                {n.subtitle}
                              </p>
                              <p className="caption-5 mt-0.5 text-neutral-500">
                                {formatISTDateTime(n.timestamp)}
                              </p>
                            </Link>
                          ))
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>

                {pathname !== "/assistant" ? (
                  <Link
                    href="/assistant"
                    className={buttonClasses({ variant: "accent", size: "sm" })}
                  >
                    <Robot size={15} />
                    Ask AI
                  </Link>
                ) : null}
              </div>
            </div>

            <main
              id="main-content"
              className={cn(
                "min-w-0 animate-aspread-enter",
                isFixedWorkspace
                  ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                  : "space-y-6"
              )}
            >
              {children}
            </main>
          </div>
        </div>

        {/* Global Command / Search Modal */}
        <ModalDialog
          open={searchOpen}
          onClose={closeSearch}
          title="Quick Command and Search"
        >
          <div className="flex items-center gap-2 border-b border-[#313131] px-4 py-3">
            <MagnifyingGlass size={18} className="text-neutral-400" />
            <Input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => {
                const next = e.target.value;
                setSearchQuery(next);
                if (!next.trim()) {
                  setLiveResults([]);
                  setResolvedQuery("");
                }
              }}
              placeholder="Jump to a page, project, task, client, or team member..."
              className="border-0 bg-transparent px-0 py-0 focus-visible:ring-0"
            />
            <button
              type="button"
              onClick={closeSearch}
              className="rounded border border-[#313131] bg-[#272727] px-2 py-0.5 font-mono text-[11px] text-neutral-300 cursor-pointer"
            >
              ESC
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto p-3 space-y-4">
            {searchQuery.trim() ? (
              <div className="space-y-1.5">
                <p className="caption-4 px-2 text-neutral-400">
                  {searching ? "Searching workspace..." : "Workspace Matches"}
                </p>
                {visibleResults.length === 0 && !searching ? (
                  <p className="caption-4 px-2 py-2 text-neutral-500">
                    No matching projects, tasks, leads, or members found.
                  </p>
                ) : (
                  visibleResults.map((res) => (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => navigateTo(res.href)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-200 hover:bg-[#272727] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="body-5 truncate text-white">{res.title}</p>
                        <p className="caption-5 truncate text-neutral-400">
                          {res.subtitle}
                        </p>
                      </div>
                      <Badge tone="blue">{formatLabel(res.kind)}</Badge>
                    </button>
                  ))
                )}
              </div>
            ) : null}

            <div className="space-y-1">
              <p className="caption-4 px-2 text-neutral-400">Navigation</p>
              {filteredRoutes.map((route) => {
                const Icon = route.icon;
                return (
                  <button
                    key={route.href}
                    type="button"
                    onClick={() => navigateTo(route.href)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-200 hover:bg-[#272727] cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon size={16} className="text-blue-400" />
                      <span className="body-5 text-white">{route.label}</span>
                    </span>
                    <span className="caption-5 text-neutral-400">
                      {route.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </ModalDialog>
      </div>
    </ToastProvider>
  );
}
