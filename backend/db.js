/* Data store. Uses Supabase when SUPABASE_URL and SUPABASE_SERVICE_KEY are set,
   otherwise a local JSON file (backend/data/db.json) for development. */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SB_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SB_KEY = process.env.SUPABASE_SERVICE_KEY || "";
const remote = !!(SB_URL && SB_KEY);

const dir = path.join(__dirname, "data");
const file = path.join(dir, "db.json");
const empty = () => ({ users:{}, pending:{}, resets:{}, sessions:{}, trials:[], quotes:{}, secret: crypto.randomBytes(32).toString("hex") });

// One object for the life of the process, so other modules can hold a reference to it.
const data = empty();
const headers = { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" };

async function loadRemote(){
  const r = await fetch(`${SB_URL}/rest/v1/store?id=eq.main&select=data`, { headers });
  if(!r.ok) throw new Error("Supabase load failed: " + r.status + " " + await r.text());
  const rows = await r.json();
  if(rows[0] && rows[0].data) Object.assign(data, rows[0].data);
}
function loadLocal(){
  fs.mkdirSync(dir, { recursive:true });
  if(fs.existsSync(file)) Object.assign(data, JSON.parse(fs.readFileSync(file, "utf8")));
}
async function writeRemote(){
  const r = await fetch(`${SB_URL}/rest/v1/store?on_conflict=id`, {
    method: "POST",
    headers: { ...headers, Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify([{ id:"main", data, updated_at:new Date().toISOString() }])
  });
  if(!r.ok) throw new Error("Supabase save failed: " + r.status + " " + await r.text());
}
function writeLocal(){
  fs.mkdirSync(dir, { recursive:true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

// Resolves once the saved data is loaded. The server waits for this before it starts listening.
const ready = (async () => {
  if(remote) await loadRemote(); else loadLocal();
  if(!data.secret) data.secret = crypto.randomBytes(32).toString("hex");
})();

// Saves run one after another, so writes never overlap.
let queue = Promise.resolve();
function save(){
  queue = queue.then(() => (remote ? writeRemote() : writeLocal())).catch(err => console.error("[db save]", err.message));
}

module.exports = { data, save, ready };