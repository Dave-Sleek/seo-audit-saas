import { eq } from "drizzle-orm";
import { db } from "@/app/db";
import { systemSettings } from "@/app/db/schema";
import {
  DEFAULT_MAX_DEPTH,
  DEFAULT_MAX_PAGES,
  MAX_ALLOWED_CRAWL_PAGES,
} from "@/app/lib/seo/crawler";

export type RuntimeSystemSettings = {
  maintenanceMode: boolean;
  maintenanceMessage: string | null;
  defaultMaxPages: number;
  defaultMaxDepth: number;
  requestTimeoutMs: number;
  maxRedirects: number;
};

export const SAFE_SETTINGS_BOUNDS = {
  minPages: 1,
  maxPages: Math.min(500, MAX_ALLOWED_CRAWL_PAGES),
  minDepth: 0,
  maxDepth: 15,
  minTimeoutMs: 3_000,
  maxTimeoutMs: 60_000,
  minRedirects: 0,
  maxRedirects: 10,
};

export const FALLBACK_SYSTEM_SETTINGS: RuntimeSystemSettings = {
  maintenanceMode: false,
  maintenanceMessage: null,
  defaultMaxPages: DEFAULT_MAX_PAGES,
  defaultMaxDepth: DEFAULT_MAX_DEPTH,
  requestTimeoutMs: 15_000,
  maxRedirects: 5,
};

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

export function sanitizeSystemSettingsInput(input: {
  maintenanceMode?: unknown;
  maintenanceMessage?: unknown;
  defaultMaxPages?: unknown;
  defaultMaxDepth?: unknown;
  requestTimeoutMs?: unknown;
  maxRedirects?: unknown;
}): RuntimeSystemSettings {
  const rawMessage =
    typeof input.maintenanceMessage === "string"
      ? input.maintenanceMessage.trim().slice(0, 300)
      : "";

  return {
    maintenanceMode: Boolean(input.maintenanceMode),
    maintenanceMessage: rawMessage.length > 0 ? rawMessage : null,
    defaultMaxPages: clampInt(
      input.defaultMaxPages,
      SAFE_SETTINGS_BOUNDS.minPages,
      SAFE_SETTINGS_BOUNDS.maxPages,
      FALLBACK_SYSTEM_SETTINGS.defaultMaxPages
    ),
    defaultMaxDepth: clampInt(
      input.defaultMaxDepth,
      SAFE_SETTINGS_BOUNDS.minDepth,
      SAFE_SETTINGS_BOUNDS.maxDepth,
      FALLBACK_SYSTEM_SETTINGS.defaultMaxDepth
    ),
    requestTimeoutMs: clampInt(
      input.requestTimeoutMs,
      SAFE_SETTINGS_BOUNDS.minTimeoutMs,
      SAFE_SETTINGS_BOUNDS.maxTimeoutMs,
      FALLBACK_SYSTEM_SETTINGS.requestTimeoutMs
    ),
    maxRedirects: clampInt(
      input.maxRedirects,
      SAFE_SETTINGS_BOUNDS.minRedirects,
      SAFE_SETTINGS_BOUNDS.maxRedirects,
      FALLBACK_SYSTEM_SETTINGS.maxRedirects
    ),
  };
}

let cachedSettings: { value: RuntimeSystemSettings; expiresAt: number } | null =
  null;

export function invalidateSystemSettingsCache(): void {
  cachedSettings = null;
}

export async function getSystemSettings(): Promise<RuntimeSystemSettings> {
  const now = Date.now();
  if (cachedSettings && cachedSettings.expiresAt > now) {
    return cachedSettings.value;
  }

  try {
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.id, "default"))
      .limit(1);

    const resolved: RuntimeSystemSettings = row
      ? sanitizeSystemSettingsInput(row)
      : FALLBACK_SYSTEM_SETTINGS;

    cachedSettings = {
      value: resolved,
      expiresAt: now + 5_000,
    };

    return resolved;
  } catch {
    return FALLBACK_SYSTEM_SETTINGS;
  }
}

export async function updateSystemSettings(
  input: Parameters<typeof sanitizeSystemSettingsInput>[0]
): Promise<RuntimeSystemSettings> {
  const sanitized = sanitizeSystemSettingsInput(input);
  const now = new Date();

  await db
    .insert(systemSettings)
    .values({
      id: "default",
      ...sanitized,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: systemSettings.id,
      set: {
        ...sanitized,
        updatedAt: now,
      },
    });

  invalidateSystemSettingsCache();
  return sanitized;
}