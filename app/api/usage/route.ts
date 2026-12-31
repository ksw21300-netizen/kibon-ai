import { connection } from "next/server";
import { usageSummary } from "@/lib/usage";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const days = Number(url.searchParams.get("days") ?? 14);
  return Response.json(usageSummary(Number.isFinite(days) ? days : 14));
}
