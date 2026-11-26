# QuoteKit backend (test setup)

## Run it
1. Install Node.js 18 or newer from nodejs.org.
2. Open a terminal in this `backend` folder.
3. Run:

       npm install
       npm start

4. Open http://localhost:3000 in your browser. Open the site through this address, not by double-clicking `index.html`, so accounts and cookies work.

## Test mode
- Verification codes appear in the terminal and on screen. Real SMS and email are not sent yet.
- Card numbers are not checked with Luhn by default, so any 12 to 19 digits work. To check them: `STRICT_CARDS=1 npm start`.
- Nothing is charged. Plans are saved, but payments are not connected.
- Trials are blocked if the same email, phone number, or card was used before.

## What the server does
- Passwords are hashed with bcrypt. Card numbers are stored only as a keyed hash plus the last four digits.
- Sessions use an httpOnly cookie.
- Five wrong codes or passwords lock that email for 15 minutes.
- Quotes are saved per account. Expired trials can't read or create quotes.

## Files
- `server.js`: all API routes
- `db.js`: data store (`data/db.json`)
- `data/`: created on first run. Delete `db.json` to reset all test accounts.

## Before launch
- Replace `db.js` with a real database (PostgreSQL, for example).
- Add Twilio for SMS and an email provider where `sendSms` and `sendEmail` are.
- Add Stripe for payments and set `NODE_ENV=production`.
- Set a `QK_SECRET` environment variable so the fingerprint key doesn't change.

## Real SMS with Twilio
1. Create a free account at twilio.com and verify your email and phone.
2. In the Twilio Console, get a phone number (Phone Numbers > Buy a number).
3. On the Console home page, copy your Account SID and Auth Token.
4. Copy `.env.example` to `.env` in this folder and fill in the three values.
5. On a trial account, Twilio only texts verified numbers. Add yours under Verified Caller IDs.
6. Restart the server. Codes now arrive by text and are no longer shown on screen.

`test.js` reads codes from the server. With Twilio on, run it with SMS off (remove `.env`) or expect the code checks to fail.

## Email codes (Resend)
Sign-up and password-reset codes now go by email.
1. Create a free account at resend.com.
2. Go to API Keys, create a key, and copy it (it starts with `re_`).
3. In `backend/.env`, set `RESEND_API_KEY` and `EMAIL_FROM=onboarding@resend.dev` for testing.
4. On the test sender, Resend only delivers to the email you signed up with. For real customers, verify your domain in Resend and use an address on it.
5. Restart the server.