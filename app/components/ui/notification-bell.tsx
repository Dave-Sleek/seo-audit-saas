"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

type Notification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  actionUrl: string | null;
  readAt: string | null;
  createdAt: string;
};

type PanelPosition = {
  top: number;
  left: number;
  width: number;
};

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [panelPos, setPanelPos] = useState<PanelPosition | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  /* ---------- Calculate viewport-safe dropdown coordinates ---------- */

  const updatePanelPosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;

    const rect = btn.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const edgePadding = 16;
    const desiredWidth = 384; // 24rem (w-96)
    const width = Math.min(desiredWidth, viewportWidth - edgePadding * 2);

    // Align right edge with button by default, clamped within viewport
    const preferredLeft = rect.right - width;
    const left = Math.max(
      edgePadding,
      Math.min(preferredLeft, viewportWidth - width - edgePadding)
    );

    const top = Math.min(rect.bottom + 8, window.innerHeight - 120);

    setPanelPos({ top, left, width });
  }, []);

  /* ---------- Fetch on mount + every 60s ---------- */

  async function refresh() {
    try {
      const res = await fetch("/api/notifications?limit=20", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.notifications ?? []);
      setUnread(data.unread ?? 0);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 60_000);
    return () => clearInterval(id);
  }, []);

  /* ---------- Fetch + position when opening ---------- */

  useEffect(() => {
    if (!open) return;

    updatePanelPosition();
    setLoading(true);
    refresh().finally(() => setLoading(false));

    window.addEventListener("resize", updatePanelPosition);
    window.addEventListener("scroll", updatePanelPosition, true);
    return () => {
      window.removeEventListener("resize", updatePanelPosition);
      window.removeEventListener("scroll", updatePanelPosition, true);
    };
  }, [open, updatePanelPosition]);

  /* ---------- Close on outside click or Escape ---------- */

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  /* ---------- Actions ---------- */

  async function markRead(id: string) {
    setItems((prev) =>
      prev.map((n) =>
        n.id === id ? { ...n, readAt: new Date().toISOString() } : n
      )
    );
    setUnread((n) => Math.max(0, n - 1));

    await fetch(`/api/notifications/${id}/read`, { method: "POST" });
  }

  async function markAllRead() {
    setItems((prev) =>
      prev.map((n) => ({ ...n, readAt: new Date().toISOString() }))
    );
    setUnread(0);

    await fetch("/api/notifications/read-all", { method: "POST" });
  }

  return (
    <div className="relative inline-flex" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg transition hover:bg-slate-100"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>

        {unread > 0 && (
          <span
            className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[11px] font-bold leading-none text-white"
            style={{ background: "var(--danger)" }}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && panelPos && (
        <div
          className="fixed z-50 overflow-hidden rounded-xl border shadow-xl"
          style={{
            top: `${panelPos.top}px`,
            left: `${panelPos.left}px`,
            width: `${panelPos.width}px`,
            borderColor: "var(--border)",
            background: "var(--surface)",
          }}
        >
          <header
            className="flex items-center justify-between border-b px-4 py-3"
            style={{ borderColor: "var(--border)" }}
          >
            <h3 className="text-sm font-semibold">Notifications</h3>

            {unread > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-xs font-medium hover:underline"
                style={{ color: "var(--primary)" }}
              >
                Mark all read
              </button>
            )}
          </header>

          <div className="max-h-[min(24rem,calc(100vh-7rem))] overflow-y-auto">
            {loading && items.length === 0 ? (
              <div className="p-6 text-center">
                <p
                  className="text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  Loading...
                </p>
              </div>
            ) : items.length === 0 ? (
              <div className="p-8 text-center">
                <p
                  className="text-sm"
                  style={{ color: "var(--text-muted)" }}
                >
                  No notifications yet.
                </p>
              </div>
            ) : (
              <ul>
                {items.map((n) => (
                  <li key={n.id}>
                    <Link
                      href={n.actionUrl ?? "#"}
                      onClick={(e) => {
                        if (!n.readAt) markRead(n.id);
                        if (!n.actionUrl) {
                          e.preventDefault();
                          return;
                        }
                        setOpen(false);
                      }}
                      className="flex items-start gap-3 border-b px-4 py-3 text-left transition hover:bg-slate-50 last:border-b-0"
                      style={{
                        borderColor: "var(--border-light)",
                        opacity: n.readAt ? 0.72 : 1,
                      }}
                    >
                      <span
                        className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                        style={{
                          background: n.readAt
                            ? "transparent"
                            : "var(--primary)",
                        }}
                        aria-hidden="true"
                      />

                      <div className="min-w-0 flex-1 break-words">
                        <div
                          className="text-sm font-medium leading-snug"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {n.title}
                        </div>
                        {n.body && (
                          <div
                            className="mt-1 line-clamp-2 text-xs leading-relaxed"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {n.body}
                          </div>
                        )}
                        <div
                          className="mt-1 text-[11px]"
                          style={{ color: "var(--text-subtle)" }}
                        >
                          {formatRelative(n.createdAt)}
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);

  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}