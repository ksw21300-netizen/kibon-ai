import { NextRequest } from "next/server";
import { errorResponse, ok, requestClient } from "@/lib/api";
import { refreshSimulatedMetrics } from "@/lib/publisher";

export async function POST(req: NextRequest) {
  try {
    const client = await requestClient(req);
    const count = refreshSimulatedMetrics(client.id);
    return ok({ ok: true, updated: count });
  } catch (e) {
    return errorResponse(e);
  }
}
