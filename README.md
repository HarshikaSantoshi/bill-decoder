# Bill Decoder

Upload or snap a photo of a bill or quote — phone, internet, utility, mechanic, contractor or medical — and get a calm, receipt-style reading: every line explained in plain English, charges worth a second look flagged with a short reason, a rough typical range where that makes sense, and a short, polite message you can copy and send.

Built as one `index.html` (plain HTML, CSS and JavaScript) plus one Vercel serverless function at `api/decode.js`. No framework, no build step, no npm dependencies.

## What you get

- **Every line in plain English.** The receipt stays in order, with a note beside each charge explaining what it is for.
- **Flags that earn their place.** Each flagged line is marked **Check this** or **Push back**, with a short reason. The prompt reads the whole document for context: same-date add-ons after a service visit, a promotion that has ended, a provider-side outage repair charge, and provider-set TV fees such as broadcast, regional sports and HD fees. Most lines are left alone.
- **Typical ranges, clearly marked as estimates.** A range appears only where a rough market range is meaningful. It is always labelled `estimate`, and the fine print says it is not a quote.
- **A message ready to send.** If anything is flagged, Bill Decoder drafts a short, polite note. You can edit it in place and copy it with one button.
- **An example result.** “See an example” shows a realistic mobile bill with notes, flags and a message — no upload or API key needed.

## How to use

1. Open the app.
2. Tap **Take a photo** or **Choose a photo**, or drag an image onto the drop zone. JPG, PNG, HEIC and screenshots are welcome, up to 8 MB.
3. Check the preview and tap **Decode this bill**. Large photos are resized in your browser before sending.
4. Read the receipt-style result: summary and total first, then the line-by-line notes, flags and estimated ranges.
5. If something is flagged, edit the drafted note if you like, then tap **Copy message** and send it by email, chat or the provider’s contact form.

The app accepts one photo at a time. For a multi-page bill, start with the page that has the charges you want to question.

## Privacy

- Your photo is read in the browser, resized in memory, and sent as a base64 data URL to `/api/decode`.
- The serverless function validates it in memory and forwards it to Fireworks for a single inference request. It does not write the image to disk, a database or logs.
- There are no accounts, analytics or cookies. The only thing stored in your browser is your light/dark preference in `localStorage`.
- Fireworks processes the image to produce the reading under its own terms and privacy policy. See [Fireworks’ data handling documentation](https://docs.fireworks.ai/guides/security_compliance/data_handling).
- Use good judgement with sensitive documents. Redact identifiers you would rather not share with a third-party AI provider (for example, a full Social Security number or full account number) before uploading.

## Run locally

**Prerequisites:** Node.js 18 or newer (for built-in `fetch`) and a [Fireworks API key](https://fireworks.ai/account/api-keys). `npx vercel dev` downloads the Vercel CLI on demand; it is not added to the project.

### macOS / Linux / Git Bash

```bash
cp .env.example .env.local
# Open .env.local and set FIREWORKS_API_KEY to your real key
npx vercel dev
```

### Windows PowerShell

```powershell
Copy-Item .env.example .env.local
notepad .env.local
npx vercel dev
```

Then open the URL the CLI prints (usually <http://localhost:3000>).

Notes:

- The first `npx vercel dev` run may ask you to log in to Vercel and link a project. Accept the defaults; no build settings are needed.
- If you change `.env.local`, stop and restart `npx vercel dev` so the function picks up the new values.
- **See an example** works without a key. Real uploads need `FIREWORKS_API_KEY` in `.env.local` (or in your Vercel project settings when deployed).
- Do not open `index.html` directly from the file system for real uploads; the `/api/decode` endpoint is served by `vercel dev` or Vercel.

### Quick checks without a real API key

```bash
# 1. Syntax-check the serverless function
node --check api/decode.js

# 2. Start the local dev server (needs .env.local; example mode works even with a placeholder key)
npx vercel dev
```

In the browser: click **See an example**, try the theme toggle, edit the message and click **Copy message**. With a real key, upload a bill photo to test the full path.

## Environment variables

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `FIREWORKS_API_KEY` | Yes | — | Server-side only. Never put this in `index.html` or commit it. |
| `FIREWORKS_MODEL` | No | `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast` | Any current Fireworks vision-capable serverless model or router. A short name such as `deepseek-v4p1-flash-1017` is expanded to `accounts/fireworks/models/deepseek-v4p1-flash-1017`; router IDs need the full `accounts/fireworks/routers/...` value. |

### Why DeepSeek V4.1 Flash 1017 Ultra-fast is the default

The original default, Kimi K3.1 Pro, took **75.17 s** on a one-page sample bill because its default reasoning effort produced 3,229 reasoning tokens. With `reasoning_effort: "none"` it dropped to 13–17 s, but the Ultra-fast DeepSeek variants were much quicker and still read every amount correctly.

Checked against Fireworks’ docs, model pages and pricing on 18 December 2026. Timings are real Fireworks calls with the app’s actual prompt, schema and max token setting on a one-page sample bill (Northline Mobile, total $116.61, 7 line amounts):

| Model | Reasoning | Time | Amounts correct | Total correct |
| --- | --- | --- | --- | --- |
| Kimi K3.1 Pro (old default) | omitted (default) | 75.17 s | 7/7 | yes |
| Kimi K3.1 Pro | `none` | 17.48 s, 13.01 s | 7/7 | yes |
| Kimi K3 Fast | `none` | 7.08 s, 5.84 s, 5.94 s (photo-like) | 7/7 | yes |
| **DeepSeek V4.1 Flash 1017 Ultra-fast (default, GA)** | `none` | **1.47–1.83 s (6 runs, avg 1.60 s); 1.81 s photo-like** | **7/7** | **yes** |
| DeepSeek V4.1 Flash 1214 Ultra-fast (Preview, optional) | `none` | 1.31–1.79 s (6 runs, avg 1.51 s); 1.76 s photo-like | 7/7 | yes |

Why this one:

- Fireworks’ [Serverless modes](https://docs.fireworks.ai/serverless/serverless-modes) docs and [changelog](https://docs.fireworks.ai/updates/changelog) mark **DeepSeek V4.1 Flash 1017 Ultra-fast** as generally available. Its [pricing](https://docs.fireworks.ai/serverless/pricing) is $1.20/M input and $4.80/M output, and the [model page](https://app.fireworks.ai/models/fireworks/deepseek-v4p1-flash-1017) confirms Vision and serverless support.
- It read all seven amounts plus the total correctly on both the clean sample and a tilted, photo-like version, averaging **1.60 s** — well under the 15-second target.
- `reasoning_effort: "none"` is supported by the DeepSeek V4.1 family and is sent automatically for DeepSeek V4.1 and Kimi K3/K3.1 models. With reasoning omitted, 1017 Ultra-fast took 2.05 s and spent 443 reasoning tokens; with `none`, about 1.5 s and 0 reasoning tokens.
- **Why not the 1214 Preview:** The 1214 Ultra-fast tier was slightly faster (1.51 s average) and cheaper ($0.375/M input, $1.50/M output), but Fireworks marks it **Preview** (“under active development, may change quickly, and have their own rate limits”). The 1017 tier is generally available and the speed difference is small, so 1017 is the stable default. To opt into the Preview tier, set `FIREWORKS_MODEL=accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast`.

Through the real `npx vercel dev` function with the sample image, the 1017 default took **2.78 s, 2.53 s and 2.54 s** (average 2.62 s) including local function overhead, and **3.12 s** end-to-end in the browser UI. Full timings and token counts are in [DECISIONS.md](DECISIONS.md).

Model names and recommendations change quickly. Swap `FIREWORKS_MODEL` for whatever current vision model fits your budget; the function only relies on the OpenAI-compatible Chat Completions shape plus JSON-schema output.

## How it works

1. **Pick or snap a photo.** The browser checks it looks like an image and is no larger than 8 MB.
2. **Resize in the browser.** If a photo’s long edge is over 2000 px or the file is over 3 MB, it is redrawn on a canvas as JPEG. Quality steps down first, then dimensions, until the JPEG is at most 3 MB. Small JPG/PNG files within both limits pass through unchanged to keep screenshot text crisp. This keeps the JSON request under Vercel’s 4.5 MB request-body limit.
3. **Call the function.** `api/decode.js` checks the data URL, sniffs the real file signature, enforces 8 MB on the decoded bytes, and reads `FIREWORKS_API_KEY` and `FIREWORKS_MODEL` on the server.
4. **Ask Fireworks for JSON.** The function sends the image to Fireworks Chat Completions (`/inference/v1/chat/completions`) with a detailed system prompt, the image as an `image_url` data URL, and a JSON schema in `response_format`. Temperature is 0.2; output is capped at 5,000 tokens. The prompt asks the model to read the whole bill for connections between lines (same-date service-visit add-ons, promotions that have ended, provider-side outage charges) and to treat provider-set TV fees consistently. For DeepSeek V4.1 and Kimi K3/K3.1 models it also sends `reasoning_effort: "none"`; without that, the previous Kimi K3.1 Pro default spent about 3,200 reasoning tokens and took about 75 seconds on the sample bill, while the 1017 Ultra-fast default answers in about 1.5–2 seconds.
5. **Parse and validate.** The reply is parsed loosely (code fences or a short preamble are tolerated), then normalised. If it is not valid JSON or does not match the required shape, the function makes **one retry** with the previous reply and the reason it failed. A clear “not a bill” or “unreadable photo” answer is returned as a friendly 422 instead of being retried. If flagged lines exist but the message is empty, the server builds a polite fallback message.
6. **Render safely.** The browser builds every result row with DOM APIs and `textContent`, never injecting model text as HTML.

### Response shape

Success:

```json
{
  "result": {
    "is_bill_or_quote": true,
    "is_readable": true,
    "document_type": "phone",
    "provider": "Northline Mobile",
    "document_title": "Mobile bill",
    "period": "November 2026",
    "currency_code": "USD",
    "currency_symbol": "$",
    "total": 116.61,
    "summary": "…",
    "line_items": [
      {
        "label": "Late payment fee",
        "amount": 15,
        "explanation": "…",
        "flag": "dispute",
        "flag_type": "fee",
        "flag_reason": "…",
        "typical_range": { "low": 0, "high": 15, "note": "…" }
      }
    ],
    "message": "Hello Northline Mobile team, …"
  }
}
```

Errors:

```json
{
  "error": {
    "code": "NOT_A_BILL",
    "message": "This doesn’t look like a bill or quote. …"
  }
}
```

| Code | HTTP | What it means |
| --- | --- | --- |
| `MISSING_IMAGE`, `INVALID_IMAGE`, `UNSUPPORTED_IMAGE`, `WEBP_UNSUPPORTED` | 400 | No image, bad data URL, or an image type the reading service cannot take. |
| `IMAGE_TOO_LARGE` | 413 | Decoded image is over 8 MB (or the raw request is over the server’s safety cap). |
| `INVALID_JSON` | 400 | Request body was not valid JSON. |
| `NOT_A_BILL`, `UNREADABLE` | 422 | The model says the photo is not a bill/quote, or the charges are not readable. Not retried. |
| `SERVER_NOT_CONFIGURED` | 503 | `FIREWORKS_API_KEY` is missing on the server. |
| `UPSTREAM_AUTH`, `MODEL_NOT_FOUND` | 502 | Fireworks rejected the key, or the configured model was not found. |
| `RATE_LIMITED` | 429 | Fireworks asked us to slow down. |
| `TIMEOUT` | 504 | A Fireworks attempt exceeded the time budget. |
| `UPSTREAM_BAD_REQUEST`, `UPSTREAM_ERROR` | 502 | Fireworks could not process the request or had a server error. |
| `BAD_MODEL_OUTPUT` | 502 | Both the first reply and the one retry were unusable JSON. |
| `INTERNAL` | 500 | Unexpected server error. |

The UI maps each code to a friendly title and message and offers **Try again** only when retrying could help.

## Limits and known behaviour

- **One image at a time.** No PDFs or multi-photo stitching. For a PDF, upload a screenshot of the page with the charges.
- **HEIC depends on the browser.** Safari can usually decode it; Chrome on Windows often cannot. If the browser cannot open the image, the app asks for a JPG, PNG or screenshot.
- **Server-side formats:** JPG, PNG, GIF, BMP and TIFF. WebP is converted to JPEG in the browser when the browser can decode it; the function rejects WebP directly.
- **Vercel’s body limit is smaller than 8 MB.** The browser targets a raw JPEG of at most 3 MB (about 4 MB as base64) so the request fits Vercel’s 4.5 MB body limit. The function still enforces the requested 8 MB limit on decoded image bytes; direct API callers on Vercel should keep raw images under about 3 MB.
- **Latency and timeout.** The default Ultra-fast model typically finishes in about 1.5–3 seconds. Each Fireworks attempt has a 45-second timeout, the function has a 56-second overall budget, and `vercel.json` sets the function’s `maxDuration` to 60 seconds. If you override `FIREWORKS_MODEL` with a slower reasoning model, response time will depend on that model’s defaults; reasoning is only disabled automatically for DeepSeek V4.1 and Kimi K3/K3.1 families.
- **Ranges and flags are a reading aid.** Typical ranges come from the model’s general knowledge, not live pricing data. They vary by region, provider and date, and are always labelled as estimates. Flagging is not a guarantee that a charge is wrong.
- **Not advice.** Bill Decoder does not give legal, financial or medical advice, and it never accuses a provider of fraud.
- **No history.** Nothing is stored, so refreshing or leaving the page clears the result. Use **Copy message** or copy the notes you want to keep before leaving.
- **Medical bills:** explanations cover billing terms and common billing questions only.

## Project structure

```text
.
├── index.html        # Entire front end: markup, CSS, JavaScript, example result
├── api/
│   └── decode.js     # Vercel serverless function: validate → Fireworks → JSON → retry
├── vercel.json       # Function maxDuration: 60 seconds
├── sample-bill-baylink.png  # Test fixture for the context-aware flagging rules
├── .env.example      # Copy to .env.local and fill in
├── .gitignore
├── DECISIONS.md      # Why the major choices were made
├── LICENSE           # MIT
└── README.md
```

## Deploying to Vercel

1. Import the repository into Vercel (no framework preset, no build command needed).
2. Add `FIREWORKS_API_KEY` in **Project Settings → Environment Variables** for Production, Preview and Development.
3. Optionally add `FIREWORKS_MODEL`.
4. Deploy. `index.html` is served statically and `api/decode.js` becomes `/api/decode`; `vercel.json` gives it a 60-second maximum duration.

Do not commit `.env`, `.env.local` or `.vercel`.

## License

MIT © 2026 Harshika Santoshi. See [LICENSE](LICENSE).

