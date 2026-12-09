/**
 * EcoTrack -> Google Sheets adapter (pilot: PET + PEAD).
 * Script Properties:
 * ECOTRACK_SPREADSHEET_ID
 * ECOTRACK_SUPABASE_PULL_URL
 * ECOTRACK_PULL_SECRET
 */
const MATERIAL_SHEETS = Object.freeze({ PET: "27-PET", PEAD: "26-PEAD" });
const LOG_SHEET = "_EcoTrack_Log";
const MONTHS = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
const PULL_BATCH_SIZE = 30;

function installMinuteTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(t => {
    if (t.getHandlerFunction() === "syncPendingMovements") ScriptApp.deleteTrigger(t);
  });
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
          const doneRow = Number(log.getRange(oldLogRow, 3).getValue());
          post_({ action: "complete", movement_id: m.id, sheet_row: doneRow });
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
        log.getRange(logRow, 2).setValue(targetName);
        log.getRange(logRow, 3).setValue(target.row);
        log.getRange(logRow, 4).setValue("pending");
        writeMovement_(sheet, target, m);
        updateMonthlyTotal_(sheet, target);
        sheet.getRange(target.row, 1).setNote("EcoTrack ID: " + m.id);
        SpreadsheetApp.flush();
        log.getRange(logRow, 4).setValue("done");
        log.getRange(logRow, 5).setValue(new Date());
        SpreadsheetApp.flush();
        post_({ action: "complete", movement_id: m.id, sheet_row: target.row });
      } catch (err) {
        try {
          post_({ action: "fail", movement_id: m.id, error: String(err && err.message ? err.message : err) });
        } catch (reportErr) {
          console.error("Falha ao reportar erro do movimento " + m.id + ": " + reportErr);
        }
      }
    });
  } finally {
    lock.releaseLock();
  }
}

function pull_(body) {
  const props = PropertiesService.getScriptProperties();
  const endpoint = props.getProperty("ECOTRACK_SUPABASE_PULL_URL");
  const secret = props.getProperty("ECOTRACK_PULL_SECRET");
  if (!endpoint || !secret) throw new Error("pull_adapter_not_configured");
  const response = UrlFetchApp.fetch(endpoint, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + secret },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  const result = JSON.parse(response.getContentText() || "{}");
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || result.ok !== true) {
    throw new Error(String(result.error || "supabase_pull_failed"));
  }
  return result;
}

function post_(body) {
  return pull_(body);
}

function validateMovement_(m) {
  if (!m.id || typeof m.id !== "string") throw new Error("movement_id_required");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(m.data_movimentacao || ""))) throw new Error("date_must_be_YYYY_MM_DD");
  const p = m.data_movimentacao.split("-").map(Number);
  const d = new Date(p[0], p[1] - 1, p[2]);
  if (d.getFullYear() !== p[0] || d.getMonth() !== p[1] - 1 || d.getDate() !== p[2]) throw new Error("invalid_date");
  if (!String(m.area || "").trim()) throw new Error("area_required");
  if (m.peso_liquido === null || m.peso_liquido === undefined || !isFinite(Number(m.peso_liquido)) || Number(m.peso_liquido) < 0) throw new Error("peso_liquido_required");
  if (!String(m.unidade || "").trim()) throw new Error("unidade_required");
  const material = String(m.material || "").trim().toUpperCase();
  if (!MATERIAL_SHEETS[material]) throw new Error("unsupported_material:" + material);
}

function findTargetRow_(sheet, isoDate) {
  const p = isoDate.split("-").map(Number), month = MONTHS[p[1] - 1], last = sheet.getLastRow();
  let monthRow = 0;
  for (let r = 1; r < last; r++) {
    const row = sheet.getRange(r, 1, 1, 8).getDisplayValues()[0].map(normalize_);
    const nextFirstCell = normalize_(sheet.getRange(r + 1, 1).getDisplayValue());
    if (row.indexOf(month) !== -1 && nextFirstCell === "dia") { monthRow = r; break; }
  }
  if (!monthRow) throw new Error("month_block_not_found:" + month);
  const headerRow = monthRow + 1;
  let nextMonth = last + 1;
  for (let r = headerRow + 1; r <= last; r++) {
    const row = sheet.getRange(r, 1, 1, 8).getDisplayValues()[0].map(normalize_);
    const nextFirstCell = normalize_(sheet.getRange(r + 1, 1).getDisplayValue());
    if (row.some(v => MONTHS.indexOf(v) !== -1) && nextFirstCell === "dia") { nextMonth = r; break; }
  }
  let endRow = nextMonth - 1, totalRow = 0;
  for (let r = headerRow + 1; r < nextMonth; r++) {
    const labels = sheet.getRange(r, 1, 1, 8).getDisplayValues()[0].map(normalize_);
    if (labels.indexOf("total do mes") !== -1) { totalRow = r; endRow = r - 1; break; }
  }
  const headers = sheet.getRange(headerRow, 1, 1, 8).getDisplayValues()[0], cols = {};
  headers.forEach((h, i) => { const k = normalize_(h); if (k) cols[k] = i + 1; });
  ["dia", "area", "unidade", "peso"].forEach(k => { if (!cols[k]) throw new Error("required_column_missing:" + k + ":" + month); });
  for (let r = headerRow + 1; r <= endRow; r++) {
    const range = sheet.getRange(r, 1, 1, 8);
    const values = range.getValues()[0], formulas = range.getFormulas()[0];
    const empty = values.every(v => v === "" || v === null) && formulas.every(f => !f);
    if (empty) return { row: r, columns: cols, day: p[2], dataStart: headerRow + 1, totalRow: totalRow };
  }
  throw new Error("month_block_full:" + month);
}

function getTargetForReservedRow_(sheet, row, isoDate) {
  let header = row - 1;
  while (header > 1 && normalize_(sheet.getRange(header, 1).getDisplayValue()) !== "dia") header--;
  if (header <= 1) throw new Error("reserved_row_header_not_found");
  const hs = sheet.getRange(header, 1, 1, 8).getDisplayValues()[0], cols = {};
  hs.forEach((h, i) => { const k = normalize_(h); if (k) cols[k] = i + 1; });
  ["dia", "area", "unidade", "peso"].forEach(k => { if (!cols[k]) throw new Error("reserved_row_missing_column:" + k); });
  const totalRow = findTotalRowForHeader_(sheet, header);
  return { row: row, columns: cols, day: Number(isoDate.split("-")[2]), dataStart: header + 1, totalRow: totalRow };
}

function findTotalRowForHeader_(sheet, headerRow) {
  const last = sheet.getLastRow();
  for (let r = headerRow + 1; r <= last; r++) {
    const labels = sheet.getRange(r, 1, 1, 8).getDisplayValues()[0].map(normalize_);
    if (labels.indexOf("total do mes") !== -1) return r;
    const nextFirstCell = normalize_(sheet.getRange(r + 1, 1).getDisplayValue());
    if (labels.some(v => MONTHS.indexOf(v) !== -1) && nextFirstCell === "dia") return 0;
  }
  return 0;
}

function updateMonthlyTotal_(sheet, target) {
  if (!target.totalRow) return;
  const formulas = sheet.getRange(target.totalRow, 1, 1, 8).getFormulas()[0];
  const formulaIndex = formulas.findIndex(f => /^=SUM\(/i.test(f || ""));
  if (formulaIndex < 0) return;
  const col = columnToLetter_(target.columns.peso);
  const formula = formulas[formulaIndex];
  const match = formula.match(new RegExp("^=SUM\\(\\$?" + col + "\\$?(\\d+):\\$?" + col + "\\$?(\\d+)\\)$", "i"));
  if (!match || Number(match[1]) !== target.dataStart) return;
  if (Number(match[2]) < target.row) {
    sheet.getRange(target.totalRow, formulaIndex + 1).setFormula("=SUM(" + col + target.dataStart + ":" + col + target.row + ")");
  }
}

function columnToLetter_(column) {
  let n = column, result = "";
  while (n > 0) {
    const remainder = (n - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function writeMovement_(sheet, target, m) {
  const values = {
    dia: target.day, area: m.area, responsavel: m.responsavel || "",
    unidade: m.unidade, peso: Number(m.peso_liquido),
    empilhador: m.empilhador || "", observacao: m.observacao || "",
    obs: m.observacao || "", medida: m.medida || ""
  };
  Object.keys(values).forEach(k => {
    const col = target.columns[k];
    if (!col) return;
    const cell = sheet.getRange(target.row, col);
    if (cell.getFormula()) return;
    if (values[k] !== "") cell.setValue(values[k]);
  });
}

function rowMatchesMovement_(sheet, row, m) {
  return sheet.getRange(row, 1).getNote() === "EcoTrack ID: " + m.id;
}

function getLogSheet_(ss) {
  let s = ss.getSheetByName(LOG_SHEET);
  if (!s) {
    s = ss.insertSheet(LOG_SHEET);
    s.getRange(1, 1, 1, 5).setValues([["movement_id", "target_sheet", "target_row", "status", "completed_at"]]);
    s.hideSheet();
  }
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
