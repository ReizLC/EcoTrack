import { withSupabase } from "npm:@supabase/server@^1";

const allowedOrigins = new Set([
  "https://reizlc.github.io",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

const baseCorsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Content-Type": "application/json",
};

function corsHeadersFor(req: Request) {
  const origin = req.headers.get("Origin") || "";
  const headers: Record<string, string> = { ...baseCorsHeaders };
  if (allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

const userHandler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return response_({ error: "method_not_allowed" }, 405);
  const allowed = (Deno.env.get("ECOTRACK_ALLOWED_EMAILS") || "")
    .split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length) return response_({ error: "allowed_email_list_not_configured" }, 503);
  const email = String(ctx.userClaims?.email || "").toLowerCase();
  if (!email || !allowed.includes(email)) return response_({ error: "forbidden" }, 403);

  let body: { movement_id?: string };
  try { body = await req.json(); } catch { return response_({ error: "invalid_json" }, 400); }
  const id = String(body.movement_id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return response_({ error: "invalid_movement_id" }, 400);
  }

  const { data: movement, error } = await ctx.supabaseAdmin.from("movimentacoes")
    .select("id,material,peso_liquido,status_envio").eq("id", id).maybeSingle();
  if (error) return response_({ error: "database_read_failed" }, 500);
  if (!movement) return response_({ error: "movement_not_found" }, 404);
  if (movement.status_envio === "enviado") return response_({ ok: true, duplicate: true });
  const material = String(movement.material || "").trim().toUpperCase();
  if (!["PET", "PEAD", "PEBD LIMPO", "PEBD SUJO", "LÃ DE AÇO", "SUCATAS PLÁSTICAS", "PAPELÃO"].includes(material)) return response_({ error: "unsupported_material" }, 422);
  if (movement.peso_liquido === null || movement.peso_liquido === undefined) {
    return response_({ error: "movement_has_no_net_weight" }, 422);
  }

  if (movement.status_envio === "erro") {
    const { error: updateError } = await ctx.supabaseAdmin.from("movimentacoes")
      .update({ status_envio: "pendente", erro_envio: null }).eq("id", id);
    if (updateError) return response_({ error: "queue_update_failed" }, 500);
  }
  return response_({ ok: true, queued: true, message: "Movimentação salva na fila de sincronização." });
});

Deno.serve(async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const response = await userHandler(req);
  const headers = new Headers(response.headers);
  Object.entries(corsHeaders).forEach(([key, value]) => headers.set(key, value));
  return new Response(response.body, { status: response.status, headers });
});

function response_(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: baseCorsHeaders });
}