const path = require("path");
const envPath = path.join(__dirname, ".env");
if(require("fs").existsSync(envPath)){
  for(const line of require("fs").readFileSync(envPath, "utf8").split("\n")){
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if(m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const crypto = require("crypto");
const express = require("express");
const cookieParser = require("cookie-parser");
const bcrypt = require("bcryptjs");
const db = require("./db");
const cfg = require("./config.json");
const StripeLib = process.env.STRIPE_SECRET_KEY ? require("stripe") : null;
const stripe = StripeLib ? new StripeLib(process.env.STRIPE_SECRET_KEY) : null;
const STRIPE_ON = !!stripe;
const PRICE = { solo: process.env.STRIPE_PRICE_SOLO, crew: process.env.STRIPE_PRICE_CREW, company: process.env.STRIPE_PRICE_COMPANY };
const PUBLIC_URL = (process.env.PUBLIC_URL || "http://localhost:3000").replace(/\/$/, "");
const planForPrice = id => Object.keys(PRICE).find(k => PRICE[k] && PRICE[k] === id);

const app = express();
app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  if(!stripe) return res.status(400).end();
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET); }
  catch(err){ return res.status(400).send("Bad signature"); }
  try { await handleStripe(event); } catch(err){ console.error("[Stripe webhook]", err.message); }
  res.json({ received: true });
});
app.use(express.json({ limit: "20kb" }));
app.use(cookieParser());

const DEV = process.env.NODE_ENV !== "production";   // in dev, codes are returned so you can test without SMS
const STRICT_CARDS = process.env.STRICT_CARDS === "1"; // "1" = check card numbers with the Luhn test
const TRIAL_DAYS = 14;
const PLANS = { solo: 29, crew: 79, company: 129 };
const MIN = 60e3, DAY = 864e5;

const D = db.data;
let secret = process.env.QK_SECRET || ""; // set from the saved data once it loads (see below)

class HttpError extends Error { constructor(status, message){ super(message); this.status = status; } }
const bad = msg => new HttpError(400, msg);
const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(e => {
  if(e instanceof HttpError) return res.status(e.status).json({ error: e.message });
  console.error(e);
  res.status(500).json({ error: "Something went wrong on our side." });
});

const hmac = s => crypto.createHmac("sha256", secret).update(s).digest("hex");
const newCode = () => String(crypto.randomInt(100000, 1000000));
const norm = e => String(e || "").trim().toLowerCase();
const digits = s => String(s || "").replace(/\D/g, "");
const validEmail = e => /^\S+@\S+\.\S+$/.test(e);
function luhn(num){
  let sum = 0, alt = false;
  for(let i = num.length - 1; i >= 0; i--){
    let n = +num[i];
    if(alt){ n *= 2; if(n > 9) n -= 9; }
    sum += n; alt = !alt;
  }
  return sum % 10 === 0;
}
function validExp(exp){
  if(!/^\d{4}-\d{2}$/.test(exp || "")) return false;
  const now = new Date();
  const cur = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}`;
  return exp >= cur;
}

/* Rate limit: 5 wrong attempts locks that email for 15 minutes. */
const attempts = new Map();
function guard(key){
  const a = attempts.get(key);
  if(a && a.until > Date.now()) throw new HttpError(429, "Too many attempts. Try again in 15 minutes.");
}
function failed(key){
  const a = attempts.get(key) || { n:0, until:0 };
  a.n++;
  if(a.n >= 5){ a.until = Date.now() + 15*MIN; a.n = 0; }
  attempts.set(key, a);
}
const passed = key => attempts.delete(key);

/* Messaging adapters. Replace the console lines with Twilio (SMS) and an email provider when connected. */
const TW = { sid: process.env.TWILIO_ACCOUNT_SID, token: process.env.TWILIO_AUTH_TOKEN, from: process.env.TWILIO_FROM_NUMBER };
const FORCE_TEST = process.env.FORCE_TEST_CODES === "1"; // "1" = never send real email or texts; show codes instead
const SMS_LIVE = !FORCE_TEST && !!(TW.sid && TW.token && TW.from);
async function sendSms(to, body){
  if(!SMS_LIVE){ console.log(`[SMS -> ${to}] ${body}`); return false; }
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TW.sid}/Messages.json`, {
    method: "POST",
    headers: { "Authorization": "Basic " + Buffer.from(TW.sid + ":" + TW.token).toString("base64"),
               "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, From: TW.from, Body: body })
  });
  const data = await r.json().catch(() => ({}));
  if(!r.ok){
    console.error("[Twilio error]", data.code, data.message);
    if(data.code === 21608) throw new HttpError(502, "Twilio trial accounts can only text verified numbers. Verify this number in your Twilio console.");
    throw new HttpError(502, "Couldn't send the text message. Check the phone number and try again.");
  }
  console.log(`[SMS sent to ${to}] status ${data.status}`);
  return true;
}
const EM = { key: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM };
const GM = { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD };
const GMAIL_LIVE = !!(GM.user && GM.pass);
const BREVO = { key: process.env.BREVO_API_KEY, sender: process.env.BREVO_SENDER_EMAIL };
const BREVO_LIVE = !!(BREVO.key && BREVO.sender);
const EMAIL_LIVE = !FORCE_TEST && (BREVO_LIVE || GMAIL_LIVE || !!(EM.key && EM.from));
async function sendEmail(to, subject, text){
  if(!EMAIL_LIVE){ console.log(`[EMAIL -> ${to}] ${subject}: ${text}`); return false; }
  if(BREVO_LIVE && !FORCE_TEST){
    // Brevo: sends to any address from a sender you've verified. No domain needed.
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": BREVO.key, "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ sender: { email: BREVO.sender, name: "QuoteKit" }, to: [{ email: to }], subject, textContent: text })
    });
    if(!r.ok){
      console.error("[Brevo error]", r.status, await r.text());
      throw new HttpError(502, "Couldn't send the email. Check that your sender address is verified in Brevo.");
    }
    console.log(`[EMAIL sent via Brevo to ${to}] ${subject}`);
    return true;
  }
  if(GMAIL_LIVE && !FORCE_TEST){
    const nodemailer = require("nodemailer");
    const tx = nodemailer.createTransport({ service: "gmail", auth: { user: GM.user, pass: GM.pass } });
    try {
      await tx.sendMail({ from: `"QuoteKit" <${GM.user}>`, to, subject, text });
    } catch(err){
      console.error("[Gmail error]", err.message);
      throw new HttpError(502, "Couldn't send the email through Gmail. Check the app password in backend/.env.");
    }
    console.log(`[EMAIL sent via Gmail to ${to}] ${subject}`);
    return true;
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": "Bearer " + EM.key, "Content-Type": "application/json" },
    body: JSON.stringify({ from: EM.from, to: [to], subject, text })
  });
  const data = await r.json().catch(() => ({}));
  if(!r.ok){
    console.error("[Email error]", r.status, data.message || "");
    throw new HttpError(502, "Couldn't send the email. Check the address and try again.");
  }
  console.log(`[EMAIL sent to ${to}] ${subject}`);
  return true;
}
const sendCodeEmail = (to, code, purpose) =>
  sendEmail(to, `Your QuoteKit ${purpose} code`, `Your code is ${code}. It expires in 10 minutes. If you didn't ask for this, you can ignore this email.`);

const publicUser = u => ({ name:u.name, biz:u.biz, email:u.email, phone:u.phone, plan:u.plan, trialEnds:u.trialEnds, card4:u.card4,
  anchor:u.anchor || null, pendingPlan:u.pendingPlan || null, stripeOn:STRIPE_ON, hasSub:!!u.stripeSubId, stripeStatus:u.stripeStatus || null,
  nextBilling: u.stripeSubId ? (u.stripeNext || null) : nextBillingOf(u), history:(u.history || []).slice(0, 30) });
const hasAccess = u => !!u.plan || Date.now() < u.trialEnds;

const NAMES = { solo:"Solo", crew:"Crew", company:"Company" };
const MONTH = 30 * DAY;
/* Charges happen at anchor, anchor + 1 month, and so on. Records each charge and applies scheduled plan changes. */
function syncBilling(u){
  if(u.stripeSubId) return false;
  if(!u.plan || !u.anchor) return false;
  u.history = u.history || [];
  u.billed = u.billed || 0;
  const due = Date.now() >= u.anchor ? Math.floor((Date.now() - u.anchor) / MONTH) + 1 : 0;
  let changed = false;
  while(u.billed < due){
    const when = u.anchor + u.billed * MONTH;
    if(u.pendingPlan){
      const old = u.plan;
      u.plan = u.pendingPlan; u.pendingPlan = null;
      u.history.unshift({ type:"change", date:when, text:`Switched from ${NAMES[old]} to ${NAMES[u.plan]}` });
    }
    u.history.unshift({ type:"renewal", date:when, amount:PLANS[u.plan], text:`${NAMES[u.plan]} plan, monthly`, status:"Paid" });
    u.billed++; changed = true;
  }
  return changed;
}
function nextBillingOf(u){
  if(!u.plan || !u.anchor) return null;
  const due = Date.now() >= u.anchor ? Math.floor((Date.now() - u.anchor) / MONTH) + 1 : 0;
  return u.anchor + due * MONTH;
}

function startSession(res, email){
  const token = crypto.randomBytes(32).toString("hex");
  D.sessions[token] = { email, exp: Date.now() + 30*DAY };
  db.save();
  res.cookie("qk", token, { httpOnly:true, sameSite:"lax", maxAge:30*DAY });
}
function currentUser(req){
  const s = D.sessions[req.cookies.qk];
  if(!s || s.exp < Date.now()) return null;
  const u = D.users[s.email];
  if(u && syncBilling(u)) db.save();
  return u || null;
}
function requireUser(req, res, next){
  const u = currentUser(req);
  if(!u) return res.status(401).json({ error:"Please sign in." });
  req.user = u;
  next();
}

/* Sign-up step 1: details and phone. Sends the verification code. */
app.post("/api/signup/start", wrap(async (req, res) => {
  const { name = "", biz = "", email, password = "", phone } = req.body;
  const e = norm(email);
  if(!String(name).trim()) throw bad("Enter your name.");
  if(!validEmail(e)) throw bad("Enter a valid email.");
  const isGoogle = !!(D.pending[e] && D.pending[e].google);
  if(!isGoogle && String(password).length < 8) throw bad("Password needs at least 8 characters.");
  if(D.users[e]) throw new HttpError(409, "An account with this email already exists. Log in instead.");
  const c = newCode();
  D.pending[e] = { name:String(name).trim(), biz:String(biz).trim(), passHash: isGoogle ? null : bcrypt.hashSync(password, 10), google: isGoogle, codeHash: hmac(c), codeExp: Date.now() + 10*MIN, verified:false };
  db.save();
  await sendCodeEmail(e, c, "sign-up");
  res.json({ ok:true, devCode: DEV && !EMAIL_LIVE ? c : undefined });
}));

/* Sign-up step 2: check the code. */
app.post("/api/signup/verify", wrap((req, res) => {
  const e = norm(req.body.email);
  const p = D.pending[e];
  if(!p) throw bad("Start sign-up again.");
  guard("v:" + e);
  if(Date.now() > p.codeExp) throw bad("That code expired. Request a new one.");
  if(hmac(String(req.body.code || "").trim()) !== p.codeHash){ failed("v:" + e); throw bad("That code doesn't match."); }
  passed("v:" + e);
  p.verified = true;
  db.save();
  res.json({ ok:true });
}));

/* Sign-up step 3: trial or plan, plus card details. Creates the account and signs in. */
app.post("/api/signup/finish", wrap((req, res) => {
  const e = norm(req.body.email);
  const p = D.pending[e];
  if(!p || !p.verified) throw bad("Verify your email first.");
  const { mode, plan, card = {}, phone } = req.body;
  const ph = digits(phone);
  if(ph.length < 10 || ph.length > 15) throw bad("Enter a full phone number.");
  const fullPhone = "+" + ph;
  if(Object.values(D.users).some(u => u.phone === fullPhone)) throw new HttpError(409, "This phone number is already on an account.");
  if(mode !== "trial" && mode !== "plan") throw bad("Choose a free trial or a plan.");
  if(STRIPE_ON){
    // No free access until Stripe confirms a card, so an abandoned checkout gives no trial.
    D.users[e] = { name:p.name, biz:p.biz, email:e, phone:fullPhone, passHash:p.passHash, plan:null, trialEnds:Date.now(),
      card4:null, fp:null, createdAt:Date.now(), history:[], billed:0 };
    delete D.pending[e];
    startSession(res, e);
    db.save();
    return res.json({ user: publicUser(D.users[e]) });
  }
  if(mode === "plan" && !PLANS[plan]) throw bad("Choose a plan.");
  const num = digits(card.number);
  if(num.length < 12 || num.length > 16) throw bad("Enter a valid card number (up to 16 digits).");
  if(STRICT_CARDS && !luhn(num)) throw bad("That card number isn't valid.");
  if(!validExp(card.exp)) throw bad("Pick a valid expiry month.");
  if(!/^\d{3,4}$/.test(String(card.cvc || ""))) throw bad("Enter the CVC code.");
  const fp = hmac(num);
  if(mode === "trial" && D.trials.some(t => t.email === e || t.phone === fullPhone || t.fp === fp))
    throw new HttpError(409, "A free trial was already used with this email, phone number, or card. Choose a plan to continue.");
  D.trials.push({ email:e, phone:fullPhone, fp, at: Date.now() });
  D.users[e] = { name:p.name, biz:p.biz, email:e, phone:fullPhone, passHash:p.passHash, plan: mode === "plan" ? plan : null,
    trialEnds: Date.now() + TRIAL_DAYS*DAY, card4: num.slice(-4), fp, createdAt: Date.now() };
  const nu = D.users[e];
  nu.history = []; nu.billed = 0;
  if(mode === "plan"){ nu.anchor = Date.now(); syncBilling(nu); }
  else { nu.anchor = nu.trialEnds; }
  delete D.pending[e];
  startSession(res, e);
  db.save();
  sendEmail(e, "Welcome to QuoteKit", "Your account is ready.").catch(() => {});
  res.json({ user: publicUser(D.users[e]) });
}));

app.post("/api/login", wrap((req, res) => {
  const e = norm(req.body.email);
  guard("l:" + e);
  const u = D.users[e];
  if(u && !u.passHash) throw new HttpError(400, "This account uses Google sign-in. Use the Google button.");
  if(!u || !bcrypt.compareSync(String(req.body.password || ""), u.passHash)){
    failed("l:" + e);
    throw new HttpError(401, "Email or password is incorrect.");
  }
  passed("l:" + e);
  startSession(res, e);
  res.json({ user: publicUser(u) });
}));

app.post("/api/logout", (req, res) => {
  delete D.sessions[req.cookies.qk];
  res.clearCookie("qk");
  db.save();
  res.json({ ok:true });
});

app.get("/api/me", (req, res) => {
  const u = currentUser(req);
  res.json({ user: u ? publicUser(u) : null });
});

/* Forgot password: sends a code. Returns the code only in dev mode, and never reveals whether the email exists. */
app.post("/api/password/forgot", wrap(async (req, res) => {
  const e = norm(req.body.email);
  const u = D.users[e];
  const c = newCode();
  if(u){
    D.resets[e] = { codeHash: hmac(c), codeExp: Date.now() + 10*MIN };
    db.save();
    try { await sendCodeEmail(e, c, "reset"); } catch(err) { console.error(err.message); }
  }
  res.json({ ok:true, devCode: DEV && !EMAIL_LIVE ? c : undefined });
}));

app.post("/api/password/reset", wrap((req, res) => {
  const e = norm(req.body.email);
  const r = D.resets[e];
  const u = D.users[e];
  if(!r || !u) throw bad("Request a new code.");
  guard("r:" + e);
  if(Date.now() > r.codeExp) throw bad("That code expired. Request a new one.");
  if(hmac(String(req.body.code || "").trim()) !== r.codeHash){ failed("r:" + e); throw bad("That code doesn't match."); }
  if(String(req.body.password || "").length < 8) throw bad("Password needs at least 8 characters.");
  u.passHash = bcrypt.hashSync(req.body.password, 10);
  delete D.resets[e];
  passed("r:" + e);
  db.save();
  res.json({ ok:true });
}));

/* Plan change. In test mode nothing is charged. Connect Stripe before launch. */
app.post("/api/plan", requireUser, wrap((req, res) => {
  const u = req.user, next = req.body.plan, now = Date.now();
  if(STRIPE_ON && u.stripeSubId) throw bad("Change your plan in Manage billing.");
  if(!PLANS[next]) throw bad("Choose a plan.");
  u.history = u.history || [];
  if(!u.plan){
    if(now < u.trialEnds){
      u.plan = next; u.anchor = u.trialEnds; u.billed = 0; u.pendingPlan = null;
      u.history.unshift({ type:"plan", date:now, text:`${NAMES[next]} plan chosen. Billing starts when your trial ends.` });
    } else {
      u.plan = next; u.anchor = now; u.billed = 0; u.pendingPlan = null;
      syncBilling(u);
    }
  } else if(next === u.plan){
    u.pendingPlan = null;
  } else if(now < u.anchor){
    // Trial still running: no charges yet, so just switch.
    u.plan = next; u.pendingPlan = null;
    u.history.unshift({ type:"plan", date:now, text:`Switched to ${NAMES[next]}. Billing starts when your trial ends.` });
  } else if(PLANS[next] > PLANS[u.plan]){
    // Upgrade now: charge only the unused part of this month.
    const cycleEnd = nextBillingOf(u);
    const left = Math.max(0, cycleEnd - now) / MONTH;
    const charge = Math.round((PLANS[next] - PLANS[u.plan]) * left * 100) / 100;
    u.history.unshift({ type:"upgrade", date:now, amount:charge, status:"Paid",
      text:`Upgraded to ${NAMES[next]}. Prorated for the rest of this billing period.` });
    u.plan = next; u.pendingPlan = null;
  } else {
    // Downgrade at the next billing date, so this month stays paid.
    u.pendingPlan = next;
    u.history.unshift({ type:"downgrade", date:now, text:`${NAMES[next]} starts at your next billing date.` });
  }
  syncBilling(u);
  db.save();
  res.json({ user: publicUser(u) });
}));

app.post("/api/plan/cancel-change", requireUser, wrap((req, res) => {
  const u = req.user;
  if(u.pendingPlan){
    u.pendingPlan = null;
    (u.history = u.history || []).unshift({ type:"plan", date:Date.now(), text:"Scheduled plan change cancelled." });
    db.save();
  }
  res.json({ user: publicUser(u) });
}));

app.get("/api/quotes", requireUser, (req, res) => {
  if(!hasAccess(req.user)) return res.status(402).json({ error:"Your free trial has ended. Choose a plan." });
  res.json(D.quotes[req.user.email] || []);
});

const HOUR = 3600e3;
const addrKey = a => String(a || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const jobHours = q => Math.max(1, Number(q.hours) || 1);
function jobWindow(q){ const st = Date.parse(q.startAt); return [st, st + jobHours(q) * HOUR]; }
function findClashes(list, startT, hours, selfId){
  const a0 = startT, a1 = startT + Math.max(1, Number(hours) || 1) * HOUR;
  return list.filter(x => x.id !== selfId && x.startAt && !isNaN(Date.parse(x.startAt))).filter(x => {
    const [b0, b1] = jobWindow(x); return a0 < b1 && b0 < a1;
  });
}
/* Earliest start, in 30-minute steps for up to 24 hours, where the job fits without overlapping anything. */
function freeSlot(list, startT, hours, selfId){
  const dur = Math.max(1, Number(hours) || 1) * HOUR;
  let t = startT;
  for(let i = 0; i < 48; i++){
    const a1 = t + dur;
    const busy = list.some(x => { if(x.id === selfId || !x.startAt) return false; const [b0, b1] = jobWindow(x); return t < b1 && b0 < a1; });
    if(!busy) return new Date(t).toISOString();
    t += 30 * 60e3;
  }
  return null;
}

app.post("/api/quotes", requireUser, wrap(async (req, res) => {
  if(!hasAccess(req.user)) throw new HttpError(402, "Your free trial has ended. Choose a plan.");
  const { name, labor, materials, markup, address = "", startAt = "", hours = 0, clientEmail = "", clientPhone = "", sendEmail: wantEmail = false, sendText: wantText = false } = req.body;
  const n = String(name || "").trim();
  if(!n) throw bad("Name the quote first.");
  if(n.length > 80) throw bad("Keep the name under 80 characters.");
  const nums = [labor, materials, markup].map(Number);
  if(nums.some(x => !isFinite(x) || x < 0)) throw bad("Check the numbers.");
  if(nums[2] > 40) throw bad("Markup can be up to 40%.");
  const startT = startAt ? Date.parse(startAt) : NaN;
  if(startAt && isNaN(startT)) throw bad("Pick a valid date and time.");
  const cEmail = norm(clientEmail);
  const cDigits = digits(clientPhone);
  const cPhone = cDigits ? "+" + cDigits : "";
  if(cEmail && !validEmail(cEmail)) throw bad("Check the client's email.");
  if(cDigits && cDigits.length < 10) throw bad("Check the client's phone number.");
  if(wantEmail && !cEmail) throw bad("Add the client's email, or turn off email.");
  if(wantText && !cPhone) throw bad("Add the client's phone, or turn off text.");

  const list = D.quotes[req.user.email] || (D.quotes[req.user.email] = []);
  let q = { id: "Q-" + crypto.randomInt(1000, 9999), name: n, labor: Math.round(nums[0]), materials: Math.round(nums[1]), markup: Math.round(nums[2]),
    hours: Number(hours) || 0, address: String(address).trim(), startAt: startAt || "", status: "Sent",
    date: new Date().toISOString().slice(0, 10), clientEmail: cEmail, clientPhone: cPhone, sent: { email: null, text: null } };

  let mergedIds = [], clashes = [], suggestion = null;
  if(q.address && !isNaN(startT)){
    const mates = list.filter(x => addrKey(x.address) && addrKey(x.address) === addrKey(q.address) && x.startAt && Math.abs(Date.parse(x.startAt) - startT) <= 3 * HOUR);
    if(mates.length){
      mergedIds = mates.map(m => m.id);
      const all = [...mates, q];
      const sum = k => all.reduce((a, x) => a + (Number(x[k]) || 0), 0);
      q = { ...q, id: "Q-" + crypto.randomInt(1000, 9999), name: all.map(x => x.name).join(" + "), labor: sum("labor"), materials: sum("materials"),
        markup: Math.max(...all.map(x => Number(x.markup) || 0)), hours: sum("hours"), startAt: all.map(x => x.startAt).sort()[0],
        clientEmail: (all.find(x => x.clientEmail) || {}).clientEmail || "", clientPhone: (all.find(x => x.clientPhone) || {}).clientPhone || "", merged: true };
      D.quotes[req.user.email] = list.filter(x => !mergedIds.includes(x.id));
    } else {
      clashes = findClashes(list, startT, q.hours);
      if(clashes.length) suggestion = freeSlot(list, startT, q.hours);
    }
  }

  const total = q.labor + q.materials + q.materials * q.markup / 100;
  const fm = v => "$" + Math.round(v).toLocaleString("en-US");
  const who = req.user.biz || req.user.name;
  if(wantEmail){
    try {
      const ok = await sendEmail(cEmail, `Quote from ${who}: ${q.name}`,
        `Hi,\n\nHere's your quote from ${who}:\n\n${q.name}\nLabor: ${fm(q.labor)}\nMaterials: ${fm(q.materials)}\nMarkup: ${q.markup}%\nTotal: ${fm(total)}\n\nReply to this email with any questions.`);
      q.sent.email = ok ? true : "Test mode: not sent (no email set up)";
    } catch(err) { q.sent.email = err.message || "Email failed"; }
  }
  if(wantText){
    try {
      const ok = await sendSms(cPhone, `${who}: quote "${q.name}" for ${fm(total)}. Reply to this text with any questions.`);
      q.sent.text = ok ? true : "Test mode: not sent (no text provider set)";
    } catch(err) { q.sent.text = err.message || "Text failed"; }
  }
  if(wantEmail || wantText) q.status = (q.sent.email === true || q.sent.text === true) ? "Sent" : "Not sent";

  (D.quotes[req.user.email] ||= []).unshift(q);
  db.save();
  res.json({ quote: q, mergedIds, clashes: clashes.map(c => c.name), suggestion });
}));

/* Move a quote to a new time and check it again. */
app.patch("/api/quotes/:id", requireUser, wrap((req, res) => {
  if(!hasAccess(req.user)) throw new HttpError(402, "Your free trial has ended. Choose a plan.");
  const list = D.quotes[req.user.email] || [];
  const q = list.find(x => x.id === req.params.id);
  if(!q) throw new HttpError(404, "Quote not found.");
  const t = Date.parse(req.body.startAt);
  if(isNaN(t)) throw bad("Pick a valid date and time.");
  q.startAt = req.body.startAt;
  const clashes = findClashes(list, t, q.hours, q.id);
  const suggestion = clashes.length ? freeSlot(list, t, q.hours, q.id) : null;
  db.save();
  res.json({ quote: q, clashes: clashes.map(c => c.name), suggestion });
}));

/* Google sign-in. The browser gets a token from Google; the server checks it with Google before trusting it. */
app.get("/api/config", (req, res) => res.json({ googleClientId: cfg.googleClientId || "", stripeEnabled: STRIPE_ON }));

app.post("/api/auth/google", wrap(async (req, res) => {
  const cid = cfg.googleClientId;
  if(!cid) throw bad("Google sign-in isn't set up yet.");
  const resp = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(req.body.credential || ""));
  const t = await resp.json().catch(() => ({}));
  const issuerOk = t.iss === "accounts.google.com" || t.iss === "https://accounts.google.com";
  if(t.error || t.aud !== cid || !issuerOk || Number(t.exp) * 1000 < Date.now())
    throw new HttpError(401, "Google sign-in failed. Try again.");
  if(String(t.email_verified) !== "true") throw new HttpError(401, "Verify your Google email first.");
  const e = norm(t.email);
  const u = D.users[e];
  if(u){
    startSession(res, e);
    return res.json({ user: publicUser(u) });
  }
  // New person: they still verify a phone and pick a trial or plan with a card, as with email sign-up.
  D.pending[e] = { name: t.name || t.given_name || e, biz:"", phone:null, passHash:null, google:true, verified:true, codeHash:null, codeExp:0 };
  db.save();
  res.json({ needsPhone:true, name: D.pending[e].name, email: e });
}));

app.post("/api/billing/checkout", requireUser, wrap(async (req, res) => {
  if(!stripe) throw bad("Payments aren't set up yet.");
  const plan = req.body.plan, u = req.user;
  if(!PRICE[plan] || !PRICE[plan]) throw bad("Choose a plan.");
  if(u.stripeSubId) throw bad("You already have a plan. Use Manage billing to change it.");
  if(!u.stripeCustomerId){
    const c = await stripe.customers.create({ email:u.email, name:u.name, metadata:{ quotekit_email:u.email } });
    u.stripeCustomerId = c.id; db.save();
  }
  const trialDays = req.body.trial && Date.now() < u.trialEnds ? Math.max(1, Math.ceil((u.trialEnds - Date.now()) / DAY)) : 0;
  const session = await stripe.checkout.sessions.create({
    mode:"subscription", customer:u.stripeCustomerId, line_items:[{ price:PRICE[plan], quantity:1 }],
    ...(trialDays ? { subscription_data:{ trial_period_days:trialDays } } : {}),
    managed_payments:{ enabled:false },
    metadata:{ quotekit_email:u.email, plan },
    success_url:`${PUBLIC_URL}/#/billing?paid=1`, cancel_url:`${PUBLIC_URL}/#/billing`
  });
  u.pendingCheckoutPlan = plan; db.save();
  res.json({ url: session.url });
}));

app.post("/api/billing/portal", requireUser, wrap(async (req, res) => {
  if(!stripe) throw bad("Payments aren't set up yet.");
  if(!req.user.stripeCustomerId) throw bad("No billing account yet. Choose a plan first.");
  const portal = await stripe.billingPortal.sessions.create({ customer:req.user.stripeCustomerId, return_url:`${PUBLIC_URL}/#/billing` });
  res.json({ url: portal.url });
}));

async function handleStripe(event){
  const o = event.data.object;
  const byCustomer = id => Object.values(D.users).find(u => u.stripeCustomerId === id);
  if(event.type === "checkout.session.completed"){
    const email = norm((o.customer_details && o.customer_details.email) || o.metadata.quotekit_email);
    const u = D.users[email];
    if(!u) return;
    const sub = await stripe.subscriptions.retrieve(o.subscription);
    const plan = planForPrice(sub.items.data[0].price.id) || o.metadata.plan;
    let fp = null;
    if(sub.default_payment_method){
      const pm = await stripe.paymentMethods.retrieve(sub.default_payment_method);
      fp = pm.card ? pm.card.fingerprint : null;
    }
    // Repeat-trial check: same card already used on a different account.
    const reused = sub.trial_end && fp && Object.values(D.users).some(x => x.stripeFp === fp && x.email !== email);
    if(reused){
      await stripe.subscriptions.cancel(sub.id);
      u.stripeStatus = "trial_blocked";
      (u.history = u.history || []).unshift({ type:"plan", date:Date.now(), text:"This card already used a free trial, so the trial was cancelled. Choose a plan to continue." });
      db.save();
      return;
    }
    u.stripeCustomerId = o.customer; u.stripeSubId = sub.id; u.stripeFp = fp; u.plan = plan;
    u.stripeStatus = sub.status; u.stripeNext = sub.current_period_end * 1000;
    u.trialEnds = sub.trial_end ? sub.trial_end * 1000 : Date.now();
    u.card4 = u.card4 || (sub.default_payment_method ? "on file" : null);
    (u.history = u.history || []).unshift({ type:"plan", date:Date.now(),
      text:`${NAMES[plan]} plan started${sub.status === "trialing" ? ", with a free trial" : ""}.` });
    db.save();
  }
  if(event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted"){
    const u = byCustomer(o.customer);
    if(!u) return;
    const newPlan = event.type === "customer.subscription.deleted" ? null : planForPrice(o.items.data[0].price.id);
    if(newPlan && newPlan !== u.plan){
      (u.history = u.history || []).unshift({ type:"change", date:Date.now(), text:`Plan changed to ${NAMES[newPlan]}.` });
    }
    if(!newPlan && u.plan){
      (u.history = u.history || []).unshift({ type:"plan", date:Date.now(), text:"Subscription ended." });
    }
    u.plan = newPlan; u.stripeStatus = o.status; u.stripeNext = o.current_period_end * 1000;
    db.save();
  }
  if(event.type === "invoice.paid"){
    const u = byCustomer(o.customer);
    if(!u) return;
    (u.history = u.history || []).unshift({ type:"renewal", date:(o.status_transitions && o.status_transitions.paid_at ? o.status_transitions.paid_at * 1000 : Date.now()),
      amount:o.amount_paid / 100, text:`${NAMES[u.plan] || "Plan"} plan, monthly`, status:"Paid" });
    db.save();
  }
  if(event.type === "invoice.payment_failed"){
    const u = byCustomer(o.customer);
    if(!u) return;
    u.stripeStatus = "past_due";
    (u.history = u.history || []).unshift({ type:"renewal", date:Date.now(), amount:o.amount_due / 100,
      text:"Payment failed. Update your card in Manage billing.", status:"Failed" });
    db.save();
  }
}

/* Test helper: deletes an account so you can repeat sign-up. Off unless ADMIN_TOKEN is set. */
app.post("/api/admin/delete-user", wrap(async (req, res) => {
  if(!process.env.ADMIN_TOKEN || req.headers["x-admin-token"] !== process.env.ADMIN_TOKEN)
    throw new HttpError(404, "Not found");
  const e = norm(req.body.email);
  const u = D.users[e];
  if(u && stripe && u.stripeSubId){
    try { await stripe.subscriptions.cancel(u.stripeSubId); } catch(err) { console.error("[admin] cancel:", err.message); }
  }
  if(u && stripe && u.stripeCustomerId){
    try { await stripe.customers.del(u.stripeCustomerId); } catch(err) { console.error("[admin] customer:", err.message); }
  }
  delete D.users[e]; delete D.pending[e]; delete D.resets[e]; delete D.quotes[e];
  for(const t of Object.keys(D.sessions)) if(D.sessions[t].email === e) delete D.sessions[t];
  D.trials = D.trials.filter(t => t.email !== e);
  db.save();
  res.json({ deleted: e, existed: !!u });
}));

/* The website itself, served from the parent folder. */
const fs = require("fs");
const SITE = path.join(__dirname, "..");
if(!fs.existsSync(path.join(SITE, "index.html"))){
  console.warn(`WARNING: index.html not found in ${SITE}. Keep backend/ inside the quotekit-website folder, next to index.html.`);
}
app.use(express.static(SITE));
app.get("/", (req, res) => res.sendFile(path.join(SITE, "index.html")));
app.use("/api", (req, res) => res.status(404).json({ error:"Not found" }));
app.use((req, res) => res.status(404).send("Page not found. Go to http://localhost:" + (process.env.PORT || 3000) + "/"));

const PORT = process.env.PORT || 3000;
db.ready.then(() => {
  secret = process.env.QK_SECRET || D.secret;
  app.listen(PORT, () => console.log(`QuoteKit running at http://localhost:${PORT}`));
}).catch(err => { console.error("Could not load data:", err.message); process.exit(1); });