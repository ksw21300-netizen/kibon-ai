import { NextRequest } from "next/server";
import { bad, errorResponse, ok } from "@/lib/api";
import { retryPublication } from "@/lib/publisher";

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    try {
      const outcome = await retryPublication(id);
      return ok({ outcome });
    } catch (e) {
      if (e instanceof Error && e.message.includes("찾을 수 없")) return bad(e.message, 404);
      throw e;
    }
  } catch (e) {
    return errorResponse(e);
  }
}
