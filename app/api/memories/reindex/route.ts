import { indexMessageEmbeddings } from "@/lib/memory";

export async function POST() {
  const status = await indexMessageEmbeddings();
  return Response.json({ status });
}
