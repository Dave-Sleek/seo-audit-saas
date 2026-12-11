import Link from "next/link";

type StatusConfig = {
  code: string;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
};

const STATUS_MAP: Record<string, StatusConfig> = {
  "401": {
    code: "401",
    title: "Authentication required",
    description: "Sign in to access this page or resource.",
    actionLabel: "Sign in",
    actionHref: "/login",
  },
  "403": {
    code: "403",
    title: "Access denied",
    description: "You do not have permission to view or manage this resource.",
    actionLabel: "Go to dashboard",
    actionHref: "/dashboard",
  },
  "404": {
    code: "404",
    title: "Page not found",
    description: "The requested page could not be found.",
    actionLabel: "Go to dashboard",
    actionHref: "/dashboard",
  },
  "408": {
    code: "408",
    title: "Request timed out",
    description: "The request took too long to complete. Please try again.",
    actionLabel: "Try again",
    actionHref: "/dashboard",
  },
  "419": {
    code: "419",
    title: "Session expired",
    description:
      "Your session or security token expired due to inactivity. Refresh or sign in again to continue.",
    actionLabel: "Sign in again",
    actionHref: "/login",
  },
  "429": {
    code: "429",
    title: "Too many requests",
    description:
      "You have made too many requests in a short period. Wait a moment and try again.",
    actionLabel: "Back to dashboard",
    actionHref: "/dashboard",
  },
  "500": {
    code: "500",
    title: "Internal server error",
    description: "Something went wrong on our end while processing your request.",
    actionLabel: "Back to dashboard",
    actionHref: "/dashboard",
  },
  "502": {
    code: "502",
    title: "Bad gateway",
    description:
      "An upstream service or payment/crawl worker returned an invalid response.",
    actionLabel: "Back to dashboard",
    actionHref: "/dashboard",
  },
  "503": {
    code: "503",
    title: "Service unavailable",
    description:
      "The service is temporarily undergoing maintenance or experiencing high load.",
    actionLabel: "Home",
    actionHref: "/",
  },
};

export function StatusPage({ code }: { code: string }) {
  const item = STATUS_MAP[code] ?? STATUS_MAP["500"];

  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <p className="text-sm font-semibold text-indigo-600">{item.code}</p>
      <h1 className="mt-2 text-2xl font-bold text-slate-900">{item.title}</h1>
      <p className="mt-2 max-w-md text-sm text-slate-600">
        {item.description}
      </p>
      {item.actionHref && item.actionLabel && (
        <div className="mt-6">
          <Link href={item.actionHref} className="btn-stripe btn-stripe-primary">
            {item.actionLabel}
          </Link>
        </div>
      )}
    </main>
  );
}