import { timingSafeEqual } from "node:crypto";
import { HOST_RE, parseSample, storeSample } from "@/lib/collector";
import { LOCAL_HOST } from "@/lib/db";

const TOKEN = process.env.DGX_AGENT_TOKEN ?? "";

function authorized(req: Request): boolean {
  const got = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const want = Buffer.from(TOKEN);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Agents on other machines POST their samples here (see agent/dgx-agent.mjs). */
export async function POST(req: Request) {
  if (!TOKEN)
    return Response.json({ error: "ingest is off: set DGX_AGENT_TOKEN on the server" }, { status: 503 });
  if (!authorized(req)) return Response.json({ error: "bad token" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body is not JSON" }, { status: 400 });
  }
  const host = (body as { host?: unknown })?.host;
  if (typeof host !== "string" || !HOST_RE.test(host))
    return Response.json({ error: "host must be 1-64 of A-Z a-z 0-9 . _ -" }, { status: 400 });
  if (host === LOCAL_HOST)
    return Response.json(
      { error: `"${host}" is the server's own machine; give the agent another DGX_AGENT_NAME` },
      { status: 409 },
    );
  const sample = parseSample(body);
  if (!sample) return Response.json({ error: "missing system metrics" }, { status: 400 });

  storeSample(host, sample);
  return Response.json({ ok: true });
}
