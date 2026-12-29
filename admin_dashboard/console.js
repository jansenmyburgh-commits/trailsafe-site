// TrailSafe owner console (wf-14). One page: signs the owner in (Touch ID, wf-34; or the email code, then an authenticator code) and talks
// to the owner-api server function with that sign-in. Nothing secret is in this file: the database's master key lives only on the server.
// Never inside another site's page (GitHub Pages cannot send the X-Frame-Options header, so the page checks for itself).
if (window.top !== window.self) window.top.location = window.location
const SUPABASE_URL = 'https://qpezqayqbghujlwjgemu.supabase.co'
const SUPABASE_KEY = 'sb_publishable_sbcMyfC8UcLTJ0g-i2vduw_RGy7CiEp'
// The sign-in lives in sessionStorage: it dies with the tab, so no computer keeps a standing owner session (members' phones keep theirs, SE-1).
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'trailsafe-owner', storage: window.sessionStorage, experimental: { passkey: true } } })
try { localStorage.removeItem('trailsafe-owner') } catch { /* an older visit's session, no longer used */ }

const TURNSTILE_SITE_KEY = '0x4AAAAAAFvFaEQHEPuX1Iu7'   // public by design
const $ = (s) => document.querySelector(s)
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const when = (iso) => { if (!iso) return ''; const d = new Date(iso); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) }
// wf-35 (NAMES-MOBILE-1): +27825550142 shown as 082 555 0142; WhatsApp and mail links with a ready message from the owner.
const localMobile = (m) => (m && /^\+27\d{9}$/.test(m) ? '0' + m.slice(3, 5) + ' ' + m.slice(5, 8) + ' ' + m.slice(8) : '')
const waLink = (m, text) => `https://wa.me/${String(m).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
const hiddenEmail = (e) => /privaterelay\.appleid\.com$/i.test(e || '')
const slugOf = (n) => n.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500) }

// ---------- talking to the server ----------
async function api(action, args = {}) {
  const { data: s } = await sb.auth.getSession()
  const token = s.session?.access_token
  if (!token) throw new Error('sign_in')
  const res = await fetch(`${SUPABASE_URL}/functions/v1/owner-api`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, apikey: SUPABASE_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ action, ...args }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || String(res.status))
  return j
}
const say = (e) => ({ sign_in: 'Please sign in again.', two_step: 'The authenticator code is needed.', not_owner: 'This account is not the owner account.',
  touch_off: 'Touch ID sign-in is off.',
  'unknown community': 'There’s no sponsor sheet for a demo or test community — only a real one.',
  already_handled: 'Already handled — someone decided on this request first.' }[e.message] || e.message)

// ---------- confirm box (wf-14: every change names who and what, and says it is recorded) ----------
function confirmBox({ title, text, verb, danger = false, extra = '', reason = false }) {
  return new Promise((ok) => {
    const m = $('#modal')
    m.innerHTML = `<div class="box"><h2>${esc(title)}</h2><p>${esc(text)}</p>${extra}${reason ? '<label for="why">Reason (required)</label><textarea id="why" rows="2" maxlength="300" style="width:100%" placeholder="e.g. I know them from parkrun"></textarea>' : ''}<p class="muted">This is recorded in the audit trail.</p>
      <div class="row"><button class="btn ${danger ? 'warn' : 'go'}" id="yes"${reason ? ' disabled' : ''}>${esc(verb)}</button><button class="btn" id="no">Cancel</button></div></div>`
    m.hidden = false
    const done = (v) => { m.hidden = true; m.innerHTML = ''; ok(v) }
    if (reason) { const w = $('#why'); w.oninput = () => { $('#yes').disabled = w.value.trim().length < 3 }; w.focus() }
    // VOUCH-1 (wf-43 P): with a reason, the answer is the reason text (or false)
    $('#yes').onclick = () => done(reason ? $('#why').value.trim() : true); $('#no').onclick = () => done(false)
  })
}


// ---------- the bot check (Cloudflare Turnstile): Supabase now asks for it when an email code is requested ----------
let captchaLoad = null
// The box appears right under the sign-in button (a slot with room), never off in a corner (owner, 2 Nov 2026).
function captchaToken(slotSel = '#cap') {
  captchaLoad = captchaLoad || new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.onload = ok; s.onerror = no; document.head.appendChild(s) })
  return captchaLoad.then(() => new Promise((ok, no) => {
    const slot = document.querySelector(slotSel)
    const box = slot ? slot.querySelector('[data-widget]') : document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:fixed;left:0;right:0;bottom:24px;display:flex;justify-content:center;z-index:60' }))
    const hint = slot ? slot.querySelector('[data-hint]') : null
    box.style.minHeight = '65px'
    if (hint) { hint.hidden = false; hint.textContent = 'Checking that you’re a person…' }
    let id; const gone = () => { try { window.turnstile.remove(id) } catch {} box.style.minHeight = ''; if (hint) hint.hidden = true; if (!slot) box.remove() }
    id = window.turnstile.render(box, { sitekey: TURNSTILE_SITE_KEY, appearance: 'interaction-only', retry: 'auto',
      'before-interactive-callback': () => { if (hint) { hint.hidden = false; hint.textContent = 'Please tick the box to continue.' } if (slot) slot.scrollIntoView({ block: 'center', behavior: 'smooth' }) },
      callback: (t) => { gone(); ok(t) } })
    setTimeout(() => { gone(); no(new Error('captcha')) }, 120000)
  }))
}

// ---------- sign in: email code, then authenticator code ----------
function loginShell(inner) {
  $('#app').innerHTML = `<div class="login"><h1>TrailSafe owner console</h1><div class="panel">${inner}</div></div>`
}
// wf-34: B (Touch ID first, the email step underneath as the backup), C (Touch ID didn't finish: the error line), D (Touch ID switched off).
const capSlot = (id) => `<div id="${id}" style="margin-top:10px;text-align:center"><p data-hint hidden style="font-weight:600"></p><div data-widget style="display:flex;justify-content:center"></div></div>`
function showEmailStep(msg = '', mode = 'touch') {
  const touch = mode === 'touch' && !!window.PublicKeyCredential
  const top = mode === 'off'
    ? `<div class="badmsg">Touch ID sign-in is off.</div><p style="margin-top:10px">A Touch ID key that wasn’t added from this console was found on the owner account, so no Touch ID key is accepted. Sign in with the email code and your authenticator, then remove the key you don’t recognise under Touch ID. We’ve emailed you.</p></div><div class="panel">`
    : touch ? `<p>Sign in with Touch ID on this Mac.</p><div class="row" style="margin-top:14px"><button class="btn go" id="touch">Sign in with Touch ID</button></div>${capSlot('tcap')}<div class="err" id="te"></div></div><div class="panel">` : ''
  loginShell(`${top}<p>${touch ? 'Or sign in with the email code and your authenticator app.' : 'Sign in with the owner email. We send a 6-digit code to it.'}</p><label for="em">Email</label><input id="em" type="email" autocomplete="username"${touch ? '' : ' autofocus'}>
    <div class="row" style="margin-top:14px"><button class="btn${touch ? '' : ' go'}" id="send">Send code</button></div>${capSlot('cap')}<div class="err" id="e">${esc(msg)}</div>`)
  if (touch) $('#touch').onclick = async () => {
    $('#touch').disabled = true; $('#te').textContent = ''
    const didnt = () => { $('#te').textContent = 'Touch ID sign-in didn’t finish. Try again, or use the email code below.'; $('#touch').disabled = false }
    let t; try { t = await captchaToken('#tcap') } catch { $('#te').textContent = 'The bot check did not pass. If you use a VPN, switch it off for a moment and try again.'; $('#touch').disabled = false; return }
    const { error } = await sb.auth.signInWithPasskey({ options: { captchaToken: t } })
    if (error) return didnt()
    start()
  }
  $('#send').onclick = async () => {
    const email = $('#em').value.trim().toLowerCase()
    if (!email) return
    $('#send').disabled = true
    let captchaToken_; try { captchaToken_ = await captchaToken() } catch { $('#e').textContent = 'The bot check did not pass. If you use a VPN, switch it off for a moment and try again.'; $('#send').disabled = false; return }
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, captchaToken: captchaToken_ } })   // the owner account exists; this page creates none
    if (error) { $('#e').textContent = error.message; $('#send').disabled = false; return }
    showCodeStep(email)
  }
}
function showCodeStep(email, msg = '') {
  loginShell(`<p>We sent a 6-digit code to <b>${esc(email)}</b>.</p><label for="cd">Email code</label><input id="cd" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" autofocus>
    <div class="row" style="margin-top:14px"><button class="btn go" id="ok">Continue</button><button class="btn" id="back">Use another email</button></div><div class="err" id="e">${esc(msg)}</div>`)
  $('#back').onclick = () => showEmailStep()
  $('#ok').onclick = async () => {
    const token = $('#cd').value.trim()
    const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' })
    if (error) { $('#e').textContent = 'That code did not work. Try again.'; return }
    start()
  }
}
async function showAuthenticatorStep() {
  const { data: f } = await sb.auth.mfa.listFactors()
  const verified = (f?.totp ?? []).find((x) => x.status === 'verified')
  if (verified) {
    loginShell(`<p>Enter the 6-digit code from your authenticator app.</p><label for="tc">Authenticator code</label><input id="tc" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" autofocus>
      <div class="row" style="margin-top:14px"><button class="btn go" id="ok">Sign in</button></div><div class="err" id="e"></div>`)
    $('#ok').onclick = async () => {
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: verified.id, code: $('#tc').value.trim() })
      if (error) { $('#e').textContent = 'That code did not work. Try again.'; return }
      start()
    }
    return
  }
  for (const x of f?.all ?? []) if (x.factor_type === 'totp' && x.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: x.id })   // an unfinished set-up from before
  const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'TrailSafe owner' })
  if (error) return showEmailStep(error.message)
  loginShell(`<p><b>One-time set-up.</b> Scan this with an authenticator app (Google Authenticator, Authy, 1Password…), then enter the 6-digit code it shows.</p>
    <div class="qr"><img alt="QR code" src="${esc(data.totp.qr_code)}"></div><p class="muted">Or type this key in: <span class="secret">${esc(data.totp.secret)}</span></p>
    <label for="tc">Authenticator code</label><input id="tc" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code">
    <div class="row" style="margin-top:14px"><button class="btn go" id="ok">Finish set-up</button></div><div class="err" id="e"></div>`)
  $('#ok').onclick = async () => {
    const { error: e2 } = await sb.auth.mfa.challengeAndVerify({ factorId: data.id, code: $('#tc').value.trim() })
    if (e2) { $('#e').textContent = 'That code did not work. Try again.'; return }
    start()
  }
}

// A Touch ID (passkey) sign-in: the token lists how the person signed in (amr). The server makes the real decision (owner-api).
function viaTouch(session) {
  try { const c = JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return (c.amr || []).some((m) => /passkey|webauthn/i.test(String(m.method ?? m))) } catch { return false }
}

// ---------- the console ----------
let me = null, counts = { requests: 0, feedback: 0, problems: 0, matches: 0, coffee: 0 }
async function start() {
  const { data: s } = await sb.auth.getSession()
  if (!s.session) return showEmailStep()
  if (!viaTouch(s.session)) {
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel()
    if (aal?.currentLevel !== 'aal2') return showAuthenticatorStep()
  }
  try { me = (await api('whoami')).email } catch (e) { await sb.auth.signOut({ scope: 'local' }); return e.message === 'touch_off' ? showEmailStep('', 'off') : showEmailStep(say(e)) }
  route()
  void refreshCounts()
}
// The red numbers in the menu: on every page, when you come back to this window, and every 2 minutes while it is in front.
let countRun = 0
async function refreshCounts() {
  const run = ++countRun                                              // an older answer that comes in late is ignored
  try {
    const [r, f, pr, am, co] = await Promise.all([api('group_requests'), api('from_members'), api('problems'), api('admin_matches'), api('coffee_leads')])
    if (run !== countRun) return
    counts = { requests: r.data.filter(needsYou).length, feedback: f.data.filter((x) => x.status === 'new').length, problems: pr.data.filter((x) => x.status === 'new').length, matches: am.data.matches.length, coffee: co.data.length }
    paintCounts()
  } catch { /* the counts are a nicety */ }
}
const COUNT_OF = { requests: 'requests', 'admin-matches': 'matches', feedback: 'feedback', problems: 'problems', coffee: 'coffee' }
function paintCounts() {                                            // only the numbers: whatever is open or half typed on the page stays as it is
  const n = { ...counts, total: Object.values(counts).reduce((a, b) => a + b, 0) }
  document.querySelectorAll('[data-count]').forEach((s) => { const v = n[s.dataset.count]; s.textContent = v || ''; s.hidden = !v })
}
document.addEventListener('visibilitychange', () => { if (me && !document.hidden) void refreshCounts() })
setInterval(() => { if (me && !document.hidden) void refreshCounts() }, 120000)
const NAV = [['communities', 'Communities'], ['growth', 'Growth'], ['out-now', 'Out now'], ['people', 'People'], ['alerts', 'Alert log'], ['health', 'Health'], ['requests', 'Group requests'], ['admin-matches', 'Admin matches'], ['feedback', 'From members'], ['problems', 'Problems'], ['audit', 'Audit trail'], ['trail-areas', 'Trail areas'], ['coffee', 'Coffee'], ['costs', 'Costs'], ['messages', 'Messages'], ['system-map', 'System map'], ['touch-id', 'Touch ID']]
function shell(active, inner) {
  const badge = (k) => (COUNT_OF[k] ? ` <span class="count" data-count="${COUNT_OF[k]}" hidden></span>` : '')
  // wf-71: on a phone the menu folds into a top bar (the page's name and a Menu button with the total of the red counts)
  const here = (NAV.find(([k]) => k === active) || [, ''])[1]
  $('#app').innerHTML = `<div class="layout"><nav><div class="bar"><div><div class="brand">TrailSafe</div><div class="sub">Owner console</div></div>
    <button id="menu" class="menu" aria-expanded="false">${esc(here) || 'Menu'} <span class="count" data-count="total" hidden></span> <span aria-hidden="true">▾</span></button></div>
    <div class="links">${NAV.map(([k, l]) => `<a href="#/${k}" class="${k === active ? 'on' : ''}">${l}${badge(k)}</a>`).join('')}
    <div class="who">${esc(me)}<br><button id="signout">Sign out</button></div></div></nav><main>${inner}</main></div>`
  paintCounts()
  $('#signout').onclick = async () => { me = null; await sb.auth.signOut({ scope: 'local' }); showEmailStep() }
  document.querySelectorAll('.links a').forEach((a) => (a.onclick = () => { if (a.getAttribute('href') === location.hash) route() }))   // the page you are on: read it again
  $('#menu').onclick = () => { const n = $('nav'); n.classList.toggle('open'); $('#menu').setAttribute('aria-expanded', n.classList.contains('open')) }
}
async function guard(fn) { try { await fn() } catch (e) { if (['sign_in', 'two_step', 'touch_off'].includes(e.message)) return start(); toast(say(e)) } }

// wf-71: on a phone each table row becomes a card, every cell with its column name in front (from the table's heading row)
function labelCells(root = document) {
  root.querySelectorAll('table').forEach((t) => {
    const heads = [...(t.querySelector('tr') || { children: [] }).children].filter((c) => c.tagName === 'TH').map((c) => c.textContent.trim())
    if (!heads.length) return
    t.querySelectorAll('tr').forEach((tr) => { let i = 0; [...tr.children].forEach((td) => { if (td.tagName === 'TD' && td.colSpan === 1 && heads[i]) td.dataset.label = heads[i]; i += td.colSpan || 1 }) })
  })
}
new MutationObserver(() => labelCells()).observe(document.getElementById('app'), { childList: true, subtree: true })
window.addEventListener('hashchange', () => me && route())
function route() {
  const h = location.hash.replace(/^#\/?/, '')
  const [p, a, b] = h.split('?')[0].split('/')
  const q = new URLSearchParams(h.split('?')[1] || '')
  guard(async () => {
    if (!p || p === 'communities') return viewCommunities()
    if (p === 'community' && a === 'new') return viewCreate(q.get('from'))
    if (p === 'community' && b === 'edit') return viewEdit(a)
    if (p === 'community' && b === 'sponsor') return viewSponsorSheet(a)
    if (p === 'community' && b === 'waiting') return viewWaiting(a)
    if (p === 'community') return viewCommunity(a)
    if (p === 'out-now') return viewOutNow(a)
    if (p === 'people') return viewPeople()
    if (p === 'requests') return viewRequests()
    if (p === 'request') return viewRequest(a)
    if (p === 'group-ready') return viewGroupReady()
    if (p === 'admin-matches') return viewAdminMatches()
    if (p === 'feedback') return viewFeedback(q.get('f') || 'all')
    if (p === 'report') return viewReport(a)
    if (p === 'problems') return viewProblems()
    if (p === 'alerts') return viewAlerts()
    if (p === 'growth') return viewGrowth(q.get('v'))
    if (p === 'health') return viewHealth()
    if (p === 'audit') return viewAudit()
    if (p === 'trail-areas') return viewTrailAreas(a)
    if (p === 'coffee') return viewCoffee()
    if (p === 'costs') return viewCosts()
    if (p === 'messages' && a === 'new') return viewWriteMessage()
    if (p === 'messages' && a) return viewMessage(a)
    if (p === 'messages') return viewMessages()
    if (p === 'touch-id') return viewTouchId()
    if (p === 'system-map') return viewSystemMap()
    return viewCommunities()
  })
}


// ---- System map (21 Dec 2026). The map's data is private: it comes from owner-api (migration 075), never from a file on this site.
// map/ holds only the drawing code; it draws what this page hands it (window.__systemMap) and nothing when opened on its own.
async function viewSystemMap() {
  const { data } = await api('system_map')
  if (!data) return shell('system-map', '<h1>System map</h1><p class="muted">No map stored yet.</p>')
  window.__systemMap = data
  shell('system-map', `<iframe src="map/?v=1" title="TrailSafe system map" style="display:block;width:100%;height:calc(100vh - 120px);min-height:520px;border:0;border-radius:12px"></iframe>
    <p class="muted" style="margin-top:8px">Made ${esc(data.made?.date ?? '')} from app commit ${esc(data.made?.app_commit ?? '')}. Click a box for its files and issues; Esc clears.</p>`)
  const m = document.querySelector('main'); if (m) m.style.maxWidth = 'none'
}

// ---- I: health and numbers (counts only; no locations, ever) ----
const dur = (s) => (s == null ? '—' : s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`)
async function viewHealth() {
  const [{ data: h }, { data: pilot }] = await Promise.all([api('ops_status'), api('pilot')])
  const stuck = h.outbox_pending > 0 && (h.outbox_oldest_age_s ?? 0) > 300
  const tile = (ok, big, label, line) => `<div class="tile ${ok === null ? '' : ok ? 'ok' : 'bad'}"><div class="big">${esc(big)}</div><div class="lab">${esc(label)}</div><div class="line">${esc(line)}</div></div>`
  const at = new Date(h.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  shell('health', `<h1>Health and numbers</h1><p class="hint">Counts only. Checked ${esc(at)}. <a href="#/health">Check again</a></p>
    <h2>Is it working?</h2><div class="tiles">
    ${tile(!stuck, h.outbox_pending, 'Notifications waiting', stuck ? 'Notifications are waiting longer than 5 minutes. Look now.' : 'Nothing is stuck.')}
    ${tile(!stuck, h.outbox_pending ? dur(h.outbox_oldest_age_s) : '—', 'Oldest waiting', h.outbox_pending ? (stuck ? 'Waiting too long.' : 'Waiting a short while.') : 'Nothing waiting.')}
    ${tile(h.outbox_gave_up === 0, h.outbox_gave_up, 'Gave up', h.outbox_gave_up ? 'A notification failed for good. Look now.' : 'No notification failed for good.')}
    ${tile(h.alerts_overdue === 0, h.alerts_overdue, 'Alerts overdue', h.alerts_overdue ? 'An alert is still live after it should have expired. Look now.' : 'No alert is overdue.')}
    ${tile(null, h.out_now, 'Out right now', 'Members sharing or hiding.')}
    ${tile(true, 'OK', 'Last health check', at)}</div>
    <h2>The pilot so far</h2><div class="tiles three">
    ${tile(null, pilot.signups, 'Sign-ups', 'People who have an account.')}
    ${tile(null, pilot.approvals, 'Approvals', 'People now in a community.')}
    ${tile(null, pilot.median_approval_s == null ? '—' : dur(pilot.median_approval_s), 'Median time to approve', 'From asking to being approved.')}</div>
    <p class="hint">Green means fine; red means look now, with one line saying why. No locations, ever.</p>`)
}

// ---- wf-77: is TrailSafe growing? Totals, no names. One switch (days, weeks, months) for the whole page, four periods each. ----
// The trend compares the last full period with the one before it; not for days, where one quiet or busy day says little.
const TREND = { up: ['Growing', '▲'], flat: ['Steady', '▬'], down: ['Declining', '▼'], few: ['Too few to say', ''], early: ['Too early to say', ''] }
const trendOf = (now, before) => (now == null || before == null ? 'early' : Math.max(now, before) < 10 ? 'few' : now > before * 1.1 ? 'up' : now < before * 0.9 ? 'down' : 'flat')
const trendPill = (k) => `<span class="trend ${k}">${TREND[k][1]} ${TREND[k][0]}</span>`
const GROWTH_VIEWS = { days: 'Days', weeks: 'Weeks', months: 'Months' }
// oldest first, as the server sends them: [3 ago, 2 ago, last, this]
const periodNames = (v, list) => {
  const name = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', o)
  return v === 'days' ? [...list.slice(0, 2).map((p) => name(p.start, { weekday: 'long' })), 'Yesterday', 'Today']
    : v === 'months' ? [...list.slice(0, 2).map((p) => name(p.start, { month: 'long' })), 'Last month', 'This month'] : ['3 weeks ago', '2 weeks ago', 'Last week', 'This week']
}
async function viewGrowth(view) {
  const v = GROWTH_VIEWS[view] ? view : 'weeks'
  const { data: g } = await api('growth')
  const list = g[v], names = periodNames(v, list), [, before, last, now] = list
  const tr = (k) => (before.partial || last.partial ? 'early' : trendOf(last[k], before[k]))
  const pill = (k) => (v === 'days' ? '' : trendPill(tr(k)))
  const CHARTS = [['people_out', 'People who went out'], ['new_members', 'New members'], ['outings', 'Outings'], ['hours', 'Hours on the trail']]
  const ROWS = [...CHARTS, ['trail_reports', 'Trail reports'], ['alerts', 'Alerts sent'], ['vouches', 'Vouches given'], ['mobiles', 'Mobile numbers verified'], ['vouch_links', 'Vouch links shared'], ['groups', 'New groups asked for'], ['messages', 'Messages read'], ['feedback', 'Bug reports and ideas']]
  const chart = ([k, name]) => {
    const top = Math.max(1, ...list.map((p) => p[k] || 0)), none = list.every((p) => p[k] == null)
    return `<div class="panel chart"><div class="row" style="justify-content:space-between"><b>${name}</b>${none ? '' : pill(k)}</div>
      ${none ? '<p class="hint" style="margin-top:14px">' + (v === 'days' ? 'Counting per day starts on 20 December.' : 'Counting per month starts on 1 January.') + '</p>'
        : `<div class="bars" role="img" aria-label="${name}: ${list.map((p, i) => `${names[i]} ${p[k] ?? 'not counted'}`).join(', ')}">${list.map((p, i) => `<div class="col" title="${names[i]}: ${p[k] ?? 'not counted'}"><span>${p[k] ?? '–'}</span><i class="${i === 3 ? 'part' : ''}" style="${p[k] == null ? 'visibility:hidden;' : ''}height:${Math.round(((p[k] || 0) / top) * 110)}px"></i><small>${names[i]}</small></div>`).join('')}</div>`}</div>`
  }
  const k = last.people_out == null ? 'outings' : 'people_out', noun = (n) => (k === 'outings' ? `${n ?? 0} ${n === 1 ? 'outing' : 'outings'}` : `${n ?? 0} ${n === 1 ? 'person' : 'people'} went out`)
  const title = v === 'days' ? `${noun(now[k])} so far today` : { up: 'TrailSafe is growing', flat: 'TrailSafe is steady', down: 'TrailSafe is declining', few: 'Too few outings to say', early: 'Too early to say' }[tr(k)]
  const line = v === 'days' ? `${noun(last[k])} yesterday${before[k] == null ? '' : `, ${before[k]} on ${names[1]}`}.`
    : `${noun(last[k])} ${names[2].toLowerCase()}${before[k] == null ? '' : `, ${before[k]} ${v === 'weeks' ? 'the week before' : `in ${names[1]}`}`}. ${names[3]} so far: <b>${now[k] ?? 0}</b>.`
  const week = g.weeks[2].people_out ?? 0
  shell('growth', `<div class="row" style="justify-content:space-between"><h1>Growth</h1><div class="seg" role="group" aria-label="Show by">${Object.entries(GROWTH_VIEWS).map(([key, l]) => `<a href="#/growth?v=${key}" class="${key === v ? 'on' : ''}" ${key === v ? 'aria-current="true"' : ''}>${l}</a>`).join('')}</div></div>
    <div class="panel"><h2 style="margin:0">${title}</h2><p style="margin:6px 0 0">${line}</p></div>
    <div class="charts" style="margin-top:14px">${CHARTS.map(chart).join('')}</div>
    <h2>What people use</h2>
    <table><tr><th></th>${names.map((n) => `<th>${n}</th>`).join('')}${v === 'days' ? '' : '<th>Trend</th>'}</tr>
    ${ROWS.map(([key, name]) => `<tr><td><b>${name}</b></td>${list.map((p) => `<td>${p[key] ?? '<span class="muted">–</span>'}</td>`).join('')}${v === 'days' ? '' : `<td>${pill(key)}</td>`}</tr>`).join('')}</table>
    <h2>Right now</h2>
    <div class="tiles three"><div class="tile"><div class="big">${g.members}</div><div class="lab">Members</div><div class="line">In ${g.communities} communities.</div></div>
      <div class="tile"><div class="big">${g.opened_7d}</div><div class="lab">Phones that opened the app</div><div class="line">In the last 7 days, of ${g.phones}.</div></div>
      <div class="tile"><div class="big">${g.members ? Math.round((100 * week) / g.members) : 0}%</div><div class="lab">Of members went out last week</div><div class="line">${week} of ${g.members}.</div></div></div>
    <p class="hint">Totals only, no names. Test groups are left out. ${v === 'days' ? 'Days have no trend: one quiet or busy day says little.' : `Trend compares last ${v === 'weeks' ? 'week' : 'month'} with the ${v === 'weeks' ? 'week' : 'month'} before: more than 10% up is Growing, more than 10% down is Declining. Under 10 is too few to say.`}${v === 'weeks' ? ' A week starts on Monday.' : v === 'months' ? ' TrailSafe launched on 24 November.' : ''}</p>`)
}

// ---- J / K: the alert log across every community (last 7 days) ----
const dayTime = (iso) => { if (!iso) return ''; const d = new Date(iso); const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); const today = new Date().toDateString() === d.toDateString()
  return (today ? 'Today ' : d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ') + t }
async function viewAlerts() {
  const { data } = await api('alert_log')
  shell('alerts', `<h1>Alert log</h1><p class="hint">Every community, last 7 days. Use Hide only for a false or malicious alert.</p>
    <table><tr><th>Community</th><th>Sender</th><th>Sent</th><th>Ended</th><th>Started at</th><th></th></tr>
    ${data.map((a) => `<tr><td>${esc(a.community || '')}</td><td>${esc(a.sender_name || 'A former member')}</td><td>${esc(dayTime(a.started_at))}</td>
      <td>${a.end_kind === 'expired' ? 'Expired ' : ''}${esc(a.ended_at ? new Date(a.ended_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '')}</td>
      <td>${a.lat == null ? '' : `${a.lat.toFixed(4)}, ${a.lng.toFixed(4)}`}</td>
      <td>${a.hidden ? `<span class="muted" title="${esc(a.hidden_reason || '')}">Hidden</span>` : `<button class="btn small warn" data-hide="${a.alert_id}" data-who="${esc(a.sender_name || 'A former member')}" data-c="${esc(a.community || '')}" data-t="${esc(dayTime(a.started_at))}">Hide entry</button>`}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No alerts in the last 7 days.</td></tr>'}</table>
    <p class="hint">The one place a coordinate appears: the same one every member can already read in the app. A hidden entry vanishes from members’ logs and stays here for the audit.</p>`)
  document.querySelectorAll('[data-hide]').forEach((b) => (b.onclick = () => guard(async () => {
    const reason = await reasonBox({ title: `Hide ${b.dataset.who}’s alert from ${b.dataset.c}?`, text: `${b.dataset.t}. It disappears from members’ logs and stays here, marked Hidden.`, verb: 'Hide entry' })
    if (!reason) return
    await api('hide_alert', { alert: b.dataset.hide, reason }); toast('Hidden.'); viewAlerts()
  })))
}
// a confirm box that also asks for the reason (wf-14 K: a reason is required)
function reasonBox({ title, text, verb }) {
  return new Promise((ok) => {
    const m = $('#modal')
    m.innerHTML = `<div class="box"><h2>${esc(title)}</h2><p>${esc(text)}</p><label for="why">Why? (required)</label><input id="why" type="text" maxlength="500" autofocus>
      <p class="muted">This is recorded in the audit trail.</p><div class="row"><button class="btn warn" id="yes" disabled>${esc(verb)}</button><button class="btn" id="no">Cancel</button></div></div>`
    m.hidden = false
    const done = (v) => { m.hidden = true; m.innerHTML = ''; ok(v) }
    $('#why').oninput = () => { $('#yes').disabled = !$('#why').value.trim() }
    $('#yes').onclick = () => done($('#why').value.trim()); $('#no').onclick = () => done(null)
  })
}

// a confirm box with a choice of communities
function pickBox({ title, text, options, verb }) {
  return new Promise((ok) => {
    const m = $('#modal')
    m.innerHTML = `<div class="box"><h2>${esc(title)}</h2><p>${esc(text)}</p><label for="to">Move to</label><select id="to">${options.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join('')}</select>
      <p class="muted">This is recorded in the audit trail.</p><div class="row"><button class="btn go" id="yes">${esc(verb)}</button><button class="btn" id="no">Cancel</button></div></div>`
    m.hidden = false
    const done = (v) => { m.hidden = true; m.innerHTML = ''; ok(v) }
    $('#yes').onclick = () => { const sel = $('#to'); done({ id: sel.value, name: sel.options[sel.selectedIndex].text }) }; $('#no').onclick = () => done(null)
  })
}

// ---- B: communities ----
async function viewCommunities() {
  const { data } = await api('communities')
  shell('communities', `<div class="row" style="justify-content:space-between"><div><h1>Communities</h1><p class="hint">${data.length} communit${data.length === 1 ? 'y' : 'ies'}</p></div><a class="btn go" href="#/community/new" style="text-decoration:none">Create community</a></div>
    <table><tr><th>Name</th><th>Members</th><th>Admins</th><th>Waiting to join</th><th>Codes out</th><th></th></tr>
    ${data.map((c) => { const days = c.oldest_request_age_s == null ? null : Math.floor(c.oldest_request_age_s / 86400)
      return `<tr><td><b>${esc(c.name)}</b></td><td><a href="#/community/${c.community_id}">${c.members}</a></td><td>${c.admins}</td>
        <td>${c.waiting ? `<a href="#/community/${c.community_id}/waiting">${c.waiting}</a>` : 0}${days != null ? ` · <span class="${days > 7 ? 'red' : 'muted'}">oldest ${days} day${days === 1 ? '' : 's'}</span>` : ''}</td><td>${c.codes_out ? `<a href="#/community/${c.community_id}/waiting">${c.codes_out}</a>` : 0}</td>
        <td><a href="#/community/${c.community_id}/edit">Edit</a></td></tr>` }).join('') || '<tr><td colspan="6" class="muted">No communities yet.</td></tr>'}</table>
    <p class="hint">Click a member count to see who is in the community, or a waiting count to work through who is waiting. Click a codes-out count to see who was approved but hasn’t joined yet. A waiting request older than 7 days shows in red.</p>`)
}

// ---- T–W (OWNER-APPROVE-1, signed off 23 Nov 2026): who is waiting to join one community. The owner approves with a community join code,
// lets them in at once (no code; they get "You’re in … TrailSafe approved your request, so no join code is needed"), or ignores. Admins are not told.
const shortName = (full) => { const p = String(full || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0].toUpperCase()}.` : p[0] }
const shownCode = (code) => code.slice(0, 4)                 // CODE-4 (owner, 23 Nov 2026): people see and type the first 4 characters
// Let in now, or ignore: from the Waiting page, and from a concern (wf-87). true = done.
async function letThemIn(info, r) {
  const who = shortName(r.full_name)
  const why = await confirmBox(r.moving_from
    ? { title: `Let ${who} into ${info.name} now?`, text: `They leave ${r.moving_from} and join ${info.name} straight away, with no community join code, and get a notification: “You’re in ${info.name}”.`, verb: 'Let them in now', reason: true }
    : { title: `Let ${who} into ${info.name} now?`, text: 'They join straight away as a member, with no community join code, and get a notification:', verb: 'Let them in now', reason: true,
        extra: `<div class="note"><b>You’re in ${esc(info.name)}</b><br><span class="muted">TrailSafe approved your request, so no join code is needed. Tap to get started.</span></div>` })
  if (!why) return false
  await api('let_in', { community: info.id, user: r.user_id, reason: why }); toast(`${who} is now in ${info.name}.`); return true
}
async function ignoreThem(info, r) {
  if (!(await confirmBox({ title: `Ignore ${shortName(r.full_name)}?`, text: 'They can ask again.', verb: 'Ignore', danger: true }))) return false
  await api('ignore_request', { community: info.id, user: r.user_id }); toast('Ignored.'); return true
}
const daysAgo = (iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
const whenText = (iso) => { const t = new Date(iso), hm = t.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', hour12: false }), d = new Date(); d.setHours(0, 0, 0, 0)
  const days = Math.round((d - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000)
  return days === 0 ? `Today ${hm}` : days === 1 ? `Yesterday ${hm}` : `${t.getDate()} ${t.toLocaleString('en-GB', { month: 'short' })} ${hm}` }
const agoText = (d) => (d < 1 ? 'Today' : d === 1 ? '1 day ago' : `${d} days ago`)
async function viewWaiting(id) {
  const [{ data: info }, { data: rows }, { data: outRows }] = await Promise.all([api('community_info', { community: id }), api('waiting', { community: id }), api('codes_out', { community: id })])
  if (!info) return toast('Unknown community.')
  const list = rows || [], out = outRows || []
  shell('communities', `<p><a href="#/communities">‹ Communities</a></p><h1>${esc(info.name)} — ${list.length} waiting to join</h1>
    <p class="hint">Members vouch in the app${list.some((r) => r.via_vouching && r.needed) ? ` (${list.find((r) => r.needed)?.needed} needed here)` : ''}, and the admin can also let people in. Older apps still use Approve and a community join code.</p>
    ${list.length ? `<table><tr><th>Name</th><th>Activity</th><th>Mobile</th><th>Email</th><th>Asked</th><th>Vouches</th><th>Concerns</th></tr>
    ${list.map((r, i) => { const d = daysAgo(r.requested_at)
      const ask = `Hi ${shortName(r.full_name).split(' ')[0]}, this is Jansen from TrailSafe, about your request to join ${info.name}. Before we approve you, could you tell us `
      const mail = r.email && !hiddenEmail(r.email) ? `mailto:${r.email}?subject=${encodeURIComponent(`Your request to join ${info.name} on TrailSafe`)}&body=${encodeURIComponent(ask)}` : ''
      return `<tr class="pair"><td><b>${esc(r.full_name)}</b>${r.moving_from ? `<br><span class="pill new">Moving from ${esc(r.moving_from)}</span>` : ''}${r.note ? `<br><span class="muted">“${esc(r.note)}”</span>` : ''}</td><td>${esc(r.activity || '')}</td><td>${r.mobile ? esc(localMobile(r.mobile)) + (r.mobile_verified ? ' <span class="ok">✓</span>' : '') : '<span class="muted">None (before 1.0.7)</span>'}</td><td>${esc(r.email || '')}</td><td class="${d > 7 ? 'red' : ''}">${agoText(d)}</td>
      <td>${r.via_vouching ? `${r.vouches || 0} of ${r.needed ?? '—'}${r.vouchers ? `<br><span class="muted">${esc(r.vouchers)}</span>` : ''}${r.needed ? '' : '<br><span class="muted">Too few members: you or the admin decide</span>'}` : '<span class="muted">Older app</span>'}</td>
      <td>${(r.concerns || []).map((c) => `<b>${esc(c.by)}:</b> “${esc(c.note)}”`).join('<br>') || '<span class="muted">None</span>'}</td></tr>
      <tr><td colspan="7"><div class="row">${r.moving_from || r.via_vouching ? '' : `<button class="btn small go" data-ap="${i}">Approve and send code</button>`}<button class="btn small" data-in="${i}">Let them in now</button><button class="btn small warn" data-ig="${i}">Ignore</button>${r.mobile || mail ? '<span style="width:14px"></span>' : ''}${r.mobile ? `<a class="btn small" target="_blank" rel="noopener" href="${esc(waLink(r.mobile, ask))}">Ask on WhatsApp</a>` : ''}${mail ? `<a class="btn small" href="${esc(mail)}">Email</a>` : ''}</div></td></tr>` }).join('')}</table>
    <p class="hint">Oldest first. A concern never pauses a request: enough vouches still let the person in. Someone moving from another community, or asking from the new app, needs no code, so they get Let them in now and Ignore only.</p>` : '<p class="muted" style="margin-top:16px">Nobody is waiting.</p>'}
    ${out.length ? `<h2 style="margin-top:28px">Approved, not joined yet — ${out.length}</h2>
    <p class="hint">The admin approved them and they have a community join code, but haven’t used it. If the admin can’t get the code to them, let them in here.</p>
    <table><tr><th>Name</th><th>Mobile</th><th>Email</th><th>Approved by</th></tr>
    ${out.map((r, i) => `<tr class="pair"><td><b>${esc(r.full_name)}</b></td><td>${r.mobile ? esc(localMobile(r.mobile)) : '<span class="muted">None (before 1.0.7)</span>'}</td><td>${esc(r.email || '')}</td><td>${esc(r.approved_by || 'TrailSafe')}, ${esc(whenText(r.approved_at))}</td></tr>
      <tr><td colspan="4"><div class="row"><button class="btn small" data-out="${i}">Let them in now</button></div></td></tr>`).join('')}</table>` : ''}`)
  document.querySelectorAll('[data-ap]').forEach((b) => (b.onclick = () => guard(async () => {
    const r = list[b.dataset.ap]
    const { data: code } = await api('approve', { community: id, user: r.user_id })
    await codeBox(r, info.name, code); viewWaiting(id)
  })))
  document.querySelectorAll('[data-in]').forEach((b) => (b.onclick = () => guard(async () => { if (await letThemIn(info, list[b.dataset.in])) viewWaiting(id) })))
  document.querySelectorAll('[data-out]').forEach((b) => (b.onclick = () => guard(async () => {     // wf-38 E
    const r = out[b.dataset.out], who = shortName(r.full_name)
    const why = await confirmBox({ title: `Let ${who} into ${info.name} now?`, text: 'They join straight away as a member, with no community join code, and get a notification:', verb: 'Let them in now', reason: true,
      extra: `<div class="note"><b>You’re in ${esc(info.name)}</b><br><span class="muted">TrailSafe approved your request, so no join code is needed. Tap to get started.</span></div><p>The community join code ${r.approved_by ? esc(r.approved_by) + ' gave them' : 'they were given'} stops working.</p>` })
    if (!why) return
    await api('let_in', { community: id, user: r.user_id, reason: why }); toast(`${who} is now in ${info.name}.`); viewWaiting(id)
  })))
  document.querySelectorAll('[data-ig]').forEach((b) => (b.onclick = () => guard(async () => { if (await ignoreThem(info, list[b.dataset.ig])) viewWaiting(id) })))
}
// ---- wf-44 (COSTS-1): what TrailSafe pays for, so we know how much sponsorship to find ----
const usd = (n) => (n == null || n === '' ? '' : `$${Number(n).toFixed(2)}`)
const KINDS = ['Monthly', 'Yearly', 'One-off', 'Top-up'], STATUSES = ['Active', 'Pending', 'Cancel planned', 'Ended']
const COST_PILL = { Active: 'done', Pending: 'new', 'Cancel planned': '', Ended: '' }
async function viewCosts() {
  const { data } = await api('costs')
  const rows = data.rows || []
  const tile = (big, lab, line) => `<div class="tile"><div class="big">${esc(big)}</div><div class="lab">${esc(lab)}</div><div class="line">${esc(line)}</div></div>`
  const soon = (d) => {
    if (!d) return ''
    const day = new Date(d + 'T00:00:00'), days = Math.ceil((day - new Date(new Date().toDateString())) / 86400000)
    const shown = day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    return days >= 0 && days <= 30 ? `<span class="red">${esc(shown)} · ${days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}</span>` : esc(shown)
  }
  shell('costs', `<h1>Costs</h1><p class="hint">What TrailSafe pays for, in US dollars. A sponsor who covers the monthly figure pays for everything we run today.</p>
    <div class="tiles three">${tile(usd(data.per_month), 'Per month', 'Monthly fees, and yearly fees as a monthly share. Pending included.')}${tile(usd(data.per_month * 12), 'Per year', 'The monthly figure times 12.')}${tile(usd(data.once), 'One-off and top-ups so far', 'Paid once: store fees and balances.')}</div>
    <p class="row" style="margin:14px 0 6px"><button class="btn go" id="addcost">Add a cost</button></p>
    <table><tr><th>Item</th><th>Kind</th><th>Amount</th><th>Per month</th><th>Renews or ends</th><th>Status</th><th></th></tr>
    ${rows.map((c, i) => `<tr${c.status === 'Ended' ? ' class="muted"' : ''}><td><b>${esc(c.item)}</b>${c.provider ? `<br><span class="muted">${esc(c.provider)}</span>` : ''}</td><td>${esc(c.kind)}</td>
      <td>${c.amount_usd == null ? '<span class="muted">Add the amount</span>' : usd(c.amount_usd)}</td><td>${c.kind === 'Monthly' || c.kind === 'Yearly' ? usd(c.per_month) : '—'}</td>
      <td>${c.renews_on ? soon(c.renews_on) : c.kind === 'Yearly' ? '<span class="muted">Add the date</span>' : ''}</td><td><span class="pill ${COST_PILL[c.status] || ''}">${esc(c.status)}</span></td>
      <td><button class="btn small" data-cost="${i}">Edit</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">No costs yet.</td></tr>'}</table>
    <p class="hint">A date within 30 days is red, so you see renewals and cancellations coming.</p>`)
  document.getElementById('addcost').onclick = () => costBox(null)
  document.querySelectorAll('[data-cost]').forEach((b) => (b.onclick = () => costBox(rows[b.dataset.cost])))
}
function costBox(c) {
  const m = document.getElementById('modal'), v = (k) => esc(c?.[k] ?? '')
  const opt = (list, cur) => list.map((x) => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('')
  const el = (id) => document.getElementById(id)
  m.innerHTML = `<div class="box"><h2>${c ? 'Edit a cost' : 'Add a cost'}</h2>
    <label for="ci">Item</label><input id="ci" type="text" maxlength="120" value="${v('item')}">
    <label for="cp">Provider</label><input id="cp" type="text" maxlength="80" value="${v('provider')}">
    <div class="row" style="gap:12px"><div style="flex:1"><label for="ck">Kind</label><select id="ck">${opt(KINDS, c?.kind ?? 'Monthly')}</select></div>
      <div style="flex:1"><label for="ca">Amount (USD)</label><input id="ca" type="text" inputmode="decimal" value="${c?.amount_usd ?? ''}"></div></div>
    <div class="row" style="gap:12px"><div style="flex:1"><label for="cs">Started</label><input id="cs" type="date" value="${v('started_on')}"></div>
      <div style="flex:1"><label for="cr">Renews or ends</label><input id="cr" type="date" value="${v('renews_on')}"></div></div>
    <label for="ct">Status</label><select id="ct">${opt(STATUSES, c?.status ?? 'Active')}</select>
    <label for="cf">What it pays for</label><input id="cf" type="text" maxlength="200" value="${v('pays_for')}">
    <label for="cn">Notes</label><textarea id="cn" rows="2" maxlength="500">${v('notes')}</textarea>
    <div class="err" id="ce"></div><p class="muted">This is recorded in the audit trail.</p>
    <div class="row"><button class="btn go" id="csave">Save</button><button class="btn" id="cno">Cancel</button></div></div>`
  m.hidden = false
  const close = () => { m.hidden = true; m.innerHTML = '' }
  el('cno').onclick = close
  el('csave').onclick = () => guard(async () => {
    const item = el('ci').value.trim(), raw = el('ca').value.trim().replace(/[$,\s]/g, '')
    if (!item) { el('ce').textContent = 'Give the cost a name.'; return }
    if (raw && !/^\d+(\.\d{1,2})?$/.test(raw)) { el('ce').textContent = 'Type the amount as a number, for example 20 or 1.15.'; return }
    await api('cost_save', { id: c?.id ?? null, item, provider: el('cp').value.trim(), kind: el('ck').value, amount: raw ? Number(raw) : null,
      started: el('cs').value || null, renews: el('cr').value || null, status: el('ct').value, pays_for: el('cf').value.trim(), notes: el('cn').value.trim() })
    close(); toast('Saved.'); viewCosts()
  })
}
// ---- wf-46 G, H (INBOX-1, signed off 27 Nov 2026): messages to members' inbox in the app (the bell on the home map). To all communities, or
// the ones ticked; an optional button that may only open a WhatsApp link or a trailsafety.app page; an optional notification. Opened and
// tapped counts are totals only, never who. Sending and taking back are recorded in the audit trail.
const LINK_OK = /^https:\/\/(chat\.whatsapp\.com|wa\.me|(www\.)?whatsapp\.com|(www\.)?trailsafety\.app)(\/\S*)?$/
async function viewMessages() {
  const { data } = await api('messages')
  shell('messages', `<h1>Messages</h1><p class="hint">Messages to members’ inbox in the app. Members see them under the bell on the home map.</p>
    <p class="row" style="margin:0 0 10px"><a class="btn go" href="#/messages/new" style="text-decoration:none">Write a message</a></p>
    <table><tr><th>Sent</th><th>To</th><th>Title</th><th>Button</th><th>Notification</th><th>Accepted</th><th>Opened</th><th></th></tr>
    ${data.map((m) => `<tr${m.withdrawn_at ? ' class="muted"' : ''}><td>${esc(when(m.created_at))}</td><td>${esc(m.to)} · ${m.recipients}</td>
      <td><a href="#/messages/${esc(m.id)}"><b>${esc(m.title)}</b></a>${m.withdrawn_at ? '<br><span class="muted">Taken back</span>' : ''}</td><td>${m.button_label ? esc(m.button_label) : '<span class="muted">None</span>'}</td>
      <td>${m.push ? 'Yes' : 'No'}</td><td>${m.push ? `<a href="#/messages/${esc(m.id)}">${m.accepted} of ${m.recipients}</a>` : '<span class="muted">—</span>'}</td><td>${m.opened} of ${m.recipients}${m.button_label ? ` · ${m.tapped} tapped the button` : ''}</td>
      <td>${m.withdrawn_at ? '' : `<button class="btn small warn" data-back="${esc(m.id)}">Take back</button>`}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Nothing sent yet.</td></tr>'}</table>
    <p class="hint">Sending is recorded in the audit trail. <b>Accepted</b> is how many people’s phones Google or Apple accepted the notification for; click it, or a title, for the delivery panel. <b>Take back</b> removes the message from everyone’s inbox and changes the notification on their phones to “Message taken back”.</p>`)
  document.querySelectorAll('[data-back]').forEach((b) => (b.onclick = () => takeBack(data.find((m) => m.id === b.dataset.back), viewMessages)))
}
// wf-46 H2, H3: take back, and replace the notification on phones that got it.
function takeBack(m, then) {
  return guard(async () => {
    if (!m) return
    const line = `“${m.title}” disappears from the inbox of ${m.recipients === 1 ? m.to : `all ${m.recipients} people`}.${m.push ? ' On phones that got the notification, it changes to “Message taken back”.' : ''} Anyone who already read it has read it. This can’t be undone.`
    if (!(await ask('Take this message back?', line, 'Take back'))) return
    const { data } = await api('message_withdraw', { id: m.id })
    toast(m.push ? `Taken back. Notification replaced on ${data?.replaced ?? 0} ${data?.replaced === 1 ? 'person’s phone' : 'people’s phones'}.` : 'Taken back.'); then()
  })
}
// wf-46 H4: one message's delivery panel. Counts only, never who.
async function viewMessage(id) {
  const { data: d } = await api('message_detail', { id })
  if (!d) { shell('messages', '<p><a href="#/messages">‹ Messages</a></p><p class="muted">That message wasn’t found.</p>'); return }
  const tile = (big, lab, line) => `<div class="tile"><div class="big">${esc(big)}</div><div class="lab">${esc(lab)}</div><div class="line">${esc(line)}</div></div>`
  const row = (label, n, line = '', sub = 0) => `<tr><td style="padding-left:${sub === 2 ? 44 : sub ? 28 : 12}px">${sub ? '↳ ' : ''}${esc(label)}</td><td style="text-align:right"><b>${n ?? '—'}</b></td><td class="muted">${line}</td></tr>`
  const meta = [`Sent ${when(d.created_at)}${d.sent_by ? ' by ' + d.sent_by : ''}`, `to ${d.to}`, d.push ? 'with a notification' : 'no notification', d.button_label ? `button: ${d.button_label}` : null].filter(Boolean).join(' · ')
  shell('messages', `<p><a href="#/messages">‹ Messages</a></p><h1>${esc(d.title)}</h1><p class="hint">${esc(meta)}${d.withdrawn_at ? ` · <b>taken back ${esc(when(d.withdrawn_at))}</b>` : ''}</p>
    <div class="tiles three" style="grid-template-columns:repeat(4,1fr)">${tile(d.recipients, 'Sent to', 'People it was for.')}${tile(d.push ? d.accepted : '—', 'Accepted', 'Google or Apple took the notification for their phone.')}${tile(d.opened, 'Opened', 'Read it in the inbox.')}${tile(d.button_label ? d.tapped : '—', 'Tapped the button', d.button_label ? 'Opened the link from it.' : 'No button.')}</div>
    ${d.push ? `<h2 style="margin-top:18px">Delivery</h2><table><tr><th>What happened to the notification</th><th style="text-align:right">People</th><th></th></tr>
      ${row('Sent to', d.recipients, 'Everyone the message was for. All of them see it in their inbox.')}
      ${row('No phone that can get notifications', d.no_phone, 'Never allowed notifications, or haven’t opened TrailSafe since installing.', 1)}
      ${row('Accepted by Google or Apple', d.accepted, `Android ${d.android} · iPhone ${d.iphone}. Delivered when the phone is on and has signal (kept up to 2 days).`, 1)}
      ${row('of these, notifications turned off on the phone', d.off, 'Accepted, but the phone won’t show it. Known from app 1.0.11 on.', 2)}
      ${row('App no longer installed', d.removed, 'Google or Apple said so; we stop sending to that phone.', 1)}
      ${row('Failed', d.failed, d.failed_reason ? 'Error: ' + esc(d.failed_reason) : '', 1)}
      ${row('Waiting to send', d.waiting, '', 1)}</table>` : '<p class="hint">Sent without a notification: it is only in the inbox.</p>'}
    <h2 style="margin-top:18px">What people did</h2><table><tr><th></th><th style="text-align:right">People</th><th></th></tr>
      ${d.push ? row('Tapped the notification', d.push_tapped, 'Known from app 1.0.11 on.') : ''}
      ${row('Opened it in the inbox', d.opened, d.push ? 'Includes those who tapped the notification.' : '')}
      ${d.button_label ? row('Tapped the button', d.tapped) : ''}</table>
    <p class="hint">Counts only, never who. A person with two phones counts once.</p>
    ${d.withdrawn_at ? '' : '<p class="row" style="margin-top:10px"><button class="btn warn" id="mback">Take back</button></p>'}`)
  const b = document.getElementById('mback')
  if (b) b.onclick = () => takeBack(d, () => viewMessage(id))
}
// A small yes/no box (the page never uses the browser's own confirm()).
function ask(title, line, yes) {
  return new Promise((ok) => {
    const m = document.getElementById('modal')
    m.innerHTML = `<div class="box"><h2>${esc(title)}</h2><p>${esc(line)}</p><div class="row"><button class="btn go" id="ay">${esc(yes)}</button><button class="btn" id="an">Cancel</button></div></div>`
    m.hidden = false
    const done = (v) => { m.hidden = true; m.innerHTML = ''; ok(v) }
    document.getElementById('ay').onclick = () => done(true); document.getElementById('an').onclick = () => done(false)
  })
}
async function viewWriteMessage() {
  const { data: comms } = await api('communities')
  const el = (id) => document.getElementById(id)
  shell('messages', `<p><a href="#/messages">‹ Messages</a></p><h1>Write a message</h1><p class="hint">Members see it under the bell on the home map.</p>
    <div class="panel" style="max-width:620px">
      <label for="mto">To</label><select id="mto"><option value="all">All communities</option><option value="communities">Choose communities…</option><option value="admins">All community admins</option><option value="person">One person…</option></select>
      <div id="mperson" hidden><input id="mq" type="text" placeholder="Search by name or email" style="margin-top:8px"><div id="mres" style="border:1.5px solid #d6cdb4;border-radius:8px;background:#fff;margin-top:4px;font-size:13px" hidden></div></div>
      <div id="mlist" hidden style="border:1.5px solid #d6cdb4;border-radius:8px;padding:8px 12px;margin-top:8px;background:#fff">
        ${comms.map((c) => `<label style="display:flex;gap:8px;align-items:center;text-transform:none;letter-spacing:0;font-size:13px;margin:4px 0"><input type="checkbox" value="${esc(c.community_id)}" style="width:auto"> ${esc(c.name)} <span class="muted">· ${c.members} members</span></label>`).join('')}
      </div>
      <p class="hint" style="margin:4px 0 8px" id="mcount"> </p>
      <label for="mti">Title</label><input id="mti" type="text" maxlength="80">
      <label for="mbo">Message</label><textarea id="mbo" rows="6" maxlength="2000"></textarea>
      <label>Button (optional)</label><div class="row" style="gap:12px"><div style="flex:1"><input id="mbl" type="text" maxlength="40" placeholder="Join the WhatsApp group"></div><div style="flex:1.4"><input id="mbu" type="text" placeholder="https://chat.whatsapp.com/…"></div></div>
      <p class="hint" style="margin:2px 0 8px">Only WhatsApp links and trailsafety.app pages are allowed. WhatsApp buttons tell members the group will see their number.</p>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="mpu" checked style="width:auto"> Also send a notification</label>
      <div class="err" id="merr"></div>
      <div class="row" style="margin-top:14px"><button class="btn go" id="msend" disabled>Send</button><button class="btn" id="mprev">Preview on a phone</button></div>
    </div>`)
  let n = 0, person = null   // wf-46 G2: { user_id, full_name }
  const kind = () => el('mto').value
  const chosen = () => [...document.querySelectorAll('#mlist input:checked')].map((x) => x.value)
  const who = () => ({ target: kind(), communities: kind() === 'communities' ? chosen() : null, user: kind() === 'person' ? person?.user_id ?? null : null })
  const people = (k) => `${k} ${k === 1 ? 'person' : 'people'}`
  const recount = async () => {
    const k = kind(), w = who()
    el('mlist').hidden = k !== 'communities'; el('mperson').hidden = k !== 'person'
    const off = (line) => { n = 0; el('mcount').innerHTML = line; el('msend').disabled = true; el('msend').textContent = 'Send' }
    if (k === 'communities' && w.communities.length === 0) return off('Tick at least one community.')
    if (k === 'person' && !person) return off('Search for the person by name or email, then pick them.')
    const { data } = await api('message_audience', w)
    n = data || 0
    el('mcount').innerHTML = k === 'all' ? `<b>All communities · ${n} members.</b>`
      : k === 'communities' ? `<b>${w.communities.length} communit${w.communities.length === 1 ? 'y' : 'ies'} · ${n} members.</b>`
      : k === 'admins' ? `<b>All community admins · ${people(n)}.</b> Every admin of every community.`
      : `<b>To ${esc(person.full_name)} only.</b> Use this to see how a message looks on your own phone or Daisy’s before sending it to everyone.`
    el('msend').disabled = n === 0
    el('msend').textContent = k === 'person' ? `Send to ${person.full_name}` : `Send to ${people(n)}`
  }
  el('mto').onchange = () => guard(recount)
  let qt = null
  el('mq').oninput = () => { clearTimeout(qt); person = null; void recount(); qt = setTimeout(() => guard(async () => {
    const q = el('mq').value.trim()
    if (q.length < 2) { el('mres').hidden = true; return }
    const { data } = await api('search_people', { query: q })
    const by = new Map()
    for (const r of data || []) { const x = by.get(r.user_id) || { user_id: r.user_id, full_name: r.full_name, email: r.email, where: [] }; if (r.community) x.where.push(r.community + (r.role === 'admin' ? ' (admin)' : r.status !== 'approved' ? ` (${r.status})` : '')); by.set(r.user_id, x) }
    const list = [...by.values()].slice(0, 8)
    el('mres').hidden = false
    el('mres').innerHTML = list.map((r, i) => `<div data-pick="${i}" style="padding:8px 12px;cursor:pointer;border-bottom:1px solid #eee"><b>${esc(r.full_name)}</b> <span class="muted">· ${esc(r.email)}${r.where.length ? ' · ' + esc(r.where.join(', ')) : ''}</span></div>`).join('') || '<div style="padding:8px 12px" class="muted">Nobody found.</div>'
    document.querySelectorAll('[data-pick]').forEach((d) => (d.onclick = () => { person = list[d.dataset.pick]; el('mq').value = person.full_name; el('mres').hidden = true; guard(recount) }))
  }), 300) }
  document.querySelectorAll('#mlist input').forEach((x) => (x.onchange = () => guard(recount)))
  const read = () => {
    const title = el('mti').value.trim(), body = el('mbo').value.trim(), label = el('mbl').value.trim(), url = el('mbu').value.trim()
    if (!title) return { err: 'Give the message a title.' }
    if (!body) return { err: 'Write the message.' }
    if (!!label !== !!url) return { err: 'A button needs both its words and its link, or leave both empty.' }
    if (url && !LINK_OK.test(url)) return { err: 'The link must start with https:// and be a WhatsApp link or a trailsafety.app page.' }
    return { title, body, label, url }
  }
  el('mprev').onclick = () => {
    const r = read(); if (r.err) { el('merr').textContent = r.err; return }
    el('merr').textContent = ''
    const wa = /whatsapp|wa\.me/.test(r.url)
    const m = el('modal')
    m.innerHTML = `<div class="box" style="max-width:360px"><p class="muted" style="margin:0">‹ INBOX</p><h2 style="margin:4px 0">${esc(r.title)}</h2><p class="muted" style="margin:0 0 10px">From TrailSafe · now</p>
      <p style="white-space:pre-wrap">${esc(r.body)}</p>${r.label ? `<p><button class="btn go" style="width:100%">${esc(r.label)}</button></p>${wa ? '<p class="muted" style="text-align:center">Opens WhatsApp. Other people in a WhatsApp group can see your phone number.</p>' : ''}` : ''}
      <div class="row"><button class="btn" id="pclose">Close</button></div></div>`
    m.hidden = false
    el('pclose').onclick = () => { m.hidden = true; m.innerHTML = '' }
  }
  el('msend').onclick = () => guard(async () => {
    const r = read(); if (r.err) { el('merr').textContent = r.err; return }
    el('merr').textContent = ''
    const w = who(), k = w.target
    const q = k === 'person' ? `Send to ${person.full_name}?` : k === 'admins' ? `Send to all ${people(n)} who are community admins?`
      : k === 'communities' ? `Send to ${n} members in ${w.communities.length} communit${w.communities.length === 1 ? 'y' : 'ies'}?` : `Send to ${n} members in all communities?`
    if (!(await ask(q, el('mpu').checked ? 'It goes to their inbox, with a notification.' : 'It goes to their inbox, without a notification.', 'Send'))) return
    el('msend').disabled = true
    const { data } = await api('message_send', { ...w, title: r.title, body: r.body, button_label: r.label || null, button_url: r.url || null, push: el('mpu').checked })
    toast(k === 'person' ? `Sent to ${person.full_name}.` : `Sent to ${people(data.recipients)}.`); location.hash = '#/messages'
  })
  await recount()
}
// U: the code, with Copy, WhatsApp (WhatsApp Web, the S-85 message; you choose the contact) and Email (to their address). Resolves on Done.
function codeBox(r, community, code) {
  return new Promise((ok) => {
    const first = String(r.full_name || '').trim().split(/\s+/)[0]
    const msg = `TrailSafe community join code for ${shortName(r.full_name)}\n\n${shownCode(code)}\n\nOpen the app and enter it to join ${community}.`
    const wa = `https://wa.me/?text=${encodeURIComponent(msg)}`
    const mail = `mailto:${encodeURIComponent(r.email || '')}?subject=${encodeURIComponent('Your TrailSafe community join code')}&body=${encodeURIComponent(msg)}`
    const m = $('#modal')
    m.innerHTML = `<div class="box"><p class="eyebrow">${esc(r.full_name)} approved</p><h2>One last step</h2>
      <div class="codebox"><span>${shownCode(code)}</span><button class="btn small" id="cp">Copy</button></div>
      <p>Send this code to ${esc(first)}. The message is ready:</p><p class="note" style="white-space:pre-line">${esc(msg)}</p>
      <div class="row"><a class="btn go" href="${wa}" target="_blank" rel="noopener">WhatsApp</a><a class="btn" href="${mail}">Email</a><button class="btn" id="dn">Done</button></div>
      <p class="muted">WhatsApp opens WhatsApp Web with the message; you choose the contact. Email opens your mail program, addressed to ${esc(r.email || 'them')}. This is recorded in the audit trail.</p></div>`
    m.hidden = false
    $('#cp').onclick = () => { navigator.clipboard?.writeText(shownCode(code)).then(() => toast('Code copied.'), () => toast('Copy did not work — select the code instead.')) }
    $('#dn').onclick = () => { m.hidden = true; m.innerHTML = ''; ok() }
  })
}

// ---- D: who is in a community ----
async function viewCommunity(id) {
  const [{ data: info }, { data: members }] = await Promise.all([api('community_info', { community: id }), api('community_members', { community: id })])
  if (!info) return toast('Unknown community.')
  const admins = members.filter((m) => m.role === 'admin').length
  shell('communities', `<p><a href="#/communities">‹ Communities</a></p><div class="row" style="justify-content:space-between"><div><h1>${esc(info.name)} — ${members.length} member${members.length === 1 ? '' : 's'}</h1><p class="hint">${admins} admin${admins === 1 ? '' : 's'}</p></div><div class="row"><a class="btn" id="sponsorLink" href="#/community/${id}/sponsor" style="text-decoration:none">Sponsor sheet</a><a class="btn" href="#/community/${id}/edit" style="text-decoration:none">Edit community</a></div></div>
    <table><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr>
    ${members.map((m) => `<tr><td><b>${esc(m.full_name)}</b></td><td>${esc(m.email)}</td><td>${m.role === 'admin' ? 'Admin' : 'Member'}</td>
      <td class="row"><button class="btn small" data-role="${m.role === 'admin' ? 'member' : 'admin'}" data-u="${m.user_id}" data-n="${esc(m.full_name)}">${m.role === 'admin' ? 'Remove admin rights' : 'Make admin'}</button>
      <button class="btn small" data-mv="${m.user_id}" data-n="${esc(m.full_name)}">Move to…</button>
      <button class="btn small warn" data-rm="${m.user_id}" data-n="${esc(m.full_name)}">Remove</button></td></tr>`).join('')}</table>
    <p class="hint">Names and activity only — never a location.</p>`)
  // The link's href keeps the address bar right, but a click always opens the sheet itself — a plain hash link does nothing on a second
  // click to the same hash (the browser sees no change), which left an error on screen looking like a dead button.
  const sponsorLink = $('#sponsorLink'); if (sponsorLink) sponsorLink.onclick = (e) => { e.preventDefault(); history.replaceState(null, '', `#/community/${id}/sponsor`); guard(() => viewSponsorSheet(id)) }
  document.querySelectorAll('[data-role]').forEach((b) => (b.onclick = () => guard(async () => {
    const admin = b.dataset.role === 'admin'
    if (!(await confirmBox(admin ? { title: `Make ${b.dataset.n} an admin of ${info.name}?`, text: 'They’ll be able to approve and remove members.', verb: 'Make admin' }
      : { title: `Remove admin rights from ${b.dataset.n}?`, text: 'They stay a member.', verb: 'Remove admin rights' }))) return
    await api('set_role', { community: id, user: b.dataset.u, role: b.dataset.role }); toast('Done.'); viewCommunity(id)
  })))
  document.querySelectorAll('[data-mv]').forEach((b) => (b.onclick = () => guard(async () => {
    const { data: all } = await api('communities')
    const others = all.filter((x) => x.community_id !== id && x.is_active !== false)
    if (!others.length) return toast('There is no other community to move to.')
    const to = await pickBox({ title: `Move ${b.dataset.n} from ${info.name} to…`, options: others.map((x) => [x.community_id, x.name]),
      text: 'They leave this community and join the other one straight away. A live alert of theirs ends, and they press Start again.', verb: 'Move' })
    if (!to) return
    await api('move_member', { user: b.dataset.mv, from: id, to: to.id }); toast(`${b.dataset.n} is now in ${to.name}.`); viewCommunity(id)
  })))
  document.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => guard(async () => {
    if (!(await confirmBox({ title: `Remove ${b.dataset.n} from ${info.name}?`, text: 'They lose access straight away and can ask to join again.', verb: 'Remove from community', danger: true }))) return
    await api('remove_member', { community: id, user: b.dataset.rm }); toast('Removed.'); viewCommunity(id)
  })))
}

// ---- SPONSOR-1: the one-page sponsor sheet, this period against the one before it. "Print" makes a clean PDF (the nav hides itself). ----
async function viewSponsorSheet(id) {
  const { data: s } = await api('sponsor_sheet', { community: id })
  const change = (now, was) => {
    if (was === 0) return now > 0 ? { text: 'New', cls: 'ok' } : { text: '—', cls: '' }
    const pct = Math.round(((now - was) / was) * 100)
    return { text: `${pct > 0 ? '+' : ''}${pct}%`, cls: pct > 0 ? 'ok' : pct < 0 ? 'bad' : '' }
  }
  const tile = (now, was, label, line) => { const c = change(now, was)
    return `<div class="tile ${c.cls}"><div class="big">${esc(now)}</div><div class="lab">${esc(label)}</div><div class="line">${esc(line)} <b class="${c.cls}">${esc(c.text)}</b> vs the ${s.days} days before</div></div>` }
  shell('communities', `<p class="no-print"><a href="#/community/${id}">‹ ${esc(s.community)}</a></p>
    <div class="row no-print" style="justify-content:space-between"><div><h1>${esc(s.community)} — sponsor sheet</h1><p class="hint">Last ${s.days} days, against the ${s.days} days before. ${s.members_now} member${s.members_now === 1 ? '' : 's'} today.</p></div>
    <button class="btn go" id="pr">Print this sheet</button></div>
    <h1 class="print-only">${esc(s.community)}</h1><p class="hint print-only">A TrailSafe trail community · ${s.members_now} member${s.members_now === 1 ? '' : 's'} today · last ${s.days} days against the ${s.days} days before</p>
    <div class="tiles three">
      ${tile(s.this_period.typical_out_per_day, s.previous_period.typical_out_per_day, 'Typical members out a day', 'The usual busiest moment each day.')}
      ${tile(s.this_period.hours_out, s.previous_period.hours_out, 'Hours spent out', 'Added up across every member.')}
      ${tile(s.this_period.new_members, s.previous_period.new_members, 'New members joined', 'Approved into the community.')}
    </div>
    <p class="hint">Counts only — TrailSafe never shows a sponsor where a member was.</p>`)
  const pr = $('#pr'); if (pr) pr.onclick = () => window.print()
}

// ---- C / S: create community (optionally from a group request) ----
async function viewCreate(fromId) {
  const [{ data: regions }, reqs] = await Promise.all([api('regions'), fromId ? api('group_requests') : Promise.resolve({ data: [] })])
  const req = fromId ? reqs.data.find((r) => r.id === fromId) : null
  let admin = req?.asker_id ? { id: req.asker_id, name: req.asker_name, email: req.asker_email } : null
  shell('communities', `<p><a href="#/${req ? 'request/' + fromId : 'communities'}">‹ ${req ? 'The request' : 'Communities'}</a></p><h1>Create community</h1>
    <p class="hint">${req ? `From the request by ${esc(req.asker_name || 'a former member')}. Check it, change anything, then create.` : 'You can add the first admin now, or later.'}</p>
    <div class="panel"><label for="nm">Community name</label><input id="nm" type="text" value="${esc(req?.group_name || '')}">
    <label for="rg">Map region</label><select id="rg"><option value="">None yet</option>${regions.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select>
    <p class="hint">The map file this community’s members get on their phones. ${req ? `The request said “${esc(req.where_text)}”.` : ''}</p>
    <label>First admin</label><div id="adm"></div><div id="srch"></div>
    <div class="row" style="margin-top:20px"><button class="btn go" id="mk">Create community</button><a class="btn" href="#/communities" style="text-decoration:none">Cancel</a></div></div>`)
  const drawAdmin = () => {
    $('#adm').innerHTML = admin ? `<p><b>${esc(admin.name)}</b> · ${esc(admin.email)} <button class="btn small" id="chg">Change</button></p>` : `<input id="q" type="search" placeholder="Search people who have signed up by name or email">`
    if (admin) $('#chg').onclick = () => { admin = null; drawAdmin() }
    else $('#q').oninput = debounce(async () => {
      const v = $('#q').value.trim(); if (v.length < 2) { $('#srch').innerHTML = ''; return }
      const { data } = await api('search_people', { query: v })
      $('#srch').innerHTML = `<table>${data.slice(0, 10).map((p, i) => `<tr><td><b>${esc(p.full_name)}</b><br><small class="muted">${esc(p.email)}</small></td><td>${esc(p.community || 'Not in a community')}</td><td><button class="btn small" data-i="${i}">Choose</button></td></tr>`).join('')}</table>`
      document.querySelectorAll('#srch [data-i]').forEach((b) => (b.onclick = () => { const p = data[+b.dataset.i]; admin = { id: p.user_id, name: p.full_name, email: p.email }; $('#srch').innerHTML = ''; drawAdmin() }))
    }, 250)
  }
  drawAdmin()
  $('#mk').onclick = () => guard(async () => {
    const name = $('#nm').value.trim(); if (!name) return toast('Give the community a name.')
    $('#mk').disabled = true
    try {
      const { data: id } = await api('create_community', { name, slug: slugOf(name), first_admin: admin?.id ?? null })
      const region = $('#rg').value; if (region) await api('set_region', { community: id, region })
      if (req) await api('set_group_request_status', { id: req.id, status: 'done' })
      toast('Community created.'); location.hash = `#/community/${id}`
    } catch (e) { $('#mk').disabled = false; throw e }
  })
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) } }

// ---- E: edit community ----
async function viewEdit(id) {
  const [{ data: info }, { data: members }, { data: regions }, { data: cof }] = await Promise.all([api('community_info', { community: id }), api('community_members', { community: id }), api('regions'), api('community_coffee', { community: id })])
  const cf = (cof && cof[0]) || {}
  const vlink = cf.link_token ? `https://trailsafety.app/coffee/?v=${cf.link_token}` : ''
  if (!info) return toast('Unknown community.')
  const admins = members.filter((m) => m.role === 'admin')
  shell('communities', `<p><a href="#/community/${id}">‹ ${esc(info.name)}</a></p><h1>Edit community</h1>
    <div class="panel"><label for="nm">Community name</label><input id="nm" type="text" value="${esc(info.name)}">
    <label for="rg">Map region</label><select id="rg"><option value="">None yet</option>${regions.map((r) => `<option value="${r.id}" ${r.id === info.region_id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
    <label>Admins (${admins.length})</label>${admins.map((a) => `<p><b>${esc(a.full_name)}</b> · ${esc(a.email)} <button class="btn small" data-demote="${a.user_id}" data-n="${esc(a.full_name)}">Remove admin rights</button></p>`).join('') || '<p class="muted">No admins yet.</p>'}
    <h2 style="margin-top:22px">Free coffee</h2>
    <label for="cs">Sponsor</label><input id="cs" type="text" maxlength="80" value="${esc(cf.sponsor_name)}" placeholder="For example Spar Blanco">
    <label for="cn">Coffee shop</label><input id="cn" type="text" maxlength="80" value="${esc(cf.shop_name)}" placeholder="For example Coffee Corner">
    <label for="ca">Coffee shop address</label><input id="ca" type="text" maxlength="160" value="${esc(cf.shop_address)}" placeholder="For example 12 York Street, George">
    <label>Vendor link</label>${vlink ? `<input type="text" readonly value="${esc(vlink)}" id="vl"><p class="muted">${cf.link_active ? 'Send this to the coffee shop on WhatsApp or email. They open it once and add it to their home screen.' : 'This coffee shop is switched off.'}</p>
      <p><button class="btn small" id="cp">Copy link</button> <button class="btn small" id="nl">Make a new link</button> ${cf.link_active ? '<button class="btn small warn" id="off">Switch off the coffee shop</button>' : ''}</p>` : '<p class="muted">Add the coffee shop’s name and save, and its private link appears here. Leave all three empty and the community shows “Coffee vendor not yet set up” in the app.</p>'}
    <label for="q">Add an admin</label><input id="q" type="search" placeholder="Search people who have signed up by name or email"><div id="srch"></div>
    <div class="row" style="margin-top:20px"><button class="btn go" id="save">Save changes</button><a class="btn" href="#/community/${id}" style="text-decoration:none">Cancel</a></div></div>`)
  $('#save').onclick = () => guard(async () => {
    const name = $('#nm').value.trim(); if (!name) return toast('Give the community a name.')
    if (name !== info.name) await api('edit_community', { community: id, name })
    const region = $('#rg').value || null; if (region !== (info.region_id || null)) await api('set_region', { community: id, region })
    const sp = $('#cs').value.trim(), sh = $('#cn').value.trim(), ad = $('#ca').value.trim()
    if (sp !== (cf.sponsor_name || '') || sh !== (cf.shop_name || '') || ad !== (cf.shop_address || '')) await api('set_community_coffee', { community: id, sponsor: sp, shop: sh, address: ad })
    toast('Saved.'); location.hash = `#/community/${id}`
  })
  if ($('#cp')) $('#cp').onclick = async () => { try { await navigator.clipboard.writeText(vlink); toast('Link copied.') } catch { $('#vl').select(); toast('Select the link and copy it.') } }
  if ($('#nl')) $('#nl').onclick = () => guard(async () => {
    if (!(await confirmBox({ title: `Make a new vendor link for ${info.name}?`, text: 'The old link stops working at once. You will need to send the new one to the coffee shop.', verb: 'Make a new link' }))) return
    await api('remake_vendor_link', { community: id }); toast('New link made.'); viewEdit(id)
  })
  if ($('#off')) $('#off').onclick = () => guard(async () => {
    if (!(await confirmBox({ title: `Switch off the coffee shop for ${info.name}?`, text: 'Its link stops working and members see “Coffee vendor not yet set up”.', verb: 'Switch off', danger: true }))) return
    await api('switch_off_vendor', { community: id }); toast('Switched off.'); viewEdit(id)
  })
  document.querySelectorAll('[data-demote]').forEach((b) => (b.onclick = () => guard(async () => {
    if (!(await confirmBox({ title: `Remove admin rights from ${b.dataset.n}?`, text: 'They stay a member.', verb: 'Remove admin rights' }))) return
    await api('set_role', { community: id, user: b.dataset.demote, role: 'member' }); toast('Done.'); viewEdit(id)
  })))
  $('#q').oninput = debounce(async () => {
    const v = $('#q').value.trim(); if (v.length < 2) { $('#srch').innerHTML = ''; return }
    const { data } = await api('search_people', { query: v })
    $('#srch').innerHTML = `<table>${data.slice(0, 10).map((p, i) => `<tr><td><b>${esc(p.full_name)}</b> · ${esc(p.activity || '')}<br><small class="muted">${esc(p.email)}${p.community_id === id ? ' · member of ' + esc(info.name) : ''}</small></td><td><button class="btn small" data-i="${i}">Make admin</button></td></tr>`).join('')}</table>`
    document.querySelectorAll('#srch [data-i]').forEach((b) => (b.onclick = () => guard(async () => {
      const p = data[+b.dataset.i]
      if (!(await confirmBox({ title: `Make ${p.full_name} an admin of ${info.name}?`, text: p.community_id === id ? 'They’ll be able to approve and remove members.' : 'They are not in this community yet, so they are added to it as an admin. They’ll be able to approve and remove members.', verb: 'Make admin' }))) return
      if (!members.some((m) => m.user_id === p.user_id)) await api('add_to_community', { community: id, user: p.user_id })
      await api('set_role', { community: id, user: p.user_id, role: 'admin' }); toast('Done.'); viewEdit(id)
    })))
  }, 250)
}

// ---- Coffee (wf-23 S): suggestions and enquiries from the app, and each community's sponsor, coffee shop and coffees this month ----
const LEAD_KIND = { suggest_shop: 'Coffee shop', suggest_sponsor: 'Sponsor', vendor_enquiry: 'Coffee shop', sponsor_enquiry: 'Sponsor' }
async function viewCoffee() {
  const [{ data: leads }, { data: coms }] = await Promise.all([api('coffee_leads'), api('coffee_overview')]); counts.coffee = leads.length
  const month = coms.reduce((n, c) => n + (c.redeemed_month || 0), 0)
  const enq = leads.filter((l) => l.kind.endsWith('enquiry')).length
  const tile = (big, label, line) => `<div class="tile"><div class="big">${esc(big)}</div><div class="lab">${esc(label)}</div><div class="line">${esc(line)}</div></div>`
  shell('coffee', `<h1>Coffee</h1><p class="hint">Suggestions from members, enquiries, and each community’s sponsor and coffee shop.</p>
    <div class="tiles three">${tile(leads.length - enq, 'Suggestions', 'waiting for you')}${tile(enq, 'Enquiries', 'from the menu forms')}${tile(month, 'Coffees redeemed', 'this month, all communities')}</div>
    <h2>Suggestions and enquiries</h2>
    ${leads.length ? `<table><tr><th>Business</th><th>Kind</th><th>From</th><th>Town / contact</th><th></th></tr>${leads.map((l) => `<tr><td><b>${esc(l.business)}</b>${l.note ? `<br><small class="muted">${esc(l.note)}</small>` : ''}</td><td>${LEAD_KIND[l.kind]}${l.kind.endsWith('enquiry') ? ' · enquiry' : ' · suggestion'}</td><td>${esc(l.from_name || '')}<br><small class="muted">${esc(l.community || '')} · ${when(l.created_at)}</small></td><td>${esc([l.town, l.contact].filter(Boolean).join(' · '))}</td><td><button class="btn small" data-done="${l.id}">Done</button></td></tr>`).join('')}</table>` : '<p class="muted">Nothing waiting.</p>'}
    <h2>Communities</h2><table><tr><th>Community</th><th>Sponsor</th><th>Coffee shop</th><th>Vendor link</th><th>This month</th><th></th></tr>${coms.map((c) => `<tr><td><b>${esc(c.community)}</b></td>${c.set_up || c.shop_name ? `<td>${esc(c.sponsor_name || '—')}</td><td>${esc(c.shop_name || '—')}</td><td>${c.set_up ? 'Active' : 'Switched off'}</td>` : '<td colspan="3" class="muted">Not yet set up</td>'}<td>${c.redeemed_month}</td><td><a class="btn small" href="#/community/${c.community_id}/edit" style="text-decoration:none">${c.shop_name ? 'Edit' : 'Set up'}</a></td></tr>`).join('')}</table>
    <p class="hint">The sponsor and coffee shop are set up on each community’s Edit page.</p>`)
  document.querySelectorAll('[data-done]').forEach((b) => (b.onclick = () => guard(async () => { await api('coffee_lead_done', { id: +b.dataset.done }); toast('Done.'); viewCoffee() })))
}

// ---- F / G: people ----
// wf-68: a confirmed mobile, stored as +27…, shown as 082 555 0142
const fmtMobile = (m) => { const d = String(m).replace(/^\+27/, '0'); return /^0\d{9}$/.test(d) ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : m }
async function viewPeople() {
  shell('people', `<h1>People</h1><p class="hint">Everyone who has signed up in the app. People who joined before we asked for a mobile number have none yet.</p><input id="q" type="search" placeholder="Search by name, email or mobile" style="margin-top:14px"><div id="out"></div>`)
  const { data: comms } = await api('communities')
  // 100 at a time (owner, 13 Dec 2026); the counts and the search cover everyone
  const PER = 100
  let data = [], page = 0
  const show = () => {
    const none = data.filter((p) => !p.community_id).length, nomob = data.filter((p) => !p.mobile).length
    const pages = Math.max(1, Math.ceil(data.length / PER)), from = page * PER, rows = data.slice(from, from + PER)
    const pager = pages > 1 ? `<div class="row" style="margin:10px 0"><button class="btn small" data-pg="-1" ${page === 0 ? 'disabled' : ''}>‹ Previous 100</button><span class="muted">Page ${page + 1} of ${pages}</span><button class="btn small" data-pg="1" ${page === pages - 1 ? 'disabled' : ''}>Next 100 ›</button></div>` : ''
    $('#out').innerHTML = `<p class="hint">${data.length ? `${from + 1}–${from + rows.length} of ${data.length}` : 'Nobody found'}${none ? ` · ${none} not in a community` : ''}${nomob ? ` · ${nomob} without a mobile` : ''}</p>${pager}<table><tr><th>Name</th><th>Email</th><th>Mobile</th><th>Community and role</th><th></th></tr>
      ${rows.map((p, i) => `<tr><td><b>${esc(p.full_name)}</b></td><td>${esc(p.email)}</td><td>${p.mobile ? `<span style="white-space:nowrap">${esc(fmtMobile(p.mobile))}</span>` : '<span class="muted">None yet</span>'}</td><td>${p.community_id ? esc(p.community) + ' · ' + (p.status === 'approved' ? (p.role === 'admin' ? 'Admin' : 'Member') : esc(p.status)) : '<span class="muted">Not in a community</span>'}</td>
        <td>${p.community_id ? '' : `<button class="btn small" data-i="${from + i}">Add to community</button>`}</td></tr>`).join('')}</table>${pager}`
    document.querySelectorAll('#out [data-i]').forEach((b) => (b.onclick = () => addToCommunity(data[+b.dataset.i], comms)))
    document.querySelectorAll('#out [data-pg]').forEach((b) => (b.onclick = () => { page = Math.min(pages - 1, Math.max(0, page + Number(b.dataset.pg))); show(); window.scrollTo(0, 0) }))
  }
  const draw = async () => { ({ data } = await api('search_people', { query: $('#q').value })); page = 0; show() }
  $('#q').oninput = debounce(() => guard(draw), 250)
  await draw()
}
function addToCommunity(p, comms) {
  const m = $('#modal')
  m.innerHTML = `<div class="box"><h2>Add ${esc(p.full_name)} to a community?</h2><label for="cc">Community</label><select id="cc">${comms.map((c) => `<option value="${c.community_id}">${esc(c.name)}</option>`).join('')}</select>
    <p>They join straight away as a member, with no community join code, and get a notice. Normally a community’s own admin approves people.</p><p class="muted">This is recorded in the audit trail.</p>
    <div class="row"><button class="btn go" id="yes">Add to community</button><button class="btn" id="no">Cancel</button></div></div>`
  m.hidden = false
  $('#no').onclick = () => { m.hidden = true }
  $('#yes').onclick = () => guard(async () => { await api('add_to_community', { community: $('#cc').value, user: p.user_id }); m.hidden = true; toast('Added.'); viewPeople() })
}

// ---- O / P: group requests ----
const pill = (s) => `<span class="pill ${s}">${{ new: 'New', read: 'Read', replied: 'You replied' }[s] || 'Done'}</span>`
// wf-70: a request is Waiting (for 3 vouches or for you), Live (created on its own after 3 vouches, or by you) or Declined.
// Requests from before wf-70 (no screenshot) show as before.
// The server's request (migration 066) in the shape these views use; requests from before wf-70 have no `via` and pass through.
const norm = (r) => !r.via ? r : ({ ...r, proof_path: true,
  live_how: r.done_how === 'live_vouches' ? 'vouches' : r.done_how === 'approved' ? 'you' : r.done_how === 'member' ? 'member' : null,
  checked: !!r.checked_at, status: r.done_how === 'declined' ? 'declined' : r.done_how === 'withdrawn' ? 'withdrawn' : r.status,
  area_name: r.area_typed ? null : (r.region_name || r.where_text), area_typed: r.area_typed ? r.where_text : null,
  vouches: r.vouchers || [], moved_from: r.via === 'member' ? (r.from_name || 'their old group') : null,
  asked_group: r.vouch_name, asked_members: r.vouch_members, proof_link: r.link })
// wf-70b: the red number on Group requests counts what needs you: unread, Needs you, or a live group still to check
const needsYou = (raw) => { const r = norm(raw); return r.status === 'new' || (!!raw.via && (r.live_how ? r.live_how !== 'you' && !r.checked : r.status !== 'declined' && r.status !== 'withdrawn' && (!r.area_name || !!r.concerns || !r.asked_group || r.vouches.length >= 3))) }
const reqState = (r) => r.live_how === 'you' ? '<span class="pill done">Live</span> <span class="muted">by you</span>'
  : r.live_how ? `<span class="pill ${r.checked ? 'done' : 'new'}">Live</span> <span class="muted">${r.live_how === 'member' ? 'member' : 'on its own'}, ${r.checked ? 'checked' : 'to check'}</span>`   // wf-70b: every group you didn't approve yourself
  : r.status === 'declined' ? '<span class="pill">Declined</span>'
  : r.status === 'withdrawn' ? '<span class="pill">Withdrawn</span>'
  : r.proof_path ? (!r.area_name ? '<span class="pill new">Needs you</span> <span class="muted">new area</span>'
    : r.concerns ? '<span class="pill new">Needs you</span> <span class="muted">concern raised</span>'
    : !r.asked_group ? '<span class="pill new">Needs you</span> <span class="muted">TrailSafe to check</span>'
    : r.vouches.length >= 3 ? '<span class="pill new">Needs you</span> <span class="muted">3 vouches, name now taken</span>'   // wf-70b: the name went live meanwhile
    : `<span class="pill">Waiting</span> <span class="muted">${r.vouches.length} of 3 vouches</span>`)
  : pill(r.status)
async function viewRequests() {
  const all = (await api('group_requests')).data; counts.requests = all.filter(needsYou).length; const data = all.map(norm)
  shell('requests', `<div class="row" style="justify-content:space-between;align-items:flex-start"><div><h1>Group requests</h1><p class="hint">People starting a new group. When 3 members of the group they chose vouch for the person, the group goes live on its own. Groups started by members go live straight away. You can approve any request yourself, at any time: check the screenshots within 2 days when nobody has vouched, and the ones marked “to check”.</p></div><a class="btn go" href="#/group-ready" style="text-decoration:none">Tell people a group is ready</a></div>
    <table><tr><th>When</th><th>From</th><th>Group</th><th>Area</th><th>Asked to vouch</th><th>Status</th></tr>
    ${data.map((r) => `<tr class="click" data-id="${r.id}"><td>${when(r.created_at)}</td><td>${esc(r.asker_name || 'A former member')}</td><td><b>${esc(r.group_name)}</b></td><td>${r.proof_path ? (r.area_name ? esc(r.area_name) : `<span class="red">Typed: ${esc(r.area_typed)}</span>`) : esc(r.where_text)}</td><td>${r.moved_from ? `<span class="muted">Member of</span> ${esc(r.moved_from)}` : r.proof_path ? (r.asked_group ? esc(r.asked_group) : '<span class="muted">TrailSafe</span>') : '<span class="muted">Before wf-70</span>'}</td><td>${reqState(r)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No requests yet.</td></tr>'}</table>`)
  document.querySelectorAll('tr.click').forEach((t) => (t.onclick = () => (location.hash = `#/request/${t.dataset.id}`)))
}
// ---- GROUPREADY-1 (wf-59): tell the people who asked for a group that it is ready ----
async function viewGroupReady() {
  const [{ data: comms }, { data: people }] = await Promise.all([api('communities'), api('group_request_people')])
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const first = comms[0]
  shell('requests', `<p><a href="#/requests">‹ Group requests</a></p><h1>Tell people a group is ready</h1>
    <label for="gc">The community</label><select id="gc">${comms.map((c) => `<option value="${c.community_id}">${esc(c.name)}</option>`).join('')}</select>
    <p class="hint" style="margin-top:14px">Everyone who is not in a community yet · ${people.length} ${people.length === 1 ? 'person' : 'people'} · those who asked for a group are first. Tick the ones to reach. Names that match the community apart from capitals and spaces are ticked for you.</p>
    ${people.length ? `<table><tr><th></th><th>Name</th><th>Group, as they typed it</th><th>Where</th><th>How to verify</th><th>When</th></tr>
    ${people.map((p, i) => `<tr><td><input type="checkbox" class="tk" data-i="${i}"></td><td><b>${esc(p.full_name)}</b><br><span class="muted">${esc(p.email || '')}</span></td><td>${p.group_name ? `<b>${esc(p.group_name)}</b>` : '<span class="muted">did not ask for a group</span>'}</td><td>${esc(p.where_text)}</td><td>${esc(p.how_to_verify)}</td><td>${when(p.created_at)}</td></tr>`).join('')}</table>`
      : '<p class="hint" style="margin-top:18px">Nobody is waiting: everyone who asked is already in a community, or was already dealt with.</p>'}
    <div class="row" style="margin-top:16px"><button class="btn go" id="add">Add and tell them</button><button class="btn" id="tell">Tell them it is ready</button><span class="muted" id="cnt"></span></div>
    <p class="hint">Add and tell: they join straight away as members and get “You’re in”. Tell them it is ready: nobody is added; they get a message and can ask to join.</p>`)
  if (!first) return
  const boxes = () => [...document.querySelectorAll('.tk')]
  const chosen = () => boxes().filter((b) => b.checked).map((b) => people[+b.dataset.i])
  const sync = () => { const n = chosen().length; $('#cnt').textContent = `${n} ticked`; $('#add').disabled = $('#tell').disabled = n === 0 }
  const preTick = () => { const cn = norm($('#gc').selectedOptions[0].textContent); boxes().forEach((b) => (b.checked = norm(people[+b.dataset.i].group_name) === cn)); sync() }
  $('#gc').onchange = preTick
  boxes().forEach((b) => (b.onchange = sync))
  preTick()
  const ask = (kind) => {
    const who = chosen(), cname = $('#gc').selectedOptions[0].textContent, m = $('#modal')
    const names = who.map((p) => esc(p.full_name)).join(', ')
    m.innerHTML = kind === 'add'
      ? `<div class="box"><h2>Add ${who.length} ${who.length === 1 ? 'person' : 'people'} to ${esc(cname)}?</h2><p>${names} join straight away as members, with no community join code, and each gets a notice: “You’re in ${esc(cname)}”. Anyone already in another community is left out and listed.</p><p class="muted">This is recorded in the audit trail. Their requests are marked Done (Added).</p><div class="row"><button class="btn go" id="yes">Add and tell</button><button class="btn" id="no">Cancel</button></div></div>`
      : `<div class="box"><h2>Tell ${who.length} ${who.length === 1 ? 'person' : 'people'} ${esc(cname)} is ready?</h2><p>${names} ${who.length === 1 ? 'is' : 'are'} not added. Each gets a notice that ${esc(cname)} is on TrailSafe and that they can ask to join it. They still go through the email code, mobile code and vouches.</p><p class="muted">This is recorded in the audit trail. Their requests are marked Done (Told).</p><div class="row"><button class="btn go" id="yes">Send</button><button class="btn" id="no">Cancel</button></div></div>`
    m.hidden = false
    $('#no').onclick = () => { m.hidden = true }
    $('#yes').onclick = () => guard(async () => {
      $('#yes').disabled = true
      const users = who.map((p) => p.user_id), community = $('#gc').value
      const { data } = await api(kind === 'add' ? 'group_add_requesters' : 'group_tell_ready', { community, users })
      m.hidden = true
      const left = (data.skipped || []).map((x) => x.name).join(', ')
      toast(kind === 'add' ? `Added ${data.added}.${left ? ` Left out, in another community: ${left}.` : ''}` : `Told ${data.told}.`)
      viewGroupReady()
    })
  }
  $('#add').onclick = () => ask('add')
  $('#tell').onclick = () => ask('tell')
}
// ---- ADMINMATCH-1 (wf-66): people named as a group's admin in a group request who are now in TrailSafe. The server checks every Monday
// morning (and on "Check now"): a confirmed mobile that matches exactly once both are written the same way, and a name that matches loosely
// (capitals, accents, short names, small typos). Approve moves the person into the group if needed and makes them its admin. ----
async function viewAdminMatches() {
  const [{ data: d }, { data: comms }] = await Promise.all([api('admin_matches'), api('communities')])
  const list = d.matches, waiting = d.waiting
  counts.matches = list.length
  const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const card = (x, i) => {
    const strong = x.mobile_match, label = !strong ? 'Name only: check it’s them' : x.name_match ? 'Name and mobile match' : 'Mobile match: check the name'
    return `<div class="panel">
      <div class="row" style="justify-content:space-between"><span class="pill ${strong ? 'done' : 'new'}">${label}</span><span class="muted">Found ${day(x.found_at)}</span></div>
      <h2 style="margin:10px 0 4px">${esc(x.full_name)}, nominated as admin of ${esc(x.group_name)}, is now in TrailSafe</h2>
      <p style="margin:0">Nominated by <b>${esc(x.asked_by_full)}</b> on ${day(x.asked_at)}, when they asked for “${esc(x.typed_group)}”.</p>
      <table style="margin-top:8px"><tr><th></th><th>Name</th><th>Mobile</th><th>Group now</th></tr>
        <tr><td class="muted">In the request</td><td>${esc(x.nominee_name)}</td><td>${x.nominee_mobile ? esc(localMobile(x.nominee_mobile)) : '<span class="muted">not given</span>'}</td><td></td></tr>
        <tr><td class="muted">In TrailSafe</td><td><b>${esc(x.full_name)}</b></td><td>${x.mobile ? esc(localMobile(x.mobile)) + ' <span class="muted">confirmed</span>' : '<span class="muted">not confirmed</span>'}</td><td>${x.now_community ? esc(x.now_community) + (x.now_role === 'admin' ? ' · Admin' : ' · Member') : '<span class="muted">Not in a community</span>'}</td></tr></table>
      <label for="g${i}" style="margin-top:12px">Make them admin of</label><select id="g${i}">${x.community_id ? '' : '<option value="" selected>Pick the group</option>'}${comms.map((c) => `<option value="${c.community_id}"${c.community_id === x.community_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      ${x.linked ? '' : !x.community_id ? `<p class="hint">They typed “${esc(x.typed_group)}”. No group on TrailSafe has that name: pick it. We’ll remember it for this request.</p>` : `<p class="hint">They typed “${esc(x.typed_group)}”. Picked by its name: check it’s the right group. We’ll remember it for this request.</p>`}
      <div class="row" style="margin-top:12px"><button class="btn go" data-ok="${i}">Approve</button><button class="btn" data-no="${i}">Not them</button></div></div>`
  }
  shell('admin-matches', `<div class="row" style="justify-content:space-between;align-items:flex-start"><div><h1>Admin matches</h1><p class="hint">People named as a group’s admin in a group request who are now in TrailSafe. Checked every Monday morning; last checked ${when(d.checked_at)}. A mobile only matches when the person has confirmed theirs with the code.</p></div><button class="btn" id="now">Check now</button></div>
    ${list.length ? list.map(card).join('') : '<div class="panel"><p>No matches right now. Nobody named as an admin has joined TrailSafe since the last check.</p></div>'}
    ${waiting.length ? `<h2 style="margin-top:28px">Not in TrailSafe yet</h2><p class="hint">Named as an admin in a request. Checked again every Monday.</p>
      <table><tr><th>Name</th><th>Mobile</th><th>Group</th><th>Nominated by</th></tr>${waiting.map((w) => `<tr><td><b>${esc(w.nominee_name)}</b></td><td>${w.nominee_mobile ? esc(localMobile(w.nominee_mobile)) : '<span class="muted">not given</span>'}</td><td>${esc(w.group_name)}</td><td>${esc(w.asked_by_full)}, ${day(w.asked_at)}</td></tr>`).join('')}</table>` : ''}`)
  $('#now').onclick = () => guard(async () => { $('#now').disabled = true; const { data: r } = await api('admin_matches_check'); toast(r.found ? `${r.found} new ${r.found === 1 ? 'match' : 'matches'}.` : 'No new matches.'); viewAdminMatches() })
  document.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => guard(async () => {
    const x = list[+b.dataset.ok], sel = $(`#g${b.dataset.ok}`), to = sel.value, gname = sel.selectedOptions[0].textContent
    if (!to) return toast('Pick the group to make them admin of.')
    const n = x.full_name
    const how = x.now_community_id === to ? { text: `${n} is already a member of ${gname} and becomes its admin. They get a notification and a message: they’re now its admin, nominated by ${x.asked_by_full}.`, verb: 'Make admin' }
      : x.now_community_id ? { text: `${n} moves from ${x.now_community} to ${gname} straight away and becomes its admin. A live alert of theirs ends, and they press Start again.${x.now_role === 'admin' ? ` They are an admin of ${x.now_community} now and stop being one there: check it has another admin.` : ''} They get a notification and a message: they’re now its admin, nominated by ${x.asked_by_full}.`, verb: 'Move and make admin' }
      : { text: `${n} joins ${gname} straight away as its admin, with no community join code. They get a notification and a message: they’re now its admin, nominated by ${x.asked_by_full}.`, verb: 'Add and make admin' }
    if (!(await confirmBox({ title: `Make ${n} the admin of ${gname}?`, ...how }))) return
    await api('admin_match_approve', { match: x.id, community: to }); toast(`${n} is now the admin of ${gname}.`); viewAdminMatches()
  })))
  document.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => guard(async () => {
    const x = list[+b.dataset.no]
    if (!(await confirmBox({ title: `Not ${x.full_name}?`, text: `This match is hidden and won’t come back. ${x.full_name} stays as they are. The request still names ${x.nominee_name}, so the right person can still be found later.`, verb: 'Not them' }))) return
    await api('admin_match_dismiss', { match: x.id }); toast('Hidden.'); viewAdminMatches()
  })))
}
// Requests from before wf-70 (today's form): the page as it was.
function viewOldRequest(r) {
  shell('requests', `<p><a href="#/requests">‹ Group requests</a></p><h1>${esc(r.group_name)}</h1><p class="hint">Asked by ${esc(r.asker_name || 'a former member')}${r.asker_mobile ? ' · ' + esc(localMobile(r.asker_mobile)) : ''}${r.asker_email ? ' · ' + esc(r.asker_email) : ''} · ${when(r.created_at)} · ${pill(r.status)}</p>
    <div class="panel"><label>Where do they run, hike or ride?</label><p>${esc(r.where_text)}</p><label>How we can verify the group</label><p>${esc(r.how_to_verify)}</p>
    ${r.is_admin === true ? '<label>Is the person the group’s admin?</label><p>Yes</p>' : r.is_admin === false ? `<label>Is the person the group’s admin?</label><p>No. The admin is <b>${esc(r.admin_name || '')}</b>${r.admin_mobile ? ', ' + esc(localMobile(r.admin_mobile)) : ''}</p>` : ''}
    <div class="row" style="margin-top:18px">${r.status === 'done' ? '<span class="muted">A community was created from this request.</span>' : `<a class="btn go" href="#/community/new?from=${id}" style="text-decoration:none">Create community</a>`}<a class="btn" href="#/requests" style="text-decoration:none">Back</a>${r.asker_mobile || r.admin_mobile ? '<span style="width:14px"></span>' : ''}${r.asker_mobile ? `<a class="btn" target="_blank" rel="noopener" style="text-decoration:none" href="${esc(waLink(r.asker_mobile, `Hi ${String(r.asker_name || '').split(' ')[0]}, this is Jansen from TrailSafe, about your request to add ${r.group_name}. `))}">WhatsApp ${esc(String(r.asker_name || 'them').split(' ')[0])}</a>` : ''}${r.admin_mobile ? `<a class="btn" target="_blank" rel="noopener" style="text-decoration:none" href="${esc(waLink(r.admin_mobile, `Hi ${String(r.admin_name || '').split(' ')[0]}, this is Jansen from TrailSafe. Someone asked us to add ${r.group_name}, and said you are the group’s admin. `))}">WhatsApp the admin</a>` : ''}</div></div>`)
}
async function viewRequest(id) {
  const [{ data }, { data: regions }] = await Promise.all([api('group_requests'), api('regions')]); const raw = data.find((x) => x.id === id)
  if (!raw) return toast('Unknown request.')
  if (raw.status === 'new') { await api('set_group_request_status', { id, status: 'read' }); raw.status = 'read'; if (!needsYou(raw)) counts.requests = Math.max(0, counts.requests - 1); void refreshCounts() }
  if (!raw.via) return viewOldRequest(raw)
  const r = norm(raw), open = !r.live_how && r.status !== 'declined' && r.status !== 'withdrawn'
  const taken = open && !!r.area_name && !r.concerns && !!r.asked_group && r.vouches.length >= 3   // wf-70b: the name went live meanwhile
  const first = String(r.asker_name || 'them').split(' ')[0]
  const wa = r.asker_mobile ? `<a class="btn" target="_blank" rel="noopener" style="text-decoration:none" href="${esc(waLink(r.asker_mobile, `Hi ${first}, this is Jansen from TrailSafe, about your request to start ${r.group_name}. `))}">WhatsApp ${esc(first)}</a>` : ''
  const vouches = r.vouches.length ? `<table><tr><th>Vouched by</th><th>When</th></tr>${r.vouches.map((v) => `<tr><td>${esc(v.name)}</td><td>${when(v.at)}</td></tr>`).join('')}</table>` : '<p class="muted">Nobody yet.</p>'
  const area = r.area_name ? `<p>${esc(r.area_name)} <span class="muted">(${r.live_how && r.live_how !== 'member' && raw.region_name ? 'map area' : 'from their phone, confirmed by them'})</span></p>`
    : !open ? `<p><span class="red">Typed: ${esc(r.area_typed)}</span></p>`
    : `<p><span class="red">Typed: ${esc(r.area_typed)}</span>. No map area matched, so this request waits for you.</p><label>Map area for the new group</label><select id="rg">${regions.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}<option value="">None yet (add one in Trail areas, then set it in Communities)</option></select>`
  shell('requests', `<p><a href="#/requests">‹ Group requests</a></p><h1>${esc(r.group_name)}</h1><p class="hint">Started by ${esc(r.asker_name || 'a former member')}${r.asker_mobile ? ' · ' + esc(localMobile(r.asker_mobile)) + ' <b class="ok">✓ verified</b>' : ''}${r.asker_email ? ' · ' + esc(r.asker_email) : ''} · ${when(r.created_at)} · ${reqState(r)}</p>
    <div class="panel" style="display:grid;grid-template-columns:1fr 280px;gap:24px">
      <div><label>Area</label>${area}
        <label>Link to the group’s page</label><p>${r.proof_link ? `<a href="${esc(r.proof_link)}" target="_blank" rel="noopener">${esc(r.proof_link)}</a>` : '<span class="muted">None given</span>'}</p>
        ${r.moved_from ? `<label>Started by a member</label><p>Already vouched into <b>${esc(r.moved_from)}</b>, so the group went live straight away and ${esc(first)} moved to it.</p>` : `<label>Asked to vouch</label><p>${r.asked_group ? `Members of <b>${esc(r.asked_group)}</b> (${r.asked_members} members)` : '<span class="muted">Nobody: they asked TrailSafe to check</span>'}</p><label>Vouches (${r.vouches.length} of 3)</label>${vouches}${r.concerns ? `<p class="red" style="margin-top:8px">${r.concerns} concern${r.concerns === 1 ? '' : 's'} raised by members of ${esc(r.asked_group || '')}, so it waits for you. WhatsApp ${esc(first)} if you want to ask about it.</p>` : ''}`}
        ${r.moved_from ? `<p class="hint" style="margin-top:14px">Check the screenshots. If something is wrong, WhatsApp ${esc(first)}; a group can be removed in Communities, as today.${r.area_typed ? ` Its area was typed, so give it a map area in <a href="#/community/${r.community_id}">Communities</a>.` : ''}</p><div class="row" style="margin-top:14px">${r.checked ? `<span class="muted">Checked ${when(r.checked_at)}.</span>` : '<button class="btn go" id="ck">Mark checked</button>'}<span style="width:14px"></span>${wa}</div>`
        : r.live_how === 'vouches' ? `<p class="hint" style="margin-top:14px">Went live on its own ${when(r.done_at)}, after 3 vouches. <a href="#/community/${r.community_id}">Open the group</a>. Check the screenshots. If something is wrong, WhatsApp ${esc(first)}; a group can be removed in Communities, as today.</p><div class="row" style="margin-top:14px">${r.checked ? `<span class="muted">Checked ${when(r.checked_at)}.</span>` : '<button class="btn go" id="ck">Mark checked</button>'}<span style="width:14px"></span>${wa}</div>`
        : !open ? `<p class="hint" style="margin-top:14px">${r.status === 'declined' ? `Declined ${when(r.done_at)}.` : r.status === 'withdrawn' ? `Withdrawn by ${esc(first)} ${when(r.done_at)}. The screenshots are deleted.` : `Live since ${when(r.done_at)}. <a href="#/community/${r.community_id}">Open the group</a>.`}</p><div class="row" style="margin-top:14px">${wa}</div>` : `<p class="hint" style="margin-top:14px">${taken ? `<b>3 members vouched, but a group with this name went live meanwhile</b>, so this request can’t go live. WhatsApp ${esc(first)} about it, then decline.` : `Approving creates the group in this area and adds ${esc(first)} as its first member (not admin), with a “Your group is live” notification. ${r.area_name ? 'When the third vouch arrives, the same happens on its own.' : 'A typed area always waits for you, even after 3 vouches.'}`}</p>
        <div class="row" style="margin-top:14px">${taken ? '' : '<button class="btn go" id="ap">Approve and create group</button>'}<button class="btn" id="dc">Decline</button><span style="width:14px"></span>${wa}</div>`}</div>
      <div><label>Screenshots</label>${(r.screenshots || []).length ? `<div style="display:flex;gap:6px">${r.screenshots.map((p, n) => `<a id="sh${n}" target="_blank" rel="noopener"><img class="shot" alt="Screenshot ${n + 1}" style="width:86px;min-height:60px;background:#EFEBE0"></a>`).join('')}</div><p class="muted" style="font-size:13px">1. The group · 2. Them in it · 3. Their WhatsApp number. Click to enlarge.</p><p style="font-size:14px;margin-top:6px">Number on 3 should be <b>${esc(localMobile(r.verified_mobile || r.asker_mobile))}</b>${r.verified_mobile ? ' (verified)' : ''}.</p><p class="muted" style="font-size:13px">Deleted 30 days after you decide.</p>` : '<p class="muted">Deleted (30 days after the decision).</p>'}</div>
    </div>`)
  ;(r.screenshots || []).forEach((p, n) => guard(async () => {
    const u = (await api('screenshot', { path: p, bucket: 'group' })).url, a = $(`#sh${n}`)
    if (a) { a.href = u; a.querySelector('img').src = u }
  }))
  const btn = (sel, fn) => { const b = $(sel); if (b) b.onclick = () => guard(fn) }
  btn('#ap', async () => {
    const region = $('#rg') ? $('#rg').value : ''
    if (!(await ask(`Create ${r.group_name}?`, `${first} becomes its first member (not admin) and gets a “Your group is live” notification.`, 'Approve and create group'))) return
    await api('group_request_approve', { id, region: region || null }); toast(`${r.group_name} is live.`); viewRequest(id)
  })
  btn('#dc', async () => {
    if (!(await ask('Decline this request?', `${first} gets a notification: “${r.group_name} isn’t on TrailSafe yet. We couldn’t confirm the group from your request. Questions? Email jansen@trailsafety.app and we’ll help.”`, 'Decline'))) return
    await api('group_request_decline', { id }); toast('Declined.'); viewRequest(id)
  })
  btn('#ck', async () => { await api('group_request_checked', { id }); toast('Marked checked.'); viewRequest(id) })
}

// ---- Problems the app found by itself (PROBLEMS-1): one row per kind of failure, with how often it happened ----
async function viewProblems() {
  const { data } = await api('problems'); counts.problems = data.filter((x) => x.status === 'new').length
  shell('problems', `<h1>Problems</h1><p class="hint">Failures the app found by itself. One line for each kind of problem, with how many times it happened. No names, emails or positions. A line comes back as New if it happens again after you marked it Done.</p>
    ${data.length ? `<table><tr><th>Last seen</th><th>Times</th><th>Where</th><th>Phone</th><th>What happened</th><th>Status</th><th></th></tr>
    ${data.map((x) => `<tr><td>${when(x.last_seen)}</td><td>${x.times}</td><td>${esc(x.where_text || '')}</td><td>${esc([x.platform, x.os_version, x.model, x.app_version && 'app ' + x.app_version].filter(Boolean).join(' · '))}</td>
      <td>${esc(x.message)}${x.stack ? `<details><summary>Stack</summary><pre style="white-space:pre-wrap;font-size:12px">${esc(x.stack)}</pre></details>` : ''}</td><td>${pill(x.status)}</td>
      <td>${x.status === 'done' ? '' : `<button class="btn small go" data-sig="${x.signature}">Done</button>`}</td></tr>`).join('')}</table>` : '<p class="hint" style="margin-top:18px">Nothing has gone wrong.</p>'}`)
  document.querySelectorAll('button[data-sig]').forEach((b) => (b.onclick = () => guard(async () => { await api('set_problem_status', { signature: b.dataset.sig, status: 'done' }); viewProblems() })))
}

// ---- Q / R: from members (wf-87): concerns, bug reports and feature requests in one list, each with its own conversation ----
const KIND = { concern: 'Concern', report: 'Concern', bug: 'Bug report', feature: 'Feature request', both: 'Bug and feature', message: 'Message' }
const firstName = (n) => String(n || 'this member').split(' ')[0]
const vouchesOf = (p) => (p.needed ? `${p.vouches} of ${p.needed} vouches` : `${p.vouches} ${p.vouches === 1 ? 'vouch' : 'vouches'}`)
const aboutState = (p) => { const d = daysAgo(p.requested_at)
  return p.state === 'waiting' ? `${d < 1 ? 'Asked today' : `Waiting ${d} ${d === 1 ? 'day' : 'days'}`} · ${vouchesOf(p)}${p.ends_at ? ` · ends by itself on ${dayOf(p.ends_at)}` : ''}`
    : p.state === 'group' ? `Is starting a new group, ${p.group_name} · ${vouchesOf(p)}` : p.state === 'in' ? `Got in on ${dayOf(p.decided_at)}` : `Request ended on ${dayOf(p.decided_at)}` }
// Ticks on our own messages: one when Google or Apple took it for their phone, two when they opened it in the app.
const ticks = (x, m) => (m.read_at ? '<span class="tick read" role="img" aria-label="Read">✓✓</span>' : x.delivered_at && new Date(x.delivered_at) >= new Date(m.at) ? '<span class="tick" role="img" aria-label="Delivered">✓</span>' : '')
const dayOf = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
async function viewFeedback(f) {
  const { data } = await api('from_members'); counts.feedback = data.filter((x) => x.status === 'new').length
  const rows = data.filter((x) => f === 'all' || (f === 'new' ? x.status === 'new' : f === 'concern' ? ['concern', 'report'].includes(x.kind) : f === 'bug' ? ['bug', 'both'].includes(x.kind) : ['feature', 'both'].includes(x.kind)))
  const tab = (k, l) => `<a class="btn small ${f === k ? 'go' : ''}" href="#/feedback?f=${k}" style="text-decoration:none">${l}</a>`
  const cut = (t) => esc(t.length > 110 ? t.slice(0, 110).replace(/\s\S*$/, '') + '…' : t)
  const last = (x) => x.thread[x.thread.length - 1]
  shell('feedback', `<h1>From members</h1><div class="row" style="margin-top:12px">${tab('all', 'All')}${tab('concern', 'Concerns')}${tab('bug', 'Bug reports')}${tab('feature', 'Feature requests')}${tab('new', 'New only')}</div>
    <table><tr><th>From</th><th>What</th><th>Last message</th><th>When</th><th>Status</th></tr>
    ${rows.map((x) => `<tr class="click" data-id="${x.id}"><td><b>${esc(x.sender_name || 'A former member')}</b></td><td>${KIND[x.kind] || x.kind}${x.about ? `<br><small class="muted">about ${esc(x.about.name)}</small>` : x.message_title ? `<br><small class="muted">answer to “${esc(x.message_title)}”</small>` : ''}</td><td>${last(x).by === 'us' ? `${ticks(x, last(x))} <span class="muted">You:</span> ` : ''}${cut(last(x).body)}</td><td>${when(last(x).at)}</td><td>${pill(x.status)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing here.</td></tr>'}</table>`)
  document.querySelectorAll('tr.click').forEach((t) => (t.onclick = () => (location.hash = `#/report/${t.dataset.id}`)))
}
async function viewReport(id) {
  const { data } = await api('from_members'); const x = data.find((r) => r.id === id)
  if (!x) return toast('Unknown report.')
  if (x.status === 'new') { await api('mark_member_message', { id, status: 'read' }); x.status = 'read'; counts.feedback = Math.max(0, counts.feedback - 1); void refreshCounts() }
  const f = firstName(x.sender_name), p = x.about
  const bubble = (m) => `<div class="msg ${m.by === 'us' ? 'us' : ''}"><small>${m.by === 'us' ? 'You' : x.sender_name ? esc(f) : 'A former member'} · ${when(m.at)}</small><p>${esc(m.body)}</p>${m.by === 'us' ? `<small class="seen">${ticks(x, m)} ${m.read_at ? `Read ${when(m.read_at)}` : ticks(x, m) ? 'Delivered' : 'Sent'}</small>` : ''}</div>`
  const ask = p ? `Hi ${firstName(p.name)}, this is Jansen from TrailSafe, about your request to join ${x.community.name}. ` : ''
  const mail = p?.email && !hiddenEmail(p.email) ? `mailto:${p.email}?subject=${encodeURIComponent(`Your request to join ${x.community.name} on TrailSafe`)}&body=${encodeURIComponent(ask)}` : ''
  shell('feedback', `<p><a href="#/feedback">‹ From members</a></p><h1>${p ? `Concern about ${esc(p.name)}` : KIND[x.kind] || x.kind}</h1><p class="hint">From ${esc(x.sender_name || 'a former member')}${x.community ? ' · ' + esc(x.community.name) : ''}${x.message_title ? ` · answer to “${esc(x.message_title)}”` : ''}${x.device ? ` · ${esc(x.device.model)} · app ${esc(x.device.app_version)}` : ''} · ${pill(x.status)}</p>
    ${p ? `<div class="panel about"><div><b>${esc(p.name)}</b><br><span class="muted">${esc(aboutState(p))}</span></div>
      ${p.state === 'waiting' ? `<div class="row"><button class="btn small" id="letin">Let them in now</button><button class="btn small warn" id="ign">Ignore</button>${p.mobile ? `<a class="btn small" target="_blank" rel="noopener" href="${esc(waLink(p.mobile, ask))}">Ask on WhatsApp</a>` : ''}${mail ? `<a class="btn small" href="${esc(mail)}">Email</a>` : ''}</div>` : p.state === 'group' ? `<a class="btn small" href="#/request/${esc(p.group_request)}">Open the request</a>` : ''}</div>` : ''}
    <div class="panel"><div class="thread">${x.thread.map(bubble).join('')}</div><div id="shot"></div>
    ${x.sender_name ? `<textarea id="reply" rows="3" maxlength="1000" placeholder="Write to ${esc(f)}…" aria-label="Write to ${esc(f)}"></textarea>` : ''}
    <div class="row" style="margin-top:10px">${x.sender_name ? '<button class="btn go" id="sendr" disabled>Send reply</button>' : ''}${x.status === 'done' ? '' : '<button class="btn" id="dn">Done</button>'}</div>
    <p class="hint">${x.sender_name ? `${esc(f)} gets a notification and reads it in the app.${p ? ` ${esc(firstName(p.name))} isn’t told.` : ''}` : 'This member deleted their account, so a reply can’t reach them.'}</p></div>`)
  if (p) { const r = { user_id: p.user_id, full_name: p.name, moving_from: p.moving_from }
    if ($('#letin')) $('#letin').onclick = () => guard(async () => { if (await letThemIn(x.community, r)) viewReport(id) })
    if ($('#ign')) $('#ign').onclick = () => guard(async () => { if (await ignoreThem(x.community, r)) viewReport(id) }) }
  if (x.screenshot_path) guard(async () => { const s = await api('screenshot', { path: x.screenshot_path }); $('#shot').innerHTML = `<label>Picture</label><img class="shot" alt="Screenshot" src="${esc(s.url)}">` })
  if (x.sender_name) {
    $('#reply').oninput = () => { $('#sendr').disabled = !$('#reply').value.trim() }
    $('#sendr').onclick = () => guard(async () => { const b = $('#sendr'); b.disabled = true; try { await api('reply_member', { id, body: $('#reply').value.trim() }) } catch (e) { b.disabled = false; throw e } toast(`Sent to ${f}.`); viewReport(id) })
  }
  const dn = $('#dn'); if (dn) dn.onclick = () => guard(async () => { await api('mark_member_message', { id, status: 'done' }); toast('Marked done.'); location.hash = '#/feedback' })
}

// ---- L: audit trail ----
async function viewAudit() {
  const { data } = await api('audit_trail')
  shell('audit', `<h1>Audit trail</h1><p class="hint">Kept 24 months. Newest first.</p><table><tr><th>When</th><th>Who</th><th>What</th></tr>
    ${data.map((a) => `<tr><td>${when(a.at)}</td><td>${esc(a.who)}</td><td>${esc(a.action.replace(/_/g, ' '))}${a.subject ? ' · ' + esc(a.subject) : ''}${a.community ? ' · ' + esc(a.community) : ''}${a.detail ? ' · ' + esc(a.detail) : ''}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Nothing yet.</td></tr>'}</table>`)
}


// ---- wf-22: trail areas (the free coffee, Q-58) ----
// The owner picks an uploaded map, drags a loop around a trail network, names it and saves it. An area is saved as points on the earth
// (not as part of a map file), so a map update leaves every area where it was. Anyone inside any area, out and moving, counts (a later step).
const MAP_BUCKET = 'https://maps.trailsafety.app/'
const MAP_BUCKET_FALLBACK = 'https://pub-bdde5cbc9ef549bab2bb38050a68c606.r2.dev/'   // kept in case our own address ever has trouble
let trailMap = null, mapProtocol = null
// Opens an uploaded map file from our own address, else from the old one. `hdr` null: neither could be loaded.
async function openMapFile(file) {
  for (const base of [MAP_BUCKET, MAP_BUCKET_FALLBACK]) {
    const url = base + file, f = new pmtiles.PMTiles(url)
    mapProtocol.add(f)
    try { return { url, hdr: await f.getHeader() } } catch { /* try the next address */ }
  }
  return { url: MAP_BUCKET + file, hdr: null }
}
const ringKm2 = (ring) => { const mlat = ring.reduce((s, p) => s + p[1], 0) / ring.length, kx = 111320 * Math.cos((mlat * Math.PI) / 180); let s = 0
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; s += p[0] * kx * q[1] * 110540 - q[0] * kx * p[1] * 110540 }); return Math.abs(s) / 2 / 1e6 }
const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const segHit = (a, b, c, d) => { const d1 = cross2(c, d, a), d2 = cross2(c, d, b), d3 = cross2(a, b, c), d4 = cross2(a, b, d); return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0)) }
const hitPoint = (a, b, c, d) => { const t = cross2(c, d, a) / (cross2(c, d, a) - cross2(c, d, b)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }
// the same three checks the server makes (it is the one that decides): shape, crossing itself, under 1 km²
function ringProblem(ring) {
  const n = ring.length; if (n < 3 || n > 400) return 'shape'
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; if (segHit(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) return 'crossing' }
  return ringKm2(ring) < 1 ? 'small' : null
}
// a loop drawn past its own start crosses itself: cut off the tail before the crossing, as a lasso does
function trimLoop(p) {
  for (let i = 0; i < p.length - 1; i++) for (let j = i + 2; j < p.length - 1; j++) if (segHit(p[i], p[i + 1], p[j], p[j + 1])) return [hitPoint(p[i], p[i + 1], p[j], p[j + 1]), ...p.slice(i + 1, j + 1)]
  return p
}
function simplify(pts, tol) {
  if (pts.length < 3) return pts
  const a = pts[0], b = pts[pts.length - 1], L = Math.hypot(b.x - a.x, b.y - a.y) || 1
  let max = 0, idx = 0
  for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((b.x - a.x) * (a.y - pts[i].y) - (a.x - pts[i].x) * (b.y - a.y)) / L; if (d > max) { max = d; idx = i } }
  return max <= tol ? [a, b] : simplify(pts.slice(0, idx + 1), tol).slice(0, -1).concat(simplify(pts.slice(idx), tol))
}
const TRAIL_STYLE = (url) => ({
  version: 8,
  glyphs: 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf',
  sources: { base: { type: 'vector', url: `pmtiles://${url}`, attribution: '© OpenStreetMap contributors' } },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#F3F1EA' } },
    { id: 'earth', type: 'fill', source: 'base', 'source-layer': 'earth', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#ECE9DE' } },
    { id: 'wood', type: 'fill', source: 'base', 'source-layer': 'landuse', filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['in', ['get', 'kind'], ['literal', ['park', 'forest', 'wood', 'nature_reserve', 'national_park']]]], paint: { 'fill-color': '#DCE6CB' } },
    { id: 'water', type: 'fill', source: 'base', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#B9D7E6' } },
    { id: 'water-lines', type: 'line', source: 'base', 'source-layer': 'water', filter: ['in', ['get', 'kind'], ['literal', ['river', 'stream']]], paint: { 'line-color': '#B9D7E6', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 15, 2.5] } },
    { id: 'road-minor', type: 'line', source: 'base', 'source-layer': 'roads', filter: ['in', ['get', 'kind'], ['literal', ['minor_road', 'medium_road', 'other']]], paint: { 'line-color': '#D2CCBC', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 15, 2.5] } },
    { id: 'road-major', type: 'line', source: 'base', 'source-layer': 'roads', filter: ['in', ['get', 'kind'], ['literal', ['major_road', 'highway']]], paint: { 'line-color': '#BDB49C', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.8, 15, 4] } },
    { id: 'trails', type: 'line', source: 'base', 'source-layer': 'roads', filter: ['==', ['get', 'kind'], 'path'], paint: { 'line-color': '#8A6A45', 'line-dasharray': [3, 1.6], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.9, 15, 1.8] } },
    { id: 'places', type: 'symbol', source: 'base', 'source-layer': 'places', filter: ['in', ['get', 'kind'], ['literal', ['locality', 'neighbourhood', 'macrohood']]], layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12 }, paint: { 'text-color': '#3A3F37', 'text-halo-color': '#F3F1EA', 'text-halo-width': 1.4 } },
  ],
})
// ---- wf-39 Out now (signed off 24 Nov 2026, "anonymous dots only"): everyone out right now as dots, per uploaded map. The server sends
// positions only (no id, name, community or mode). A member who hides their location comes with no position (owner, 3 Dec 2026): counted,
// never drawn. Refreshes every 30 seconds while the page is open.
let outMap = null, outTimer = null
// wf-39 Out now, per community since wf-67: the list counts each person once, in their own community (a map file's rectangle overlaps
// its neighbours, so counting by map counted some people twice). The dots stay anonymous: no name, no community. A community opens the
// map its members out are on (the server says roughly where, to about 11 km), its own linked map first; with nobody to show, the linked map.
async function viewOutNow(communityId) {
  if (outMap) { outMap.remove(); outMap = null }
  clearTimeout(outTimer)
  const [{ data: maps }, { data: first }, { data: firstC }, { data: week }] = await Promise.all([api('trail_maps'), api('out_now'), api('out_now_communities'), api('outings_7d')])
  if (!maps.length) return shell('out-now', `<h1>Out now</h1><p class="hint">There is no uploaded map yet.</p>`)
  if (!mapProtocol) { mapProtocol = new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', mapProtocol.tile) }
  const cur = firstC.find((c) => c.community_id === communityId) || [...firstC].sort((a, b) => b.out - a.out)[0]
  const linked = maps.find((x) => x.id === cur?.region_id) || maps[0]
  const covers = (h, lat, lng) => !!h && lng >= h.minLon && lng <= h.maxLon && lat >= h.minLat && lat <= h.maxLat
  const theirs = (h) => (cur?.places || []).filter(([lat, lng]) => covers(h, lat, lng))
  let m = linked, open = await openMapFile(linked.file)
  if (cur?.places?.length && !theirs(open.hdr).length) for (const x of maps.filter((y) => y.id !== linked.id)) {   // away from their own map: find the one they are on
    const o = await openMapFile(x.file)
    if (theirs(o.hdr).length) { m = x; open = o; break }
  }
  const { url, hdr } = open
  const inside = (p) => p.lat != null && covers(hdr, p.lat, p.lng)
  const side = (cs) => {
    const t = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    const out = cs.filter((c) => c.out).sort((a, b) => b.out - a.out || a.name.localeCompare(b.name)), none = cs.filter((c) => !c.out)
    return `<h2>${out.reduce((n, c) => n + c.out, 0)} out now</h2>
      ${out.map((c) => `<a class="arow${c.community_id === cur?.community_id ? ' on' : ''}" href="#/out-now/${c.community_id}"><b>${esc(c.name)}</b><small>${c.out} out${c.hidden ? `, ${c.hidden} with location hidden` : ''}</small></a>`).join('')}
      ${none.length ? `<div class="arow"><b>Nobody out</b><small>${none.map((c) => esc(c.name)).join(', ')}</small></div>` : ''}
      <p class="muted">Updated ${t}. Refreshes every 30 seconds.</p>`
  }
  // wf-69: every community in one table under the map: members, out now (refreshes with the list), outings in the last 7 days (loaded once).
  // An outing is every press of Out, even for a minute, so a quick test still shows after it ends. Counts only.
  const table = (cs) => {
    const now = Object.fromEntries(cs.map((c) => [c.community_id, c.out]))
    const rows = [...week].sort((a, b) => b.members - a.members || a.name.localeCompare(b.name))
    return `<h2 style="margin-top:22px">Every community</h2><table><tr><th>Community</th><th>Members</th><th>Out now</th><th>Outings, last 7 days</th></tr>
      ${rows.map((c) => `<tr><td><a href="#/out-now/${c.community_id}"><b>${esc(c.name)}</b></a></td><td>${c.members}</td><td>${now[c.community_id] || 0}</td><td>${c.outings}</td></tr>`).join('')}</table>
      <p class="hint">An outing is every time a member pressed Out, even for a minute, counted in their own community. Today included.</p>`
  }
  const where = () => !cur?.out ? '' : theirs(hdr).length ? `, where ${esc(cur.name)} is out`
    : cur.places?.length ? `. ${esc(cur.name)} is out somewhere no uploaded map covers` : ''
  const onmap = (pts) => `Map: <b>${esc(m.name)}</b>${where()}. Dots on it now, from any community: ${pts.filter(inside).length}.`
  const fc = (pts) => ({ type: 'FeatureCollection', features: pts.filter((p) => p.lat != null).map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) })
  shell('out-now', `<h1>Out now</h1><p class="hint">Members out on the trails right now, counted in their own community. On the map they are anonymous dots: no names, the same view a member has from home. Members who hide their location are counted, with no dot.</p>
    <p id="onmap" class="muted" style="margin:0 0 10px">${onmap(first)}</p>
    <div class="ta"><div id="taside">${side(firstC)}</div><div id="tamap"></div></div><div id="taweek">${table(firstC)}</div>`)
  const map = (outMap = new maplibregl.Map({ container: 'tamap', style: TRAIL_STYLE(url), center: hdr ? [(hdr.minLon + hdr.maxLon) / 2, (hdr.minLat + hdr.maxLat) / 2] : [22.46, -33.96], zoom: 10, attributionControl: { compact: true } }))
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
  map.on('load', () => {
    const all = first.filter(inside), own = all.filter((p) => theirs(hdr).some(([lat, lng]) => Math.abs(p.lat - lat) <= 0.051 && Math.abs(p.lng - lng) <= 0.051))
    const here = own.length ? own : all   // zoom to where this community is, else to where people are; the whole map when nobody is out on it
    if (here.length) map.fitBounds([[Math.min(...here.map((p) => p.lng)), Math.min(...here.map((p) => p.lat))], [Math.max(...here.map((p) => p.lng)), Math.max(...here.map((p) => p.lat))]], { padding: 80, maxZoom: 13, animate: false })
    else if (hdr) map.fitBounds([[hdr.minLon, hdr.minLat], [hdr.maxLon, hdr.maxLat]], { padding: 20, animate: false })
    map.addSource('out', { type: 'geojson', data: fc(first) })
    map.addLayer({ id: 'out-dots', type: 'circle', source: 'out', paint: { 'circle-radius': 6, 'circle-color': '#2b4c3a', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } })
  })
  const tick = async () => {
    if (outMap !== map || !document.getElementById('tamap') || !location.hash.startsWith('#/out-now')) { if (outMap === map) { map.remove(); outMap = null } return }
    try {
      const [{ data: pts }, { data: cs }] = await Promise.all([api('out_now'), api('out_now_communities')])
      map.getSource('out')?.setData(fc(pts)); $('#taside').innerHTML = side(cs); $('#taweek').innerHTML = table(cs)
      $('#onmap').innerHTML = onmap(pts)
    } catch { /* try again next time */ }
    outTimer = setTimeout(tick, 30000)
  }
  outTimer = setTimeout(tick, 30000)
}
const trailMsg = (e) => ({ small: 'That loop is too small, or it crosses itself. Try again.', crossing: 'That loop is too small, or it crosses itself. Try again.', shape: 'That loop can’t be used. Try again.', name: 'Please give the area a name.' }[e.message] || say(e))

async function viewTrailAreas(regionId) {
  if (trailMap) { trailMap.remove(); trailMap = null }
  const { data: maps } = await api('trail_maps')
  if (!maps.length) return shell('trail-areas', `<h1>Trail areas</h1><p class="hint">There is no uploaded map yet. Upload a map first; areas are drawn on a map.</p>`)
  const cur = maps.find((m) => m.id === regionId) || maps[0]
  const { data: areas } = await api('trail_areas', { region: cur.id })
  const fmt = (iso) => new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
  // an update notice, once: the map's version changed since this browser last looked
  let note = ''
  try { const k = `ts.console.mapver.${cur.slug}`, seen = localStorage.getItem(k); if (seen && Number(seen) !== cur.version && areas.length) note = `<p class="okmsg">The ${esc(cur.name)} map was updated on ${new Date(cur.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}. Your ${areas.length} area${areas.length === 1 ? ' is' : 's are'} exactly where you drew ${areas.length === 1 ? 'it' : 'them'}.</p>`; localStorage.setItem(k, String(cur.version)) } catch { /* the notice is a nicety */ }
  shell('trail-areas', `<h1>Trail areas</h1><p class="hint">Where time on the trail counts towards the free coffee. Anyone inside any area, out and moving, counts; anywhere else doesn’t.</p>
    <div class="row" style="margin-top:14px"><label for="mapsel" style="margin:0">Map to draw on</label>
      <select id="mapsel">${maps.map((m) => `<option value="${m.id}" ${m.id === cur.id ? 'selected' : ''}>${esc(m.name)} · updated ${esc(fmt(m.updated_at))}</option>`).join('')}</select><small class="muted">the uploaded maps</small></div>${note}
    <div class="ta"><div id="taside"></div><div id="tamap"></div></div>`)
  $('#mapsel').onchange = (e) => { location.hash = `#/trail-areas/${e.target.value}` }

  if (!mapProtocol) { mapProtocol = new pmtiles.Protocol(); maplibregl.addProtocol('pmtiles', mapProtocol.tile) }
  const { url, hdr } = await openMapFile(cur.file)          // without a header the map still opens
  const map = (trailMap = new maplibregl.Map({ container: 'tamap', style: TRAIL_STYLE(url), center: hdr ? [(hdr.minLon + hdr.maxLon) / 2, (hdr.minLat + hdr.maxLat) / 2] : [22.46, -33.96], zoom: 10, attributionControl: { compact: true } }))
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
  const inMap = (ring) => !hdr || ring.some((p) => p[0] >= hdr.minLon && p[0] <= hdr.maxLon && p[1] >= hdr.minLat && p[1] <= hdr.maxLat)
  const fc = () => ({ type: 'FeatureCollection', features: areas.map((a) => ({ type: 'Feature', properties: { id: a.id, name: a.name, out: inMap(a.ring) ? 0 : 1 }, geometry: { type: 'Polygon', coordinates: [[...a.ring, a.ring[0]]] } })) })
  let mode = 'idle', draft = null, trace = [], message = ''
  map.on('load', () => {
    if (hdr) map.fitBounds([[hdr.minLon, hdr.minLat], [hdr.maxLon, hdr.maxLat]], { padding: 20, animate: false })
    map.addSource('areas', { type: 'geojson', data: fc() })
    map.addLayer({ id: 'areas-fill', type: 'fill', source: 'areas', paint: { 'fill-color': ['case', ['==', ['get', 'out'], 1], '#9A9A9A', '#5A9A5B'], 'fill-opacity': 0.35 } })
    map.addLayer({ id: 'areas-line', type: 'line', source: 'areas', paint: { 'line-color': ['case', ['==', ['get', 'out'], 1], '#777', '#3E7A40'], 'line-width': 1.6 } })
    map.addLayer({ id: 'areas-name', type: 'symbol', source: 'areas', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12 }, paint: { 'text-color': '#1E3A2C', 'text-halo-color': '#fff', 'text-halo-width': 1.4 } })
    map.addSource('draft', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'draft-fill', type: 'fill', source: 'draft', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#5A9A5B', 'fill-opacity': 0.35 } })
    map.addLayer({ id: 'draft-line', type: 'line', source: 'draft', paint: { 'line-color': '#B4492C', 'line-width': 2, 'line-dasharray': [3, 2] } })
  })
  const showDraft = (ring, closed) => map.getSource('draft')?.setData({ type: 'FeatureCollection', features: ring && ring.length > 1 ? [{ type: 'Feature', properties: {}, geometry: closed ? { type: 'Polygon', coordinates: [[...ring, ring[0]]] } : { type: 'LineString', coordinates: ring } }] : [] })

  const side = () => {
    const outsideTag = (a) => (inMap(a.ring) ? '' : ' · <b>Outside this map</b>')
    const list = areas.length ? areas.map((a) => `<div class="arow"><b>${esc(a.name)}</b><small>${Math.round(Number(a.area_km2))} km² · added ${esc(new Date(a.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}${outsideTag(a)}</small><button class="btn small warn" data-del="${a.id}" data-n="${esc(a.name)}">Delete</button></div>`).join('') : `<p class="muted">No trail areas yet. Zoom to a town, press <b>Draw an area</b> and circle where the trails are.</p>`
    if (mode === 'drawing') return `<h2>Areas on ${esc(cur.name)} (${areas.length})</h2><p class="muted">Press on the map and drag a loop around the trail network. Let go to close the shape. It doesn’t need to be a neat circle.</p><button class="btn" id="tacancel">Cancel</button>`
    if (mode === 'naming') return `<h2>New area</h2><label for="taname">Name</label><input id="taname" type="text" maxlength="60" placeholder="e.g. George, mountain side" autofocus><p class="muted">About <b>${Math.round(ringKm2(draft))} km²</b>. Anyone inside, out and moving, counts.</p>
      <div class="col"><button class="btn go" id="tasave">Save area</button><button class="btn" id="taagain">Draw again</button><button class="btn" id="tacancel">Cancel</button></div>`
    return `<h2>Areas on ${esc(cur.name)} (${areas.length})</h2>${message ? `<p class="badmsg">${esc(message)}</p>` : ''}${list}<p class="row"><button class="btn go" id="tadraw">${areas.length ? 'Draw another area' : 'Draw an area'}</button></p>${areas.length ? '<p class="muted">Anyone inside any of these areas, out and moving, counts towards their free coffee. Anywhere else doesn’t.</p>' : ''}`
  }
  const render = () => {
    $('#taside').innerHTML = side()
    const on = (id, f) => { const b = $(id); if (b) b.onclick = f }
    on('#tadraw', () => { message = ''; mode = 'drawing'; render() })
    on('#tacancel', () => { mode = 'idle'; draft = null; message = ''; showDraft(null); map.dragPan.enable(); render() })
    on('#taagain', () => { mode = 'drawing'; draft = null; showDraft(null); render() })
    on('#tasave', () => guard(async () => {
      const name = $('#taname').value.trim(); if (!name) return toast('Please give the area a name.')
      try { await api('add_trail_area', { region: cur.id, name, ring: draft }) } catch (e) { if (['sign_in', 'two_step'].includes(e.message)) throw e; message = trailMsg(e); mode = 'idle'; draft = null; showDraft(null); return render() }
      toast('Saved.'); viewTrailAreas(cur.id)
    }))
    document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => guard(async () => {
      if (!(await confirmBox({ title: `Delete “${b.dataset.n}”?`, text: 'People inside it stop earning coffee time there. Time already earned stays.', verb: 'Delete area', danger: true }))) return
      await api('delete_trail_area', { id: b.dataset.del }); toast('Deleted.'); viewTrailAreas(cur.id)
    })))
    map.getCanvas().style.cursor = mode === 'drawing' ? 'crosshair' : ''
    if (mode === 'naming') $('#taname')?.focus()
  }
  // the lasso: press and drag, let go
  let down = false
  const add = (e) => { const last = trace[trace.length - 1], p = e.point; if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 3) { trace.push({ x: p.x, y: p.y, ll: [e.lngLat.lng, e.lngLat.lat] }); showDraft(trace.map((t) => t.ll), false) } }
  const start = (e) => { if (mode !== 'drawing') return; down = true; trace = []; map.dragPan.disable(); add(e) }
  const move = (e) => { if (down) add(e) }
  const stop = () => {
    if (!down) return; down = false; map.dragPan.enable()
    let pts = trace; for (let tol = 3; pts.length > 200 && tol < 40; tol += 3) pts = simplify(trace, tol); if (trace.length > 2) pts = simplify(trace, 3)
    let ring = pts.map((t) => t.ll); ring = trimLoop(ring)
    const problem = ringProblem(ring)
    if (problem) { message = problem === 'shape' ? 'That loop can’t be used. Try again.' : 'That loop is too small, or it crosses itself. Try again.'; mode = 'idle'; showDraft(null); return render() }
    draft = ring; mode = 'naming'; showDraft(ring, true); render()
  }
  map.on('mousedown', start); map.on('mousemove', move); map.on('mouseup', stop)
  map.on('touchstart', start); map.on('touchmove', move); map.on('touchend', stop)
  render()
}

start()


// ---- wf-34 E to H: Touch ID keys (CONSOLE-TOUCHID-1) ----
async function viewTouchId(done = '') {
  const { data: keys } = await api('touch_keys')
  const rows = (keys || []).map((k) => `<tr><td><b>${esc(k.name)}</b>${k.approved ? '' : ' <span class="pill new">Not added from here</span>'}</td><td>${esc(when(k.created_at))}</td><td>${k.last_used_at ? esc(when(k.last_used_at)) : 'Not yet'}</td><td><button class="btn small warn" data-rm="${esc(k.id)}" data-name="${esc(k.name)}" data-at="${esc(when(k.created_at))}">Remove</button></td></tr>`).join('')
  shell('touch-id', `<h1>Touch ID</h1><p class="hint">Sign in to this console with your fingerprint instead of the two codes. The email code and authenticator always work too, as the backup.</p>
    ${done ? `<p class="okmsg">${esc(done)}</p>` : ''}
    <table><tr><th>Touch ID key</th><th>Added</th><th>Last used</th><th></th></tr>${rows || '<tr><td colspan="4" class="muted">No Touch ID keys yet.</td></tr>'}</table>
    <div class="row" style="margin-top:14px"><button class="btn${keys && keys.length ? '' : ' go'}" id="addkey">Add Touch ID on ${keys && keys.length ? 'another' : 'this'} computer</button></div>`)
  $('#addkey').onclick = () => guard(addTouchId)
  document.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => guard(async () => {
    const yes = await confirmBox({ title: 'Remove this Touch ID key?', text: `${b.dataset.name}, added ${b.dataset.at}. It will no longer sign you in. You can add it again later.`, verb: 'Remove', danger: true })
    if (!yes) return
    await api('touch_remove', { id: b.dataset.rm })
    viewTouchId('Removed.')
  })))
}
// F: the authenticator code again, then the Mac's fingerprint window. The server opens a 3-minute add window only after a fresh code.
async function addTouchId() {
  const { data: f } = await sb.auth.mfa.listFactors()
  const factor = (f?.totp ?? []).find((x) => x.status === 'verified')
  if (!factor) return toast('Set up the authenticator first: sign out and sign in with the email code.')
  const m = $('#modal')
  m.innerHTML = `<div class="box"><h2>Add Touch ID</h2><p>To add a Touch ID key, enter the 6-digit code from your authenticator app first. Your Mac then asks for your fingerprint.</p>
    <label for="tc">Authenticator code</label><input id="tc" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code"><div class="err" id="me"></div>
    <p class="muted">This is recorded in the audit trail.</p><div class="row"><button class="btn go" id="yes">Continue</button><button class="btn" id="no">Cancel</button></div></div>`
  m.hidden = false; $('#tc').focus()
  const close = () => { m.hidden = true; m.innerHTML = '' }
  $('#no').onclick = close
  $('#yes').onclick = async () => {
    $('#yes').disabled = true; $('#me').textContent = ''
    const fail = (t) => { $('#me').textContent = t; $('#yes').disabled = false }
    const { error: e1 } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: $('#tc').value.trim() })
    if (e1) return fail('That code did not work. Try again.')
    try { await api('touch_open') } catch (e) { return fail(say(e)) }
    const { error: e2 } = await sb.auth.registerPasskey()
    if (e2) return fail(/exists/i.test(String(e2.code || e2.message)) ? 'This computer already has a Touch ID key for the console.' : 'Touch ID wasn’t added. Try again.')
    close()
    viewTouchId('Touch ID added. Next time, sign in with Touch ID.')
  }
}
