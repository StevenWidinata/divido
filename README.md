# Divido

Take a photo of the receipt after a meal with friends, and Divido tells everyone what they owe.

Claude reads every item, add-on, discount, tax (PB1, PPN), service charge and rounding line from the photo. Divido then checks that the lines add up to the printed total, and reads the receipt again if they don't. Then it splits the bill. Any line can be corrected by tapping it.

## Run it locally

```bash
npm install
cp .env.example .env.local   # then put your Anthropic API key in it
npm run dev
```

Open http://localhost:3000 on your phone (same Wi-Fi, use your computer's IP) to use the camera.

## Shared links and history (Supabase)

Bills shared by link, and each browser's bill history, are stored in Supabase. Locally it runs in Docker:

```bash
npx supabase start        # first run downloads the images
npx supabase status -o env  # copy API_URL, SECRET_KEY and PUBLISHABLE_KEY into .env.local
```

The schema is in `supabase/migrations/`. Only the Next.js server reads and writes those tables, with the secret key. The `anon` and `authenticated` roles have no grants. A link's random slug lets someone read the bill and tick who has paid. The edit token, kept in the creator's browser, lets them change it. Bills expire after 90 days.

History needs no sign-up. The first time a browser saves a bill, it gets an anonymous Supabase Auth user (anonymous sign-ins are on in `supabase/config.jsonc`). Its session stays in that browser. Every request to `/api/history` carries the access token, and the server checks it before reading or writing that user's rows in `bills`. Each person's share is worked out on the server from the bill itself. When a friend ticks "sudah transfer" on a shared link, a trigger copies it into the history row. Clearing site data starts a fresh, empty history.

The local API runs on port 54421 (set in `supabase/config.jsonc`) because 54321 was taken on the dev machine.

## Environment

| Variable | What it does |
| --- | --- |
| `ANTHROPIC_API_KEY` | Used by `/api/scan` on the server to read the photo. Never sent to the browser. |
| `SUPABASE_URL` | Supabase API URL. Server only. |
| `SUPABASE_SECRET_KEY` | Supabase secret key (`sb_secret_…`). Server only, never `NEXT_PUBLIC_`. |
| `NEXT_PUBLIC_SUPABASE_URL` | Same API URL, for the browser's anonymous history account. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key (`sb_publishable_…`). Sent to the browser; the tables grant it nothing. Without these two, history is off and the rest works. |
| `SCAN_MODEL` | Optional. Defaults to `claude-opus-5-5`. Set `claude-sonnet-5-5` or `claude-haiku-5-5` to pay less per scan. |

## Scripts

- `npm run dev`: development server
- `npm run build`: production build
- `npm test`: unit tests for the money math (receipt check, split, rounding, parsing)

## How the split works

- **Bagi rata** splits the total printed on the receipt evenly, because that's what the table pays. If the items Divido read don't add up to it, the difference is shown so you can fix the misread line.
- **Per item**: pick a person, then tap what they ate. Shared items are split between everyone who picked them. Items nobody picked are split across the whole table. Tax, service, discounts and rounding are spread in proportion to what each person ordered, so the shares add up to the printed total exactly.
- Shares can be rounded up per person to Rp 100, 500 or 1.000. The extra collected is shown.
- **Kirim tagihan** picks who paid the cashier, adds an optional bank or e-wallet line, and opens WhatsApp with the breakdown or copies it.

Names, the transfer line and the last bill are kept in this browser only (localStorage).

## Design

The look follows [margin-finance](https://uberdesigner.ai/t/margin-finance) from uberdesigner (free template): dark glass on a near-black green stage, warm white ink, one lime accent, Geist and Geist Mono.
