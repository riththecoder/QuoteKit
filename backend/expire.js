/* Test helper: end or restore a test account's trial without editing db.json by hand.
   Stop the server first (Ctrl + C), run this, then start the server again.

   node expire.js someone@example.com          -> trial ends now (plan removed)
   node expire.js someone@example.com restore  -> 14-day trial again
*/
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "data", "db.json");

const email = (process.argv[2] || "").trim().toLowerCase();
const restore = process.argv[3] === "restore";
if(!email){ console.log("Usage: node expire.js <email> [restore]"); process.exit(1); }

const data = JSON.parse(fs.readFileSync(file, "utf8"));
const u = data.users[email];
if(!u){
  console.log("No account found for " + email);
  console.log("Accounts in the database:");
  Object.keys(data.users).forEach(e => console.log("  " + e));
  process.exit(1);
}
if(restore){
  u.plan = null;
  u.trialEnds = Date.now() + 14 * 864e5;
  console.log(`${email}: trial restored, 14 days left.`);
} else {
  u.plan = null;
  u.trialEnds = 1000000000000;
  console.log(`${email}: trial ended. Log in and open Quotes to see the message.`);
}
fs.writeFileSync(file, JSON.stringify(data, null, 2));