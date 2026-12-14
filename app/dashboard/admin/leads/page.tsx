import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";

import { db } from "@/app/db";
import { users, subscriptions, plans } from "@/app/db/schema";
import { getCurrentUser } from "@/app/lib/auth";
import LeadsClient, { type LeadRow } from "./leads-client";

export const dynamic = "force-dynamic";

export default async function AdminLeadsPage() {
  const admin = await getCurrentUser();

  if (!admin) {
    redirect("/login");
  }

  if (admin.role?.toLowerCase() !== "admin") {
    redirect("/dashboard");
  }

  const allUsers = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      emailVerifiedAt: users.emailVerifiedAt,
      isSuspended: users.isSuspended,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(desc(users.createdAt));

  const allSubscriptions = await db
    .select({
      userId: subscriptions.userId,
      status: subscriptions.status,
      createdAt: subscriptions.createdAt,
      planName: plans.name,
    })
    .from(subscriptions)
    .leftJoin(plans, eq(plans.id, subscriptions.planId))
    .orderBy(desc(subscriptions.createdAt));

  const bestSubByUserId = new Map<
    string,
    { planName: string | null; subscriptionStatus: string | null }
  >();

  for (const sub of allSubscriptions) {
    const existing = bestSubByUserId.get(sub.userId);
    if (!existing) {
      bestSubByUserId.set(sub.userId, {
        planName: sub.planName ?? null,
        subscriptionStatus: sub.status ?? null,
      });
      continue;
    }

    // Prefer an active subscription over expired/canceled if present
    if (existing.subscriptionStatus !== "active" && sub.status === "active") {
      bestSubByUserId.set(sub.userId, {
        planName: sub.planName ?? null,
        subscriptionStatus: sub.status ?? null,
      });
    }
  }

  const leads: LeadRow[] = allUsers.map((row) => {
    const sub = bestSubByUserId.get(row.id);
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      isVerified: Boolean(row.emailVerifiedAt),
      isSuspended: Boolean(row.isSuspended),
      createdAt: row.createdAt ? row.createdAt.toISOString() : null,
      planName: sub?.planName ?? null,
      subscriptionStatus: sub?.subscriptionStatus ?? null,
    };
  });

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Leads &amp; Email Broadcast
          </h1>
          <p
            className="mt-1 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            View registered user emails, filter segments, export leads, or send
            targeted updates via Resend.
          </p>
        </div>

        <Link
          href="/dashboard/admin/users"
          className="btn-stripe btn-stripe-secondary"
        >
          Manage users
        </Link>
      </div>

      <LeadsClient leads={leads} adminEmail={admin.email} />
    </div>
  );
}