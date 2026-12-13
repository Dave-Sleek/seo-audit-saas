"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/app/db";
import { users } from "@/app/db/schema";
import {
  getCurrentUser,
  destroyAllUserSessions,
} from "@/app/lib/auth";
import { logAuditEvent } from "@/app/lib/audit-log";

export async function toggleUserSuspensionAction(formData: FormData) {
  const admin = await getCurrentUser();
  if (!admin) redirect("/login");
  if (admin.role?.toLowerCase() !== "admin") redirect("/dashboard");

  const targetUserId = String(formData.get("userId") ?? "").trim();
  const suspend = formData.get("action") === "suspend";
  const rawReason = String(formData.get("reason") ?? "")
    .trim()
    .slice(0, 300);

  if (!targetUserId || targetUserId === admin.id) {
    redirect("/dashboard/admin/users?error=invalid_target");
  }

  const [target] = await db
    .select({ id: users.id, email: users.email, role: users.role })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);

  if (!target || target.role?.toLowerCase() === "admin") {
    redirect("/dashboard/admin/users?error=protected_account");
  }

  await db
    .update(users)
    .set({
      isSuspended: suspend,
      suspendedAt: suspend ? new Date() : null,
      suspensionReason:
        suspend && rawReason.length > 0 ? rawReason : null,
      updatedAt: new Date(),
    })
    .where(eq(users.id, targetUserId));

  if (suspend) {
    await destroyAllUserSessions(targetUserId);
  }

  await logAuditEvent({
    userId: admin.id,
    eventType: suspend ? "admin.user.suspended" : "admin.user.unsuspended",
    severity: "warning",
    metadata: {
      targetUserId: target.id,
      targetEmail: target.email,
      reason: suspend ? rawReason || null : null,
    },
  });

  revalidatePath("/dashboard/admin/users");
  redirect("/dashboard/admin/users?updated=1");
}