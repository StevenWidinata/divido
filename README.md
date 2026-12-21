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

## Environment

| Variable | What it does |
| --- | --- |
| `ANTHROPIC_API_KEY` | Used by `/api/scan` on the server to read the photo. Never sent to the browser. |
| `SCAN_MODEL` | Optional. Defaults to `claude-opus-5-5`. Set `claude-sonnet-5-5` or `claude-haiku-5-5` to pay less per scan. |

## Scripts

- `npm run dev`: development server
- `npm run build`: production build
- `npm test`: unit tests for the money math (receipt check, split, rounding, parsing)

## How the split works

- The amount that gets split is the total printed on the receipt, because that's what the table pays. If the items Divido read don't add up to it, the difference is shown so you can fix the misread line.
- When an even split doesn't land on a round Rp 100, each share is rounded up to the next Rp 100. The extra collected is shown under the stubs.
