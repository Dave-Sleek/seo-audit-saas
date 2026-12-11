"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Route error boundary caught:", error);
  }, [error]);

  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <p className="text-sm font-semibold text-red-600">500</p>
      <h1 className="mt-2 text-2xl font-bold text-slate-900">
        Something went wrong
      </h1>
      <p className="mt-2 max-w-md text-sm text-slate-600">
        An unexpected error occurred while loading this page.
      </p>
      {error.digest && (
        <p className="mt-1 font-mono text-xs text-slate-400">
          Reference: {error.digest}
        </p>
      )}
      <div className="mt-6 flex gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="btn-stripe btn-stripe-primary"
        >
          Try again
        </button>
        <Link href="/dashboard" className="btn-stripe btn-stripe-secondary">
          Dashboard
        </Link>
      </div>
    </main>
  );
}