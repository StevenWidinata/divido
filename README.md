# Divido

Take a photo of the receipt after a meal with friends, and Divido tells everyone what they owe.

Claude reads every item, add-on, discount, tax (PB1, PPN), service charge and rounding line from the photo. Divido then checks that the lines add up to the printed total, and reads the receipt again if they don't. Then it splits the bill. Any line can be corrected by tapping it.

Without an API key, or when Claude is busy, the receipt is read in the browser instead (see [Reading on the phone](#reading-on-the-phone)). A bill can also be typed in by hand.

## Run it locally

```bash
npm install
cp .env.example .env.local   # an Anthropic API key here is optional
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

## Reading on the phone

[Tesseract.js](https://github.com/naptha/tesseract.js) turns the photo into text in the browser, and `src/lib/receipt-text.ts` turns that text into items, charges and a total. The photo never leaves the phone and there is nothing to pay. It reads screenshots well. Paper receipts, above all crumpled or tilted ones, often need a line or two fixed by hand, and the app says so on every bill read this way.

It tries up to three times (`src/lib/ocr.ts`) and stops as soon as the lines add up to the total. `scripts/copy-ocr.mjs` copies the reader's files to `public/ocr/` before `dev` and `build`, so they come from this site and not from a CDN. They are cached for a year: when upgrading those packages, change `v1` in that script and in `src/lib/ocr.ts`.

## Environment

| Variable | What it does |
| --- | --- |
| `ANTHROPIC_API_KEY` | Optional. Used by `/api/scan` on the server to read the photo. Never sent to the browser. Without it, receipts are read on the phone. Redeploy after adding it. |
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
- **Per item**: pick a person's pen, then tap what they ate on the receipt. Each person's total stays in view and updates as you tap. Shared items are split between everyone who picked them. On a line with several servings (`7x Es Teh`), each tap gives that person one serving at the price per serving, and servings nobody took are split across the whole table. Items nobody picked are split across the whole table. Tax, service, discounts and rounding are spread in proportion to what each person ordered, so the shares add up to the printed total exactly.
- **Friends pick for themselves**: switch on "Teman pilih sendiri yang dimakan" when sending the bill. Friends open the link, choose their name and tap what they had. Their picks are saved per person in `shared_bill_picks`; the server recalculates everyone's amount right away, and the creator's bill takes the picks in when it's open. Someone marked as paid can't change their picks. The last serving goes to whoever is saved first; the next person is told it's gone and can choose to share it.
- **Lock the bill** ("Kunci tagihan") when the amounts are final. Nobody can change picks or lines until the creator opens it again; ticking who has paid still works. Every change to a shared bill bumps `shared_bills.revision`, so a pick that arrives during the lock is either included or refused, never lost.
- Shares can be rounded up per person to Rp 100, 500 or 1.000. The extra collected is shown.
- **Kirim tagihan** picks who paid the cashier, adds an optional bank or e-wallet line, and opens WhatsApp with the breakdown or copies it. Friends open the link, pick their name, copy the account and amount, and mark themselves as paid, which stamps their slip "Lunas".

Names, the transfer line and the last bill are kept in this browser only (localStorage).

## Design

The screen is the table after a meal. The page is the tosca of a warung tabletop (`table`), the bill is white receipt paper (`paper`), and each friend has their own marker colour (`PERSON_COLORS` in `src/lib/people.ts`), used wherever something is theirs. Turmeric (`sun`) marks the main action. Type is Sofia Sans, with its extra condensed cut for titles and totals because rupiah amounts are long.

Below 768px every view is one column, with sheets that rise from the bottom. From 768px up there is a top bar, views use two columns, a drop zone replaces the camera button, and sheets become centred dialogs.
