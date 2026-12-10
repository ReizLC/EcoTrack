import { createClient } from "npm:@supabase/supabase-js@2";

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "unauthorized" }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "server_not_configured" }, 503);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: valid, error: authError } = await admin.rpc("ecotrack_validate_pull_secret", { p_secret: token });
    if (authError || valid !== true) return json({ error: "unauthorized" }, 401);

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
    const action = String(body.action || "");
    if (action === "pull") {
      const { data, error } = await admin.from("movimentacoes")
        .select("id,data_movimentacao,area,material,responsavel,unidade,peso_liquido,empilhador,observacao,tentativas_envio")
        .in("material", ["PET", "PEAD", "PEBD limpo", "PEBD sujo", "Lã de aço", "Sucatas plásticas", "Papelão"]).in("status_envio", ["pendente", "erro"])
        .not("peso_liquido", "is", null).order("created_at", { ascending: true }).limit(30);
      if (error) return json({ error: "queue_read_failed" }, 500);
      return json({ ok: true, movements: data || [] });
    }
    const id = String(body.movement_id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return json({ error: "invalid_movement_id" }, 400);
    if (action === "complete") {
      const row = Number(body.sheet_row);
      if (!Number.isInteger(row) || row < 1) return json({ error: "invalid_sheet_row" }, 400);
      const { data: movement, error: movementError } = await admin.from("movimentacoes")
        .select("material").eq("id", id).maybeSingle();
      if (movementError || !movement) return json({ error: "movement_not_found" }, 404);
      const material = String(movement.material || "").trim().toUpperCase();
      const targetSheet = ({
        "PET": "27-PET", "PEAD": "26-PEAD", "PEBD LIMPO": "25-PEBD limpo",
        "PEBD SUJO": "24-PEBD sujo", "LÃ DE AÇO": "30-Lã de aço",
        "SUCATAS PLÁSTICAS": "28-Sucata plástica (Varrição)", "PAPELÃO": "31-Papelão"
      } as Record<string, string>)[material] || "";
      if (!targetSheet) return json({ error: "unsupported_material" }, 422);
      const { data, error } = await admin.from("movimentacoes").update({
        status_envio: "enviado", enviado_em: new Date().toISOString(), sheet_aba: targetSheet,
        sheet_linha: row, erro_envio: null
      }).eq("id", id).select("id").maybeSingle();
      if (error || !data) return json({ error: "completion_update_failed" }, 500);
      return json({ ok: true, status: "enviado" });
    }
    if (action === "fail") {
      const message = String(body.error || "sheets_write_failed").slice(0, 500);
      const { data: current, error: readError } = await admin.from("movimentacoes").select("tentativas_envio").eq("id", id).maybeSingle();
      if (readError || !current) return json({ error: "movement_not_found" }, 404);
      const { error } = await admin.from("movimentacoes").update({
        status_envio: "erro", tentativas_envio: Number(current.tentativas_envio || 0) + 1, erro_envio: message
      }).eq("id", id);
      if (error) return json({ error: "failure_update_failed" }, 500);
      return json({ ok: true, status: "erro" });
    }
    return json({ error: "unknown_action" }, 400);
  } catch (error) {
    return json({ error: String(error instanceof Error ? error.message : error).slice(0, 300) }, 500);
  }
});
function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}