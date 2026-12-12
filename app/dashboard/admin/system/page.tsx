import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/app/lib/auth";
import {
  getSystemSettings,
  updateSystemSettings,
  SAFE_SETTINGS_BOUNDS,
  FALLBACK_SYSTEM_SETTINGS,
} from "@/app/lib/system-settings";

export const dynamic = "force-dynamic";

async function saveSystemSettingsAction(formData: FormData) {
  "use server";

  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role?.toLowerCase() !== "admin") {
    redirect("/dashboard");
  }

  await updateSystemSettings({
    maintenanceMode: formData.get("maintenanceMode") === "on",
    maintenanceMessage: formData.get("maintenanceMessage"),
    defaultMaxPages: formData.get("defaultMaxPages"),
    defaultMaxDepth: formData.get("defaultMaxDepth"),
    requestTimeoutMs: formData.get("requestTimeoutMs"),
    maxRedirects: formData.get("maxRedirects"),
  });

  revalidatePath("/dashboard/admin/system");
  revalidatePath("/dashboard/admin");
  redirect("/dashboard/admin/system?saved=1");
}

async function resetSystemDefaultsAction() {
  "use server";

  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role?.toLowerCase() !== "admin") {
    redirect("/dashboard");
  }

  await updateSystemSettings(FALLBACK_SYSTEM_SETTINGS);

  revalidatePath("/dashboard/admin/system");
  revalidatePath("/dashboard/admin");
  redirect("/dashboard/admin/system?reset=1");
}

export default async function AdminSystemSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; reset?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role?.toLowerCase() !== "admin") {
    redirect("/dashboard");
  }

  const [settings, params] = await Promise.all([
    getSystemSettings(),
    searchParams,
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            Admin · System Configuration
          </p>
          <h1 className="text-2xl font-semibold text-gray-900">
            Maintenance &amp; Crawler Settings
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            Control site-wide maintenance mode and default crawler bounds without
            redeploying.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/error/503"
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Preview 503 Page
          </Link>
          <Link
            href="/dashboard/admin"
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            ← Admin Overview
          </Link>
        </div>
      </div>

      {params.saved === "1" && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          System settings saved.
        </div>
      )}

      {params.reset === "1" && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          Settings reset to safe defaults.
        </div>
      )}

      <form
        action={saveSystemSettingsAction}
        className="space-y-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm"
      >
        {/* Maintenance Mode */}
        <div className="space-y-4 border-b border-gray-100 pb-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <label
                htmlFor="maintenanceMode"
                className="text-base font-medium text-gray-900"
              >
                Maintenance Mode
              </label>
              <p className="text-sm text-gray-500">
                When enabled, non-admin traffic is directed to the 503
                maintenance experience.
              </p>
            </div>
            <input
              id="maintenanceMode"
              name="maintenanceMode"
              type="checkbox"
              defaultChecked={settings.maintenanceMode}
              className="h-5 w-5 rounded border-gray-300 text-gray-900 focus:ring-gray-900"
            />
          </div>

          <div>
            <label
              htmlFor="maintenanceMessage"
              className="block text-sm font-medium text-gray-700"
            >
              Maintenance Notice (optional, max 300 chars)
            </label>
            <textarea
              id="maintenanceMessage"
              name="maintenanceMessage"
              rows={2}
              maxLength={300}
              defaultValue={settings.maintenanceMessage ?? ""}
              placeholder="We are performing scheduled upgrades. Please check back shortly."
              className="mt-1.5 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-gray-900 focus:outline-none"
            />
          </div>
        </div>

        {/* Crawler Settings */}
        <div className="space-y-4">
          <h2 className="text-base font-medium text-gray-900">
            Default Crawler Bounds
          </h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="defaultMaxPages"
                className="block text-sm font-medium text-gray-700"
              >
                Default Max Pages
              </label>
              <input
                id="defaultMaxPages"
                name="defaultMaxPages"
                type="number"
                min={SAFE_SETTINGS_BOUNDS.minPages}
                max={SAFE_SETTINGS_BOUNDS.maxPages}
                defaultValue={settings.defaultMaxPages}
                className="mt-1.5 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900"
              />
              <p className="mt-1 text-xs text-gray-500">
                Allowed: {SAFE_SETTINGS_BOUNDS.minPages}–
                {SAFE_SETTINGS_BOUNDS.maxPages}
              </p>
            </div>

            <div>
              <label
                htmlFor="defaultMaxDepth"
                className="block text-sm font-medium text-gray-700"
              >
                Default Max Crawl Depth
              </label>
              <input
                id="defaultMaxDepth"
                name="defaultMaxDepth"
                type="number"
                min={SAFE_SETTINGS_BOUNDS.minDepth}
                max={SAFE_SETTINGS_BOUNDS.maxDepth}
                defaultValue={settings.defaultMaxDepth}
                className="mt-1.5 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900"
              />
              <p className="mt-1 text-xs text-gray-500">
                Allowed: {SAFE_SETTINGS_BOUNDS.minDepth}–
                {SAFE_SETTINGS_BOUNDS.maxDepth} hops
              </p>
            </div>

            <div>
              <label
                htmlFor="requestTimeoutMs"
                className="block text-sm font-medium text-gray-700"
              >
                Request Timeout (ms)
              </label>
              <input
                id="requestTimeoutMs"
                name="requestTimeoutMs"
                type="number"
                step={500}
                min={SAFE_SETTINGS_BOUNDS.minTimeoutMs}
                max={SAFE_SETTINGS_BOUNDS.maxTimeoutMs}
                defaultValue={settings.requestTimeoutMs}
                className="mt-1.5 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900"
              />
              <p className="mt-1 text-xs text-gray-500">
                Allowed: {SAFE_SETTINGS_BOUNDS.minTimeoutMs}–
                {SAFE_SETTINGS_BOUNDS.maxTimeoutMs} ms
              </p>
            </div>

            <div>
              <label
                htmlFor="maxRedirects"
                className="block text-sm font-medium text-gray-700"
              >
                Max Redirect Hops
              </label>
              <input
                id="maxRedirects"
                name="maxRedirects"
                type="number"
                min={SAFE_SETTINGS_BOUNDS.minRedirects}
                max={SAFE_SETTINGS_BOUNDS.maxRedirects}
                defaultValue={settings.maxRedirects}
                className="mt-1.5 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900"
              />
              <p className="mt-1 text-xs text-gray-500">
                Allowed: {SAFE_SETTINGS_BOUNDS.minRedirects}–
                {SAFE_SETTINGS_BOUNDS.maxRedirects} redirects
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-2">
          <button
            type="submit"
            className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            Save Settings
          </button>
        </div>
      </form>

      <form action={resetSystemDefaultsAction} className="flex justify-end">
        <button
          type="submit"
          className="rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
        >
          Reset to Safe Defaults
        </button>
      </form>
    </div>
  );
}