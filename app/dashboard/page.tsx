import { redirect } from "next/navigation";

import { getCurrentUser } from "@/app/lib/auth";
import { getSystemSettings } from "@/app/lib/system-settings";
import { getUsageSummary } from "@/app/lib/usage";
import DashboardClient from "./dashboard-client";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const isAdmin = user.role?.toLowerCase() === "admin";
  const systemSettings = await getSystemSettings();

  if (systemSettings.maintenanceMode && !isAdmin) {
    redirect("/error/503");
  }

  const usage = await getUsageSummary(user.id);

  const hasSubscription = Boolean(usage.subscription && usage.plan);
  const auditsUsed = usage.usage?.auditsUsed ?? 0;
  const auditLimit = usage.limits.audits;
  const auditsRemaining = Math.max(0, auditLimit - auditsUsed);
  const canRunAudit = isAdmin || (hasSubscription && auditsRemaining > 0);

  return (
    <DashboardClient
      user={{
        id: user.id,
        name: user.name ?? null,
        email: user.email,
        role: user.role ?? null,
        twoFactorEnabledAt: user.twoFactorEnabledAt
          ? user.twoFactorEnabledAt.toISOString()
          : null,
      }}
      subscription={{
        hasSubscription,
        canRunAudit,
        auditsUsed,
        auditLimit,
        auditsRemaining,
        planName: isAdmin ? "Admin" : (usage.plan?.name ?? null),
      }}
    />
  );
}