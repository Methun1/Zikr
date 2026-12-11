/**
 * Zikr Sync — lets the Zikr home-screen app (on GitHub Pages) read and save to the
 * "Zikr list" Google Sheet. Only requests that carry your private key are answered.
 *
 * Setup (once):
 *  1. script.google.com → New project → name it "Zikr Sync" → paste this file as Code.gs.
 *  2. Run  setup  (pick it in the function list → Run → allow access). The Execution log
 *     shows your private key. Copy it.
 *  3. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone → Deploy.
 *     Copy the Web app URL (ends in /exec).
 *  4. Open the Zikr app → Settings → paste the URL and the key → Connect.
 *
 * "Anyone" is needed because the app runs outside Google; without the key the script
 * answers nothing and changes nothing. To lock out an old key, run newKey().
 */

const SHEET_ID = '14ccHoXbSM475fzdCCbr-1ItyWgrfV7FIBQbDA5EqwvQ';
function ss_() { return SpreadsheetApp.openById(SHEET_ID); }

function setup() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('SYNC_KEY')) p.setProperty('SYNC_KEY', Utilities.getUuid().replace(/-/g, ''));
  ss_().getName();   // asks for access to the sheet now
  Logger.log('Your private key: ' + p.getProperty('SYNC_KEY'));
}
// Makes a new key; the app must be connected again with it.
function newKey() {
  PropertiesService.getScriptProperties().deleteProperty('SYNC_KEY');
  setup();
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function doGet(e) { return handle_(e && e.parameter || {}); }
function doPost(e) {
  let p = {};
  try { p = JSON.parse(e.postData.contents); } catch (err) { return out_({ error: 'Bad request' }); }
  return handle_(p);
}
function handle_(p) {
  const key = PropertiesService.getScriptProperties().getProperty('SYNC_KEY');
  if (!key) return out_({ error: 'Run setup in the script editor first.' });
  if (!p.key || p.key !== key) return out_({ error: 'Wrong key' });
  try {
    if (p.action === 'load') return out_(api_load());
    if (p.action === 'add') {
      // A batch that already arrived (sent again after a lost reply) is not counted twice.
      const cache = CacheService.getScriptCache(), b = p.batch ? 'b_' + String(p.batch).slice(0, 60) : null;
      if (b && cache.get(b)) { const t = counts_(); return out_({ today: today_(), counts: t.c, week: week_(), repeat: true }); }
      const r = api_add(Array.isArray(p.list) ? p.list : []);
      if (b) cache.put(b, '1', 21600);
      return out_(r);
    }
    if (p.action === 'target') return out_(api_setTarget(p.id, p.n === undefined ? null : p.n));
    return out_({ error: 'Unknown action' });
  } catch (err) {
    return out_({ error: err.message });
  }
}

const LIST_SHEET = 'Zikr';
const LOG_SHEET = 'Zikr Log';

// Days are counted in Dhaka time, whatever time zone the spreadsheet itself is set to.
const TZ = 'Asia/Dhaka';
function tz_() { return TZ; }
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }

function log_() {
  const ss = ss_();
  let sh = ss.getSheetByName(LOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(LOG_SHEET);
    sh.getRange(1, 1, 1, 5).setValues([['Date', '#', 'Zikr', 'Count', 'Rounds']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:A').setNumberFormat('@');
  } else if (String(sh.getRange(1, 5).getValue()).trim() !== 'Rounds') {
    sh.getRange(1, 5).setValue('Rounds').setFontWeight('bold');   // older log without the Rounds column
  }
  return sh;
}

// How many times → { target, stages:[{name, n}] }
function parseTarget_(times, translit, arabic) {
  const s = String(times || '').trim();
  const nums = (s.match(/\d+/g) || []).map(Number);
  if (s.indexOf('/') >= 0 && nums.length > 1) {            // e.g. 33/33/34 with names in the transliteration
    const names = [];
    String(translit).replace(/([^,\d]+?)\s*(\d+)/g, (m, name) => { names.push(name.replace(/^[,\s]+/, '').trim()); return m; });
    return { target: nums.reduce((a, b) => a + b, 0), stages: nums.map((n, i) => ({ name: names[i] || '', n: n })) };
  }
  if (/each/i.test(s) && nums.length) {                    // e.g. the three Quls, 3 each
    const parts = String(arabic).split(' / ');
    const names = String(translit).split(':').pop().split(',').map(x => x.trim());
    const k = Math.max(parts.length, 1);
    return { target: nums[0] * k, stages: Array.from({ length: k }, (_, i) => ({ name: names[i] || '', n: nums[0] })) };
  }
  if (nums.length) return { target: nums[0], stages: [] };
  return { target: 0, stages: [] };                         // "Any": free count
}

function api_load() {
  const sh = ss_().getSheetByName(LIST_SHEET);
  if (!sh) throw new Error('No "' + LIST_SHEET + '" tab in this sheet.');
  const vals = sh.getDataRange().getDisplayValues();
  const head = vals.shift().map(h => String(h).trim().toLowerCase());
  const col = name => head.findIndex(h => h.indexOf(name) === 0);
  const C = { id: col('#'), cat: col('category'), ar: col('arabic'), tr: col('transliteration'), en: col('english'),
    bn: head.findIndex(h => h.indexOf('বাংলা') >= 0), times: col('how many'), when: col('when'), virtue: col('virtue'), src: col('source'), mine: col('my count') };
  const get = (r, k) => C[k] >= 0 ? String(r[C[k]] || '').trim() : '';
  const items = vals.filter(r => get(r, 'ar') || get(r, 'tr')).map(r => {
    const t = parseTarget_(get(r, 'times'), get(r, 'tr'), get(r, 'ar'));
    const mine = get(r, 'mine'), custom = mine !== '' && isFinite(Number(mine)) && Number(mine) >= 0;
    const target = custom ? Math.round(Number(mine)) : t.target;
    return { id: get(r, 'id'), cat: get(r, 'cat') || 'Other', ar: get(r, 'ar'), tr: get(r, 'tr'), en: get(r, 'en'), bn: get(r, 'bn'),
      times: get(r, 'times'), when: get(r, 'when'), virtue: get(r, 'virtue'), src: get(r, 'src'),
      target: target, defTarget: t.target, custom: custom,
      stages: target === t.target ? t.stages : [] };
  });
  const t = counts_();
  return { items: items, today: today_(), counts: t.c, rounds: t.r, week: week_() };
}

// Lifetime taps and finished rounds per zikr, all days added up: { c: {id: count}, r: {id: rounds} }
function counts_() {
  const sh = log_();
  const c = {}, r = {};
  if (sh.getLastRow() < 2) return { c: c, r: r };
  sh.getRange(2, 1, sh.getLastRow() - 1, 5).getDisplayValues().forEach(x => {
    c[x[1]] = (c[x[1]] || 0) + Number(x[3] || 0);
    r[x[1]] = (r[x[1]] || 0) + Number(x[4] || 0);
  });
  return { c: c, r: r };
}

/**
 * Sets your own count for one zikr in the "My count" column.
 * n = number (0 = free count), or null/'' to go back to "How many times".
 */
function api_setTarget(id, n) {
  const sh = ss_().getSheetByName(LIST_SHEET);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim().toLowerCase());
  let col = head.indexOf('my count') + 1;
  if (!col) { col = sh.getLastColumn() + 1; sh.getRange(1, col).setValue('My count').setFontWeight('bold'); }
  const idCol = head.indexOf('#') + 1 || 1;
  const ids = sh.getRange(2, idCol, sh.getLastRow() - 1, 1).getDisplayValues().map(r => String(r[0]).trim());
  const i = ids.indexOf(String(id));
  if (i < 0) throw new Error('Zikr #' + id + ' not found in the sheet.');
  const cell = sh.getRange(i + 2, col);
  if (n === null || n === '' || n === undefined) cell.clearContent();
  else {
    const v = Math.round(Number(n));
    if (!isFinite(v) || v < 0 || v > 100000) throw new Error('Count must be a number from 0 to 100000.');
    cell.setValue(v);
  }
  return api_load();
}

// Total zikr per day for the last 7 days (oldest first).
function week_() {
  const sh = log_();
  const days = [];
  for (let i = 6; i >= 0; i--) days.push(Utilities.formatDate(new Date(Date.now() - i * 86400000), tz_(), 'yyyy-MM-dd'));
  const tot = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 4).getDisplayValues().forEach(r => {
    if (days.indexOf(r[0]) >= 0) tot[r[0]] = (tot[r[0]] || 0) + Number(r[3] || 0);
  });
  return days.map(d => ({ day: d, total: tot[d] || 0 }));
}

/**
 * Adds counted taps. list = [{ id: "3", day: "2026-12-11", n: 12, name: "..." }, ...]
 * One row per date and zikr in Zikr Log; the count (D) is added to that row.
 */
function api_add(list) {
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const sh = log_();
    const n = sh.getLastRow() - 1;
    const rows = n > 0 ? sh.getRange(2, 1, n, 5).getDisplayValues() : [];
    const index = {};
    rows.forEach((r, i) => { index[r[0] + '|' + r[1]] = i + 2; });
    (list || []).forEach(d => {
      const id = String(d.id), day = /^\d{4}-\d{2}-\d{2}$/.test(d.day || '') ? d.day : today_(), k = day + '|' + id;
      const add = Math.round(Number(d.n) || 0);
      if (!add) return;
      if (index[k]) {
        const cell = sh.getRange(index[k], 4);
        cell.setValue(Math.max(0, Number(cell.getValue() || 0) + add));
      } else if (add > 0) {
        sh.appendRow([day, id, String(d.name || '').slice(0, 60), add, 0]);
        index[k] = sh.getLastRow();
      }
    });
  } finally { lock.releaseLock(); }
  const t = counts_();
  return { today: today_(), counts: t.c, week: week_() };
}

