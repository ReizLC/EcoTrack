import { withSupabase } from "npm:@supabase/server@^1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://reizlc.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const userHandler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return response_({ error: "method_not_allowed" }, 405);

  const allowed = (Deno.env.get("ECOTRACK_ALLOWED_EMAILS") || "")
    .split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length) return response_({ error: "allowed_email_list_not_configured" }, 503);

  const email = String(ctx.userClaims?.email || "").toLowerCase();
  if (!email || !allowed.includes(email)) return response_({ error: "forbidden" }, 403);

  let body: { movement_id?: string };
  try {
    body = await req.json();
  } catch {
    return response_({ error: "invalid_json" }, 400);
  }

  const id = String(body.movement_id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return response_({ error: "invalid_movement_id" }, 400);
  }

  const { data: movement, error: readError } = await ctx.supabaseAdmin
    .from("movimentacoes")
    .select("id,data_movimentacao,area,material,responsavel,unidade,peso_liquido,empilhador,observacao,status_envio,tentativas_envio,sheet_aba,sheet_linha")
    .eq("id", id)
    .maybeSingle();

  if (readError) return response_({ error: "database_read_failed" }, 500);
  if (!movement) return response_({ error: "movement_not_found" }, 404);
  if (movement.status_envio === "enviado") {
    return response_({ ok: true, duplicate: true, sheet: movement.sheet_aba, row: movement.sheet_linha });
  }

  // This first release deliberately supports only PET.
  if (String(movement.material).trim().toUpperCase() !== "PET") {
    return response_({ error: "pilot_only_supports_PET" }, 422);
  }
  if (movement.peso_liquido === null || movement.peso_liquido === undefined) {
    return response_({ error: "movement_has_no_net_weight" }, 422);
  }

  const endpoint = Deno.env.get("ECOTRACK_APPS_SCRIPT_URL");
  const secret = Deno.env.get("ECOTRACK_APPS_SCRIPT_SECRET");
  if (!endpoint || !secret) return response_({ error: "sheets_adapter_not_configured" }, 503);

  const nextAttempt = Number(movement.tentativas_envio || 0) + 1;
  try {
    const sheetsResponse = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret,
        sheet: "27-PET",
        movement: {
          id: movement.id,
          data_movimentacao: movement.data_movimentacao,
          area: movement.area,
          responsavel: movement.responsavel || "",
          unidade: movement.unidade || "kg",
          peso_liquido: Number(movement.peso_liquido),
          empilhador: movement.empilhador || "",
          observacao: movement.observacao || "",
        },
      }),
    });

    const result = await sheetsResponse.json().catch(() => ({}));
    if (!sheetsResponse.ok || result.ok !== true) {
      throw new Error(String(result.error || "sheets_write_failed"));
    }

    const { error: updateError } = await ctx.supabaseAdmin
      .from("movimentacoes")
      .update({
        status_envio: "enviado",
        enviado_em: new Date().toISOString(),
        tentativas_envio: nextAttempt,
        sheet_aba: "27-PET",
        sheet_linha: Number(result.row),
        erro_envio: null,
      })
      .eq("id", id);

    if (updateError) throw new Error("database_sync_status_update_failed");
    return response_({ ok: true, sheet: "27-PET", row: Number(result.row), attempt: nextAttempt });
  } catch (err) {
    const message = String(err instanceof Error ? err.message : err).slice(0, 500);
    await ctx.supabaseAdmin.from("movimentacoes").update({
      status_envio: "erro",
      tentativas_envio: nextAttempt,
      erro_envio: message,
    }).eq("id", id);
    return response_({ ok: false, error: message, attempt: nextAttempt }, 502);
  }
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const response = await userHandler(req);
  const headers = new Headers(response.headers);
  Object.entries(corsHeaders).forEach(([key, value]) => headers.set(key, value));
  return new Response(response.body, { status: response.status, headers });
});

function response_(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}