import { connection } from "next/server";
import { listHosts } from "@/lib/collector";

export async function GET() {
  await connection();
  return Response.json({ now: Date.now(), hosts: listHosts() });
}
