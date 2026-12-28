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
function response_(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: baseCorsHeaders });
}

function montarPrompt() {
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  return `Hoje é ${hoje}. Você lê o documento "Controle de Coleta de Resíduos" da Bombril, manuscrito.
Extraia SOMENTE registros destes materiais: PET, PEAD, PEBD limpo, PEBD sujo, Lã de aço, Sucatas plásticas, Papelão.
Ignore paletes, tambores, bombonas, baldes e qualquer unidade sem pesagem, mesmo que o número caia sob a coluna de um material válido.
Percorra página por página, bloco por bloco, linha por linha, na ordem do documento. Cada linha manuscrita de material válido gera exatamente 1 registro; não junte linhas de valores iguais nem divida uma linha em dois.
Nas Sucatas plásticas da Embalagem o empilhador anota só o peso líquido, um número único sem tara e sem bruto: retorne peso_bruto igual a esse número, tara 0, peso_liquido_escrito igual a esse número e duvidoso false. Nunca descarte essa linha.
Áreas válidas, exatamente assim: Química Envase, Recuperação, Embalagem, Impressão, DPA, ADC, Lã de Aço.
Papelão sucata e Papelão insumo viram material "Papelão" com observacao "Sucata" ou "Insumo".
ATENÇÃO ao bloco Lã de Aço: as colunas são PÓ DE AÇO, LÃ DE AÇO, PEBD SUJO, ARAME/CHIP, PAPELÃO e CAÇAMBA BORRA, nessa ordem. As colunas PÓ DE AÇO, LÃ DE AÇO, ARAME/CHIP e CAÇAMBA BORRA entram todas como material "Lã de aço" e área "Lã de Aço", e a observacao diz o tipo do resíduo: "Pó", "Lã", "Arame", "Chip" ou "Caçamba", conforme a coluna e a palavra manuscrita. Na caçamba, devolva peso_bruto e tara como estão no papel, sem aplicar nenhum desconto percentual. A coluna PEBD SUJO entra como material "PEBD sujo" e a coluna PAPELÃO como material "Papelão", com a área do bloco. Confira a coluna pelo cabeçalho antes de classificar cada linha.
Quando a observação manuscrita disser "lã", "arame", "chip", "borra" ou "refile", copie a palavra para observacao; linha de Lã de aço com observação de lã mantém observacao "Lã".
Nunca invente tara: se só houver o líquido, tara é 0 e bruto é o líquido; tara 1 ou outro valor sem estar escrito é proibido.
Para cada pesagem retorne: data (AAAA-MM-DD; se o ano não estiver no documento use o ano da data de hoje informada acima; se o documento for de dezembro e hoje for janeiro, use o ano anterior; nunca chute outro ano), area, material, peso_bruto, tara, peso_liquido_escrito (o líquido manuscrito, ou null), observacao (ou null), duvidoso (true se algum número estiver ilegível ou ambíguo).
Não invente número ilegível: use null e duvidoso true.
Responda somente JSON no formato {"registros":[...]}.`;
}

const userHandler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return response_({ error: "method_not_allowed" }, 405);
  const allowed = (Deno.env.get("ECOTRACK_ALLOWED_EMAILS") || "")
    .split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length) return response_({ error: "allowed_email_list_not_configured" }, 503);
  const email = String(ctx.userClaims?.email || "").toLowerCase();
  if (!email || !allowed.includes(email)) return response_({ error: "forbidden" }, 403);

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return response_({ error: "gemini_key_not_configured" }, 503);

  let body: { mime_type?: string; data_base64?: string };
  try { body = await req.json(); } catch { return response_({ error: "invalid_json" }, 400); }
  const mime = String(body.mime_type || "");
  const data = String(body.data_base64 || "");
  if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(mime) || !data) {
    return response_({ error: "invalid_file" }, 400);
  }
  if (data.length > 4_500_000) return response_({ error: "file_too_large" }, 413);

  const modelos = [Deno.env.get("GEMINI_MODEL") || "gemini-flash-latest", "gemini-3.5-flash-lite"];
  let geminiRes: Response | null = null;
  for (const model of [...new Set(modelos)]) {
    for (let tentativa = 0; tentativa < 1; tentativa++) {
      try { geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(45000),
        body: JSON.stringify({
            contents: [{ parts: [
              { text: montarPrompt() },
              { inline_data: { mime_type: mime, data } },
            ] }],
            generationConfig: { responseMimeType: "application/json", temperature: 0 },
          }),
        },
      );
      } catch { geminiRes = null; break; }
      if (geminiRes.ok || (geminiRes.status !== 503 && geminiRes.status !== 429)) break;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    if (geminiRes?.ok) break;
  }
  if (!geminiRes) return response_({ error: "gemini_failed", status: 503 }, 502);
  if (!geminiRes.ok) {
    const detail = await geminiRes.text();
    return response_({ error: "gemini_failed", status: geminiRes.status, detail: detail.slice(0, 300) }, 502);
  }
  const payload = await geminiRes.json();
  const text = payload?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
  let parsed: { registros?: unknown[] };
  try { parsed = JSON.parse(text); } catch { return response_({ error: "gemini_invalid_json" }, 502); }
  return response_({ ok: true, registros: Array.isArray(parsed.registros) ? parsed.registros : [] });
});

Deno.serve(async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const response = await userHandler(req);
  const headers = new Headers(response.headers);
  Object.entries(corsHeaders).forEach(([key, value]) => headers.set(key, value));
  return new Response(response.body, { status: response.status, headers });
});
