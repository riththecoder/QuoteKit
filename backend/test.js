/* API test script. Start the server first (npm start), then run: node test.js
   It creates new test accounts each run, so you can run it again any time. */
const BASE = process.env.BASE || "http://localhost:3000";
let jar = "";
let pass = 0, fail = 0;

async function call(method, path, body){
  const r = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(jar ? { Cookie: jar } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const sc = r.headers.get("set-cookie");
  if(sc){ const m = sc.match(/qk=[^;]+/); if(m) jar = m[0]; }
  let data = {};
  try { data = await r.json(); } catch(e) {}
  return { status: r.status, data };
}
function check(name, ok, detail){
  if(ok){ pass++; console.log("PASS  " + name); }
  else { fail++; console.log("FAIL  " + name + (detail !== undefined ? "  -> " + JSON.stringify(detail) : "")); }
}

const stamp = Date.now();
const email = `test${stamp}@example.com`;
const email2 = `test2${stamp}@example.com`;
const email3 = `test3${stamp}@example.com`;
const phone = `+1555${String(stamp).slice(-7)}`;
const phone3 = `+1666${String(stamp).slice(-7)}`;
const exp = `${new Date().getFullYear() + 1}-01`;
// A new random card each run, so earlier runs don't block this one as a repeat trial.
const randomCard = () => Array.from({ length:16 }, () => Math.floor(Math.random() * 10)).join("");
const CARD = randomCard();
const CARD2 = randomCard();

async function signup({ email, phone, mode, plan, card }){
  const s = await call("POST", "/api/signup/start", { name:"Test User", biz:"Test Co", email, password:"password123" });
  if(s.status !== 200) return s;
  const v = await call("POST", "/api/signup/verify", { email, code: s.data.devCode });
  if(v.status !== 200) return v;
  return call("POST", "/api/signup/finish", { email, phone, mode, plan, card:{ number:card, exp, cvc:"123" } });
}

async function run(){
  console.log("Testing " + BASE + "\n");

  /* Sign-up input checks */
  let r = await call("POST", "/api/signup/start", { name:"", email:"bad", password:"x", phone:"1" });
  check("sign-up rejects empty name, bad email, short password, short phone", r.status === 400, r);

  r = await call("POST", "/api/signup/verify", { email:"nobody@example.com", code:"000000" });
  check("verify without starting sign-up is rejected", r.status === 400, r);

  /* Trial sign-up */
  jar = "";
  r = await signup({ email, phone, mode:"trial", card:CARD });
  check("free trial sign-up creates account", r.status === 200 && r.data.user && r.data.user.email === email && r.data.user.plan === null, r);
  check("sign-up sets a session cookie", jar.startsWith("qk="));
  check("account shows last four card digits only", r.data.user && r.data.user.card4 === CARD.slice(-4), r.data);
  check("account has no password or card number in response", r.data.user && !("passHash" in r.data.user) && !("fp" in r.data.user), r.data);

  r = await call("GET", "/api/me");
  check("/api/me returns the signed-in user", r.data.user && r.data.user.email === email, r);

  /* Quotes */
  r = await call("GET", "/api/quotes");
  check("quotes start empty", r.status === 200 && Array.isArray(r.data) && r.data.length === 0, r);

  r = await call("POST", "/api/quotes", { name:"", labor:1, materials:1, markup:0 });
  check("quote without a name is rejected", r.status === 400, r);

  r = await call("POST", "/api/quotes", { name:"Too high", labor:1, materials:1, markup:99 });
  check("markup over 40% is rejected", r.status === 400, r);

  r = await call("POST", "/api/quotes", { name:"Harris bathroom", labor:680, materials:540, markup:15 });
  check("valid quote is saved", r.status === 200 && r.data.quote && r.data.quote.name === "Harris bathroom", r);

  r = await call("GET", "/api/quotes");
  check("saved quote appears in the list", r.status === 200 && r.data.length === 1, r);

  /* Repeat-trial blocking */
  const trialCookie = jar;
  jar = "";
  r = await call("POST", "/api/signup/start", { name:"Again", email, password:"password123", phone:phone3 });
  check("same email is blocked at sign-up", r.status === 409, r);

  r = await signup({ email:email2, phone, mode:"trial", card:CARD2 });
  check("same phone number is blocked at finish", r.status === 409, r);

  r = await signup({ email:email3, phone:phone3, mode:"trial", card:CARD });
  check("same card is blocked for a second free trial", r.status === 409, r);

  /* Log in */
  r = await call("POST", "/api/login", { email, password:"wrong-password" });
  check("wrong password is rejected", r.status === 401, r);

  r = await call("POST", "/api/login", { email, password:"password123" });
  check("correct password logs in", r.status === 200 && jar.startsWith("qk="), r);

  /* Forgot and reset password */
  r = await call("POST", "/api/password/forgot", { email });
  const resetCode = r.data.devCode;
  check("forgot password returns a code (test mode)", r.status === 200 && !!resetCode, r);

  r = await call("POST", "/api/password/reset", { email, code:"000000", password:"newpassword1" });
  check("reset with a wrong code is rejected", r.status === 400, r);

  r = await call("POST", "/api/password/reset", { email, code:resetCode, password:"newpassword1" });
  check("reset with the right code works", r.status === 200, r);

  r = await call("POST", "/api/login", { email, password:"newpassword1" });
  check("new password logs in", r.status === 200, r);

  /* Plans */
  r = await call("POST", "/api/plan", { plan:"company" });
  check("plan change to Company saves", r.data.user && r.data.user.plan === "company", r);

  r = await call("POST", "/api/plan", { plan:"gold" });
  check("unknown plan is rejected", r.status === 400, r);

  /* Sign-out and access */
  await call("POST", "/api/logout", {});
  jar = "";
  r = await call("GET", "/api/quotes");
  check("quotes require sign-in after logout", r.status === 401, r);

  /* Rate limit: 5 wrong passwords, then the next attempt is locked */
  for(let i = 0; i < 5; i++) await call("POST", "/api/login", { email, password:"wrong" + i });
  r = await call("POST", "/api/login", { email, password:"newpassword1" });
  check("account locks after 5 wrong passwords", r.status === 429, r);

  console.log(`\n${pass} passed, ${fail} failed`);
  if(fail) process.exitCode = 1;
}

run().catch(e => { console.error("Could not reach the server. Is it running with npm start?\n", e.message); process.exit(1); });