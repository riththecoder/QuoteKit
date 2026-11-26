/* Small JSON-file store for testing. Swap for Postgres or SQLite before launch. */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const dir = path.join(__dirname, "data");
const file = path.join(dir, "db.json");
fs.mkdirSync(dir, { recursive: true });

const empty = () => ({ users: {}, pending: {}, resets: {}, sessions: {}, trials: [], quotes: {}, secret: crypto.randomBytes(32).toString("hex") });
const data = fs.existsSync(file) ? { ...empty(), ...JSON.parse(fs.readFileSync(file, "utf8")) } : empty();

function save(){
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { data, save };
