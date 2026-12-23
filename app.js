'use strict';
const KEY = 'spend.v1';
const keep = createKeep({
  key: KEY, parse: restore, fresh, onError: (m) => toast(m),
  hasData: (d) => !!(d.entries.length || d.bills.length || d.loan.total || Object.keys(d.budgets).length)
});
let db = keep.load();
let ui = { screen: 'home', back: 'home', period: 'Month', fc: 'All', ft: 'All', run: false, pct: false, edit: null, draft: null, plan: null, loanType: 'Tuition', bill: null, billsBack: 'home' };
let toastTimer = null, lastScreen = '';

const save = () => keep.save(db);
const today = () => iso(new Date());
const nowMonth = () => ym(today());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const unit = () => (db.set.cur === 'AUD' ? db.set.rate : 1);
const sym = () => (db.set.cur === 'AUD' ? 'A$' : '₹');
function fmt(n) {
  const aud = db.set.cur === 'AUD', v = Math.abs(n) / unit(), dp = aud && v < 100 && Math.abs(v - Math.round(v)) > 0.004 ? 2 : 0;
  return (n <= -0.5 ? '−' : '') + sym() + v.toLocaleString(aud ? 'en-AU' : 'en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
const inr = (n) => (n <= -0.5 ? '−' : '') + '₹' + Math.round(Math.abs(n)).toLocaleString('en-IN');
const inAud = (n) => '≈ ' + (n <= -0.5 ? '−' : '') + 'A$' + Math.round(Math.abs(n) / db.set.rate).toLocaleString('en-AU');
const both = (n) => `${inr(n)}<span class="m" style="display:block;color:inherit;opacity:.8">${inAud(n)}</span>`;
const money = (e) => (e.aud && db.set.cur === 'AUD' ? 'A$' + e.aud.toLocaleString('en-AU') : fmt(e.n));
const field = (n) => (n ? String(Math.round(n / unit() * 100) / 100) : '');
const parse = (s) => Math.max(0, parseFloat(String(s).replace(/[^0-9.]/g, '')) || 0);
const dayLabel = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const monthName = (m) => new Date(m + '-15T12:00:00').toLocaleDateString('en-GB', { month: 'long' });
const monthShort = (m) => monthName(m).slice(0, 3);

function toast(msg) {
  document.getElementById('toast')?.remove();
  const t = document.createElement('div'); t.id = 'toast'; t.className = 'pop'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.getElementById('app').appendChild(t);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), 2600);
}
function go(screen) {
  document.getElementById('toast')?.remove();
  if (screen === 'add') ui.draft = { amount: '', cat: ui.draft?.cat || 'Groceries', tags: [], note: '', loan: false, date: today() }, ui.edit = null;
  if (screen === 'plan') { const b = budgetFor(db, nowMonth()); ui.plan = { mode: 'salary', amount: b ? b.money : 0, rent: b ? b.limits.Rent : 0, months: 12, adjust: {}, fromLoan: b ? b.fromLoan : true }; }
  ui.screen = screen; render();
}

/* ---------- pieces ---------- */
const btn = (a, label, cls = '', arg = '', extra = '') => `<button type="button" class="${cls}" data-a="${a}" data-v="${esc(arg)}" ${extra}>${label}</button>`;
const bar = (v, lim, color) => `<div class="track"><i class="bar" style="width:${Math.min(100, v / Math.max(1, lim) * 100)}%${color ? ';background:' + color : ''}"></i></div>`;
const head = (title, backTo) => `<div class="h" style="justify-content:flex-start">${btn('go', 'Back', 'soft', backTo)}<div class="t">${title}</div></div>`;
const loanTag = (on) => (on ? '<span class="tag">Loan</span>' : '');
function row(e, inLoan) {
  const red = e.loan;
  return `<div class="card" style="padding:8px 8px 8px 12px;display:flex;align-items:center;gap:8px${red ? ';border-color:var(--red)' : ''}">
    <button type="button" data-a="edit" data-v="${esc(e.id)}" aria-label="Edit expense" style="flex:1;min-width:0;display:flex;align-items:center;gap:10px;text-align:left;min-height:44px">
      <span style="width:32px;height:32px;border-radius:11px;background:${COLORS[e.cat]};flex:none"></span>
      <span style="flex:1;min-width:0"><span class="b" style="display:block;font-size:14px">${esc(e.note || e.cat)}</span><span class="m" style="display:block">${dayLabel(e.date)} · ${e.cat}${e.tags.map((t) => ' · #' + t).join('')}</span>${red ? '<span class="red b" style="font-size:12px">Emergency · from loan</span>' : ''}</span>
      <span class="b ${red ? 'red' : ''}" style="text-align:right">${inLoan === true ? both(e.n) : money(e)}</span></button>
    <button type="button" data-a="flip" data-v="${esc(e.id)}" aria-label="${red ? 'Remove from loan' : 'Log in loan as emergency'}" style="width:44px;height:44px;border-radius:14px;flex:none;font-size:11px;font-weight:800;background:${red ? 'var(--red)' : 'var(--soft)'};color:${red ? 'var(--card)' : 'var(--mute)'}">Loan</button></div>`;
}
const newest = (list) => [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.id < b.id ? 1 : -1)));

/* ---------- screens ---------- */
const SCREENS = {
  home() {
    const m = nowMonth(), s = monthStats(db, m), now = new Date();
    const daysLeft = daysIn(m) - now.getDate() + 1, left = Math.max(0, s.total - s.used), pct = s.total ? Math.round(s.used / s.total * 100) : 0;
    const l = loanStats(db), n = streak(db, today()), prev = surplusHistory(db, m)[0];
    const due = dueBills(db, m), held = sum(due.map((b) => ({ n: billAmount(db, b) }))), free = Math.max(0, left - held);
    let h = `<div class="h"><div><div class="m">${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div><div class="t">Hi Arshaan</div></div>
      <div style="display:flex;gap:6px;align-items:center">${n ? `<div class="card b" style="padding:8px 12px;font-size:13px">${n}-day streak</div>` : ''}${btn('cur', sym(), 'sq b', '', 'aria-label="Switch currency"')}</div></div>`;
    if (!s.b) h += `<div class="hero rise"><div class="t">Start with your monthly money</div><div style="font-size:14px;font-weight:700;margin:6px 0 14px">The app splits it 50/30/20 and works out what you can spend each day.</div>${btn('go', 'Set my budget', 'card b pad', 'plan', 'style="color:var(--ink)"')}</div>`;
    else h += `<div class="hero rise" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div style="min-width:0"><div class="b" style="font-size:13px">Safe to spend today</div><div class="big">${fmt(free / daysLeft)}</div><div class="b" style="font-size:13px">${fmt(free)} free for ${daysLeft} day${daysLeft > 1 ? 's' : ''}</div>${held ? `<div style="font-size:12px;font-weight:700">${held > left ? 'Bills are ' + fmt(held - left) + ' more than what is left' : fmt(held) + ' set aside for bills'}</div>` : ''}</div>
      <svg width="90" height="90" viewBox="0 0 40 40" role="img" aria-label="${pct}% of budget used" style="flex:none"><circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" stroke-width="5" opacity=".18"/><circle class="ring" cx="20" cy="20" r="16" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.min(100, pct)} 100" transform="rotate(-90 20 20)"/><text x="20" y="23" text-anchor="middle" fill="currentColor" font-size="8" font-weight="800">${pct}%</text></svg></div>`;
    if (backupDue(db, Date.now())) h += `<div class="card pad h"><div><div class="b" style="font-size:14px">Weekly backup due</div><div class="m">Save a copy to iCloud Drive</div></div>${btn('backup', 'Back up', 'cta')}</div>`;
    if (checkInDue(db, m)) h += `<div class="card pad rise"><div class="b">${monthName(m)} loan check-in</div><div class="m">Take this month’s living money off your loan? Skip if you already recorded it.</div>
      <div style="margin:8px 0">${btn('checkIn', 'Record ' + inr(s.b.money), 'cta', '', 'style="width:100%"')}</div><div class="g2">${btn('checkOther', 'Other amount', 'soft')}${btn('checkSkip', 'Skip this month', 'soft')}</div></div>`;
    if (s.b || db.bills.length) h += `<button type="button" class="card pad h" data-a="bills" data-v="home" style="text-align:left"><div><div class="b">Recurring bills</div><div class="m">${!db.bills.length ? 'Add rent, phone, subscriptions' : due.length ? due.length + ' to pay · next: ' + esc(due[0].name) + ', ' + dueText(due[0]) : 'All paid for ' + monthName(m)}</div></div><span class="b" style="font-size:13px;flex:none;white-space:nowrap">${held ? fmt(held) + ' ' : ''}›</span></button>`;
    if (db.loan.total) h += `<button type="button" class="card pad" data-a="loan" data-v="home" style="text-align:left"><div class="h b"><span>Education loan</span><span>${inr(l.left)} left</span></div>${bar(l.used, db.loan.total)}<div class="h m"><span>${inr(l.used)} used of ${inr(db.loan.total)}</span><span>${inAud(l.left)} left</span></div></button>`;
    if (s.b) {
      [['Needs', NEEDS, '50%'], ['Wants', WANTS, '30%']].forEach(([name, list, p]) => {
        const lim = list.reduce((a, c) => a + s.b.limits[c], 0), v = list.reduce((a, c) => a + s.spent[c], 0);
        h += `<button type="button" class="card pad rise" data-a="go" data-v="budgets" style="text-align:left"><div class="h b"><span>${name} · ${p}</span><span style="font-size:13px">${lim - v >= 0 ? fmt(lim - v) + ' left' : fmt(v - lim) + ' over'}</span></div>${bar(v, lim)}<div class="m">${fmt(v)} of ${fmt(lim)}</div></button>`;
      });
      h += `<div class="card pad"><div class="h b"><span>Savings</span><span>${fmt(s.saving)}</span></div><div class="m">On track for ${s.b.money ? Math.round(s.saving / s.b.money * 100) : 0}% of ${fmt(s.b.money)}. Overspending lowers this.</div>${prev ? `<div class="b" style="font-size:12px">+ ${fmt(prev.amount)} surplus from ${monthName(prev.m)}</div>` : ''}</div>`;
    }
    const latest = newest(db.entries).slice(0, 3);
    h += `<div class="b">Latest</div>` + (latest.length ? latest.map((e) => row(e)).join('') : `<div class="card pad m">Nothing yet. Tap + to add your first expense.</div>`);
    return h;
  },

  add() {
    const d = ui.draft, raw = parse(d.amount), s = monthStats(db, ym(d.date));
    const old = ui.edit ? db.entries.find((e) => e.id === ui.edit) : null;
    const already = old && !old.loan && old.cat === d.cat && ym(old.date) === ym(d.date) ? old.n : 0;
    const hint = d.loan ? 'Comes from the loan, not your budget' : raw && s.b ? (() => { const r = s.b.limits[d.cat] - s.spent[d.cat] + already - raw * unit(); return r >= 0 ? fmt(r) + ' will be left in ' + d.cat : d.cat + ' will be ' + fmt(-r) + ' over'; })() : 'Amount, category, save';
    return `<div class="h"><div class="t">${old ? 'Edit expense' : 'New expense'}</div>${btn('cur', 'Currency ' + sym(), 'soft')}</div>
      <div style="text-align:center"><div class="big">${sym()}${esc(d.amount || '0')}</div><div class="m">${hint}</div></div>
      <div class="g4">${(db.set.cur === 'AUD' ? [5, 10, 20, 50] : [50, 100, 200, 500]).map((n) => btn('quick', sym() + n, 'card b', n, 'style="min-height:44px;font-size:13px"')).join('')}</div>
      <div class="g4">${CATS.map((c) => btn('cat', c, d.cat === c ? 'on' : 'card', c, 'style="min-height:44px;border-radius:14px;font-size:12px;font-weight:800;padding:0 4px"')).join('')}</div>
      <div style="display:flex;gap:6px">${TAGS.map((t) => btn('tag', '#' + t, d.tags.includes(t) ? 'on' : '', t, 'style="flex:1 1 auto;min-height:44px;border-radius:22px;font-size:12px;border:1px dashed var(--mute);padding:0 4px"')).join('')}</div>
      <div class="g3">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map((k) => btn('key', k, 'card', k, 'style="min-height:46px;font-size:20px;font-weight:700"')).join('')}</div>
      <div style="display:flex;gap:8px"><input class="in" id="note" maxlength="40" placeholder="What was it for?" aria-label="What was it for" value="${esc(d.note)}" style="flex:1">${btn('em', 'Emergency · loan', '', '', `aria-pressed="${d.loan}" style="min-height:48px;padding:0 10px;border-radius:14px;border:1px solid var(--red);font-size:12px;font-weight:800;background:${d.loan ? 'var(--red)' : 'var(--card)'};color:${d.loan ? 'var(--card)' : 'var(--red)'}"`)}</div>
      ${btn('saveEntry', old ? 'Save changes' : 'Save expense', 'cta')}
      <label class="h m">Date<input class="in" type="date" id="date" value="${d.date}" max="${today()}" style="width:auto"></label>
      ${old ? btn('delEntry', 'Delete expense', 'card pad b red') : ''}`;
  },

  list() {
    const m = nowMonth(), t = today();
    const weekStart = (() => { const d = new Date(); d.setDate(d.getDate() - 6); return iso(d); })();
    const months = [5, 4, 3, 2, 1, 0].map((k) => addMonths(m, -k));
    const inPeriod = (e) => (ui.period === 'Week' ? e.date >= weekStart && e.date <= t : ui.period === 'Month' ? ym(e.date) === m : ym(e.date) >= months[0]);
    const list = db.entries.filter((e) => inPeriod(e) && (ui.ft === 'All' || e.tags.includes(ui.ft)) && (ui.fc === 'All' || e.cat === ui.fc));
    let cols;
    if (ui.period === 'Week') cols = [6, 5, 4, 3, 2, 1, 0].map((k) => { const d = new Date(); d.setDate(d.getDate() - k); return { label: String(d.getDate()), v: sum(list.filter((e) => e.date === iso(d))) }; });
    else if (ui.period === 'Month') cols = [[1, 7], [8, 14], [15, 21], [22, daysIn(m)]].map(([a, b]) => ({ label: a + '–' + b, v: sum(list.filter((e) => +e.date.slice(8) >= a && +e.date.slice(8) <= b)) }));
    else cols = months.map((x) => ({ label: monthShort(x), v: sum(list.filter((e) => ym(e.date) === x)) }));
    if (ui.run) { let r = 0; cols = cols.map((c) => ({ label: c.label, v: (r += c.v) })); }
    const max = Math.max(1, ...cols.map((c) => c.v)), all = sum(list);
    const present = CATS.filter((c) => ui.fc === 'All' || ui.fc === c);
    let at = 0;
    const stops = present.map((c) => { const from = at; at += all ? sum(list.filter((e) => e.cat === c)) / all * 100 : 0; return `${COLORS[c]} ${from}% ${at}%`; });
    const short = (n) => { const v = n / unit(); return v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : String(Math.round(v)); };
    const lim = (c) => (ui.period === 'Week' ? (budgetFor(db, m)?.limits[c] || 0) * 7 / daysIn(m) : ui.period === 'Month' ? budgetFor(db, m)?.limits[c] || 0 : months.reduce((a, x) => a + (budgetFor(db, x)?.limits[c] || 0), 0));
    const chip = (a, v, label, cur) => btn(a, label, 'chip' + (cur === v ? ' on' : ''), v);
    return `<div class="t">Activity</div>
      <div class="card seg">${['Week', 'Month', '6 months'].map((p) => btn('period', p, ui.period === p ? 'on' : '', p)).join('')}</div>
      <div class="row">${['All', ...CATS].map((c) => chip('fc', c, c, ui.fc)).join('')}</div>
      <div class="row">${['All', ...TAGS].map((x) => chip('ft', x, x === 'All' ? 'All tags' : '#' + x, ui.ft)).join('')}</div>
      <div class="card pad"><div class="h"><div><div class="m">${ui.period === 'Week' ? 'Last 7 days' : ui.period === 'Month' ? monthName(m) + ' so far' : monthName(months[0]) + ' to ' + monthName(m)}</div><div style="font-size:28px;font-weight:800">${fmt(all)}</div></div>${btn('run', ui.run ? 'Running total' : 'Per period', 'soft')}</div>
        <div style="display:flex;align-items:flex-end;gap:8px;height:150px;margin-top:8px">${cols.map((c) => `<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px"><div style="font-size:10px;color:var(--mute)">${c.v ? short(c.v) : '0'}</div><div class="col" style="width:100%;height:${Math.max(3, Math.round(c.v / max * 105))}px;border-radius:8px 8px 3px 3px;background:var(--acc)"></div><div style="font-size:11px;font-weight:700">${c.label}</div></div>`).join('')}</div></div>
      <div class="card pad"><div class="h"><div class="b">By category</div>${btn('pct', ui.pct ? 'Showing %' : 'Showing ' + sym(), 'soft')}</div>
        <div style="display:flex;gap:16px;align-items:center;margin-top:8px"><div role="img" aria-label="Donut chart of spending by category" style="width:120px;height:120px;border-radius:50%;flex:none;background:${all ? `conic-gradient(${stops.join(',')})` : 'var(--soft)'};-webkit-mask:radial-gradient(circle,transparent 36px,#000 37px);mask:radial-gradient(circle,transparent 36px,#000 37px)"></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:8px">${present.map((c) => { const v = sum(list.filter((e) => e.cat === c)); return `<div style="display:flex;align-items:center;gap:8px;font-size:13px"><span style="width:10px;height:10px;border-radius:3px;background:${COLORS[c]}"></span><span style="flex:1">${c}</span><b>${ui.pct ? Math.round(all ? v / all * 100 : 0) + '%' : fmt(v)}</b></div>`; }).join('')}</div></div></div>
      <div class="card pad"><div class="b">Spent against budget</div>${present.map((c) => { const v = sum(db.entries.filter((e) => inPeriod(e) && !e.loan && e.cat === c)); return `<div style="margin-top:10px"><div class="h" style="font-size:12px"><b>${c}</b><span style="color:var(--mute)">${fmt(v)} of ${fmt(lim(c))}</span></div>${bar(v, lim(c), COLORS[c])}</div>`; }).join('')}<div class="m">Budgets are scaled to the period and ignore the tag filter and loan spends.</div></div>
      <div class="b">Entries (${list.length})</div>${newest(list).slice(0, 100).map((e) => row(e)).join('')}`;
  },

  budgets() {
    const m = nowMonth(), s = monthStats(db, m);
    if (!s.b) return `<div class="t">Budgets</div><div class="card pad m">No budget yet.</div>${btn('go', 'Plan my 50/30/20', 'cta', 'plan')}`;
    const item = (c) => { const left = s.b.limits[c] - s.spent[c]; return `<div class="card pad"><div style="display:flex;align-items:center;gap:8px"><div style="flex:1"><div class="b">${c}</div><div class="m">${left >= 0 ? fmt(left) + ' left' : fmt(-left) + ' over'}</div></div>${btn('limit', '−', 'sq', c + '|-1', `aria-label="Lower ${c}"`)}<div class="b" style="width:74px;text-align:center">${fmt(s.b.limits[c])}</div>${btn('limit', '+', 'sq', c + '|1', `aria-label="Raise ${c}"`)}</div>${bar(s.spent[c], s.b.limits[c], COLORS[c])}</div>`; };
    const hist = surplusHistory(db, m);
    return `<div class="t">Budgets</div>
      <div class="hero rise"><div class="h"><div class="b" style="font-size:13px">${monthName(m)} budget for needs and wants</div>${loanTag(s.b.fromLoan)}</div><div class="big">${fmt(s.total)}</div></div>
      ${btn('go', 'Plan my 50/30/20', 'cta', 'plan')}
      ${btn('bills', 'Recurring bills ›', 'card pad b', 'budgets', 'style="text-align:left"')}
      <div class="b">Needs · 50%</div>${NEEDS.map(item).join('')}<div class="b">Wants · 30%</div>${WANTS.map(item).join('')}
      <div class="card pad"><div class="h b"><span>Savings this month</span><span>${fmt(s.saving)}</span></div><div class="m">Unspent so far: ${fmt(s.surplus)}. It moves to surplus on 1 ${monthName(addMonths(m, 1))}.</div></div>
      <div class="card pad"><div class="h b"><span>Surplus in savings</span><span>${fmt(hist.reduce((a, x) => a + x.amount, 0))}</span></div>${hist.length ? hist.map((x) => `<div class="h" style="margin-top:10px;font-size:13px"><span style="flex:1">Surplus from ${monthName(x.m)} ${x.m.slice(0, 4)}</span>${loanTag(x.fromLoan)}<b>${fmt(x.amount)}</b></div>`).join('') : '<div class="m">Your first surplus appears when this month ends.</div>'}</div>`;
  },

  plan() {
    const p = ui.plan, per = p.mode === 'pot' ? Math.floor(p.amount / p.months) : p.amount, base = split(per, p.rent);
    const val = (c) => Math.max(0, base[c] + (p.adjust[c] || 0));
    const saving = per - CATS.reduce((a, c) => a + val(c), 0);
    const group = (list) => list.reduce((a, c) => a + val(c), 0);
    const line = (c) => `<div class="card" style="padding:10px 14px;display:flex;align-items:center;gap:8px"><span style="width:8px;height:36px;border-radius:4px;background:${COLORS[c]}"></span><div class="b" style="flex:1;font-size:14px">${c}</div>${btn('adj', '−', 'sq', c + '|-1', `aria-label="Less ${c}"`)}<div class="b" style="width:74px;text-align:center">${fmt(val(c))}</div>${btn('adj', '+', 'sq', c + '|1', `aria-label="More ${c}"`)}</div>`;
    const share = (v) => (per ? Math.round(v / per * 100) : 0) + '%';
    return `${head('Plan my money', 'budgets')}
      <div class="card seg">${[['salary', 'Monthly money'], ['pot', 'Lump sum']].map(([id, n]) => btn('pmode', n, p.mode === id ? 'on' : '', id)).join('')}</div>
      <div class="b">Where does this money come from?</div>
      <div class="card seg">${[['1', 'My loan'], ['0', 'Salary or other']].map(([v, n]) => btn('fromLoan', n, p.fromLoan === (v === '1') ? 'on' : '', v)).join('')}</div>
      <div class="m">This only adds a “Loan” label. Your numbers stay the same.</div>
      <label class="card pad"><span class="m">${p.mode === 'pot' ? 'Lump sum you have to live on' : 'Money you get each month'} (${sym()})</span><input class="in" data-f="plan.amount" inputmode="decimal" value="${field(p.amount)}" placeholder="0"></label>
      ${p.mode === 'pot' ? `<div class="card pad h"><div class="b">Must last ${p.months} months</div><div style="display:flex;gap:6px">${btn('months', '−', 'sq', -1, 'aria-label="Fewer months"')}${btn('months', '+', 'sq', 1, 'aria-label="More months"')}</div></div>` : ''}
      <label class="card pad"><span class="m">Rent from your monthly money, not loan rent (${sym()})</span><input class="in" data-f="plan.rent" inputmode="decimal" value="${field(p.rent)}" placeholder="0"><span class="m">${p.rent > per * 0.5 ? 'Rent alone is above your 50% for needs.' : p.rent ? 'Rent comes out of needs first.' : 'Left empty, so its share goes to your other needs.'}</span></label>
      <div class="h b"><span>Needs · 50%</span><span>${fmt(group(NEEDS))} · ${share(group(NEEDS))}</span></div>${NEEDS.map(line).join('')}
      <div class="h b"><span>Wants · 30%</span><span>${fmt(group(WANTS))} · ${share(group(WANTS))}</span></div>${WANTS.map(line).join('')}
      <div class="m">50/30/20 is from Elizabeth Warren and Amelia Warren Tyagi. The split inside each group is an estimate.</div>
      <div class="hero"><div class="b" style="font-size:13px">Savings each month (target 20%, floor 10%)</div><div class="big">${fmt(saving)}</div><div class="b" style="font-size:12px">${saving < 0 ? 'You have planned more than you have.' : per ? share(saving) + ' of ' + fmt(per) : 'Enter an amount above'}</div></div>
      ${btn('usePlan', !per || saving < 0 ? 'Fix the plan first' : 'Use this budget from ' + monthName(nowMonth()), 'cta')}`;
  },

  loan() {
    const L = db.loan, l = loanStats(db);
    const input = (label, f, v) => `<label class="card" style="padding:10px 12px;display:block"><span class="m">${label}</span><input class="in" data-f="loan.${f}" inputmode="decimal" value="${v}" placeholder="0"></label>`;
    const tile = (name, v, red) => `<div class="card" style="padding:10px;text-align:center"><div class="m">${name}</div><div class="b ${red ? 'red' : ''}" style="font-size:14px">${both(v)}</div></div>`;
    const by = (t) => sum(L.log.filter((e) => e.type === t));
    return `${head('Education loan', ui.back)}
      <div class="hero"><div class="b" style="font-size:13px">Remaining</div><div class="big" style="font-size:34px">${inr(l.left)}</div><div class="b" style="font-size:18px">${inAud(l.left)}</div><div class="b" style="font-size:12px;margin-top:6px">${inr(l.used)} used of ${inr(L.total)} · A$1 = ₹${db.set.rate}</div></div>
      <div class="g2">${input('Sanctioned (₹)', 'total', L.total || '')}${input('Disbursed (₹)', 'disbursed', L.disbursed || '')}${input('Interest % a year', 'rate', L.rate || '')}${input('Paid each month (₹)', 'premium', L.premium || '')}${input('Moratorium, months', 'moratorium', L.moratorium || '')}${input('Months paid', 'paidMonths', L.paidMonths || '')}</div>
      <div class="card pad"><div class="m">Estimated owed when the moratorium ends</div><div style="font-size:28px;font-weight:800">${inr(l.owedEnd)}</div><div class="b">${inAud(l.owedEnd)}</div><div class="m">Interest is ${inr(l.monthInt)} a month. Your payment leaves ${inr(l.gap)} unpaid. Paid so far: ${inr(L.premium * L.paidMonths)}. Not yet disbursed: ${inr(l.undisbursed)}. Simple interest, no further disbursals; your lender’s figure will differ.</div></div>
      <div class="g2">${tile('Tuition', by('Tuition'))}${tile('Rent', by('Rent'))}${tile('Living money', by('Living money'))}${tile('Emergency', sum(l.emergencies), true)}</div>
      <div class="b red">Emergency use · from your budget</div>
      ${l.emergencies.length ? newest(l.emergencies).map((e) => row(e, true)).join('') : '<div class="m">None logged.</div>'}
      <div class="b">Record a payment</div>
      <div class="card seg">${['Tuition', 'Rent', 'Living money'].map((t) => btn('loanType', t, ui.loanType === t ? 'on' : '', t)).join('')}</div>
      <div style="display:flex;gap:8px"><input class="in" id="loanAmt" inputmode="decimal" placeholder="Amount (₹)" aria-label="Amount paid"><input class="in" type="date" id="loanDate" value="${today()}" max="${today()}" aria-label="Date paid" style="width:150px">${btn('addLoan', 'Add', 'cta')}</div>
      ${newest(L.log).map((e) => `<div class="card" style="padding:8px 8px 8px 14px;display:flex;align-items:center;gap:8px"><div style="flex:1"><div class="b" style="font-size:14px">${e.type}</div><div class="m">${dayLabel(e.date)} ${e.date.slice(0, 4)}</div></div><b style="text-align:right">${both(e.n)}</b>${btn('delLoan', '×', 'sq', e.id, 'aria-label="Remove payment"')}</div>`).join('')}`;
  },

  settings() {
    const S = db.set, l = loanStats(db);
    return `<div class="h"><div class="t">Settings</div>${btn('go', '?', 'card b', 'guide', 'aria-label="How to save: guidelines" style="width:48px;height:48px;border-radius:50%;font-size:22px"')}</div>
      <button type="button" class="card h b" data-a="loan" data-v="settings" style="min-height:56px;padding:0 16px"><span>Education loan</span><span style="font-size:13px">${db.loan.total ? inr(l.left) + ' left' : 'Set up'} ›</span></button>
      <button type="button" class="card h b" data-a="go" data-v="themes" style="min-height:56px;padding:0 16px"><span>Themes</span><span style="display:flex;align-items:center;gap:8px;font-size:13px">${S.theme === 'light' ? 'Light' : tintName()}<span style="width:22px;height:22px;border-radius:50%;background:var(--hero)"></span>›</span></button>
      <div class="b">Currency</div><div class="card pad" style="display:flex;flex-direction:column;gap:10px">
        <div class="seg">${[['INR', '₹ INR'], ['AUD', 'A$ AUD']].map(([id, n]) => btn('setCur', n, S.cur === id ? 'on' : '', id)).join('')}</div>
        <label class="h b"><span style="white-space:nowrap">A$1 = ₹</span><input class="in" data-f="set.rate" inputmode="decimal" value="${S.rate}"></label>
        ${btn('fetch', 'Fetch today’s rate', 'soft')}
        <div class="m">${S.rateSrc === 'manual' ? 'Your own rate. Tap fetch to go back to automatic.' : S.rateDate ? 'European Central Bank rate for ' + dayLabel(S.rateDate) + '.' : 'Starting estimate. Fetches when online.'}</div></div>
      <button type="button" class="card h b" data-a="go" data-v="backup" style="min-height:56px;padding:0 16px"><span>Backup &amp; restore</span><span style="font-size:13px;flex:none">${backupDue(db, Date.now()) ? 'Back up now' : S.lastBackup ? 'Saved ' + dayLabel(iso(new Date(S.lastBackup))) : 'No backup yet'} ›</span></button>
      ${btn('erase', 'Erase everything on this phone', 'card pad b red')}`;
  },

  backup() {
    const last = db.set.lastBackup;
    return `${head('Backup & restore', 'settings')}
      <div class="card pad m">${keep.status()}</div>
      <div class="b">Back up</div>
      <div class="m">${last ? 'Last backup ' + dayLabel(iso(new Date(last))) + '.' : 'No backup yet.'}${backupDue(db, Date.now()) ? ' Make one now.' : ''} On iPhone choose “Save to Files”, then iCloud Drive.</div>
      ${btn('backup', 'Save backup file', 'cta')}${btn('copyBackup', 'Copy as text', 'soft')}
      <div class="b">Restore</div>
      <div class="m">Restoring replaces everything in the app.</div>
      <label class="soft" style="display:flex;align-items:center;justify-content:center;cursor:pointer">Choose backup file<input type="file" id="restore" accept=".json,application/json" hidden></label>
      <textarea id="restoreText" class="in" rows="4" placeholder="Or paste backup text here" style="padding:10px 12px;flex:none"></textarea>
      ${btn('restoreText', 'Restore from text', 'soft')}`;
  },

  themes() {
    const S = db.set;
    return `${head('Themes', 'settings')}
      <div class="card seg">${[['dark', 'Dark'], ['light', 'Light']].map(([id, n]) => btn('theme', n, S.theme === id ? 'on' : '', id)).join('')}</div>
      <div class="m">${S.theme === 'light' ? 'Picking a colour switches to dark mode.' : 'Now using ' + tintName() + '.'}</div>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">${TINTS.map(([id, name, a, b]) => {
        const on = S.theme === 'dark' && S.tint === id;
        return btn('tint', `<span style="display:block;width:100%;height:56px;border-radius:14px;background:linear-gradient(135deg,${a},${b})"></span><span style="display:block;font-size:11px;font-weight:800;margin-top:6px">${esc(name)}</span>`, 'card', id, `aria-pressed="${on}" style="padding:8px;border:2px solid ${on ? 'var(--ink)' : 'var(--line)'}"`);
      }).join('')}</div>`;
  },

  bills() {
    const m = nowMonth(), due = dueBills(db, m), done = db.bills.filter((b) => !due.includes(b));
    const info = (b) => `<button type="button" data-a="billEdit" data-v="${esc(b.id)}" aria-label="Edit ${esc(b.name)}" style="flex:1;min-width:0;text-align:left;min-height:44px"><div class="b">${esc(b.name)}</div><div class="m">${b.cat} · ${fmt(billAmount(db, b))}</div></button>`;
    return head('Recurring bills', ui.billsBack)
      + btn('billEdit', 'Add a bill', 'cta', '')
      + (due.length ? `<div class="b">To pay in ${monthName(m)}</div>` + due.map((b) => `<div class="card pad"><div class="h">${info(b)}<span class="m">${dueText(b)}</span></div><div class="g2" style="margin-top:8px">${btn('billPay', 'Paid', 'cta', b.id)}${btn('billSkip', 'Skip month', 'soft', b.id)}</div></div>`).join('') : '')
      + (done.length ? '<div class="b">Settled this month</div>' + done.map((b) => `<div class="card pad h">${info(b)}${billPaid(db, b, m) ? '<span class="b">Paid ✓</span>' : btn('billSkip', 'Undo skip', 'soft', b.id)}</div>`).join('') : '')
      + (db.bills.length ? '' : '<div class="card pad m">Money for unpaid bills is set aside before your daily figure is worked out.</div>')
      + '<div class="m">Paid adds an expense dated today. If your loan pays a bill directly, record it under Education loan and skip it here.</div>';
  },

  billForm() {
    const f = ui.bill;
    const field_ = (id, label, value, extra) => `<label class="card pad" style="display:block"><div class="m">${label}</div><input class="in" id="${id}" value="${esc(value)}" ${extra}></label>`;
    return head(f.id ? 'Edit bill' : 'New bill', 'bills')
      + field_('billName', 'Name', f.name, 'maxlength="30" placeholder="Rent"')
      + field_('billAmount', 'Amount each month (' + sym() + ')', f.amount, 'inputmode="decimal" placeholder="0"')
      + field_('billDay', 'Due on day of month (1–31)', f.day, 'inputmode="numeric"')
      + '<div class="b">Category</div><div style="display:flex;flex-wrap:wrap;gap:8px">' + CATS.map((c) => btn('billCat', c, 'chip' + (f.cat === c ? ' on' : ''), c)).join('') + '</div>'
      + btn('billSave', 'Save bill', 'cta')
      + (f.id ? btn('billDelete', 'Delete bill', 'soft') : '');
  },

  guide() {
    const card = ([t, body]) => `<div class="card pad rise"><b>${t}</b><div style="font-size:13px;line-height:1.5;margin-top:4px">${body}</div></div>`;
    return head('How to save', 'settings')
      + '<div class="t">Saving, in general</div>' + SAVING.map(card).join('')
      + '<div class="t">How to do 50/30/20</div>' + STEPS.map(card).join('')
      + '<div class="m">The method is from Elizabeth Warren and Amelia Warren Tyagi.</div>'
      + '<div class="t">Naval Ravikant on money</div>'
      + '<div class="hero"><div style="font-size:22px;font-weight:800">“Seek wealth, not money or status.”</div><div class="b" style="font-size:12px;margin-top:8px">Naval Ravikant</div></div>'
      + '<div class="b">More of his ideas, in our words</div>' + NAVAL.map(card).join('')
      + '<a class="card pad b" href="https://nav.al/seek-wealth" target="_blank" rel="noopener" style="color:var(--ink);text-align:center">Read Naval in his own words ›</a>'
      + '<div class="m">General guidance, not personal financial advice.</div>';
  }
};

const nth = (d) => d + (d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th');
const dueText = (b) => { const day = Math.min(b.day, daysIn(nowMonth())), now = new Date().getDate(); return day < now ? 'overdue since ' + nth(day) : day === now ? 'due today' : 'due ' + nth(day); };
const tintName = () => (TINTS.find((t) => t[0] === db.set.tint) || TINTS[0])[1];

function render() {
  const app = document.getElementById('app'), view = document.getElementById('view'), S = db.set;
  const same = lastScreen === ui.screen, keep = same ? view.scrollTop : 0;
  const rows = same ? [...view.querySelectorAll('.row')].map((r) => r.scrollLeft) : [];
  app.className = `app ${S.theme} t-${S.tint}${same ? ' still' : ''}`;
  view.innerHTML = SCREENS[ui.screen]();
  view.scrollTop = keep;
  view.querySelectorAll('.row').forEach((r, i) => { r.scrollLeft = rows[i] || 0; });
  lastScreen = ui.screen;
  const tab = ui.screen === 'plan' ? 'budgets' : ui.screen === 'guide' || ui.screen === 'themes' || ui.screen === 'backup' ? 'settings' : ui.screen === 'loan' ? ui.back : ui.screen === 'bills' || ui.screen === 'billForm' ? ui.billsBack : ui.screen;
  const t = (id, label) => btn('go', label, '', id, `style="min-height:48px;color:${tab === id ? 'var(--ink)' : 'var(--mute)'}"`);
  document.getElementById('nav').innerHTML = t('home', 'Home') + t('list', 'Activity') + btn('go', '+', '', 'add', 'aria-label="Add expense" style="justify-self:center;width:60px;height:60px;border-radius:22px;background:var(--acc);color:var(--accink);font-size:30px"') + t('budgets', 'Budgets') + t('settings', 'Settings');
  const bg = S.theme === 'light' ? '#FFFFFF' : '#070C08';
  document.body.style.background = document.documentElement.style.background = bg;
}

/* ---------- actions ---------- */
const commit = (msg) => { if (save()) { render(); if (msg) toast(msg); } };
const ACTIONS = {
  go: (v) => go(v),
  loan: (v) => { ui.back = v; go('loan'); },
  cur: () => { db.set.cur = db.set.cur === 'INR' ? 'AUD' : 'INR'; if (ui.draft) ui.draft.amount = ''; commit(); },
  setCur: (v) => { db.set.cur = v; commit(); },
  quick: (v) => { ui.draft.amount = v; render(); },
  cat: (v) => { ui.draft.cat = v; render(); },
  tag: (v) => { const t = ui.draft.tags; ui.draft.tags = t.includes(v) ? t.filter((x) => x !== v) : [...t, v]; render(); },
  em: () => { ui.draft.loan = !ui.draft.loan; render(); },
  key: (k) => { let a = ui.draft.amount; if (k === '⌫') a = a.slice(0, -1); else if (k === '.') { if (!a.includes('.')) a = (a || '0') + '.'; } else if (a.length < 9 && !/\.\d\d$/.test(a)) a += k; ui.draft.amount = a; render(); },
  saveEntry: () => {
    const d = ui.draft, raw = parse(d.amount);
    if (!raw) return toast('Enter an amount first');
    const old = db.entries.find((e) => e.id === ui.edit);
    const unchanged = old && d.amount === d.original;
    const e = { id: old ? old.id : uid(), date: d.date || today(), cat: d.cat, n: unchanged ? old.n : raw * unit(), aud: unchanged ? old.aud : db.set.cur === 'AUD' ? raw : 0, note: d.note.trim(), tags: d.tags, loan: d.loan, bill: old?.bill || '' };
    db.entries = old ? db.entries.map((x) => (x.id === e.id ? e : x)) : [...db.entries, e];
    ui.edit = null; ui.screen = 'home';
    commit(sym() + raw + (e.loan ? ' logged in the loan as emergency use' : old ? ' updated' : ' saved to ' + e.cat));
  },
  edit: (id) => {
    const e = db.entries.find((x) => x.id === id); if (!e) return;
    const amount = db.set.cur === 'AUD' && e.aud ? String(e.aud) : field(e.n);
    ui.edit = id; ui.draft = { amount, original: amount, cat: e.cat, tags: [...e.tags], note: e.note, loan: e.loan, date: e.date }; ui.screen = 'add'; render();
  },
  delEntry: () => { if (!confirm('Delete this expense? This cannot be undone.')) return; db.entries = db.entries.filter((x) => x.id !== ui.edit); ui.edit = null; ui.screen = 'home'; commit('Deleted'); },
  flip: (id) => { const e = db.entries.find((x) => x.id === id); if (!e) return; e.loan = !e.loan; commit(e.loan ? 'Logged in the loan as emergency use' : 'Moved back to your budget'); },
  period: (v) => { ui.period = v; lastScreen = ''; render(); },
  fc: (v) => { ui.fc = v; render(); }, ft: (v) => { ui.ft = v; render(); },
  run: () => { ui.run = !ui.run; render(); }, pct: () => { ui.pct = !ui.pct; render(); },
  limit: (v) => {
    const [c, dir] = v.split('|'), m = nowMonth(), b = budgetFor(db, m), step = db.set.cur === 'AUD' ? 10 * db.set.rate : 500;
    db.budgets[m] = { ...b, limits: { ...b.limits, [c]: Math.max(0, b.limits[c] + Number(dir) * step) } }; commit();
  },
  pmode: (v) => { ui.plan.mode = v; ui.plan.adjust = {}; render(); },
  fromLoan: (v) => { ui.plan.fromLoan = v === '1'; render(); },
  months: (v) => { ui.plan.months = Math.max(1, ui.plan.months + Number(v)); ui.plan.adjust = {}; render(); },
  adj: (v) => {
    const [c, dir] = v.split('|'), p = ui.plan, per = p.mode === 'pot' ? Math.floor(p.amount / p.months) : p.amount;
    const step = db.set.cur === 'AUD' ? 10 * db.set.rate : per >= 40000 ? 500 : 100;
    p.adjust[c] = Math.max(-split(per, p.rent)[c], (p.adjust[c] || 0) + Number(dir) * step); render();
  },
  usePlan: () => {
    const p = ui.plan, per = p.mode === 'pot' ? Math.floor(p.amount / p.months) : p.amount, base = split(per, p.rent), limits = {};
    CATS.forEach((c) => { limits[c] = Math.max(0, base[c] + (p.adjust[c] || 0)); });
    if (!per || per < CATS.reduce((a, c) => a + limits[c], 0)) return toast('Fix the plan first');
    db.budgets[nowMonth()] = { money: per, limits, fromLoan: p.fromLoan }; ui.screen = 'budgets'; commit('Budget set');
  },
  loanType: (v) => { const a = document.getElementById('loanAmt').value; ui.loanType = v; render(); document.getElementById('loanAmt').value = a; },
  addLoan: () => {
    const raw = parse(document.getElementById('loanAmt').value);
    if (!raw) return toast('Enter the amount paid');
    db.loan.log.push({ id: uid(), date: document.getElementById('loanDate').value || today(), type: ui.loanType, n: raw, aud: 0 });
    commit('Payment recorded');
  },
  delLoan: (id) => { if (!confirm('Remove this payment?')) return; db.loan.log = db.loan.log.filter((e) => e.id !== id); commit('Removed'); },
  bills: (v) => { ui.billsBack = v; go('bills'); },
  billEdit: (id) => {
    const b = db.bills.find((x) => x.id === id);
    ui.bill = b ? { id: b.id, name: b.name, cat: b.cat, day: String(b.day), amount: db.set.cur === 'AUD' && b.aud ? String(b.aud) : String(field(billAmount(db, b))) } : { id: '', name: '', cat: 'Rent', day: '1', amount: '' };
    ui.bill.original = ui.bill.amount; go('billForm');
  },
  billCat: (v) => { ui.bill.cat = v; render(); },
  billSave: () => {
    const f = ui.bill, raw = parse(f.amount), day = Math.round(parse(f.day));
    if (!raw) return toast('Enter the amount');
    if (!(day >= 1 && day <= 31)) return toast('Day must be 1 to 31');
    const old = db.bills.find((b) => b.id === f.id), unchanged = old && f.amount === f.original;
    const b = { id: old ? old.id : uid(), name: f.name.trim() || f.cat, cat: f.cat, day, n: unchanged ? old.n : raw * unit(), aud: unchanged ? old.aud : db.set.cur === 'AUD' ? raw : 0, skip: old ? old.skip : [] };
    db.bills = old ? db.bills.map((x) => (x.id === b.id ? b : x)) : [...db.bills, b];
    ui.screen = 'bills'; commit('Bill saved');
  },
  billDelete: () => { if (!confirm('Delete this bill? Expenses already paid stay.')) return; db.bills = db.bills.filter((b) => b.id !== ui.bill.id); ui.screen = 'bills'; commit('Bill deleted'); },
  billPay: (id) => {
    const b = db.bills.find((x) => x.id === id), m = nowMonth(); if (!b || billPaid(db, b, m)) return;
    db.entries.push({ id: uid(), date: today(), cat: b.cat, n: billAmount(db, b), aud: b.aud, note: b.name, tags: ['monthly'], loan: false, bill: b.id });
    commit(b.name + ' paid and added');
  },
  billSkip: (id) => { const b = db.bills.find((x) => x.id === id), m = nowMonth(); if (!b) return; b.skip = b.skip.includes(m) ? b.skip.filter((x) => x !== m) : [...b.skip, m]; commit(); },
  checkIn: () => {
    const m = nowMonth(); if (!checkInDue(db, m)) return;
    db.loan.log.push({ id: uid(), date: today(), type: 'Living money', n: budgetFor(db, m).money, aud: 0 });
    commit('Taken off your loan. Undo it under Education loan.');
  },
  checkOther: () => { ui.loanType = 'Living money'; ui.back = 'home'; go('loan'); },
  checkSkip: () => { db.loan.skip = nowMonth(); commit(); },
  theme: (v) => { db.set.theme = v; commit(); }, tint: (v) => { db.set.tint = v; db.set.theme = 'dark'; commit(); },
  fetch: () => fetchRate(true),
  backup: () => backup(),
  copyBackup: () => copyBackup(),
  restoreText: () => { const t = document.getElementById('restoreText').value.trim(); if (!t) return toast('Paste the backup text first'); restoreFrom(t); },
  erase: () => { if (!confirm('Erase every expense, budget and loan figure on this phone?') || !confirm('This cannot be undone. Erase?')) return; db = fresh(); commit('Erased'); }
};

async function fetchRate(asked) {
  try {
    const r = await fetch('https://api.frankfurter.dev/v1/latest?base=AUD&symbols=INR', { cache: 'no-store' });
    const j = await r.json(), v = j?.rates?.INR;
    if (!(v > 0)) throw new Error('no rate');
    Object.assign(db.set, { rate: v, rateSrc: 'auto', rateDate: j.date, rateAt: Date.now() });
    save(); if (ui.screen === 'settings' || ui.screen === 'home') render(); if (asked) toast('A$1 = ₹' + v);
  } catch (e) { if (asked) toast('Could not fetch. Kept ₹' + db.set.rate); }
}

/* Marks the backup time first so the copy carries it; puts it back if the person cancels. */
async function handOver(send, done) {
  const before = db.set.lastBackup;
  db.set.lastBackup = Date.now();
  try { await send(JSON.stringify(db)); commit(done); }
  catch (e) { db.set.lastBackup = before; if (e.name !== 'AbortError') toast('Backup failed'); }
}
const backup = () => handOver((t) => keep.shareFile(t, 'spend-backup-' + today() + '.json'), 'Backup handed over. Check it is in iCloud Drive.');
const copyBackup = () => handOver((t) => keep.copyText(t), 'Backup copied. Paste it into Notes.');
function restoreFrom(text) {
  try {
    const next = restore(text);
    if (!confirm('Replace what is on this phone with this backup (' + next.entries.length + ' expenses)?')) return;
    db = next; commit('Restored');
  } catch (e) { toast('That is not a My Spends backup'); }
}

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-a]');
  if (el) ACTIONS[el.dataset.a](el.dataset.v);
});
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'note') ui.draft.note = ev.target.value;
  const key = { billName: 'name', billAmount: 'amount', billDay: 'day' }[ev.target.id];
  if (key) ui.bill[key] = ev.target.value;
});
document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.id === 'date') { ui.draft.date = el.value || today(); render(); return; }
  if (el.id === 'restore') {
    const f = el.files[0]; if (!f) return;
    f.text().then(restoreFrom).catch(() => toast('Could not read that file'));
    el.value = '';
    return;
  }
  const path = el.dataset.f; if (!path) return;
  const [where, key] = path.split('.'), v = parse(el.value);
  if (where === 'plan') { ui.plan[key] = v * unit(); ui.plan.adjust = {}; setTimeout(render, 150); return; }
  if (where === 'set') { if (v > 0) Object.assign(db.set, { rate: v, rateSrc: 'manual' }); }
  else db.loan[key] = v;
  save(); setTimeout(render, 150);
});

render();
if (db.set.rateSrc === 'auto' && Date.now() - db.set.rateAt > 12 * 3600e3) fetchRate(false);
document.addEventListener('visibilitychange', () => { if (!document.hidden && ui.screen === 'home') render(); });
keep.recover(() => db).then((found) => { if (found) { db = found; save(); render(); toast('Restored your data from the saved copy'); } });
keep.protect().then(() => { if (ui.screen === 'backup') render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
