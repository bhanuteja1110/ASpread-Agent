"use client";

import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { MagnifyingGlass } from "@phosphor-icons/react";
import type { GlobalSearchResultItem } from "@/app/api/search/route";
import { ModalDialog } from "@/components/ui/overlays";
import { Badge, Input } from "@/components/ui/primitives";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { formatLabel } from "@/lib/utils";

export interface SearchNavRouteItem {
  label: string;
  href: string;
  description: string;
  icon: ComponentType<{ size?: number; className?: string }>;
}

export function GlobalSearchModal({
  open,
  routes,
  onClose,
  onNavigate,
}: {
  open: boolean;
  routes: readonly SearchNavRouteItem[];
  onClose: () => void;
  onNavigate: (href: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedQuery = useDebouncedValue(searchQuery, 180);
  const [liveResults, setLiveResults] = useState<GlobalSearchResultItem[]>([]);
  const [resolvedQuery, setResolvedQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => searchInputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open]);

  const trimmedQuery = debouncedQuery.trim();
  const searching = Boolean(trimmedQuery) && resolvedQuery !== trimmedQuery;
  const visibleResults = trimmedQuery ? liveResults : [];

  useEffect(() => {
    if (!open || !trimmedQuery) {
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
  }, [trimmedQuery, open]);

  const filteredRoutes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return routes;
    return routes.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
    );
  }, [routes, searchQuery]);

  function handleClose() {
    setSearchQuery("");
    setLiveResults([]);
    setResolvedQuery("");
    onClose();
  }

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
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
          onClick={handleClose}
          className="rounded border border-[#313131] bg-[#272727] px-2 py-0.5 font-mono text-[11px] text-neutral-300 cursor-pointer"
        >
          ESC
        </button>
      </div>

      <div className="max-h-96 overflow-y-auto space-y-4 p-3">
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
                  onClick={() => onNavigate(res.href)}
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
                onClick={() => onNavigate(route.href)}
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
  );
}
