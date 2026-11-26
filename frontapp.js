const h = React.createElement;
const { useState, useEffect, useRef, useLayoutEffect } = React;

/* Placeholders: change these when the name is chosen */
const BRAND = "QuoteKit";
const SLOGAN = "Quote the job on site. Get paid faster.";
const TRIAL_DAYS = 14;

const THEMES = {
  Dark:   { bg:"#07090f", bg2:"#0b0e17", text:"#f4f6fb", muted:"#9aa3b8", rgb:"255,255,255", ga:.06, border:"rgba(255,255,255,.12)", g1:"rgba(60,90,255,.25)", g2:"rgba(140,60,255,.18)" },
  Light:  { bg:"#eef2f8", bg2:"#f7f9fc", text:"#0f1424", muted:"#5b6478", rgb:"255,255,255", ga:.45, border:"rgba(255,255,255,.9)", g1:"rgba(120,160,255,.35)", g2:"rgba(255,160,220,.3)" },
  Aurora: { bg:"#04110e", bg2:"#071a16", text:"#e9fff7", muted:"#8fb8a8", rgb:"120,255,200", ga:.06, border:"rgba(160,255,220,.16)", g1:"rgba(40,220,160,.28)", g2:"rgba(40,140,255,.2)" },
  Ember:  { bg:"#120703", bg2:"#1c0c05", text:"#fff4ec", muted:"#c09a88", rgb:"255,140,80", ga:.07, border:"rgba(255,170,120,.16)", g1:"rgba(255,110,40,.3)", g2:"rgba(255,60,90,.18)" },
  Tide:   { bg:"#e4f3f8", bg2:"#f0f9fc", text:"#082332", muted:"#4f7384", rgb:"255,255,255", ga:.4, border:"rgba(255,255,255,.85)", g1:"rgba(0,190,220,.3)", g2:"rgba(90,140,255,.2)" }
};
const ACCENTS = [
  { c1:"#3b82f6", c2:"#06b6d4" }, { c1:"#8b5cf6", c2:"#ec4899" },
  { c1:"#f43f5e", c2:"#fb923c" }, { c1:"#22c55e", c2:"#a3e635" }
];

/* Plans: Solo = basic, Crew = most extras, Company = everything */
const BASIC = ["Unlimited quotes", "Online payments", "Price book"];
const CREW_EXTRA = ["Up to 6 team members", "Job profit reports", "Automatic follow-ups"];
const COMPANY_EXTRA = ["Unlimited users", "Accounting sync", "Priority support", "Custom branding", "Multi-location dashboard"];
const PLANS = [
  { id:"solo", n:"Solo", p:29, perks: BASIC.map(t=>({t,on:true})) },
  { id:"crew", n:"Crew", p:79, hi:true, perks: [...BASIC.map(t=>({t,on:true})), ...CREW_EXTRA.map(t=>({t,on:true})), ...COMPANY_EXTRA.slice(0,2).map(t=>({t,on:false}))] },
  { id:"company", n:"Company", p:129, perks: [...BASIC, ...CREW_EXTRA, ...COMPANY_EXTRA].map(t=>({t,on:true})) }
];
const planName = id => (PLANS.find(p=>p.id===id) || {}).n || "None";
const api = async (path, body, method) => {
  const r = await fetch(path, { method: method || (body ? "POST" : "GET"), headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined, credentials: "same-origin" });
  const data = await r.json().catch(() => ({}));
  if(!r.ok) throw new Error(data.error || "Something went wrong.");
  return data;
};

const money = n => "$" + Math.round(n).toLocaleString();
const totals = q => { const m = q.materials * q.markup / 100; return { markupAmt: m, total: q.labor + q.materials + m }; };
const load = (k, f) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : f; } catch(e) { return f; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch(e) {} };
const trialState = u => !u ? null : u.plan ? "paid" : (Date.now() < u.trialEnds ? "trial" : "expired");
const daysLeft = u => Math.max(0, Math.ceil((u.trialEnds - Date.now()) / 864e5));

function useReveal(){
  const ref = useRef(null);
  const [on, setOn] = useState(false);
  useEffect(()=>{
    const io = new IntersectionObserver(([e])=>{ if(e.isIntersecting){ setOn(true); io.disconnect(); } }, { threshold:.15 });
    if(ref.current) io.observe(ref.current);
    return ()=>io.disconnect();
  },[]);
  return [ref, on];
}
function Reveal({ children, delay = 0, className = "" }){
  const [ref, on] = useReveal();
  return h("div", { ref, className: "rv " + (on ? "show " : "") + className, style:{ transitionDelay: delay + "ms" } }, children);
}
function Whoosh({ text }){
  return h(React.Fragment, null, text.split(" ").map((w,i)=>
    h("span", { key:i, className:"w", style:{ animationDelay:(i*90)+"ms", marginRight:".25em" } }, w)));
}

/* Quote calculator: demo on home, maker on Quotes */
function fmtWhen(iso){ return new Date(iso).toLocaleString(undefined, { month:"short", day:"numeric", hour:"numeric", minute:"2-digit" }); }
function Estimator({ maker, onSave, notif, onMove }){
  const [rate, setRate] = useState(85);
  const [hours, setHours] = useState(6);
  const [materials, setMaterials] = useState(420);
  const [markup, setMarkup] = useState(15);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [jobDate, setJobDate] = useState("");
  const [jobTime, setJobTime] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [sendEmail, setSendEmail] = useState(notif ? notif.quoteEmail : true);
  const [sendText, setSendText] = useState(notif ? notif.quoteText : false);
  const [last, setLast] = useState(null);
  const [note, setNote] = useState("");
  const labor = rate * hours;
  const markupAmt = materials * markup / 100;
  const total = labor + materials + markupAmt;
  const digits = clientPhone.replace(/\D/g, "");
  const phoneIn = e => {
    const raw = e.target.value;
    const prev = clientPhone.replace(/\D/g, "");
    let d = raw.replace(/\D/g, "");
    if(raw.length < clientPhone.length && d === prev) d = d.slice(0, -1);
    setClientPhone(fmtPhone(d.slice(0, 10), "+1"));
  };
  const describe = r => {
    const parts = [];
    if(r.mergedIds && r.mergedIds.length) parts.push(`Merged with ${r.mergedIds.length} other quote${r.mergedIds.length > 1 ? "s" : ""} at this address and time.`);
    parts.push("Saved.");
    const sent = r.quote.sent || {};
    if(sent.email === true) parts.push("Emailed."); else if(sent.email) parts.push("Email: " + sent.email);
    if(sent.text === true) parts.push("Texted."); else if(sent.text) parts.push("Text: " + sent.text);
    return parts.join(" ");
  };
  const save = () => {
    const em = clientEmail.trim();
    if(!name.trim()) return setNote("Give the quote a name first.");
    if(jobDate && !jobTime) return setNote("Add a start time for the job.");
    if(em && !/^\S+@\S+\.\S+$/.test(em)) return setNote("Check the client's email.");
    if(digits && digits.length < 10) return setNote("Check the client's phone number.");
    if(sendEmail && !em) return setNote("Add the client's email, or untick Email.");
    if(sendText && !digits) return setNote("Add the client's phone, or untick Text.");
    const sending = sendEmail || sendText;
    if(sending && notif && notif.askFirst){
      const msg = "Send this quote now" + (sendEmail ? " by email to " + em : "") + (sendText ? " and by text to " + clientPhone : "") + "?";
      if(!window.confirm(msg)) return;
    }
    setNote(sending ? "Saving and sending…" : "Saving…");
    const startAt = jobDate && jobTime ? `${jobDate}T${jobTime}` : "";
    Promise.resolve(onSave({ name:name.trim(), labor, materials, markup, hours, address:address.trim(), startAt,
        clientEmail:em, clientPhone: digits ? "+1" + digits : "", sendEmail, sendText }))
      .then(r => {
        if(!r) return setNote("");
        setName(""); setAddress(""); setJobDate(""); setJobTime(""); setClientEmail(""); setClientPhone("");
        setLast(r);
        setNote(describe(r));
      });
  };
  const moveTo = () => {
    if(!last || !last.suggestion || !onMove) return;
    Promise.resolve(onMove(last.quote.id, last.suggestion)).then(r => {
      if(!r) return;
      setLast({ ...last, quote:r.quote, clashes:r.clashes, suggestion:r.suggestion });
      setNote(r.clashes.length ? "Moved, but it still clashes." : "Moved. No clashes now.");
    });
  };
  const slider = (label, val, set, min, max, step, shown) => h("div", { className:"row" },
    h("label", null, h("span", null, label), h("b", null, shown)),
    h("input", { type:"range", min, max, step, value:val, onChange:e=>set(+e.target.value) }));
  return h("div", { className:"glass est" },
    h("h3", null, maker ? "New quote" : "Live quote preview"),
    h("div", { className:"total accent" }, money(total)),
    h("div", { className:"muted", style:{fontSize:14} }, "Sent to the client in under 60 seconds"),
    slider("Labor rate / hr", rate, setRate, 40, 150, 1, "$" + rate),
    slider("Labor hours", hours, setHours, 1, 40, 1, hours + " h"),
    slider("Materials", materials, setMaterials, 50, 3000, 10, money(materials)),
    slider("Materials markup", markup, setMarkup, 0, 40, 1, markup + "%"),
    h("div", { className:"chips" },
      h("span", { className:"chip" }, "Labor " + money(labor)),
      h("span", { className:"chip" }, "Materials " + money(materials)),
      h("span", { className:"chip" }, "Markup " + money(markupAmt))),
    maker && h("div", { className:"clientbox" },
      h("label", null, "Job address"),
      h("input", { type:"text", placeholder:"123 Main St, Frisco TX", value:address, onChange:e=>setAddress(e.target.value) }),
      h("div", { className:"two" },
        h("div", null, h("label", null, "Job date"), h("input", { type:"date", value:jobDate, onChange:e=>setJobDate(e.target.value) })),
        h("div", null, h("label", null, "Start time"), h("input", { type:"time", value:jobTime, onChange:e=>setJobTime(e.target.value) }))),
      h("label", null, "Client email"),
      h("input", { type:"email", placeholder:"client@example.com", value:clientEmail, onChange:e=>setClientEmail(e.target.value) }),
      h("label", null, "Client phone"),
      h("input", { type:"tel", inputMode:"numeric", placeholder:"(555) 123-4567", value:clientPhone, onChange:phoneIn }),
      h("div", { className:"chipset", style:{marginTop:6} },
        h("button", { type:"button", className:"opt"+(sendEmail?" on":""), onClick:()=>setSendEmail(v=>!v) }, "Email client"),
        h("button", { type:"button", className:"opt"+(sendText?" on":""), onClick:()=>setSendText(v=>!v) }, "Text client"))),
    maker && h("div", { className:"savebar" },
      h("input", { type:"text", placeholder:"Name this quote, e.g. Harris bathroom", value:name, onChange:e=>setName(e.target.value) }),
      h("button", { className:"btn sm", onClick:save }, sendEmail || sendText ? "Save and send" : "Save quote")),
    maker && last && last.clashes && last.clashes.length > 0 && h("div", { className:"clash" },
      h("p", null, `This clashes with ${last.clashes.join(", ")}.`),
      last.suggestion && h("button", { className:"btn sm", onClick:moveTo }, `Move to ${fmtWhen(last.suggestion)}`)),
    note && h("p", { className:"small", style:{marginTop:10} }, note));
}

function Header({ route, go, user }){
  const tabs = user ? [["dashboard","Dashboard"],["quotes","Quotes"],["billing","Billing"]] : [["home","Home"],["features","Features"],["pricing","Pricing"],["quotes","Quotes"]];
  const cur = tabs.some(t=>t[0]===route) ? route : null;
  const [ind, setInd] = useState({ left:0, width:0, show:false });
  const refs = useRef({});
  useLayoutEffect(()=>{
    const el = cur && refs.current[cur];
    setInd(el ? { left:el.offsetLeft, width:el.offsetWidth, show:true } : (i=>({...i, show:false})));
  }, [cur, user]);
  const tab = (id, label) => h("button", { key:id, ref:el=>refs.current[id]=el, className:"tab"+(cur===id?" on":""), onClick:()=>go(id) }, label);
  return h("header", null,
    h("div", { className:"glass bar" },
      h("button", { className:"logo", onClick:()=>go(user ? "dashboard" : "home") }, h("span", { className:"mark" }, "Q"), BRAND)),
    h("div", { className:"glass bar" },
      h("div", { className:"tabs" },
        h("span", { className:"ind", style:{ transform:`translateX(${ind.left}px)`, width:ind.width, opacity:ind.show?1:0 } }),
        tabs.map(t=>tab(t[0], t[1]))),
      user
        ? h("button", { className:"btn sm", style:{marginLeft:6}, onClick:()=>go("account") }, "Account")
        : h("button", { className:"btn sm", style:{marginLeft:6}, onClick:()=>go("start") }, "Start Free"),
      h("button", { className:"gear"+(route==="settings"?" on":""), "aria-label":"Settings", onClick:()=>go("settings") },
        h("svg", { width:18, height:18, viewBox:"0 0 24 24", fill:"none", stroke:"currentColor", strokeWidth:2 },
          h("circle", { cx:12, cy:12, r:3 }),
          h("path", { d:"M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" })))));
}

function Home({ go, user }){
  return h("div", { className:"page" },
    h("section", { className:"home" },
      h("div", { className:"logo-slot" }, "Q"),
      h("h1", null, h(Whoosh, { text:SLOGAN })),
      h("p", { className:"lead", style:{animation:"whoosh .9s var(--ease) .6s both", opacity:0} },
        "Turn a 20-minute site visit into a branded quote, approved by the client on their phone, and an invoice that gets paid."),
      h("div", { className:"cta", style:{animation:"whoosh .9s var(--ease) .8s both", opacity:0} },
        h("div", { style:{display:"flex", gap:12, flexWrap:"wrap", justifyContent:"center"} }, h("button", { className:"btn big", onClick:()=>go(user ? "quotes" : "start") }, user ? "Go to my quotes" : "Start Free"), !user && h("button", { className:"btn big ghost", onClick:()=>go("login") }, "Log in")),
        h("span", { className:"small" }, user ? "" : `${TRIAL_DAYS}-day free trial. No charge until you choose a plan.`)),
      h("div", { className:"demo" },
        h(Reveal, { delay:100 }, h(Estimator, { maker:false }))),
      h("div", { className:"head", style:{marginTop:70} },
        h("div", { className:"kicker" }, "How it works"), h("h2", null, "From site visit to paid in three steps.")),
      h("div", { className:"steps" },
        [["1","Measure and price","Add labor, parts and markup on site. The total updates as you type."],
         ["2","Send for approval","The client gets a link and approves with one tap."],
         ["3","Get paid","The invoice goes out automatically and reminders follow if it's late."]]
          .map((s,i)=>h(Reveal, { key:s[0], delay:i*120 }, h("div", { className:"glass step" }, h("b", null, s[0]), h("h4", null, s[2] ? s[1] : ""), h("p", { className:"muted" }, s[2])))))));
}

function Features(){
  const cards = [
    ["⚡","Quote from the driveway","Pick line items from your own price book, add photos, and send. Clients approve with one tap."],
    ["💸","Invoices that chase themselves","Automatic reminders on overdue invoices, with card and bank payment built in."],
    ["📐","Markup and margin, handled","Set material markups once. Every quote calculates labor, parts and tax, so you stop underpricing jobs."],
    ["📷","Photos on every job","Attach before and after photos to a quote so clients see exactly what they're approving."],
    ["🧾","Price book","Save your common jobs and parts with prices. Build a quote in seconds from the list."],
    ["📊","Know what makes money","See profit per job after materials, time and callbacks, so you can raise prices where it matters."]
  ];
  return h("div", { className:"page" },
    h("div", { className:"head" }, h("div", { className:"kicker" }, "Features"), h("h2", null, "Less admin. More billable hours.")),
    h("div", { className:"bento" },
      cards.map((c,i)=>h(Reveal, { key:c[1], className: i<2 ? "s3" : i===2 ? "s2" : i===3 ? "s2" : i===4 ? "s2" : "s6", delay:i*70 },
        h("div", { className:"glass card" }, h("div", { className:"ico" }, c[0]), h("h4", null, c[1]), h("p", null, c[2]))))));
}

function Pricing({ go, user, choose }){
  const faq = [
    ["Is there a free trial?", `Yes. You get ${TRIAL_DAYS} days free. You enter card details to start, but you aren't charged until the trial ends.`],
    ["Can I change plans later?", "Yes, from your account page. Changes take effect on your next billing date."],
    ["Do I need a credit card to cancel?", "No. Cancel from your account page at any time and you won't be charged again."]
  ];
  return h("div", { className:"page" },
    h("div", { className:"head" }, h("div", { className:"kicker" }, "Pricing"), h("h2", null, "Pays for itself on one job.")),
    h("div", { className:"plans" },
      PLANS.map((pl,i)=>h(Reveal, { key:pl.id, delay:i*120 },
        h("div", { className:"glass plan"+(pl.hi?" hi":"") },
          h("h4", null, pl.n),
          h("div", { className:"price"+(pl.hi?" accent":"") }, "$"+pl.p, h("span", { className:"muted", style:{fontSize:15} }, "/mo")),
          h("ul", null, pl.perks.map(p=>h("li", { key:p.t, className:p.on?"":"dim" }, p.t))),
          h("button", { className:"btn "+(pl.hi?"":"ghost"), onClick:()=>choose(pl.id) }, user && user.plan===pl.id ? "Current plan" : "Choose " + pl.n))))),
    h("div", { className:"head", style:{marginTop:40} }, h("div", { className:"kicker" }, "Questions"), h("h2", null, "Good to know.")),
    h("div", { className:"faq" }, faq.map(f=>h(Reveal, { key:f[0] }, h("div", { className:"glass" }, h("h4", null, f[0]), h("p", null, f[1]))))));
}

function Quotes({ user, quotes, go, addQuote, moveQuote, notif }){
  if(!user) return h("div", { className:"page" }, h("div", { className:"glass gate" },
    h("h2", null, "Your quotes live in your account"),
    h("p", { className:"muted", style:{marginBottom:24} }, "Create a free account to build, name, save, and download quotes."),
    h("button", { className:"btn", onClick:()=>go("start") }, "Start Free")));
  if(trialState(user) === "expired") return h("div", { className:"page" }, h("div", { className:"glass gate" },
    h("h2", null, "Your free trial has ended"),
    h("p", { className:"muted", style:{marginBottom:24} }, "Choose a plan to keep building and saving quotes."),
    h("button", { className:"btn", onClick:()=>go("pricing") }, "See plans")));
  const rows = quotes.map(q => ({ ...q, ...totals(q) }));
  const sum = rows.reduce((a,r)=>a+r.total, 0);
  const won = rows.filter(r=>r.status==="Won").reduce((a,r)=>a+r.total, 0);
  const rate = rows.length ? Math.round(rows.filter(r=>r.status==="Won").length / rows.length * 100) : 0;
  const download = () => {
    const head = ["Quote","Name","Date","Labor","Materials","Markup %","Markup $","Total","Status"];
    const lines = rows.map(r => [r.id, r.name, r.date, r.labor, r.materials, r.markup, r.markupAmt.toFixed(2), r.total.toFixed(2), r.status]
      .map(v => `"${String(v).replace(/"/g,'""')}"`).join(","));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([[head.join(","), ...lines].join("\n")], { type:"text/csv" }));
    a.download = "quotes.csv"; a.click();
  };
  return h("div", { className:"page" },
    h("div", { className:"subhead" },
      h("div", null, h("div", { className:"kicker" }, "Welcome, " + user.name), h("h2", null, "Quotes")),
      h("button", { className:"btn sm ghost", onClick:download, disabled:!rows.length }, "Download CSV")),
    h(Estimator, { maker:true, onSave: addQuote, onMove: moveQuote, notif }),
    h(TrendChart, { rows }), h("div", { className:"sum", style:{marginTop:24} },
      h("div", { className:"glass" }, h("span", { className:"muted" }, "Total quoted"), h("b", { className:"accent" }, money(sum))),
      h("div", { className:"glass" }, h("span", { className:"muted" }, "Won work"), h("b", null, money(won))),
      h("div", { className:"glass" }, h("span", { className:"muted" }, "Win rate"), h("b", null, rate + "%"))),
    h("div", { className:"glass", style:{padding:10} },
      rows.length ? h("div", { className:"tablewrap" },
        h("table", null,
          h("thead", null, h("tr", null,
            ["Quote","Name","Address","When","Client"].map(c=>h("th", { key:c }, c)),
            ["Labor","Materials","Markup","Total"].map(c=>h("th", { key:c, className:"num" }, c)),
            h("th", null, "Status"))),
          h("tbody", null, rows.map(r=>h("tr", { key:r.id },
            h("td", null, r.id), h("td", null, r.name), h("td", { className:"muted" }, r.address || "–"), h("td", { className:"muted" }, r.startAt ? fmtWhen(r.startAt) : "–"), h("td", { className:"muted" }, r.clientEmail || r.clientPhone || "–"),
            h("td", { className:"num" }, money(r.labor)), h("td", { className:"num" }, money(r.materials)),
            h("td", { className:"num" }, r.markup + "% · " + money(r.markupAmt)),
            h("td", { className:"num" }, h("b", null, money(r.total))),
            h("td", null, h("span", { className:"tag" }, r.status))))))) :
        h("div", { className:"muted", style:{padding:"40px 20px", textAlign:"center"} }, "No quotes yet. Build one above and name it to save it here.")));
}

/* Test-mode hash (not secure). Real accounts need a server with bcrypt or similar. */
function hash(str){
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for(let i = 0, ch; i < str.length; i++){ ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/* Google sign-in button. Shows the actual reason if it can't load. */
function GoogleButton({ onCredential }){
  const ref = useRef(null);
  const [status, setStatus] = useState("loading");
  const [why, setWhy] = useState("");
  useEffect(()=>{
    let cancelled = false;
    const fail = (msg) => { console.error("[Google sign-in] " + msg); if(!cancelled){ setWhy(msg); setStatus("error"); } };
    api("/api/config").then(c => {
      if(cancelled) return;
      if(!c.googleClientId){ setStatus("missing"); return; }
      const init = () => {
        try {
          if(!window.google || !window.google.accounts) return fail("Google's script loaded but google.accounts is missing.");
          if(!ref.current) return;
          google.accounts.id.initialize({ client_id: c.googleClientId, callback: r => onCredential(r.credential) });
          google.accounts.id.renderButton(ref.current, { theme:"filled_black", size:"large", shape:"pill", text:"continue_with", width:320 });
          if(!cancelled) setStatus("ready");
        } catch(e){ fail("Setup error: " + e.message); }
      };
      if(window.google && window.google.accounts) return init();
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client"; s.async = true;
      s.onload = init;
      s.onerror = () => fail("Google's script was blocked or failed to load. Turn off ad blockers or privacy shields for localhost and reload.");
      document.head.appendChild(s);
    }).catch(e => fail("Could not reach the server: " + e.message));
    return ()=>{ cancelled = true; };
  }, []);
  /* Google fills the ref'd div itself, so React must not put children inside it. Status text sits beside it. */
  const msg = status === "missing" ? h("p", { className:"hint" }, "Google sign-in isn't set up. Add the Client ID to backend/config.json and restart the server.")
    : status === "error" ? h("p", { className:"err" }, "Google sign-in couldn't load: " + why)
    : status === "loading" ? h("p", { className:"hint" }, "Loading Google sign-in…")
    : null;
  return h("div", null,
    h("div", { ref, style:{display:"flex", justifyContent:"center"} }),
    msg);
}

/* Sign up, log in, and forgot password. All checks happen on the server. */
const COUNTRIES = [["US","🇺🇸","+1"],["CA","🇨🇦","+1"],["IN","🇮🇳","+91"],["GB","🇬🇧","+44"],["AU","🇦🇺","+61"],["MX","🇲🇽","+52"],["DE","🇩🇪","+49"],["FR","🇫🇷","+33"]];
const fmtPhone = (d, dial) => {
  if(dial === "+1"){
    if(d.length <= 3) return d.length ? "(" + d : "";
    if(d.length <= 6) return "(" + d.slice(0,3) + ") " + d.slice(3);
    return "(" + d.slice(0,3) + ") " + d.slice(3,6) + "-" + d.slice(6);
  }
  if(dial === "+91") return d.length > 5 ? d.slice(0,5) + " " + d.slice(5) : d;
  return d.replace(/(\d{3})(?=\d)/g, "$1 ");
};
const fmtCard = d => d.replace(/(\d{4})(?=\d)/g, "$1 ");

function Auth({ user, setUser, go, startMode, stripeOn }){
  const [mode, setMode] = useState(startMode || "signup");
  const [step, setStep] = useState(1);
  const [codeSent, setCodeSent] = useState(false);
  const [choice, setChoice] = useState("trial");
  const [plan, setPlan] = useState("crew");
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name:"", biz:"", email:"", pass:"", pass2:"", dial:"+1", phone:"", code:"", card:"", exp:"", cvc:"", logPass:"", newPass:"" });
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const upd = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const fmt = (k, format, max) => e => {
    const raw = e.target.value;
    const prev = f[k].replace(/\D/g, "");
    let d = raw.replace(/\D/g, "");
    if(raw.length < f[k].length && d === prev) d = d.slice(0, -1);
    setF(p => ({ ...p, [k]: format(d.slice(0, max)) }));
  };
  const switchTo = m => { setMode(m); setStep(1); setErr(""); setInfo(""); setCodeSent(false); };

  if(user) return h("div", { className:"page" }, h("div", { className:"glass auth" },
    h("h2", null, "You're signed in as " + user.name),
    h("button", { className:"btn", onClick:()=>go("quotes") }, "Go to my quotes")));

  const email = f.email.trim().toLowerCase();
  const phoneDigits = f.phone.replace(/\D/g, "");
  const passMismatch = f.pass2.length > 0 && f.pass !== f.pass2;

  const run = async fn => {
    setBusy(true); setErr("");
    try { await fn(); } catch(e){ setErr(e.message); }
    finally { setBusy(false); }
  };

  const signupDetails = e => {
    e.preventDefault();
    if(!f.name.trim()) return setErr("Enter your name.");
    if(!/^\S+@\S+\.\S+$/.test(email)) return setErr("Enter a valid email.");
    if(f.pass.length < 8) return setErr("Password needs at least 8 characters.");
    if(passMismatch) return setErr("Passwords don't match.");
    setErr(""); setInfo(""); setCodeSent(false); setStep(2);
  };
  const signupPhone = e => {
    e.preventDefault();
    run(async () => {
      if(!codeSent){
        const r = await api("/api/signup/start", { name:f.name.trim(), biz:f.biz.trim(), email, password:f.pass });
        setCodeSent(true);
        setInfo(r.devCode ? `Test mode: your code is ${r.devCode}. Real codes are emailed to you.` : `We emailed a 6-digit code to ${email}.`);
        return;
      }
      await api("/api/signup/verify", { email, code:f.code.trim() });
      setInfo(""); setStep(3);
    });
  };
  const signupChoose = e => { e.preventDefault(); if(phoneDigits.length < 10) return setErr("Enter a full phone number."); setErr(""); setStep(4); };
  const signupCard = e => {
    e.preventDefault();
    run(async () => {
      if(stripeOn){
        const r = await api("/api/signup/finish", { email, phone: f.dial + phoneDigits, mode:choice, plan, card:{} });
        setUser(r.user);
        const c = await api("/api/billing/checkout", { plan, trial: choice === "trial" });
        window.location.href = c.url;
        return;
      }
      const r = await api("/api/signup/finish", { email, phone: f.dial + phoneDigits, mode:choice, plan: choice === "plan" ? plan : undefined,
        card:{ number:f.card, exp:f.exp, cvc:f.cvc } });
      setUser(r.user);
      go("dashboard");
    });
  };
  const login = e => {
    e.preventDefault();
    run(async () => { const r = await api("/api/login", { email, password:f.logPass }); setUser(r.user); go("dashboard"); });
  };
  const forgotStart = e => {
    e.preventDefault();
    run(async () => {
      if(!/^\S+@\S+\.\S+$/.test(email)) throw new Error("Enter your email.");
      const r = await api("/api/password/forgot", { email });
      setInfo(r.devCode ? `Test mode: your code is ${r.devCode}.` : "If an account exists for that email, we sent a code.");
      setStep(2);
    });
  };
  const onGoogle = credential => run(async () => {
    const r = await api("/api/auth/google", { credential });
    if(r.user){ setUser(r.user); go("dashboard"); return; }
    setF(p => ({ ...p, name:r.name, email:r.email }));
    setMode("signup"); setStep(3); setCodeSent(false);
    setInfo("Signed in with Google. Now add your phone number.");
  });
  const forgotCode = e => { e.preventDefault(); if(!f.code.trim()) return setErr("Enter the code."); setErr(""); setInfo(""); setStep(3); };
  const forgotReset = e => {
    e.preventDefault();
    run(async () => {
      if(f.newPass.length < 8) throw new Error("Password needs at least 8 characters.");
      await api("/api/password/reset", { email, code:f.code.trim(), password:f.newPass });
      setMode("login"); setStep(1); setInfo("Password updated. Log in with your new password.");
    });
  };

  const fld = (label, key, props = {}) => h("div", { key },
    h("label", null, label),
    h("input", { type:"text", value:f[key], onChange:upd(key), ...props }));
  const now = new Date();
  const minMonth = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}`;

  let title, body, submit, btn;
  if(mode === "signup" && step === 1){
    title = "Create your account"; submit = signupDetails; btn = "Continue";
    body = [
      fld("Your name", "name"),
      fld("Business name (optional)", "biz"),
      fld("Email", "email", { type:"email" }),
      fld("Password (8+ characters)", "pass", { type:"password" }),
      fld("Confirm password", "pass2", { type:"password" }),
      passMismatch && h("p", { key:"mm", className:"err" }, "Passwords don't match yet.")
    ];
  } else if(mode === "signup" && step === 2){
    title = "Verify your email"; submit = signupPhone; btn = busy ? "Please wait…" : codeSent ? "Verify" : "Send code";
    body = [
      h("p", { key:"e", className:"hint" }, codeSent ? `We emailed a 6-digit code to ${email}.` : "We'll email you a 6-digit code to check your address."),
      codeSent && fld("6-digit code", "code", { inputMode:"numeric" })
    ];
  } else if(mode === "signup" && step === 3){
    title = "Phone and plan"; submit = signupChoose; btn = "Continue";
    body = [
      h("div", { key:"ph" },
        h("label", null, "Phone number"),
        h("div", { className:"phonerow" },
          h("select", { value:f.dial, onChange:e=>setF(p=>({ ...p, dial:e.target.value, phone:"" })) },
            COUNTRIES.map(c=>h("option", { key:c[0], value:c[2] }, c[1] + " " + c[2]))),
          h("input", { type:"tel", inputMode:"numeric", placeholder: f.dial === "+1" ? "(555) 123-4567" : "Phone number", value:f.phone,
            onChange: fmt("phone", d => fmtPhone(d, f.dial), 10) }))),
      h("div", { key:"ch", className:"choices" },
        h("button", { key:"t", type:"button", className:"choice"+(choice==="trial"?" on":""), onClick:()=>setChoice("trial") },
          h("b", null, `${TRIAL_DAYS}-day free trial`), h("span", null, "Full access. Nothing is charged until the trial ends.")),
        h("button", { key:"p", type:"button", className:"choice"+(choice==="plan"?" on":""), onClick:()=>setChoice("plan") },
          h("b", null, "Pick a plan now"), h("span", null, "Start on a paid plan today."))),
      h("div", { key:"pl", className:"plan-pick" },
        PLANS.map(p=>h("button", { key:p.id, type:"button", className:"opt"+(plan===p.id?" on":""), onClick:()=>setPlan(p.id) }, p.n + " · $" + p.p + "/mo")))
    ];
  } else if(mode === "signup" && step === 4){
    title = choice === "plan" ? `Subscribe to ${planName(plan)}` : `Start your ${TRIAL_DAYS}-day trial`; submit = signupCard; btn = busy ? "Please wait…" : choice === "plan" ? "Subscribe" : "Start free trial";
    body = [
      h("div", { key:"cn" },
        h("label", null, "Card number"),
        h("input", { type:"text", inputMode:"numeric", placeholder:"4242 4242 4242 4242", value:f.card, onChange: fmt("card", fmtCard, 16) })),
      h("div", { key:"row", className:"two" },
        h("div", null, h("label", null, "Expiry"),
          h("input", { type:"month", min:minMonth, value:f.exp, onChange:upd("exp") })),
        h("div", null, h("label", null, "CVC"),
          h("input", { type:"text", inputMode:"numeric", placeholder:"123", value:f.cvc, onChange:upd("cvc") }))),
      h("p", { key:"t", className:"hint" }, "Test mode: nothing is charged.")
    ];
    if(stripeOn) body = [ h("p", { key:"s", className:"hint" }, "Next you'll enter your card on Stripe's secure page. Nothing is charged during a free trial.") ];
  } else if(mode === "login"){
    title = "Welcome back"; submit = login; btn = busy ? "Please wait…" : "Log in";
    body = [
      fld("Email", "email", { type:"email" }),
      fld("Password", "logPass", { type:"password" }),
      h("button", { key:"fp", type:"button", className:"link", onClick:()=>{ setMode("forgot"); setStep(1); setErr(""); setInfo(""); } }, "Forgot password?")
    ];
  } else if(mode === "forgot" && step === 1){
    title = "Reset your password"; submit = forgotStart; btn = busy ? "Please wait…" : "Send code";
    body = [ fld("Email", "email", { type:"email" }) ];
  } else if(mode === "forgot" && step === 2){
    title = "Enter the code"; submit = forgotCode; btn = "Verify";
    body = [ fld("6-digit code", "code", { inputMode:"numeric" }) ];
  } else {
    title = "Choose a new password"; submit = forgotReset; btn = busy ? "Please wait…" : "Save password";
    body = [ fld("New password (8+ characters)", "newPass", { type:"password" }) ];
  }

  const showTabs = mode !== "forgot";
  const total = mode === "signup" ? 4 : 3;
  const backable = step > 1 && mode !== "login";
  return h("div", { className:"page" },
    h("form", { className:"glass auth", onSubmit:submit },
      showTabs && h("div", { className:"subtabs" },
        [["signup","Sign up"],["login","Log in"]].map(([m,l])=>h("button", { key:m, type:"button", className:"subtab"+(mode===m?" on":""), onClick:()=>switchTo(m) }, l))),
      (mode === "signup" || mode === "forgot") && h("div", { className:"kicker", style:{marginTop:18, textAlign:"center"} }, `Step ${step} of ${total}`),
      h("h2", { style:{fontSize:30} }, title),
      body,
      info && h("p", { className:"hint" }, info),
      err && h("p", { className:"err" }, err),
      h("button", { className:"btn big", type:"submit", style:{marginTop:8}, disabled:busy }, btn),
      backable && h("button", { type:"button", className:"btn ghost", onClick:()=>{ setStep(s=>s-1); setErr(""); setInfo(""); } }, "Back"),
      h("div", { className:"hint", style:{textAlign:"center"} }, "or"),
      h(GoogleButton, { onCredential: onGoogle })));
}

/* Quoted per month, last six months. */
function monthlyTotals(rows){
  const now = new Date();
  const out = [];
  for(let i = 5; i >= 0; i--){
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
    const value = rows.filter(r => r.date && r.date.slice(0, 7) === key).reduce((a, r) => a + r.total, 0);
    out.push({ label: d.toLocaleDateString(undefined, { month:"short" }), value });
  }
  return out;
}
function TrendChart({ rows }){
  const data = monthlyTotals(rows);
  const max = Math.max(1, ...data.map(d => d.value));
  const W = 600, H = 180, pad = 28, bw = (W - pad * 2) / data.length;
  return h("div", { className:"glass", style:{padding:"22px 24px", marginTop:18} },
    h("div", { style:{display:"flex", justifyContent:"space-between", alignItems:"baseline", marginBottom:6} },
      h("h4", { style:{fontSize:17} }, "Quoted per month"),
      h("span", { className:"muted", style:{fontSize:13} }, "Last 6 months")),
    h("svg", { viewBox:`0 0 ${W} ${H}`, style:{width:"100%", height:"auto"} },
      h("defs", null, h("linearGradient", { id:"barg", x1:"0", y1:"0", x2:"0", y2:"1" },
        h("stop", { offset:"0%", style:{stopColor:"var(--accent)"} }),
        h("stop", { offset:"100%", style:{stopColor:"var(--accent2)"} }))),
      data.map((d, i) => {
        const bh = (d.value / max) * (H - 60);
        const x = pad + i * bw + bw * 0.2, w = bw * 0.6;
        return h("g", { key:i },
          h("rect", { x, y:H - 30 - bh, width:w, height:Math.max(bh, 2), rx:8, fill:"url(#barg)" }),
          h("text", { x:x + w/2, y:H - 10, textAnchor:"middle", style:{fill:"var(--muted)"}, fontSize:13 }, d.label),
          d.value > 0 && h("text", { x:x + w/2, y:H - 36 - bh, textAnchor:"middle", style:{fill:"var(--text)"}, fontSize:12 }, money(d.value)));
      })));
}

function Account({ user, setUser, go }){
  if(!user) return h("div", { className:"page" }, h("div", { className:"glass gate" },
    h("h2", null, "No account yet"), h("button", { className:"btn", onClick:()=>go("start") }, "Start Free")));
  const st = trialState(user);
  const signOut = () => api("/api/logout", {}).finally(() => { setUser(null); go("home"); });
  return h("div", { className:"page" },
    h("div", { className:"subhead" }, h("div", null, h("div", { className:"kicker" }, "Your account"), h("h2", null, user.name))),
    h("div", { className:"glass acct" },
      h("p", null, h("span", { className:"k" }, "Business: "), user.biz || "Not set"),
      h("p", null, h("span", { className:"k" }, "Email: "), user.email),
      h("p", null, h("span", { className:"k" }, "Phone: "), user.phone || "Not set"),
      h("p", null, h("span", { className:"k" }, "Plan: "),
        st === "trial" ? `Free trial, ${daysLeft(user)} days left` : st === "expired" ? "Trial ended" : planName(user.plan)),
      h("div", { style:{display:"flex", gap:10, marginTop:14, flexWrap:"wrap"} },
        h("button", { className:"btn sm", onClick:()=>go("billing") }, "Billing & plans"),
        h("button", { className:"btn sm ghost", onClick:()=>go("quotes") }, "Quotes"),
        h("button", { className:"btn sm ghost", onClick:signOut }, "Sign out"))));
}

function Billing({ user, go, choose, cancelChange }){
  if(!user) return h("div", { className:"page" }, h("div", { className:"glass gate" },
    h("h2", null, "Sign in to see billing"), h("button", { className:"btn", onClick:()=>go("start") }, "Start Free")));
  const MONTH = 30 * 864e5;
  const st = trialState(user);
  const current = PLANS.find(p => p.id === user.plan);
  const scheduled = user.pendingPlan && PLANS.find(p => p.id === user.pendingPlan);
  const started = current && user.anchor && Date.now() >= user.anchor;
  const left = started && user.nextBilling ? Math.max(0, user.nextBilling - Date.now()) / MONTH : 0;
  const fmtDate = t => new Date(t).toLocaleDateString(undefined, { month:"short", day:"numeric", year:"numeric" });
  const upgradeToday = p => Math.round((p.p - current.p) * left * 100) / 100;
  const history = (user.history || []).filter(x => x.type !== "x");
  const typeLabel = { renewal:"Monthly charge", upgrade:"Upgrade (prorated)", plan:"Plan", change:"Plan change", downgrade:"Scheduled change" };
  return h("div", { className:"page" },
    h("div", { className:"subhead" }, h("div", null, h("div", { className:"kicker" }, "Billing"), h("h2", null, "Plans and bills"))),
    scheduled && h("div", { className:"glass", style:{padding:"18px 22px", marginBottom:18, display:"flex", justifyContent:"space-between", alignItems:"center", gap:14, flexWrap:"wrap"} },
      h("span", null, `Your plan changes to ${scheduled.n} on ${fmtDate(user.nextBilling)}.`),
      h("button", { className:"btn sm ghost", onClick:cancelChange }, "Keep my current plan")),
    h("div", { className:"glass acct" },
      h("p", null, h("span", { className:"k" }, "Current plan: "),
        current ? `${current.n}, $${current.p}/mo` : st === "trial" ? `Free trial, ${daysLeft(user)} days left` : "None. Your trial has ended."),
      h("p", null, h("span", { className:"k" }, "Next payment: "),
        started ? `${fmtDate(user.nextBilling)}, $${current.p}` : current ? `Starts ${fmtDate(user.anchor)}, $${current.p}/mo` : st === "trial" ? `Trial ends ${fmtDate(user.trialEnds)}. Pick a plan before then.` : "Choose a plan to keep going"),
      h("p", null, h("span", { className:"k" }, "Card on file: "), "•••• " + user.card4),
      h("p", null, h("span", { className:"k" }, "Late payments: "), current ? "None" : "Not applicable")),
    h("div", { className:"head", style:{margin:"40px 0 22px"} }, h("div", { className:"kicker" }, "Plans"), h("h2", { style:{fontSize:32} }, "Change your plan.")),
    user.stripeOn && h("div", { style:{display:"flex", gap:10, marginBottom:18, flexWrap:"wrap"} },
      user.hasSub && h("button", { className:"btn sm", onClick:()=>choose(user.plan) }, "Manage billing"),
      user.stripeStatus === "past_due" && h("span", { className:"err" }, "Your last payment failed. Update your card in Manage billing.")),
    h("p", { className:"note", style:{marginBottom:18} }, "Upgrades take effect now and you pay only the rest of this month. Downgrades start at your next billing date."),
    h("div", { className:"plans" },
      PLANS.map((pl, i) => {
        const isCurrent = user.plan === pl.id;
        let label = `Choose ${pl.n}`, hint = null;
        if(current && !isCurrent){
          if(!started) label = `Switch to ${pl.n}`;
          else if(pl.p > current.p){ label = `Upgrade to ${pl.n}`; hint = `About $${upgradeToday(pl).toFixed(2)} today, prorated`; }
          else { label = `Switch to ${pl.n}`; hint = "Starts at your next billing date"; }
        }
        return h(Reveal, { key:pl.id, delay:i*100 },
          h("div", { className:"glass plan"+(pl.hi?" hi":"") },
            h("h4", null, pl.n),
            h("div", { className:"price"+(pl.hi?" accent":"") }, "$"+pl.p, h("span", { className:"muted", style:{fontSize:15} }, "/mo")),
            h("ul", null, pl.perks.map(p => h("li", { key:p.t, className:p.on?"":"dim" }, p.t))),
            hint && h("p", { className:"small", style:{marginBottom:12} }, hint),
            h("button", { className:"btn ghost", disabled:isCurrent, onClick:()=>choose(pl.id) }, isCurrent ? "Current plan" : label)));
      })),
    h("h4", { style:{fontSize:18, margin:"40px 0 12px"} }, "History"),
    h("div", { className:"glass", style:{padding:10} },
      history.length ? h("div", { className:"tablewrap" },
        h("table", null,
          h("thead", null, h("tr", null, h("th", null, "Date"), h("th", null, "What happened"), h("th", { className:"num" }, "Amount"), h("th", null, "Status"))),
          h("tbody", null, history.map((ev, i) => h("tr", { key:i },
            h("td", null, fmtDate(ev.date)),
            h("td", null, ev.text || typeLabel[ev.type]),
            h("td", { className:"num" }, ev.amount != null ? money(ev.amount) : "–"),
            h("td", null, h("span", { className:"tag" }, ev.status || typeLabel[ev.type])))))))
        : h("div", { className:"muted", style:{padding:"30px 20px", textAlign:"center"} }, "No billing activity yet.")),
    h("p", { className:"note", style:{marginTop:14} }, (user.stripeOn ? "Payments run through Stripe." : "Test mode: nothing is charged. Real payments come with Stripe."))
  );
}

function Switch({ on, onChange, label, desc }){
  return h("div", { className:"switchrow" },
    h("div", null, h("div", { className:"switchlabel" }, label), desc && h("div", { className:"note" }, desc)),
    h("button", { role:"switch", "aria-checked":on, className:"switch"+(on?" on":""), onClick:()=>onChange(!on) }, h("span", { className:"knob" })));
}

function Settings({ s, set }){
  const opt = (on, label, click) => h("button", { className:"opt"+(on?" on":""), onClick:click }, label);
  const n = s.notif;
  const setN = patch => set({ notif: { ...n, ...patch } });
  return h("div", { className:"page" },
    h("div", { className:"subhead" }, h("div", null, h("div", { className:"kicker" }, "Preferences"), h("h2", null, "Settings"))),
    h("div", { className:"glass set" },
      h("h5", null, "Theme"),
      h("div", { className:"seg seg5" }, Object.keys(THEMES).map(t=>opt(s.theme===t, t, ()=>set({theme:t})))),
      h("h5", null, "Accent"),
      h("div", { className:"swatches" }, ACCENTS.map((a,i)=>h("button", { key:i, className:"sw"+(s.accent===i?" on":""), style:{"--c1":a.c1,"--c2":a.c2}, onClick:()=>set({accent:i}) }))),
      h("h5", null, "Liquid glass"),
      h("div", { className:"seg seg2" }, opt(s.glass==="on","On",()=>set({glass:"on"})), opt(s.glass==="off","Off",()=>set({glass:"off"}))),
      h("p", { className:"note" }, "Glass stays clear when on. Off uses solid panels with no blur."),
      h("h5", null, "Motion"),
      h("div", { className:"seg seg2" }, opt(!s.reduceMotion,"Full",()=>set({reduceMotion:false})), opt(s.reduceMotion,"Minimal",()=>set({reduceMotion:true}))),

      h("h5", null, "Messages"),
      h(Switch, { on:n.askFirst, onChange:v=>setN({askFirst:v}), label:"Ask me before sending anything", desc:"Every message shows a preview first. Turn this off to let automatic messages go out on their own." }),
      h(Switch, { on:n.quoteEmail, onChange:v=>setN({quoteEmail:v}), label:"Email quotes to clients when I save them", desc:"Sends the quote link to the client's email." }),
      h(Switch, { on:n.quoteText, onChange:v=>setN({quoteText:v}), label:"Text quotes to clients when I save them", desc:"Sends the quote link by SMS. Standard message rates may apply." }),
      h(Switch, { on:n.approvedText, onChange:v=>setN({approvedText:v}), label:"Text me when a client approves a quote", desc:"Gets you a quick alert on your phone." }),
      h(Switch, { on:n.paymentAlerts, onChange:v=>setN({paymentAlerts:v}), label:"Alert me when a payment comes in", desc:"Email and text." }),

      h("h5", null, "Follow-ups"),
      h(Switch, { on:n.followUp, onChange:v=>setN({followUp:v}), label:"Follow up on quotes nobody has answered", desc:"Sends one polite reminder to the client." }),
      h(Switch, { on:n.reminders, onChange:v=>setN({reminders:v}), label:"Remind clients about overdue invoices", desc:"Repeats every few days until paid." }),
      n.followUp && h("div", { className:"switchrow" },
        h("div", null, h("div", { className:"switchlabel" }, "Wait before following up"), h("div", { className:"note" }, "Days after sending the quote.")),
        h("div", { className:"chipset" }, [2,3,5,7].map(d=>opt(n.followDays===d, d+"d", ()=>setN({followDays:d}))))),
      n.reminders && h("div", { className:"switchrow" },
        h("div", null, h("div", { className:"switchlabel" }, "First reminder"), h("div", { className:"note" }, "Days after the due date.")),
        h("div", { className:"chipset" }, [1,3,7].map(d=>opt(n.reminderDays===d, d+"d", ()=>setN({reminderDays:d}))))),

      h("h5", null, "Summaries"),
      h(Switch, { on:n.weekly, onChange:v=>setN({weekly:v}), label:"Weekly summary email", desc:"Every Monday: quotes sent, won, and money collected." }),
      h("p", { className:"note", style:{marginTop:14} }, "Test mode: these settings are saved in your browser. Messages aren't sent until email and SMS services are connected.")));
}

/* Shows the real error on screen instead of a blank page. */
class ErrorBoundary extends React.Component {
  constructor(props){ super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error){ return { error }; }
  componentDidCatch(error){ console.error("[QuoteKit] " + error.message, error); }
  render(){
    if(!this.state.error) return this.props.children;
    return h("div", { className:"glass gate" },
      h("h2", null, "Something went wrong on this page"),
      h("p", { className:"err" }, String(this.state.error.message || this.state.error)),
      h("pre", { className:"hint", style:{whiteSpace:"pre-wrap", textAlign:"left", marginTop:14} }, String(this.state.error.stack || "").split("\n").slice(0,4).join("\n")),
      h("button", { className:"btn sm", style:{marginTop:18}, onClick:()=>location.reload() }, "Reload"));
  }
}

/* Signed-in home: trial status, quote summary, recent quotes, quick actions. */
function Dashboard({ user, quotes, go }){
  const rows = quotes.map(q => ({ ...q, ...totals(q) }));
  const sum = rows.reduce((a,r)=>a + r.total, 0);
  const won = rows.filter(r => r.status === "Won").length;
  const winRate = rows.length ? Math.round(won / rows.length * 100) : 0;
  const st = trialState(user);
  const first = (user.name || "there").split(" ")[0];
  const banner = st === "trial"
    ? `Free trial: ${daysLeft(user)} days left.`
    : st === "expired" ? "Your free trial has ended. Choose a plan to keep building quotes."
    : `${planName(user.plan)} plan. Thanks for being a customer.`;
  return h("div", { className:"page" },
    h("div", { className:"subhead" },
      h("div", null, h("div", { className:"kicker" }, "Dashboard"), h("h2", null, "Hi, " + first)),
      h("button", { className:"btn sm", onClick:()=>go("quotes") }, "New quote")),
    h("div", { className:"glass", style:{padding:"18px 22px", marginBottom:18, display:"flex", justifyContent:"space-between", alignItems:"center", gap:14, flexWrap:"wrap"} },
      h("span", null, banner),
      st !== "paid" && h("button", { className:"btn sm ghost", onClick:()=>go("account") }, "Choose a plan")),
    h("div", { className:"sum" },
      h("div", { className:"glass" }, h("span", { className:"muted" }, "Quotes"), h("b", null, rows.length)),
      h("div", { className:"glass" }, h("span", { className:"muted" }, "Total quoted"), h("b", { className:"accent" }, money(sum))),
      h("div", { className:"glass" }, h("span", { className:"muted" }, "Win rate"), h("b", null, winRate + "%"))),
    h(TrendChart, { rows }),
    h("div", { className:"glass", style:{padding:"26px 28px", marginTop:18} },
      h("div", { style:{display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12} },
        h("h4", { style:{fontSize:18} }, "Recent quotes"),
        rows.length > 0 && h("button", { className:"link", onClick:()=>go("quotes") }, "See all")),
      rows.length === 0
        ? h("p", { className:"muted" }, "No quotes yet. Build your first one and it will show up here.")
        : rows.slice(0,5).map(r => h("div", { key:r.id, style:{display:"flex", justifyContent:"space-between", gap:12, padding:"12px 0", borderTop:"1px solid var(--border)"} },
            h("div", null, h("div", { style:{fontWeight:600} }, r.name), h("div", { className:"muted", style:{fontSize:13} }, r.date)),
            h("div", { style:{textAlign:"right"} }, h("div", { style:{fontWeight:700} }, money(r.total)), h("span", { className:"tag" }, r.status))))),
    h("div", { className:"steps", style:{marginTop:18, paddingBottom:20} },
      [["New quote","Price a job and save it.","quotes"],["Billing & plans","Plan, invoices, and renewals.","billing"],["Settings","Theme and notifications.","settings"]]
        .map((c,i)=>h(Reveal, { key:c[0], delay:i*90 },
          h("button", { className:"glass step", style:{textAlign:"left", cursor:"pointer", color:"var(--text)", width:"100%"}, onClick:()=>go(c[2]) },
            h("h4", { style:{fontSize:17, marginBottom:6} }, c[0]), h("p", { className:"muted" }, c[1]))))));
}

function App(){
  const DEFAULT_NOTIF = { askFirst:true, quoteEmail:true, quoteText:false, approvedText:true, paymentAlerts:true, followUp:true, followDays:3, reminders:true, reminderDays:3, weekly:true };
  const [s, setS] = useState(() => ({ theme:"Dark", accent:0, glass:"on", reduceMotion:false, ...load("qk_settings", {}), notif: { ...DEFAULT_NOTIF, ...(load("qk_settings", {}).notif || {}) } }));
  useEffect(()=>{ put("qk_settings", s); }, [s]);
  const [route, setRoute] = useState(() => location.hash.replace("#/","") || "home");
  const [user, setUserState] = useState(null);
  const [cfg, setCfg] = useState({});
  useEffect(()=>{ api("/api/config").then(setCfg).catch(()=>{}); }, []);
  const [quotes, setQuotes] = useState([]);
  const set = patch => setS(p => ({ ...p, ...patch }));
  const setUser = u => setUserState(u);
  useEffect(()=>{ api("/api/me").then(r => setUserState(r.user)).catch(()=>{}); }, []);

  useEffect(()=>{
    const onHash = () => setRoute(location.hash.replace("#/","") || "home");
    window.addEventListener("hashchange", onHash);
    return ()=>window.removeEventListener("hashchange", onHash);
  },[]);
  useEffect(()=>{ if(!user){ setQuotes([]); return; } api("/api/quotes").then(setQuotes).catch(()=>setQuotes([])); }, [user && user.email]);
  useEffect(()=>{
    const t = THEMES[s.theme], a = ACCENTS[s.accent], r = document.documentElement.style;
    r.setProperty("--bg", t.bg); r.setProperty("--text", t.text); r.setProperty("--muted", t.muted);
    r.setProperty("--border", t.border); r.setProperty("--g1", t.g1); r.setProperty("--g2", t.g2);
    r.setProperty("--accent", a.c1); r.setProperty("--accent2", a.c2);
    r.setProperty("--blur", s.glass === "on" ? "26px" : "0px");
    r.setProperty("--glass", s.glass === "off" ? t.bg2 : `rgba(${t.rgb},${t.ga})`);
    document.body.classList.toggle("noanim", s.reduceMotion);
  }, [s]);

  const go = id => { location.hash = "/" + id; window.scrollTo({ top:0 }); };
  const addQuote = q => api("/api/quotes", q).then(r => { setQuotes(qs => [r.quote, ...qs.filter(x => !(r.mergedIds || []).includes(x.id))]); return r; }).catch(e => { alert(e.message); return null; });
  const moveQuote = (id, startAt) => api("/api/quotes/" + id, { startAt }, "PATCH").then(r => { setQuotes(qs => qs.map(x => x.id === id ? r.quote : x)); return r; }).catch(e => { alert(e.message); return null; });
  const choose = id => {
    if(!user){ go("start"); return; }
    if(user.stripeOn){
      const path = user.hasSub ? "/api/billing/portal" : "/api/billing/checkout";
      return api(path, { plan:id, trial:false }).then(r => { window.location.href = r.url; }).catch(e => alert(e.message));
    }
    return api("/api/plan", { plan:id }).then(r => setUser(r.user)).catch(e => alert(e.message));
  };
  const cancelChange = () => api("/api/plan/cancel-change", {}).then(r => setUser(r.user)).catch(e => alert(e.message));

  const pages = {
    dashboard: () => h(Dashboard, { user, quotes, go }),
    home: () => h(Home, { go, user }),
    features: () => h(Features),
    pricing: () => h(Pricing, { go, user, choose }),
    quotes: () => h(Quotes, { user, quotes, go, addQuote, moveQuote, notif: s.notif }),
    start: () => h(Auth, { user, setUser, go, stripeOn: cfg.stripeEnabled }),
    login: () => h(Auth, { user, setUser, go, startMode:"login", stripeOn: cfg.stripeEnabled }),
    account: () => h(Account, { user, setUser, go }),
    billing: () => h(Billing, { user, go, choose, cancelChange }),
    settings: () => h(Settings, { s, set })
  };
  const shown = user && ["home","features","pricing"].includes(route) ? "dashboard" : route;
  const page = (pages[shown] || pages.home)();

  return h(React.Fragment, null,
    h(Header, { route, go, user }),
    h("main", { className:"wrap", key:route }, h(ErrorBoundary, null, page)),
    h("footer", { className:"muted" }, "© 2026 " + BRAND + ". " + SLOGAN));
}

ReactDOM.createRoot(document.getElementById("root")).render(h(App));