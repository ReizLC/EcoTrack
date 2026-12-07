/**
 * EcoTrack -> Google Sheets adapter (pilot: 27-PET only).
 * Required Script Properties: ECOTRACK_WEBHOOK_SECRET, ECOTRACK_SPREADSHEET_ID.
 * The secret belongs only in this script and a trusted server-side caller.
 */
const ALLOWED_SHEET = "27-PET";
const LOG_SHEET = "_EcoTrack_Log";
const MONTHS = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return json_({ok:false,error:"busy"});
  try {
    const props = PropertiesService.getScriptProperties();
    const secret = props.getProperty("ECOTRACK_WEBHOOK_SECRET");
    const spreadsheetId = props.getProperty("ECOTRACK_SPREADSHEET_ID");
    if (!secret || !spreadsheetId) return json_({ok:false,error:"adapter_not_configured"});
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (!body.secret || body.secret !== secret) return json_({ok:false,error:"unauthorized"});
    const m = body.movement || {};
    validateMovement_(m);
    if ((body.sheet || ALLOWED_SHEET) !== ALLOWED_SHEET) throw new Error("pilot_only_supports_27_PET");

    const ss = SpreadsheetApp.openById(spreadsheetId);
    const sheet = ss.getSheetByName(ALLOWED_SHEET);
    if (!sheet) throw new Error("target_sheet_not_found");
    const log = getLogSheet_(ss);
    const oldLogRow = findLogRow_(log,m.id);
    let reservedTarget = null;
    if (oldLogRow) {
      const status = log.getRange(oldLogRow,4).getValue();
      const oldTargetRow = Number(log.getRange(oldLogRow,3).getValue());
      if (status === "done") return json_({ok:true,duplicate:true,row:oldTargetRow});
      if (oldTargetRow && rowMatchesMovement_(sheet,oldTargetRow,m)) {
        log.getRange(oldLogRow,4).setValue("done");
        log.getRange(oldLogRow,5).setValue(new Date());
        return json_({ok:true,recovered:true,row:oldTargetRow});
      }
      // If a previous attempt partially wrote data, reuse its reserved row.
      if (oldTargetRow) reservedTarget = getPetTargetForReservedRow_(sheet,oldTargetRow,m.data_movimentacao);
    }

    const target = reservedTarget || findPetTargetRow_(sheet,m.data_movimentacao);
    const logRow = oldLogRow || appendPendingLog_(log,m.id,ALLOWED_SHEET);
    log.getRange(logRow,3).setValue(target.row);
    log.getRange(logRow,4).setValue("pending");
    writeMovement_(sheet,target,m);
    sheet.getRange(target.row,1).setNote("EcoTrack ID: "+m.id);
    SpreadsheetApp.flush();
    log.getRange(logRow,4).setValue("done");
    log.getRange(logRow,5).setValue(new Date());
    SpreadsheetApp.flush();
    return json_({ok:true,duplicate:false,sheet:ALLOWED_SHEET,row:target.row});
  } catch(err) {
    return json_({ok:false,error:String(err && err.message ? err.message : err)});
  } finally {
    lock.releaseLock();
  }
}

function validateMovement_(m) {
  if (!m.id || typeof m.id !== "string") throw new Error("movement_id_required");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(m.data_movimentacao || ""))) throw new Error("date_must_be_YYYY_MM_DD");
  const p = m.data_movimentacao.split("-").map(Number);
  const d = new Date(p[0],p[1]-1,p[2]);
  if (d.getFullYear()!==p[0] || d.getMonth()!==p[1]-1 || d.getDate()!==p[2]) throw new Error("invalid_date");
  if (!String(m.area || "").trim()) throw new Error("area_required");
  if (m.peso_liquido===null || m.peso_liquido===undefined || !isFinite(Number(m.peso_liquido)) || Number(m.peso_liquido)<0) throw new Error("peso_liquido_required");
  if (!String(m.unidade || "").trim()) throw new Error("unidade_required");
}

function findPetTargetRow_(sheet,isoDate) {
  const p=isoDate.split("-").map(Number), month=MONTHS[p[1]-1], last=sheet.getLastRow();
  let monthRow=0;
  for(let r=1;r<last;r++) {
    if(normalize_(sheet.getRange(r,1).getDisplayValue())===month &&
       normalize_(sheet.getRange(r+1,1).getDisplayValue())==="dia") { monthRow=r; break; }
  }
  if(!monthRow) throw new Error("month_block_not_found:"+month);
  const headerRow=monthRow+1;
  let nextMonth=last+1;
  for(let r=headerRow+1;r<=last;r++) {
    const v=normalize_(sheet.getRange(r,1).getDisplayValue());
    if(MONTHS.indexOf(v)!==-1 && normalize_(sheet.getRange(r+1,1).getDisplayValue())==="dia") { nextMonth=r; break; }
  }
  let endRow=nextMonth-1;
  for(let r=headerRow+1;r<nextMonth;r++) {
    const labels=sheet.getRange(r,1,1,8).getDisplayValues()[0].map(normalize_);
    if(labels.indexOf("total do mes")!==-1) { endRow=r-1; break; }
  }
  const headers=sheet.getRange(headerRow,1,1,8).getDisplayValues()[0], cols={};
  headers.forEach((h,i)=>{const k=normalize_(h);if(k)cols[k]=i+1;});
  ["dia","area","unidade","peso"].forEach(k=>{if(!cols[k])throw new Error("required_column_missing:"+k+":"+month);});
  for(let r=headerRow+1;r<=endRow;r++) {
    // Do not treat a row as available just because its date cell is blank.
    // Some existing PET records (notably in March) have other fields filled
    // while the day is missing. Only use a completely empty A:H row.
    const rowRange=sheet.getRange(r,1,1,8);
    const rowValues=rowRange.getValues()[0];
    const rowFormulas=rowRange.getFormulas()[0];
    const completelyEmpty=rowValues.every(v=>v==="" || v===null) &&
      rowFormulas.every(f=>!f);
    if(completelyEmpty) return {row:r,columns:cols,day:p[2]};
  }
  throw new Error("month_block_full:"+month);
}


function getPetTargetForReservedRow_(sheet,row,isoDate) {
  let header=row-1;
  while(header>1 && normalize_(sheet.getRange(header,1).getDisplayValue())!=="dia")header--;
  if(header<=1)throw new Error("reserved_row_header_not_found");
  const hs=sheet.getRange(header,1,1,8).getDisplayValues()[0], cols={};
  hs.forEach((h,i)=>{const k=normalize_(h);if(k)cols[k]=i+1;});
  ["dia","area","unidade","peso"].forEach(k=>{if(!cols[k])throw new Error("reserved_row_missing_column:"+k);});
  const day=Number(isoDate.split("-")[2]);
  return {row:row,columns:cols,day:day};
}

function writeMovement_(sheet,target,m) {
  const values={dia:target.day,area:m.area,responsavel:m.responsavel||"",unidade:m.unidade,
    peso:Number(m.peso_liquido),empilhador:m.empilhador||"",observacao:m.observacao||"",
    obs:m.observacao||"",medida:m.medida||""};
  Object.keys(values).forEach(k=>{
    const col=target.columns[k]; if(!col)return;
    const cell=sheet.getRange(target.row,col);
    if(cell.getFormula())return;
    if(values[k]!=="")cell.setValue(values[k]);
  });
}

function rowMatchesMovement_(sheet,row,m) {
  // Only the UUID note proves that all field writes completed. If the script
  // stopped before setting the note, retry the same reserved row.
  return sheet.getRange(row,1).getNote() === "EcoTrack ID: " + m.id;
}

function getLogSheet_(ss) {
  let s=ss.getSheetByName(LOG_SHEET);
  if(!s){s=ss.insertSheet(LOG_SHEET);s.getRange(1,1,1,5).setValues([["movement_id","target_sheet","target_row","status","completed_at"]]);s.hideSheet();}
  return s;
}
function findLogRow_(s,id) {
  const last=s.getLastRow(); if(last<2)return 0;
  const found=s.getRange(2,1,last-1,1).createTextFinder(id).matchEntireCell(true).findNext();
  return found?found.getRow():0;
}
function appendPendingLog_(s,id,name) {
  const r=s.getLastRow()+1;s.getRange(r,1,1,5).setValues([[id,name,"","pending",""]]);SpreadsheetApp.flush();return r;
}
function normalize_(v) {
  return String(v||"").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
}
function json_(v) {
  return ContentService.createTextOutput(JSON.stringify(v)).setMimeType(ContentService.MimeType.JSON);
}