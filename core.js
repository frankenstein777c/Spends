/* Money logic only: no page access, so it can be tested on its own. Amounts are stored in rupees. */
'use strict';
const NEEDS = ['Groceries', 'Transport', 'Rent', 'Grooming', 'Bills'];
const WANTS = ['Eating out', 'Shopping', 'Fun'];
const CATS = [...NEEDS, ...WANTS];
const COLORS = { Groceries: '#4AD8C0', Transport: '#6FD0E8', Rent: '#EF7F8F', Grooming: '#C68F56', Bills: '#9AA6EC', 'Eating out': '#FF9A4F', Shopping: '#FF7AB0', Fun: '#F2C36B' };
const WEIGHT = { Groceries: 0.5, Transport: 0.2, Grooming: 0.1, Bills: 0.2, 'Eating out': 0.5, Shopping: 0.3, Fun: 0.2 };
const TAGS = ['work', 'friends', 'adelaide', 'monthly'];

function split(money, rent) {
  const out = {};
  CATS.forEach((c) => {
    const pool = NEEDS.includes(c) ? Math.max(0, money * 0.5 - rent) : money * 0.3;
    out[c] = c === 'Rent' ? rent : Math.floor(pool * WEIGHT[c] / 10) * 10;
  });
  return out;
}
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const ym = (s) => s.slice(0, 7);
const daysIn = (m) => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
const addMonths = (m, k) => iso(new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + k, 1)).slice(0, 7);
const sum = (list) => list.reduce((a, e) => a + e.n, 0);

function fresh() {
  return { v: 1, entries: [], budgets: {}, bills: [],
    loan: { total: 0, disbursed: 0, rate: 0, premium: 0, paidMonths: 0, moratorium: 24, log: [], skip: '' },
    set: { theme: 'dark', tint: 'green', cur: 'INR', rate: 59.9, rateSrc: 'auto', rateDate: '', rateAt: 0, lastBackup: 0 } };
}
/* A month uses the newest budget saved in or before it. */
function budgetFor(db, m) {
  const keys = Object.keys(db.budgets).filter((k) => k <= m).sort();
  return keys.length ? db.budgets[keys[keys.length - 1]] : null;
}
/* Everything about one month. Emergency (loan) spends never touch the budget. */
function monthStats(db, m) {
  const b = budgetFor(db, m);
  const own = db.entries.filter((e) => ym(e.date) === m && !e.loan);
  const spent = {}; CATS.forEach((c) => { spent[c] = sum(own.filter((e) => e.cat === c)); });
  const limits = b ? b.limits : null;
  const total = b ? CATS.reduce((a, c) => a + limits[c], 0) : 0;
  const used = sum(own);
  const saving = b ? b.money - CATS.reduce((a, c) => a + Math.max(limits[c], spent[c]), 0) : 0;
  const surplus = b ? CATS.reduce((a, c) => a + Math.max(0, limits[c] - spent[c]), 0) : 0;
  return { b, spent, total, used, saving, surplus };
}
/* Finished months that have a budget and at least one entry. */
function surplusHistory(db, now) {
  const months = [...new Set(db.entries.map((e) => ym(e.date)))].filter((m) => m < now && budgetFor(db, m)).sort().reverse();
  return months.map((m) => ({ m, amount: monthStats(db, m).surplus, fromLoan: budgetFor(db, m).fromLoan }));
}
function loanStats(db) {
  const l = db.loan, emergencies = db.entries.filter((e) => e.loan);
  const used = sum(l.log) + sum(emergencies);
  const monthInt = l.disbursed * l.rate / 1200;
  return { emergencies, used, left: l.total - used, monthInt, gap: Math.max(0, monthInt - l.premium),
    owedEnd: Math.max(0, l.disbursed + monthInt * l.moratorium - l.premium * l.moratorium), undisbursed: Math.max(0, l.total - l.disbursed) };
}
/* Recurring bills. A bill is settled for a month once an expense carries its id, or it is skipped. */
const billAmount = (db, b) => (b.aud ? b.aud * db.set.rate : b.n);
const billPaid = (db, b, m) => db.entries.some((e) => e.bill === b.id && ym(e.date) === m);
function dueBills(db, m) {
  return db.bills.filter((b) => !b.skip.includes(m) && !billPaid(db, b, m)).sort((a, b) => a.day - b.day);
}
/* Ask once a month, only when the budget says the money comes from the loan. */
function checkInDue(db, m) {
  const b = budgetFor(db, m);
  return !!(db.loan.total && b && b.fromLoan && b.money > 0 && db.loan.skip !== m && !db.loan.log.some((e) => e.type === 'Living money' && ym(e.date) === m));
}
/* Days in a row with at least one entry, ending today or yesterday. */
function streak(db, today) {
  const days = new Set(db.entries.map((e) => e.date));
  const d = new Date(today + 'T12:00:00');
  if (!days.has(iso(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(iso(d))) { n += 1; d.setDate(d.getDate() - 1); }
  return n;
}
function backupDue(db, nowMs) { return db.entries.length > 0 && nowMs - db.set.lastBackup > 7 * 864e5; }
/* Accept a backup only if its shape is right; unknown fields are dropped to defaults. */
function restore(text) {
  const d = JSON.parse(text), f = fresh();
  if (!d || d.v !== 1 || !Array.isArray(d.entries) || !d.loan || !Array.isArray(d.loan.log)) throw new Error('not a Spend backup');
  const num = (x) => (Number.isFinite(+x) ? +x : 0);
  const day = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x);
  f.entries = d.entries.filter((e) => e && day(e.date) && CATS.includes(e.cat) && num(e.n) > 0).map((e, i) => ({ id: String(e.id || 'r' + i), date: e.date, cat: e.cat, n: num(e.n), aud: num(e.aud), note: String(e.note || ''), tags: (Array.isArray(e.tags) ? e.tags : []).filter((t) => TAGS.includes(t)), loan: !!e.loan, bill: String(e.bill || '') }));
  f.bills = (Array.isArray(d.bills) ? d.bills : []).filter((b) => b && CATS.includes(b.cat) && num(b.n) > 0).map((b, i) => ({ id: String(b.id || 'b' + i), name: String(b.name || b.cat), cat: b.cat, n: num(b.n), aud: num(b.aud), day: Math.min(31, Math.max(1, Math.round(num(b.day)) || 1)), skip: (Array.isArray(b.skip) ? b.skip : []).filter((m) => /^\d{4}-\d{2}$/.test(m)) }));
  Object.entries(d.budgets || {}).forEach(([m, b]) => {
    if (!/^\d{4}-\d{2}$/.test(m) || !b || !b.limits) return;
    const limits = {}; CATS.forEach((c) => { limits[c] = num(b.limits[c]); });
    f.budgets[m] = { money: num(b.money), limits, fromLoan: !!b.fromLoan };
  });
  ['total', 'disbursed', 'rate', 'premium', 'paidMonths', 'moratorium'].forEach((k) => { f.loan[k] = num(d.loan[k]); });
  f.loan.log = d.loan.log.filter((e) => e && day(e.date) && num(e.n) > 0).map((e, i) => ({ id: String(e.id || 'l' + i), date: e.date, type: ['Tuition', 'Rent', 'Living money'].includes(e.type) ? e.type : 'Living money', n: num(e.n), aud: num(e.aud) }));
  f.loan.skip = String(d.loan.skip || '');
  const s = d.set || {};
  f.set.theme = s.theme === 'light' ? 'light' : 'dark';
  f.set.tint = /^[\w-]+$/.test(s.tint) ? s.tint : 'green';
  f.set.cur = s.cur === 'AUD' ? 'AUD' : 'INR';
  f.set.rate = num(s.rate) > 0 ? num(s.rate) : f.set.rate;
  f.set.rateSrc = s.rateSrc === 'manual' ? 'manual' : 'auto';
  f.set.rateDate = String(s.rateDate || '');
  f.set.lastBackup = num(s.lastBackup);
  f.set.rateAt = num(s.rateAt);
  return f;
}
if (typeof module !== 'undefined') module.exports = { CATS, split, fresh, budgetFor, monthStats, surplusHistory, loanStats, streak, dueBills, billAmount, billPaid, checkInDue, backupDue, restore, addMonths, iso };
