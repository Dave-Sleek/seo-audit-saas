import { NextResponse } from "next/server";
import { inArray } from "drizzle-orm";
import { Resend } from "resend";

import { db } from "@/app/db";
import { users } from "@/app/db/schema";
import { getCurrentUser } from "@/app/lib/auth";
import {
  logAuditEvent,
  getAuditIp,
  getAuditUserAgent,
} from "@/app/lib/audit-log";

const MAX_RECIPIENTS_PER_REQUEST = 500;
const RESEND_BATCH_SIZE = 100;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const resend = new Resend(process.env.RESEND_API_KEY);

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function personalizeText(template: string, name: string): string {
  const safeName = name.trim() || "there";
  return template.replace(/\{\{\s*name\s*\}\}/gi, safeName);
}

function textToHtml(text: string): string {
  const escaped = escapeHtml(text).replace(/\r\n/g, "\n");
  return escaped
    .split(/\n{2,}/)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 14px;line-height:1.6;">${paragraph.replace(/\n/g, "<br />")}</p>`
    )
    .join("");
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function POST(request: Request) {
  try {
    const admin = await getCurrentUser();

    if (!admin) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    if (admin.role?.toLowerCase() !== "admin") {
      return NextResponse.json(
        { error: "Administrator access required." },
        { status: 403 }
      );
    }

    if (!process.env.RESEND_API_KEY) {
      return NextResponse.json(
        { error: "RESEND_API_KEY is not configured." },
        { status: 500 }
      );
    }

    const fromAddress =
      process.env.RESEND_FROM_EMAIL ||
      process.env.EMAIL_FROM ||
      "InsideCrawl <updates@insidecrawl.com>";

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const mode = body.mode === "test" ? "test" : "broadcast";
    const subject =
      typeof body.subject === "string" ? body.subject.trim() : "";
    const message =
      typeof body.message === "string" ? body.message.trim() : "";

    if (!subject) {
      return NextResponse.json(
        { error: "Subject is required." },
        { status: 400 }
      );
    }

    if (subject.length > 180) {
      return NextResponse.json(
        { error: "Subject must be 180 characters or fewer." },
        { status: 400 }
      );
    }

    if (!message) {
      return NextResponse.json(
        { error: "Message is required." },
        { status: 400 }
      );
    }

    if (message.length > 10_000) {
      return NextResponse.json(
        { error: "Message must be 10,000 characters or fewer." },
        { status: 400 }
      );
    }

    /* -----------------------------------------------------
       TEST SEND TO CURRENT ADMIN
    ----------------------------------------------------- */

    if (mode === "test") {
      const personalizedText = personalizeText(message, admin.name || "Admin");
      const { error: sendError } = await resend.emails.send({
        from: fromAddress,
        to: [admin.email],
        subject: `[TEST] ${subject}`,
        text: personalizedText,
        html: textToHtml(personalizedText),
      });

      if (sendError) {
        console.error("[leads/send] test send failed:", sendError);
        return NextResponse.json(
          { error: sendError.message || "Unable to send test email." },
          { status: 502 }
        );
      }

      return NextResponse.json({
        success: true,
        sentCount: 1,
      });
    }

    /* -----------------------------------------------------
       VALIDATE & LOAD BROADCAST RECIPIENTS
    ----------------------------------------------------- */

    const rawIds: string[] = Array.isArray(body.recipientIds)
        ? Array.from(
            new Set(
                body.recipientIds
                .filter((id: unknown): id is string => typeof id === "string")
                .map((id: string) => id.trim())
                .filter((id: string) => UUID_REGEX.test(id))
            )
            )
        : [];

    if (rawIds.length === 0) {
      return NextResponse.json(
        { error: "At least one valid recipient is required." },
        { status: 400 }
      );
    }

    if (rawIds.length > MAX_RECIPIENTS_PER_REQUEST) {
      return NextResponse.json(
        {
          error: `You can send to at most ${MAX_RECIPIENTS_PER_REQUEST} recipients per request.`,
        },
        { status: 400 }
      );
    }

    const segment =
      typeof body.segment === "string" ? body.segment : "all_active";
    const includeSuspended = segment === "all_including_suspended";

    const matchedUsers = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        isSuspended: users.isSuspended,
      })
      .from(users)
      .where(inArray(users.id, rawIds));

    // Deduplicate by normalized email and skip suspended unless explicitly included
    const seenEmails = new Set<string>();
    const recipients = matchedUsers.filter((row) => {
      if (!includeSuspended && row.isSuspended) return false;
      const normalizedEmail = row.email.trim().toLowerCase();
      if (!normalizedEmail || seenEmails.has(normalizedEmail)) return false;
      seenEmails.add(normalizedEmail);
      return true;
    });

    if (recipients.length === 0) {
      return NextResponse.json(
        { error: "No eligible recipients found for this broadcast." },
        { status: 400 }
      );
    }

    /* -----------------------------------------------------
       BATCH SEND VIA RESEND (MAX 100 PER BATCH CALL)
    ----------------------------------------------------- */

    const batches = chunkArray(recipients, RESEND_BATCH_SIZE);
    let sentCount = 0;

    for (const batch of batches) {
      const payload = batch.map((recipient) => {
        const personalizedText = personalizeText(message, recipient.name);
        return {
          from: fromAddress,
          to: [recipient.email],
          subject,
          text: personalizedText,
          html: textToHtml(personalizedText),
        };
      });

      const { error: batchError } = await resend.batch.send(payload);

      if (batchError) {
        console.error("[leads/send] batch send failed:", batchError);
        return NextResponse.json(
          {
            error:
              batchError.message ||
              `Failed after sending ${sentCount} email(s).`,
            sentCount,
          },
          { status: 502 }
        );
      }

      sentCount += batch.length;
    }

    await logAuditEvent({
      userId: admin.id,
      eventType: "admin.email.broadcast_sent",
      severity: "info",
      ipAddress: getAuditIp(request),
      userAgent: getAuditUserAgent(request),
      metadata: {
        segment,
        subject,
        recipientCount: sentCount,
      },
    });

    return NextResponse.json({
      success: true,
      sentCount,
    });
  } catch (error) {
    console.error("[leads/send] unexpected error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to send broadcast email.",
      },
      { status: 500 }
    );
  }
}