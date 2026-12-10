/**
 * EcoTrack -> Google Sheets adapter (7 materiais).
 * Script Properties:
 * ECOTRACK_SPREADSHEET_ID
 * ECOTRACK_SUPABASE_PULL_URL
 * ECOTRACK_PULL_SECRET
 */
const MATERIAL_SHEETS = Object.freeze({
  "PET": "27-PET",
  "PEAD": "26-PEAD",
  "PEBD LIMPO": "25-PEBD limpo",
  "PEBD SUJO": "24-PEBD sujo",
  "LÃ DE AÇO": "30-Lã de aço",
  "SUCATAS PLÁSTICAS": "28-Sucata plástica (Varrição)",
  "PAPELÃO": "31-Papelão"
});
const LOG_SHEET = "_EcoTrack_Log";
const MONTHS = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
const PULL_BATCH_SIZE = 30;

function installMinuteTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === "syncPendingMovements") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("syncPendingMovements").timeBased().everyMinutes(1).create();
  return "Acionador de sincronização instalado.";
}

function syncPendingMovements() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const spreadsheetId = props.getProperty("ECOTRACK_SPREADSHEET_ID");
    if (!spreadsheetId) throw new Error("ECOTRACK_SPREADSHEET_ID_not_configured");
    const ss = SpreadsheetApp.openById(spreadsheetId);
    const batch = pull_({ action: "pull", limit: PULL_BATCH_SIZE });
    if (!Array.isArray(batch.movements)) throw new Error("invalid_pull_response");
    const log = getLogSheet_(ss);
    batch.movements.forEach(m => {
      try {
        validateMovement_(m);
        const targetName = MATERIAL_SHEETS[String(m.material).trim().toUpperCase()];
        const sheet = ss.getSheetByName(targetName);
        if (!sheet) throw new Error("target_sheet_not_found:" + targetName);
        const oldLogRow = findLogRow_(log, m.id);
        if (oldLogRow && log.getRange(oldLogRow, 4).getValue() === "done") {
          post_({ action: "complete", movement_id: m.id, sheet_row: Number(log.getRange(oldLogRow, 3).getValue()) });
          return;
        }
        let reservedTarget = null;
        if (oldLogRow) {
          const oldTargetRow = Number(log.getRange(oldLogRow, 3).getValue());
          if (oldTargetRow && rowMatchesMovement_(sheet, oldTargetRow, m)) {
            log.getRange(oldLogRow, 4).setValue("done");
            log.getRange(oldLogRow, 5).setValue(new Date());
            SpreadsheetApp.flush();
            post_({ action: "complete", movement_id: m.id, sheet_row: oldTargetRow });
            return;
          }
          if (oldTargetRow) reservedTarget = getTargetForReservedRow_(sheet, oldTargetRow, m.data_movimentacao);
        }
        const target = reservedTarget || findTargetRow_(sheet, m.data_movimentacao);
        const logRow = oldLogRow || appendPendingLog_(log, m.id, targetName);
        log.getRange(logRow, 2, 1, 3).setValues([[targetName, target.row, "pending"]]);
        writeMovement_(sheet, target, m);
        updateMonthlyTotal_(sheet, target);
        sheet.getRange(target.row, target.columns.dia).setNote("EcoTrack ID: " + m.id);
        SpreadsheetApp.flush();
        log.getRange(logRow, 4).setValue("done");
        log.getRange(logRow, 5).setValue(new Date());
        SpreadsheetApp.flush();
        post_({ action: "complete", movement_id: m.id, sheet_row: target.row });
      } catch (err) {
        try { post_({ action: "fail", movement_id: m.id, error: String(err && err.message ? err.message : err) }); }
        catch (reportErr) { console.error("Falha ao reportar erro do movimento " + m.id + ": " + reportErr); }
      }
    });
  } finally { lock.releaseLock(); }
}

function pull_(body) {
  const props = PropertiesService.getScriptProperties();
  const endpoint = props.getProperty("ECOTRACK_SUPABASE_PULL_URL");
  const secret = props.getProperty("ECOTRACK_PULL_SECRET");
  if (!endpoint || !secret) throw new Error("pull_adapter_not_configured");
  const response = UrlFetchApp.fetch(endpoint, {
    method: "post", contentType: "application/json",
    headers: { Authorization: "Bearer " + secret }, payload: JSON.stringify(body), muteHttpExceptions: true
  });
  const result = JSON.parse(response.getContentText() || "{}");
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || result.ok !== true) throw new Error(String(result.error || "supabase_pull_failed"));
  return result;
}
function post_(body) { return pull_(body); }

function validateMovement_(m) {
  if (!m.id || typeof m.id !== "string") throw new Error("movement_id_required");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(m.data_movimentacao || ""))) throw new Error("date_must_be_YYYY_MM_DD");
  const p = m.data_movimentacao.split("-").map(Number), d = new Date(p[0], p[1] - 1, p[2]);
  if (d.getFullYear() !== p[0] || d.getMonth() !== p[1] - 1 || d.getDate() !== p[2]) throw new Error("invalid_date");
  if (!String(m.area || "").trim()) throw new Error("area_required");
  if (m.peso_liquido === null || m.peso_liquido === undefined || !isFinite(Number(m.peso_liquido)) || Number(m.peso_liquido) < 0) throw new Error("peso_liquido_required");
  if (!String(m.unidade || "").trim()) throw new Error("unidade_required");
  if (!MATERIAL_SHEETS[String(m.material || "").trim().toUpperCase()]) throw new Error("unsupported_material:" + m.material);
}

// Finds the month's header by locating a month label followed by a row containing "Dia".
// Column positions are detected from each individual month block; this handles tabs with Dia in B.
function findTargetRow_(sheet, isoDate) {
  const p = isoDate.split("-").map(Number), month = MONTHS[p[1] - 1], last = sheet.getLastRow(), width = sheet.getLastColumn();
  let headerRow = 0;
  for (let r = 1; r < last; r++) {
    const monthCells = sheet.getRange(r, 1, 1, width).getDisplayValues()[0].map(normalize_);
    if (monthCells.includes(month)) {
      const next = sheet.getRange(r + 1, 1, 1, width).getDisplayValues()[0].map(normalize_);
      if (next.includes("dia")) { headerRow = r + 1; break; }
    }
  }
  if (!headerRow) throw new Error("month_block_not_found:" + month);
  const cols = getHeaderColumns_(sheet, headerRow, width);
  ["dia", "area", "unidade", "peso"].forEach(k => { if (!cols[k]) throw new Error("required_column_missing:" + k + ":" + month); });
  let endRow = last, totalRow = 0;
  for (let r = headerRow + 1; r <= last; r++) {
    const labels = sheet.getRange(r, 1, 1, width).getDisplayValues()[0].map(normalize_);
    if (labels.includes("total do mes")) { totalRow = r; endRow = r - 1; break; }
    if (r > headerRow + 1 && labels.some(v => MONTHS.includes(v))) {
      const next = r < last ? sheet.getRange(r + 1, 1, 1, width).getDisplayValues()[0].map(normalize_) : [];
      if (next.includes("dia")) { endRow = r - 1; break; }
    }
  }
  const recordCols = Object.keys(cols).map(k => cols[k]);
  for (let r = headerRow + 1; r <= endRow; r++) {
    const values = recordCols.map(c => sheet.getRange(r, c).getValue());
    const formulas = recordCols.map(c => sheet.getRange(r, c).getFormula());
    if (values.every(v => v === "" || v === null) && formulas.every(f => !f)) {
      return { row: r, columns: cols, day: p[2], dataStart: headerRow + 1, totalRow };
    }
  }
  throw new Error("month_block_full:" + month);
}

function getHeaderColumns_(sheet, headerRow, width) {
  const headers = sheet.getRange(headerRow, 1, 1, width).getDisplayValues()[0], cols = {};
  headers.forEach((h, i) => { const k = normalize_(h); if (k && !cols[k]) cols[k] = i + 1; });
  return cols;
}
function getTargetForReservedRow_(sheet, row, isoDate) {
  const width = sheet.getLastColumn();
  let header = row - 1, cols = {};
  while (header >= 1) {
    cols = getHeaderColumns_(sheet, header, width);
    if (cols.dia) break;
    header--;
  }
  if (header < 1) throw new Error("reserved_row_header_not_found");
  ["dia", "area", "unidade", "peso"].forEach(k => { if (!cols[k]) throw new Error("reserved_row_missing_column:" + k); });
  return { row, columns: cols, day: Number(isoDate.split("-")[2]), dataStart: header + 1, totalRow: findTotalRowForHeader_(sheet, header) };
}
function findTotalRowForHeader_(sheet, headerRow) {
  const last = sheet.getLastRow(), width = sheet.getLastColumn();
  for (let r = headerRow + 1; r <= last; r++) {
    const labels = sheet.getRange(r, 1, 1, width).getDisplayValues()[0].map(normalize_);
    if (labels.includes("total do mes")) return r;
    if (r > headerRow + 1 && labels.some(v => MONTHS.includes(v))) {
      const next = r < last ? sheet.getRange(r + 1, 1, 1, width).getDisplayValues()[0].map(normalize_) : [];
      if (next.includes("dia")) return 0;
    }
  }
  return 0;
}
function updateMonthlyTotal_(sheet, target) {
  if (!target.totalRow) return;
  const width = sheet.getLastColumn(), formulas = sheet.getRange(target.totalRow, 1, 1, width).getFormulas()[0];
  const col = columnToLetter_(target.columns.peso);
  for (let i = 0; i < formulas.length; i++) {
    const formula = formulas[i] || "";
    const match = formula.match(new RegExp("^=SUM\\(\\$?" + col + "\\$?(\\d+):\\$?" + col + "\\$?(\\d+)\\)$", "i"));
    if (match && Number(match[1]) === target.dataStart && Number(match[2]) < target.row) {
      sheet.getRange(target.totalRow, i + 1).setFormula("=SUM(" + col + target.dataStart + ":" + col + target.row + ")");
      return;
    }
  }
}
function columnToLetter_(n) {
  let result = "";
  while (n > 0) { const r = (n - 1) % 26; result = String.fromCharCode(65 + r) + result; n = Math.floor((n - 1) / 26); }
  return result;
}
function writeMovement_(sheet, target, m) {
  const c = target.columns;
  const values = {
    dia: target.day, area: m.area, responsavel: m.responsavel || "",
    unidade: m.unidade, peso: Number(m.peso_liquido),
    empilhador: m.empilhador || "", observacao: m.observacao || "",
    obs: m.observacao || "", medida: m.medida || ""
  };
  Object.keys(values).forEach(k => {
    const col = c[k];
    if (!col) return;
    const cell = sheet.getRange(target.row, col);
    if (cell.getFormula()) return;
    if (values[k] !== "") cell.setValue(values[k]);
  });
}
function rowMatchesMovement_(sheet, row, m) {
  const width = sheet.getLastColumn();
  for (let c = 1; c <= width; c++) if (sheet.getRange(row, c).getNote() === "EcoTrack ID: " + m.id) return true;
  return false;
}
function getLogSheet_(ss) {
  let s = ss.getSheetByName(LOG_SHEET);
  if (!s) { s = ss.insertSheet(LOG_SHEET); s.getRange(1, 1, 1, 5).setValues([["movement_id","target_sheet","target_row","status","completed_at"]]); s.hideSheet(); }
  return s;
}
function findLogRow_(s, id) {
  const last = s.getLastRow();
  if (last < 2) return 0;
  const found = s.getRange(2, 1, last - 1, 1).createTextFinder(id).matchEntireCell(true).findNext();
  return found ? found.getRow() : 0;
}
function appendPendingLog_(s, id, name) {
  const r = s.getLastRow() + 1;
  s.getRange(r, 1, 1, 5).setValues([[id, name, "", "pending", ""]]);
  SpreadsheetApp.flush();
  return r;
}
function normalize_(v) {
  return String(v || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
