import { notFound } from "next/navigation";
import { StatusPage } from "@/app/components/ui/status-page";

const SUPPORTED_CODES = new Set([
  "401",
  "403",
  "404",
  "408",
  "419",
  "429",
  "500",
  "502",
  "503",
]);

export default async function ErrorCodePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  if (!SUPPORTED_CODES.has(code)) {
    notFound();
  }

  return <StatusPage code={code} />;
}