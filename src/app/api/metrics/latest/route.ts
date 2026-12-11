import { connection, type NextRequest } from "next/server";
import { latestSnapshot } from "@/lib/collector";

export async function GET(req: NextRequest) {
  await connection();
  const host = req.nextUrl.searchParams.get("host") ?? undefined;
  const snap = latestSnapshot(host);
  if (!snap) return Response.json({ error: "no sample yet" }, { status: 503 });
  return Response.json(snap);
}
