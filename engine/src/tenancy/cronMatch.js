// تطبیق عبارت cron ۵ (یا ۶ بخشی؛ ثانیه نادیده) با «دقیقه‌ی جاری» در منطقه‌ی زمانی دلخواه. خالص و بدون وابستگی.
// معنای dom/dow مثل cron کلاسیک: اگر هر دو محدود باشند «یا» (OR)، وگرنه «و». dow: ۰ و ۷ = یکشنبه.
'use strict';

const NAMES = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12, sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const RANGES = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];

function num(tok) {
  const t = String(tok).toLowerCase();
  if (t in NAMES) return NAMES[t];
  if (!/^\d+$/.test(t)) throw new Error(`مقدار نامعتبر: ${tok}`);
  return Number(t);
}

// مجموعه‌ی مقادیر مجاز یک فیلد؛ خطا ⇒ throw
function expandField(field, [lo, hi]) {
  const out = new Set();
  for (const part of String(field).split(',')) {
    const [range, stepRaw] = part.split('/');
    const step = stepRaw === undefined ? 1 : num(stepRaw);
    if (!Number.isInteger(step) || step < 1) throw new Error('step نامعتبر');
    let from; let to;
    if (range === '*') { from = lo; to = hi; } else if (range.includes('-')) { [from, to] = range.split('-').map(num); } else { from = num(range); to = stepRaw === undefined ? from : hi; }
    if (from < lo || to > hi || from > to) throw new Error(`خارج از بازه: ${part}`);
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out;
}

function parse(expr) {
  const f = String(expr || '').trim().split(/\s+/);
  const five = f.length === 6 ? f.slice(1) : f;
  if (five.length !== 5) throw new Error('cron باید ۵ بخش داشته باشد.');
  const sets = five.map((x, i) => expandField(x, RANGES[i]));
  if (sets[4].has(7)) sets[4].add(0);
  return { sets, domStar: five[2] === '*', dowStar: five[4] === '*' };
}

// parts: { minute, hour, dom, month, dow(0=یکشنبه) }
function matches(expr, parts) {
  const { sets, domStar, dowStar } = parse(expr);
  if (!sets[0].has(parts.minute) || !sets[1].has(parts.hour) || !sets[3].has(parts.month)) return false;
  const domOk = sets[2].has(parts.dom); const dowOk = sets[4].has(parts.dow);
  return !domStar && !dowStar ? (domOk || dowOk) : (domOk && dowOk);
}

const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
function partsInTz(date, timeZone) {
  let tz = timeZone;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch (_) { tz = 'Asia/Tehran'; }
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { minute: Number(p.minute), hour: Number(p.hour) % 24, dom: Number(p.day), month: Number(p.month), dow: WEEKDAY[p.weekday] };
}

function isValid(expr) { try { parse(expr); return true; } catch (_) { return false; } }

module.exports = { matches, partsInTz, isValid, parse };
