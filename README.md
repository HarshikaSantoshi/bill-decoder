# Bill Decoder

**Know what you're paying for.**

Every bill has a line nobody can explain. Take a photo of a bill or quote (phone, internet, utility, mechanic, contractor or medical), and Bill Decoder goes through it line by line in plain English, flags the charges worth questioning, and writes a short, polite message you can send to ask about them.

**Try it:** [decode-bills.vercel.app](https://decode-bills.vercel.app)

The AI runs on [Fireworks](https://fireworks.ai), using DeepSeek V4.1 Flash Ultra-fast. Built with OpenCode on Fireworks Nexus.

## What you get

- **Every line explained** in plain English, in the same order as the bill.
- **Flags with a reason:** each flagged line is marked **Check this** or **Push back**. It reads the whole bill for context, like a duplicate charge, a promotion that has ended, an add-on that appeared the same day as a repair visit, or a fee for fixing an outage on the provider's side.
- **Typical price ranges** where they make sense, always labeled as estimates.
- **A message ready to send:** edit it if you like, then copy it with one button.
- **An example result** you can see without uploading anything.

## How it works

1. You pick or snap a photo. Large photos are resized in your browser first.
2. A small server function sends the image to a Fireworks vision model and asks for structured JSON (each line, its explanation, any flag and a typical range).
3. If the answer isn't valid JSON, it retries once. If the photo isn't a bill, it says so.
4. The result appears as a receipt with notes beside each line.

## Speed

The first model I tried took **75 seconds** to read a one-page bill, because it spent most of that time reasoning. Turning reasoning off brought it to 13–17 seconds. Switching to a Fireworks **Ultra-fast** model brought it to about **1.5 seconds**, with every amount still read correctly. The whole app, from upload to result, takes about 3 seconds.

| Model | Time per bill | Amounts correct |
| --- | --- | --- |
| Kimi K3.1 Pro (default reasoning) | 75 s | 7/7 |
| Kimi K3.1 Pro (reasoning off) | 13–17 s | 7/7 |
| Kimi K3 Fast | 6–7 s | 7/7 |
| **DeepSeek V4.1 Flash 1017 Ultra-fast** (default) | **1.5–1.8 s** | **7/7** |

More detail is in [DECISIONS.md](DECISIONS.md).

## Privacy

- Your photo is resized in your browser and sent once to Fireworks to be read. It isn't saved to disk, a database or logs.
- No accounts, analytics or cookies. The only thing kept in your browser is your light or dark mode choice.
- Fireworks handles the image under its [data handling policy](https://docs.fireworks.ai/guides/security_compliance/data_handling).
- For sensitive documents, cover full account numbers before uploading.

Bill Decoder is a reading aid, not legal, financial or medical advice. Flags and price ranges are estimates.

## Run it yourself

You need Node.js 18+ and a [Fireworks API key](https://fireworks.ai/account/api-keys).

```bash
cp .env.example .env.local   # add your FIREWORKS_API_KEY
npx vercel dev
```

Open http://localhost:3000. `sample-bill-baylink.png` is a made-up bill with a few problems hidden in it, useful for testing.

| Variable | Required | Notes |
| --- | --- | --- |
| `FIREWORKS_API_KEY` | Yes | Server-side only. |
| `FIREWORKS_MODEL` | No | Defaults to `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast`. Any Fireworks vision model works. |

To deploy, import the repo into Vercel (no build step) and add `FIREWORKS_API_KEY` in the project's environment variables.

## Limits

- One image at a time. For a PDF, upload a screenshot of the page with the charges.
- HEIC photos depend on your browser; Safari usually opens them, Chrome on Windows often can't.
- Nothing is saved, so copy anything you want to keep before leaving the page.

## What I'd change

- **Catch avoidable fees more consistently,** like a paper-bill fee on a bill that already has autopay.
- **Multi-page bills and PDFs.**
- **Compare with last month's bill** to spot new charges and price changes.

## License

MIT © 2026 Harshika Santoshi
