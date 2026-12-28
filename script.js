import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://vbafveiouctjgfqgbjbv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZiYWZ2ZWlvdWN0amdmcWdiamJ2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0MDAxNTksImV4cCI6MjExMTk3NjE1OX0.-HPW3vA5vVEulnc2m0SaXaXR1jeorznWhlii5w-DrPU";
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const loginCard = document.getElementById("login-card");
const loginForm = document.getElementById("login-form");
const loginMessage = document.getElementById("mensagem-login");
const loginButton = document.getElementById("login-button");
const appArea = document.getElementById("app-area");
const userLabel = document.getElementById("usuario-atual");
const logoutButton = document.getElementById("logout-button");
const form = document.getElementById("formulario");
const tableBody = document.getElementById("registros");
const formMessage = document.getElementById("mensagem-formulario");
const submitButton = document.getElementById("submit-button");
const refreshButton = document.getElementById("refresh-button");
const verMaisButton = document.getElementById("ver-mais");
let movimentosVisiveis = 15;
let ultimosMovimentos = [];
const materialSelect = document.getElementById("material");
const empilhadorSelect = document.getElementById("empilhador");
const MATERIAL_STORAGE_KEY = "ecotrack_material_selecionado";
const EMPILHADOR_STORAGE_KEY = "ecotrack_empilhador_selecionado";
const OBSERVACAO_STORAGE_KEY = "ecotrack_observacao_selecionada";
let refreshTimer = null;

// Recupera as últimas escolhas para facilitar lançamentos consecutivos.
try {
    const savedMaterial = localStorage.getItem(MATERIAL_STORAGE_KEY);
    if (savedMaterial && [...materialSelect.options].some(option => option.value === savedMaterial)) {
        materialSelect.value = savedMaterial;
    }
    const savedEmpilhador = localStorage.getItem(EMPILHADOR_STORAGE_KEY);
    if (savedEmpilhador && [...empilhadorSelect.options].some(option => option.value === savedEmpilhador)) {
        empilhadorSelect.value = savedEmpilhador;
    }
    const savedObservacao = localStorage.getItem(OBSERVACAO_STORAGE_KEY);
    if (savedObservacao !== null) document.getElementById("observacao").value = savedObservacao;
} catch (error) {
    console.warn("[EcoTrack] Não foi possível recuperar as preferências do formulário.", error);
}

materialSelect.addEventListener("change", () => {
    try { localStorage.setItem(MATERIAL_STORAGE_KEY, materialSelect.value); } catch {}
});
empilhadorSelect.addEventListener("change", () => {
    try { localStorage.setItem(EMPILHADOR_STORAGE_KEY, empilhadorSelect.value); } catch {}
});
document.getElementById("observacao").addEventListener("change", (event) => {
    try { localStorage.setItem(OBSERVACAO_STORAGE_KEY, event.target.value); } catch {}
});

function showMessage(element, message, type = "") {
    element.textContent = message;
    element.className = "form-message";
    if (type) element.classList.add(type);
}
function localDateValue() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
}
function formatDate(value) {
    if (!value) return "—";
    const [year, month, day] = value.split("-");
    return `${day}/${month}/${year}`;
}
function formatWeight(value) {
    return Number(value).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function addCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value ?? "—";
    row.appendChild(cell);
}
function materialSheetName(material) {
    return ({ "PET": "27-PET", "PEAD": "26-PEAD", "PEBD limpo": "25-PEBD limpo", "PEBD sujo": "24-PEBD sujo", "Lã de aço": "30-Lã de aço", "Sucatas plásticas": "28-Sucata plástica (Varrição)", "Papelão": "31-Papelão" })[material] || "aba correspondente";
}
function statusLabel(record) {
    if (record.status_envio === "enviado") return "Enviado";
    if (record.status_envio === "erro") return "Erro na sincronização";
    return "Na fila";
}
async function syncMovement(id) {
    const { data, error } = await supabase.functions.invoke("sync-to-sheets", { body: { movement_id: id } });
    if (error) {
        let detail = error.message || "Falha ao colocar na fila.";
        if (error.context && typeof error.context.json === "function") {
            try { const body = await error.context.json(); if (body.error) detail = body.error; } catch {}
        }
        throw new Error(detail);
    }
    if (!data?.ok) throw new Error(data?.error || "Não foi possível colocar na fila.");
    return data;
}
async function loadMovements() {
    tableBody.replaceChildren();
    const loadingRow = document.createElement("tr");
    const loadingCell = document.createElement("td");
    loadingCell.colSpan = 9;
    loadingCell.className = "empty-state";
    loadingCell.textContent = "Carregando registros...";
    loadingRow.appendChild(loadingCell);
    tableBody.appendChild(loadingRow);

    const { data, error } = await supabase.from("movimentacoes")
        .select("id,data_movimentacao,area,material,empilhador,peso_bruto,tara,peso_liquido,status_envio,erro_envio")
        .order("created_at", { ascending: false }).limit(100);

    if (error) {
        tableBody.replaceChildren();
        const row = document.createElement("tr"), cell = document.createElement("td");
        cell.colSpan = 9; cell.className = "empty-state error-text";
        cell.textContent = "Não foi possível carregar os registros: " + error.message;
        row.appendChild(cell); tableBody.appendChild(row); return;
    }
    tableBody.replaceChildren();
    if (!data.length) {
        const row = document.createElement("tr"), cell = document.createElement("td");
        cell.colSpan = 9; cell.className = "empty-state";
        cell.textContent = "Nenhuma movimentação registrada ainda.";
        row.appendChild(cell); tableBody.appendChild(row); return;
    }
    ultimosMovimentos = data;
    for (const record of data.slice(0, movimentosVisiveis)) {
        const row = document.createElement("tr");
        addCell(row, formatDate(record.data_movimentacao));
        addCell(row, record.material || "—");
        addCell(row, record.area);
        addCell(row, record.empilhador || "—");
        addCell(row, formatWeight(record.peso_bruto));
        addCell(row, formatWeight(record.tara));
        addCell(row, formatWeight(record.peso_liquido));
        const statusCell = document.createElement("td");
        statusCell.textContent = statusLabel(record);
        statusCell.className = record.status_envio === "enviado" ? "status-sent" :
            record.status_envio === "erro" ? "status-error" : "status-pending";
        if (record.erro_envio) statusCell.title = record.erro_envio;
        row.appendChild(statusCell);
        const actionCell = document.createElement("td");
        if (record.status_envio !== "enviado") {
            const retryButton = document.createElement("button");
            retryButton.type = "button"; retryButton.className = "table-action";
            retryButton.textContent = record.status_envio === "erro" ? "Tentar novamente" : "Na fila";
            retryButton.disabled = record.status_envio !== "erro";
            retryButton.addEventListener("click", () => retrySync(record.id, retryButton));
            actionCell.appendChild(retryButton);
        } else actionCell.textContent = "—";
        row.appendChild(actionCell);
        tableBody.appendChild(row);
    }
    const restantes = data.length - movimentosVisiveis;
    verMaisButton.hidden = restantes <= 0;
    verMaisButton.textContent = `Ver mais movimentações (${restantes} restantes)`;
}
verMaisButton.addEventListener("click", () => {
    movimentosVisiveis += 15;
    loadMovements();
});
async function retrySync(id, button) {
    button.disabled = true; button.textContent = "Enfileirando...";
    try {
        await syncMovement(id);
        await loadMovements();
        showMessage(formMessage, "Movimentação recolocada na fila. A planilha será atualizada pelo acionador automático.", "success");
    } catch (error) {
        await loadMovements();
        showMessage(formMessage, "Não foi possível enfileirar a movimentação: " + error.message, "error");
    }
}

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault(); showMessage(loginMessage, "");
    loginButton.disabled = true; loginButton.textContent = "Entrando...";
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("senha").value;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    loginButton.disabled = false; loginButton.textContent = "Entrar";
    if (error) {
        showMessage(loginMessage, "Não foi possível entrar. Confira o e-mail, a senha e a confirmação do usuário.", "error");
        return;
    }
    loginForm.reset();
});
logoutButton.addEventListener("click", async () => { await supabase.auth.signOut(); });


// Enter no peso bruto vai para a tara; Enter na tara registra a movimentação.
const brutoInput = document.getElementById("bruto");
const taraInput = document.getElementById("tara");
brutoInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        taraInput.focus();
        taraInput.select();
    }
});
taraInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        if (!submitButton.disabled) form.requestSubmit();
    }
});

form.addEventListener("submit", async (event) => {
    event.preventDefault(); showMessage(formMessage, "");
    const data = document.getElementById("data").value;
    const material = document.getElementById("material").value;
    const area = document.getElementById("area").value;
    const responsavel = document.getElementById("responsavel").value.trim();
    const bruto = Number(document.getElementById("bruto").value);
    const tara = Number(document.getElementById("tara").value);
    const empilhador = empilhadorSelect.value;
    const observacao = document.getElementById("observacao").value.trim();

    const supportedMaterials = ["PET", "PEAD", "PEBD limpo", "PEBD sujo", "Lã de aço", "Sucatas plásticas", "Papelão"];
    if (!data || !supportedMaterials.includes(material) || !area || !Number.isFinite(bruto) || !Number.isFinite(tara) || bruto <= 0 || tara < 0 || bruto < tara) {
        showMessage(formMessage, "Confira os campos. O peso bruto deve ser maior que zero e não pode ser menor que a tara.", "error");
        return;
    }
    submitButton.disabled = true; submitButton.textContent = "Salvando...";
    const { data: inserted, error } = await supabase.from("movimentacoes").insert({
        data_movimentacao: data, area, material, responsavel: responsavel || null,
        unidade: "kg", peso_bruto: bruto, tara, empilhador: empilhador || null,
        observacao: observacao || null
    }).select("id").single();

    if (error) {
        showMessage(formMessage, "Não foi possível salvar a movimentação: " + error.message, "error");
        submitButton.disabled = false; submitButton.textContent = "Registrar movimentação"; return;
    }
    // Mantém data, área, material e empilhador para agilizar lançamentos consecutivos.
    form.reset();
    document.getElementById("data").value = data;
    document.getElementById("area").value = area;
    materialSelect.value = material;
    empilhadorSelect.value = empilhador;
    document.getElementById("observacao").value = observacao;
    try {
        localStorage.setItem(MATERIAL_STORAGE_KEY, material);
        if (empilhador) localStorage.setItem(EMPILHADOR_STORAGE_KEY, empilhador);
        else localStorage.removeItem(EMPILHADOR_STORAGE_KEY);
    } catch (error) {
        console.warn("[EcoTrack] Não foi possível salvar as preferências do formulário.", error);
    }
    try {
        await syncMovement(inserted.id);
        showMessage(formMessage, `Registro salvo e aguardando sincronização automática com a aba ${materialSheetName(material)} (normalmente em até 1 minuto).`, "success");
    } catch (queueError) {
        showMessage(formMessage, "Registro salvo no Supabase, mas não entrou na fila: " + queueError.message, "error");
    }
    await loadMovements();
    submitButton.disabled = false; submitButton.textContent = "Registrar movimentação";
    brutoInput.focus();
    brutoInput.select();
});


// --- Leitura de documento físico (Controle de Coleta) ---
const documentoArquivo = document.getElementById("documento-arquivo");
const documentoLer = document.getElementById("documento-ler");
const documentoMensagem = document.getElementById("mensagem-documento");
const documentoConferencia = document.getElementById("documento-conferencia");
const documentoRegistros = document.getElementById("documento-registros");
const documentoConfirmar = document.getElementById("documento-confirmar");
const documentoEmpilhadorTodos = document.getElementById("documento-empilhador-todos");
documentoEmpilhadorTodos?.addEventListener("change", () => {
    for (const row of documentoRegistros.rows) row.children[7].firstChild.value = documentoEmpilhadorTodos.value;
});
const AREAS_DOCUMENTO = ["Química Envase", "Recuperação", "Embalagem", "Impressão", "DPA", "ADC", "Lã de Aço"];
const MATERIAIS_DOCUMENTO = ["PET", "PEAD", "PEBD limpo", "PEBD sujo", "Lã de aço", "Sucatas plásticas", "Papelão"];

function celulaInput(valor, tipo = "text") {
    const td = document.createElement("td");
    const input = document.createElement("input");
    input.type = tipo;
    if (tipo === "number") { input.step = "0.01"; input.min = "0"; }
    input.value = valor ?? "";
    td.appendChild(input);
    return td;
}
function celulaSelect(opcoes, valor) {
    const td = document.createElement("td");
    const select = document.createElement("select");
    const vazia = document.createElement("option");
    vazia.value = ""; vazia.textContent = "Selecione";
    select.appendChild(vazia);
    for (const opcao of opcoes) {
        const option = document.createElement("option");
        option.value = opcao; option.textContent = opcao;
        select.appendChild(option);
    }
    if (opcoes.includes(valor)) select.value = valor;
    td.appendChild(select);
    return td;
}
function atualizarResumoDocumento() {
    const porData = {};
    for (const row of documentoRegistros.rows) {
        const data = row.children[0].firstChild.value || "sem data";
        const bruto = Number(row.children[3].firstChild.value);
        const tara = Number(row.children[4].firstChild.value);
        porData[data] = porData[data] || { n: 0, kg: 0 };
        porData[data].n += 1;
        if (Number.isFinite(bruto) && Number.isFinite(tara)) porData[data].kg += bruto - tara;
    }
    let resumo = document.getElementById("documento-resumo");
    if (!resumo) {
        resumo = document.createElement("p");
        resumo.id = "documento-resumo";
        documentoConferencia.prepend(resumo);
    }
    resumo.textContent = Object.entries(porData).sort()
        .map(([data, v]) => `${data.split("-").reverse().join("/")}: ${v.n} registro(s), ${v.kg.toLocaleString("pt-BR")} kg`)
        .join(" · ");
}
function atualizarLiquido(row) {
    const bruto = Number(row.children[3].firstChild.value);
    const tara = Number(row.children[4].firstChild.value);
    const calculado = Number.isFinite(bruto) && Number.isFinite(tara) ? bruto - tara : null;
    row.children[5].textContent = calculado === null ? "—"
        : calculado.toLocaleString("pt-BR", { minimumFractionDigits: 2 });
    const escrito = Number(row.children[6].textContent.replace(",", "."));
    row.classList.toggle("documento-duvidoso",
        row.dataset.duvidoso === "1" || calculado === null ||
        row.children[3].firstChild.value === "" || row.children[4].firstChild.value === "" ||
        (Number.isFinite(escrito) && Math.abs(calculado - escrito) > 0.01));
    atualizarResumoDocumento();
}
documentoLer.addEventListener("click", async () => {
    const arquivo = documentoArquivo.files?.[0];
    if (!arquivo) { showMessage(documentoMensagem, "Selecione a foto ou o PDF do documento.", "error"); return; }
    documentoLer.disabled = true; documentoLer.textContent = "Lendo documento...";
    try {
        const paginas = [];
        if (arquivo.type.startsWith("image/")) {
            const bitmap = await createImageBitmap(arquivo);
            const escala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(bitmap.width * escala);
            canvas.height = Math.round(bitmap.height * escala);
            canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            paginas.push(await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8)));
        } else {
            const pdfjs = await import("https://esm.sh/pdfjs-dist@4.10.38");
            pdfjs.GlobalWorkerOptions.workerSrc = "https://esm.sh/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
            const pdf = await pdfjs.getDocument({ data: await arquivo.arrayBuffer() }).promise;
            for (let n = 1; n <= pdf.numPages; n++) {
                documentoLer.textContent = `Preparando página ${n} de ${pdf.numPages}...`;
                const pagina = await pdf.getPage(n);
                const base = pagina.getViewport({ scale: 1 });
                const viewport = pagina.getViewport({ scale: 1600 / base.width });
                const canvas = document.createElement("canvas");
                canvas.width = Math.round(viewport.width);
                canvas.height = Math.round(viewport.height);
                await pagina.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
                paginas.push(await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8)));
            }
        }
        const registros = [];
        let concluidas = 0;
        const lerPagina = async (n) => {
            const base64 = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result).split(",")[1]);
                reader.onerror = reject;
                reader.readAsDataURL(paginas[n]);
            });
            let data, error;
            for (let tentativa = 0; tentativa < 2; tentativa++) {
                ({ data, error } = await supabase.functions.invoke("read-document", {
                    body: { mime_type: "image/jpeg", data_base64: base64 },
                }));
                if (!error) break;
                await new Promise((resolve) => setTimeout(resolve, 3000));
            }
            if (error) {
                let detalhe = error.message;
                try { const corpo = await error.context.json(); detalhe = JSON.stringify(corpo); } catch {}
                throw new Error(`página ${n + 1}: ${detalhe}`);
            }
            concluidas++;
            documentoLer.textContent = `Lendo documento... ${concluidas} de ${paginas.length} página(s) pronta(s)`;
            return data?.registros || [];
        };
        documentoLer.textContent = `Lendo ${paginas.length} página(s) ao mesmo tempo...`;
        for (let inicio = 0; inicio < paginas.length; inicio += 3) {
            const lote = await Promise.all([0, 1, 2].map((i) => inicio + i).filter((n) => n < paginas.length).map(lerPagina));
            for (const paginaRegistros of lote) registros.push(...paginaRegistros);
        }
        documentoRegistros.replaceChildren();
        for (const registro of registros) {
            const row = document.createElement("tr");
            row.dataset.duvidoso = registro.duvidoso ? "1" : "";
            row.append(
                celulaInput(registro.data, "date"),
                celulaSelect(AREAS_DOCUMENTO, registro.area),
                celulaSelect(MATERIAIS_DOCUMENTO, registro.material),
                celulaInput(registro.peso_bruto, "number"),
                celulaInput(registro.tara, "number"),
            );
            const liquido = document.createElement("td");
            row.appendChild(liquido);
            const escrito = document.createElement("td");
            escrito.textContent = registro.peso_liquido_escrito ?? "—";
            row.appendChild(escrito);
            row.appendChild(celulaSelect(["Carlos", "Adalberto"], empilhadorSelect.value));
            row.appendChild(celulaInput(registro.observacao || ""));
            const acao = document.createElement("td");
            const remover = document.createElement("button");
            remover.type = "button"; remover.className = "secondary-button table-action"; remover.textContent = "Remover";
            remover.addEventListener("click", () => row.remove());
            acao.appendChild(remover);
            row.appendChild(acao);
            row.addEventListener("input", () => atualizarLiquido(row));
            documentoRegistros.appendChild(row);
            atualizarLiquido(row);
        }
        documentoConferencia.hidden = registros.length === 0;
        showMessage(documentoMensagem, registros.length
            ? `${registros.length} registro(s) lido(s). Confira, corrija o que precisar e confirme.`
            : "Nenhum registro dos materiais do EcoTrack foi encontrado no documento.", registros.length ? "success" : "error");
    } catch (erro) {
        showMessage(documentoMensagem, "Não foi possível ler o documento: " + (erro.message || erro), "error");
    } finally {
        documentoLer.disabled = false; documentoLer.textContent = "Ler documento";
    }
});

document.getElementById("documento-importar")?.addEventListener("click", async () => {
    const arquivo = document.getElementById("documento-importar-arquivo")?.files?.[0];
    if (!arquivo) { showMessage(documentoMensagem, "Selecione o arquivo de leitura.", "error"); return; }
    try {
        const dados = JSON.parse(await arquivo.text());
        const registros = Array.isArray(dados) ? dados : dados.registros;
        if (!Array.isArray(registros) || !registros.length) throw new Error("arquivo sem registros");
        documentoRegistros.replaceChildren();
        for (const registro of registros) {
            const row = document.createElement("tr");
            row.dataset.duvidoso = registro.duvidoso ? "1" : "";
            row.append(
                celulaInput(registro.data, "date"),
                celulaSelect(AREAS_DOCUMENTO, registro.area),
                celulaSelect(MATERIAIS_DOCUMENTO, registro.material),
                celulaInput(registro.peso_bruto, "number"),
                celulaInput(registro.tara, "number"),
            );
            const liquido = document.createElement("td"); row.appendChild(liquido);
            const escrito = document.createElement("td");
            escrito.textContent = registro.peso_liquido_escrito ?? "—"; row.appendChild(escrito);
            row.appendChild(celulaSelect(["Carlos", "Adalberto"], registro.empilhador || empilhadorSelect.value));
            row.appendChild(celulaInput(registro.observacao || ""));
            const acao = document.createElement("td");
            const remover = document.createElement("button");
            remover.type = "button"; remover.className = "secondary-button table-action"; remover.textContent = "Remover";
            remover.addEventListener("click", () => { row.remove(); atualizarResumoDocumento(); });
            acao.appendChild(remover); row.appendChild(acao);
            row.addEventListener("input", () => atualizarLiquido(row));
            documentoRegistros.appendChild(row);
            atualizarLiquido(row);
        }
        documentoConferencia.hidden = false;
        atualizarResumoDocumento();
        showMessage(documentoMensagem, `${registros.length} registro(s) importado(s). Confira, corrija o que precisar e confirme.`, "success");
    } catch (erro) {
        showMessage(documentoMensagem, "Não foi possível importar: " + (erro.message || erro), "error");
    }
});
document.getElementById("documento-adicionar")?.addEventListener("click", () => {
    const ultima = documentoRegistros.rows[documentoRegistros.rows.length - 1];
    if (!ultima) return;
    const row = ultima.cloneNode(true);
    row.dataset.duvidoso = "";
    row.children[3].firstChild.value = "";
    row.children[4].firstChild.value = "";
    row.children[5].textContent = "";
    row.children[6].textContent = "—";
    row.children[8].firstChild.value = "";
    row.children[9].firstChild.addEventListener("click", () => row.remove());
    row.addEventListener("input", () => atualizarLiquido(row));
    documentoRegistros.appendChild(row);
});
documentoConfirmar.addEventListener("click", async () => {
    const linhas = [...documentoRegistros.rows];
    if (!linhas.length) return;
    const registros = linhas.map((row) => ({
        data_movimentacao: row.children[0].firstChild.value,
        area: row.children[1].firstChild.value,
        material: row.children[2].firstChild.value,
        peso_bruto: Number(row.children[3].firstChild.value),
        tara: Number(row.children[4].firstChild.value),
        observacao: row.children[8].firstChild.value.trim() || null,
        empilhador: row.children[7].firstChild.value || null,
        unidade: "kg",
    }));
    const taraVazia = linhas.some((row) => row.children[4].firstChild.value === "");
    if (taraVazia || registros.some((r) => !r.data_movimentacao || !r.area || !r.material || !(r.peso_bruto > r.tara) || r.tara < 0)) {
        showMessage(documentoMensagem, "Confira as linhas: data, área e material obrigatórios, tara preenchida e peso bruto maior que a tara.", "error");
        return;
    }
    const chavesLote = registros.map((r) => [r.data_movimentacao, r.area, r.material, r.peso_bruto, r.tara].join("|"));
    const repetidas = chavesLote.length - new Set(chavesLote).size;
    if (repetidas && !confirm(`Há ${repetidas} linha(s) repetida(s) dentro do próprio lote. Lançar mesmo assim?`)) return;
    const datas = [...new Set(registros.map((r) => r.data_movimentacao))];
    const { data: existentes } = await supabase.from("movimentacoes")
        .select("data_movimentacao,area,material,peso_bruto,tara").in("data_movimentacao", datas);
    const chave = (r) => [r.data_movimentacao, r.area, r.material, Number(r.peso_bruto), Number(r.tara)].join("|");
    const jaExistem = new Set((existentes || []).map(chave));
    const duplicados = registros.filter((r) => jaExistem.has(chave(r))).length;
    if (duplicados && !confirm(`${duplicados} registro(s) igual(is) já existe(m) no EcoTrack. Lançar mesmo assim?`)) return;
    documentoConfirmar.disabled = true; documentoConfirmar.textContent = "Registrando...";
    try {
        const { data: inseridos, error } = await supabase.from("movimentacoes").insert(registros).select("id");
        if (error) {
            let detalhe = error.message;
            try { const corpo = await error.context.json(); detalhe = JSON.stringify(corpo); } catch {}
            throw new Error(detalhe);
        }
        for (const inserido of inseridos) {
            try { await syncMovement(inserido.id); } catch {}
        }
        documentoRegistros.replaceChildren();
        documentoConferencia.hidden = true;
        showMessage(documentoMensagem, `${inseridos.length} registro(s) lançado(s) e aguardando sincronização.`, "success");
        await loadMovements();
    } catch (erro) {
        showMessage(documentoMensagem, "Não foi possível registrar: " + (erro.message || erro), "error");
    } finally {
        documentoConfirmar.disabled = false; documentoConfirmar.textContent = "Confirmar e registrar todos";
    }
});



// --- Aba Dashboard ---
const abaMovimentacoes = document.getElementById("aba-movimentacoes");
const abaDashboard = document.getElementById("aba-dashboard");
const dashboardCard = document.getElementById("dashboard-card");
const dashboardMes = document.getElementById("dashboard-mes");
const dashFiltroMaterial = document.getElementById("dash-filtro-material");
const dashFiltroArea = document.getElementById("dash-filtro-area");
dashboardMes.value = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 7);
let dashDados = [];
let dashModoDias = "kg";
function mostrarAba(dashboard) {
    dashboardCard.hidden = !dashboard;
    document.querySelectorAll("#app-area > section:not(.user-bar):not(.pilot-notice):not(#dashboard-card)")
        .forEach((secao) => { secao.hidden = dashboard; });
    abaMovimentacoes.classList.toggle("aba-ativa", !dashboard);
    abaDashboard.classList.toggle("aba-ativa", dashboard);
    if (dashboard) carregarDashboard();
}
abaMovimentacoes.addEventListener("click", () => mostrarAba(false));
abaDashboard.addEventListener("click", () => mostrarAba(true));
dashboardMes.addEventListener("change", carregarDashboard);
dashFiltroMaterial.addEventListener("change", renderizarDashboard);
dashFiltroArea.addEventListener("change", renderizarDashboard);
document.querySelectorAll("[data-dash-modo]").forEach((botao) => {
    botao.addEventListener("click", () => {
        dashModoDias = botao.dataset.dashModo;
        document.querySelectorAll("[data-dash-modo]").forEach((b) => b.classList.toggle("dash-toggle-ativo", b === botao));
        renderizarDashboard();
    });
});
const fmtKg = (v) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " kg";
function barras(elemento, itens, formato) {
    const maximo = Math.max(...itens.map((i) => i.valor), 1);
    elemento.replaceChildren(...itens.map((item) => {
        const linha = document.createElement("div"); linha.className = "dash-linha";
        const rotulo = document.createElement("span"); rotulo.textContent = item.rotulo;
        const trilho = document.createElement("div"); trilho.className = "dash-trilho";
        const barra = document.createElement("div"); barra.className = "dash-barra";
        barra.style.width = Math.max(2, item.valor / maximo * 100) + "%";
        trilho.appendChild(barra);
        const valor = document.createElement("strong"); valor.textContent = formato(item);
        linha.append(rotulo, trilho, valor);
        return linha;
    }));
}
async function carregarDashboard() {
    const mes = dashboardMes.value || new Date().toISOString().slice(0, 7);
    const [ano, mesNumero] = mes.split("-").map(Number);
    const inicio = mes + "-01";
    const fim = (mesNumero === 12 ? (ano + 1) + "-01" : ano + "-" + String(mesNumero + 1).padStart(2, "0")) + "-01";
    const { data, error } = await supabase.from("movimentacoes")
        .select("data_movimentacao,area,material,peso_liquido")
        .gte("data_movimentacao", inicio).lt("data_movimentacao", fim)
        .order("data_movimentacao", { ascending: true }).limit(5000);
    const resumo = document.getElementById("dashboard-resumo");
    if (error) { resumo.textContent = "Não foi possível carregar os indicadores: " + error.message; return; }
    dashDados = data;
    renderizarDashboard();
}
function renderizarDashboard() {
    const mes = dashboardMes.value;
    const data = dashDados.filter((r) =>
        (!dashFiltroMaterial.value || r.material === dashFiltroMaterial.value) &&
        (!dashFiltroArea.value || r.area === dashFiltroArea.value));
    const totalKg = data.reduce((s, r) => s + Number(r.peso_liquido || 0), 0);
    const porDia = {};
    const movDia = {};
    for (const r of data) {
        const dia = String(r.data_movimentacao).slice(8, 10);
        porDia[dia] = (porDia[dia] || 0) + Number(r.peso_liquido || 0);
        movDia[dia] = (movDia[dia] || 0) + 1;
    }
    const diasColeta = Object.keys(porDia).length;
    document.getElementById("dashboard-resumo").textContent =
        data.length + " movimentações · " + fmtKg(totalKg) + " líquidos · " + diasColeta + " dias com coleta";
    document.getElementById("dash-kpi-mov").textContent = data.length.toLocaleString("pt-BR");
    document.getElementById("dash-kpi-kg").textContent = fmtKg(totalKg);
    document.getElementById("dash-kpi-media").textContent = diasColeta ? fmtKg(totalKg / diasColeta) : "—";
    const agrupar = (chave, valor) => Object.entries(data.reduce((acc, r) => {
        acc[r[chave] || "—"] = (acc[r[chave] || "—"] || 0) + valor(r); return acc;
    }, {})).map(([rotulo, v]) => ({ rotulo, valor: v })).sort((a, b) => b.valor - a.valor);
    barras(document.getElementById("dash-materiais"), agrupar("material", (r) => Number(r.peso_liquido || 0)),
        (i) => fmtKg(i.valor) + " · " + (i.valor / (totalKg || 1) * 100).toFixed(1) + "%");
    barras(document.getElementById("dash-areas"), agrupar("area", () => 1),
        (i) => i.valor + " mov. · " + (i.valor / (data.length || 1) * 100).toFixed(1) + "%");
    let acumulado = 0;
    const dias = Object.entries(porDia).sort().map(([dia, valor]) => {
        acumulado += valor;
        return { rotulo: dia + "/" + mes.slice(5), valor: dashModoDias === "acumulado" ? acumulado : dashModoDias === "mov" ? movDia[dia] : valor };
    });
    barras(document.getElementById("dash-dias"), dias,
        (i) => dashModoDias === "mov" ? i.valor + " mov." : fmtKg(i.valor));
    const q1 = data.filter((r) => Number(String(r.data_movimentacao).slice(8, 10)) <= 15);
    const q2 = data.filter((r) => Number(String(r.data_movimentacao).slice(8, 10)) > 15);
    const soma = (lista) => lista.reduce((s, r) => s + Number(r.peso_liquido || 0), 0);
    const diasQ = (lista) => new Set(lista.map((r) => r.data_movimentacao)).size;
    const media1 = diasQ(q1) ? soma(q1) / diasQ(q1) : 0;
    const media2 = diasQ(q2) ? soma(q2) / diasQ(q2) : 0;
    document.getElementById("dash-comparacao").textContent = media1 && media2
        ? "Comparação de quinzenas: 1ª quinzena " + fmtKg(soma(q1)) + " (" + fmtKg(media1) + "/dia de coleta) × 2ª quinzena " + fmtKg(soma(q2)) + " (" + fmtKg(media2) + "/dia), variação de " + ((media2 / media1 - 1) * 100).toFixed(1) + "% na média diária."
        : "Comparação de quinzenas aparece quando houver coleta nas duas metades do mês.";
    barras(document.getElementById("dash-meses"),
        [{ rotulo: mes.split("-").reverse().join("/"), valor: totalKg }], (i) => fmtKg(i.valor));
}

refreshButton.addEventListener("click", loadMovements);
async function applySession(session) {
    const signedIn = Boolean(session);
    loginCard.hidden = signedIn; appArea.hidden = !signedIn;
    if (signedIn) {
        userLabel.textContent = session.user.email || "Usuário autenticado";
        document.getElementById("data").value = localDateValue();
        await loadMovements();
        if (refreshTimer) clearInterval(refreshTimer);
        refreshTimer = setInterval(() => {
            if (!document.hidden) loadMovements();
        }, 20000);
    } else {
        if (refreshTimer) clearInterval(refreshTimer);
        refreshTimer = null;
        userLabel.textContent = ""; tableBody.replaceChildren();
    }
}
supabase.auth.onAuthStateChange((_event, session) => {
    queueMicrotask(() => applySession(session));
});
const { data: sessionData } = await supabase.auth.getSession();
await applySession(sessionData.session);
