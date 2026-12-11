"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center text-slate-900">
        <p className="text-sm font-semibold text-red-600">500</p>
        <h1 className="mt-2 text-2xl font-bold">Application error</h1>
        <p className="mt-2 max-w-md text-sm text-slate-600">
          A critical error prevented the application from rendering.
        </p>
        {error.digest && (
          <p className="mt-1 font-mono text-xs text-slate-400">
            Reference: {error.digest}
          </p>
        )}
        <button
          type="button"
          onClick={() => reset()}
          className="mt-6 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Reload application
        </button>
      </body>
    </html>
  );
}