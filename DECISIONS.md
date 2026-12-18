# Decisions

A running log of the choices that shape Bill Decoder and why they were made. Updated as the app changes.

Last updated: 2026-12-18

## D1. One static `index.html`, no framework or build step

**Decision:** The entire front end — markup, CSS, icons, example result and behaviour — lives in a single `index.html` using plain HTML, CSS and JavaScript. There is no package.json, bundler, framework or runtime dependency.

**Why:** The app is one screen with a short flow. A framework would add install time, build configuration and dependency upkeep without improving the result. Plain files deploy anywhere static, are easy to audit, and keep the privacy story simple: nothing extra runs in the browser.

**Trade-off:** The file is long (about 3,100 lines) and rendering is done with explicit DOM helpers instead of a template language. That is acceptable at this size; if the app grew substantially, splitting CSS/JS or adding a small build step would be worth revisiting — after asking, since it would add tooling.

## D2. One Vercel function, CommonJS and built-in `fetch`

**Decision:** `api/decode.js` is a single Vercel Node function written in CommonJS (`module.exports = handler`) with an internal 56-second budget and a 45-second per-attempt timeout. `vercel.json` sets the function’s `maxDuration` to 60 seconds. It calls the Fireworks REST API with Node’s built-in `fetch` and does not import an SDK.

**Why:** One endpoint is all the app needs. Keeping the API key on the server is non-negotiable, and a single dependency-free function is the smallest thing that does that. Built-in `fetch` has been available since Node 18, which is the documented minimum. CommonJS avoids needing a package.json `"type": "module"` just for one file.

**Trade-off:** No SDK conveniences, so HTTP status mapping, timeouts and response parsing are written out by hand. That is a small, readable amount of code and removes a supply-chain dependency.

## D3. Default model: DeepSeek V4.1 Flash 1017 Ultra-fast (GA), reasoning off, overridable with `FIREWORKS_MODEL`

**Decision:** The default model is `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast`. `FIREWORKS_MODEL` still overrides it; a short value without a slash (for example `deepseek-v4p1-flash-1017`) is expanded to `accounts/fireworks/models/<name>`. For DeepSeek V4.1 and Kimi K3/K3.1 model paths, the function automatically sends `reasoning_effort: "none"`; other models keep their own defaults.

**Why this changed (2026-12-18):** The original default, Kimi K3.1 Pro, timed out on a real one-page bill. A timed run with the app’s actual prompt, JSON schema, temperature (0.2) and 5,000-token cap on a one-page sample bill (Northline Mobile, $116.61, 7 line amounts, 900 × 1200 PNG) showed where the time went:

| Model | Reasoning | Wall time | Prompt / completion / reasoning tokens | Amounts | Total |
| --- | --- | --- | --- | --- | --- |
| Kimi K3.1 Pro (old default) | omitted (default) | **75.17 s** | 3,110 / 4,117 / **3,229** | 7/7 | correct |
| Kimi K3.1 Pro | `none` | 17.48 s, 13.01 s | 3,110 / 956, 907 / 0 | 7/7 | correct |
| Kimi K3 Fast | `none` | 7.08 s, 5.84 s; 5.94 s photo-like | 3,110 / 966, 872; 3,384 / 849 / 0 | 7/7 | correct |
| **DeepSeek V4.1 Flash 1017 Ultra-fast (default, GA)** | `none` | **1.47, 1.60, 1.59, 1.54, 1.83, 1.57 s (avg 1.60 s); 1.81 s photo-like** | 2,492 / 786–825; 2,600 / 793 / 0 | **7/7** | **correct** |
| DeepSeek V4.1 Flash 1017 Ultra-fast | omitted | 2.05 s | 2,517 / 1,372 / 443 | 7/7 | correct |
| DeepSeek V4.1 Flash 1214 Ultra-fast (Preview, optional override) | `none` | 1.45, 1.76, 1.31, 1.41, 1.79, 1.36 s (avg 1.51 s); 1.76 s photo-like | 2,492 / 783–852; 2,600 / 808 / 0 | 7/7 | correct |

**Where the time went:** In the 75-second run, `headersSec` was 75.10 s and `bodySec` was 0.07 s. The request is non-streaming, so the server waits for the full completion before sending headers. The completion included 3,229 reasoning tokens and 14,746 characters of `reasoning_content`; only 888 tokens (3,715 characters) were the actual JSON. Setting `reasoning_effort: "none"` cut reasoning tokens to 0 and completion length to roughly 800–950 tokens. Image size and request transfer were negligible (65,858-byte PNG, ~95 KB JSON request). On the final 1017 function through `npx vercel dev`, three calls took 2.78 s, 2.53 s and 2.54 s (average 2.62 s), so the local function/runtime adds roughly a second over the ~1.6 s Fireworks call; the browser UI end-to-end run took 3.12 s. That is well under the 15-second target. Those runs used the pre-expansion prompt; with the context-aware prompt in D7, the 12-line Baylink fixture took 1.84–2.34 s direct and 3.23–3.93 s through the function (D11).

**Why DeepSeek V4.1 Flash 1017 Ultra-fast:**

- Checked against Fireworks’ docs on 2026-12-18: [Serverless modes](https://docs.fireworks.ai/serverless/serverless-modes) documents Ultra-fast tiers, the [changelog](https://docs.fireworks.ai/updates/changelog) marks **DeepSeek V4.1 Flash 1017 Ultra-fast** as generally available (2026-11-25), the [pricing table](https://docs.fireworks.ai/serverless/pricing) lists it at $1.20/M input and $4.80/M output, and its [model page](https://app.fireworks.ai/models/fireworks/deepseek-v4p1-flash-1017) confirms Vision and serverless support.
- It read 7/7 amounts and the correct total on both the clean sample and a tilted, JPEG-like photo version, averaging 1.60 s across six clean runs. That is far under the 15-second target.
- `reasoning_effort: "none"` is supported by the DeepSeek V4.1 family and removes the reasoning overhead while keeping all seven amounts correct on the test bill. With reasoning omitted, 1017 Ultra-fast took 2.05 s and spent 443 reasoning tokens; with `none`, about 1.5 s and 0 reasoning tokens.

**Trade-off / why not the 1214 Preview:** The 1214 Ultra-fast tier was slightly faster (1.51 s average) and cheaper ($0.375/M input, $1.50/M output) and also read 7/7 amounts, but Fireworks marks it **Preview** (“under active development, may change quickly, and have their own rate limits”). The 1017 tier is generally available, the speed difference is only about 0.09 s on this sample, and a stable default matters more for the app. Anyone who prefers the Preview tier can opt in with `FIREWORKS_MODEL=accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast`. Reasoning is only disabled automatically for the DeepSeek V4.1 and Kimi K3/K3.1 families because those are the families whose `"none"` support was verified; other overrides keep their defaults. These timings are a single-page sample, not a broad benchmark, and model recommendations change quickly — re-check the docs and re-run the timing script when changing the default.

## D4. Ask for JSON with a schema, validate it, retry once

**Decision:** The Fireworks request uses `response_format: { type: "json_schema", ... }` and also includes the schema in the user prompt, as Fireworks recommends. For DeepSeek V4.1 and Kimi K3/K3.1 models it adds `reasoning_effort: "none"`; other models keep their defaults. The reply is parsed loosely (code fences and a short preamble are tolerated), then validated and normalised by `normalizeResult`. If parsing or validation fails, the function makes exactly one retry, sending the previous reply and the reason it was unusable. Semantic answers — “not a bill” or “photo not readable” — are returned immediately as friendly 422 errors and are not retried.

**Why:** Schema-constrained output plus explicit instructions gives the best chance of a clean first reply. Validation is still required because structured output can be truncated or fail. A single repair turn is a good balance between reliability and cost/time. Not retrying semantic answers avoids wasting a call on a photo the model already understands but cannot use. `reasoning_effort: "none"` is essential for latency: in the timed Kimi K3.1 Pro run, `response_format` alone still produced 3,229 reasoning tokens and a 75-second response; with `"none"` the model returned 0 reasoning tokens and the 1017 Ultra-fast default answers in about 1.5–1.6 seconds.

**Trade-off:** A retry doubles token usage and latency for that request. The function enforces a 56-second overall budget, a 45-second per-attempt timeout, and skips the retry when less than 4 seconds remain. If a bill has flagged lines but the model returns an empty message, the server composes a polite fallback so the copy button always has something useful.

## D5. Image limits, browser-side resizing, and the 4.5 MB platform limit

**Decision:**

- The browser rejects files over 8 MB and files that do not look like images.
- Images whose long edge exceeds 2000 px or whose file size exceeds 3 MB are redrawn on a canvas as JPEG, stepping quality down and then dimensions until the JPEG is at most 3 MB.
- Small JPG/PNG files within both limits are sent unchanged, so screenshot text stays crisp.
- The function checks the decoded image is at most 8 MB and sniffs the file signature instead of trusting the declared MIME type.

**Why:** 8 MB is the requested upload limit. Fireworks’ vision docs state that base64-encoded images must total less than 10 MB per request, and Vercel Functions enforce a 4.5 MB request-body limit. A raw JPEG of at most 3 MB becomes about 4 MB of base64, leaving headroom for JSON overhead under Vercel’s limit. Resizing in the browser also saves bandwidth and keeps OCR legible at a sensible 2000 px long edge.

**Trade-off / honest nuance:** Vercel’s 4.5 MB body limit binds before the function’s 8 MB decoded-byte limit for requests sent through Vercel. The function still enforces 8 MB as requested (and for any non-Vercel invocation), but direct API callers on Vercel should keep raw images under about 3 MB. The browser does this automatically. Canvas re-encoding means a resized image loses some original detail; 2000 px and JPEG quality starting at 0.86 were chosen to keep bill text readable. HEIC support depends on the browser’s decoder; when the browser cannot read it, the app asks for a JPG, PNG or screenshot.

## D6. Privacy: in memory, never stored

**Decision:** No database, blob storage, file writes, analytics, cookies or accounts. The image is held in memory in the browser and function, sent once to Fireworks for inference, and discarded. The function does not log image data, prompts or model output; it logs only a Fireworks HTTP status on upstream failure or an unexpected error name. The only browser storage is the light/dark preference in `localStorage`.

**Why:** Bills contain sensitive personal and financial details. “We don’t keep it” is only credible if there is nowhere for it to be kept. Removing persistence also removes a class of security and compliance work.

**Trade-off:** There is no history or “compare to last month” feature. Refreshing or leaving clears the result, so users should copy anything they want to keep. Fireworks still processes the image under its own terms and privacy policy; the app’s footer and README say so plainly rather than implying the image never leaves the device.

## D7. Prompt design and guardrails

**Decision:** The system prompt tells the model to:

- transcribe only what is visible and use `null` for unreadable amounts rather than guessing;
- explain each line in one or two plain-English sentences;
- flag selectively, with two levels: `check` (worth asking about) and `dispute` (a clear document-based basis to push back);
- read the whole document first and look for connections between lines before deciding flags; if lines share a date or context, say so explicitly, naming the related line and date;
- treat an add-on added on the same date as a service visit, installation, repair or activation as a possible upsell: flag it `check` with `flag_type: "upsell"`, mention the shared date and visit in the reason, and ask whether it was required or optional. Keep the service-visit line itself `none` unless something else is wrong, but mention the same-day add-ons in its explanation;
- when a promotional, introductory or new-customer rate has ended or been replaced by the standard rate, flag it `check` with `flag_type: "promo_ended"` and suggest asking for a new promotion, retention offer or lower plan (not calling it a billing error);
- when a charge is for repairing or troubleshooting an outage, signal fault or line issue that the document indicates was on the provider’s side (for example, a confirmed neighborhood or network outage), flag it `dispute` with `flag_type: "provider_outage"` — push back, not just “check this” — and ask for removal or a credit. If the document does not say who caused the problem, use `check` instead;
- treat all provider-set TV fees consistently: broadcast TV, regional sports, HD technology, sports surcharge and similar TV fees are not government taxes, so flag every one of them `check` with `flag_type: "fee"` and note that the provider sets it and it can be asked about or removed. Do not flag one and leave another unflagged; keep actual government taxes and government-mandated fees separate and usually `none`;
- give a typical range only where meaningful, in the document’s currency, with a note about uncertainty, and `null` for taxes, pass-through government charges and bespoke work;
- write a 70–120 word polite message only when something is flagged, with no bracketed placeholders or threats; the message asks for a new promotion or retention offer when a promo ended, removal or credit for a provider-side outage charge, and whether same-date add-ons were required;
- mention the key cross-line findings in the summary;
- avoid legal, financial, medical and safety advice, and never accuse the provider of fraud.

The schema’s `flag_type` values were extended with `upsell`, `promo_ended` and `provider_outage`; the UI maps them to “Possible upsell”, “Promo ended” and “Provider-side issue”.

**Why:** The most common failure mode for a bill explainer is over-flagging and false confidence. Requiring evidence in the short reason, making “none” the default, and separating “check” from “dispute” keeps the output useful and calm. The later context rules came from real bill patterns: an add-on sold during a service visit is easy to miss when lines are read in isolation; a promotion that quietly ended is negotiable rather than an error; a provider should not charge a customer to repair its own outage; and provider-set TV fees are often mistaken for taxes, so they need one consistent standard. The schema also caps line items at 60 and output at 5,000 tokens.

**Trade-off:** The model’s typical ranges come from general knowledge, not live pricing data, and can be wrong or dated. The UI always labels them `estimate`, adds a note, and includes a disclaimer; the README repeats that they are not quotes. The expanded prompt adds roughly 600 prompt tokens on a sample bill (3,128 vs 2,492), which is a negligible cost in latency; the model still answers the 12-line Baylink fixture in about 2 seconds direct and 3–4 seconds through the function.

## D8. Design: a receipt with notes beside each line

**Decision:** The result is laid out as a paper receipt: provider and total at the top, dotted leaders, a scalloped bottom edge, monospaced amounts, serif display type for headings, and a note column beside every receipt line. On mobile the note sits under its line with the same hierarchy. Flags use two accent colours (amber for “Check this”, rust for “Push back”) with a tinted receipt side and a short “Why it’s flagged” box. Ranges use an explicit `ESTIMATE` pill. Light and dark palettes are defined as CSS custom properties; the initial theme comes from `localStorage` or `prefers-color-scheme`, with a toggle in the header.

**Why:** A generic card grid would make the bill feel like a dashboard. The receipt metaphor matches the object being explained and makes the line-by-line pairing obvious. Warm paper tones and a deep green accent feel calm rather than alarming; red is reserved for the small number of “push back” items. System fonts and inline SVG mean no external requests, no font flash, and no third-party assets.

**Trade-off:** System font stacks render slightly differently across operating systems. The built-in example uses a fictional provider (“Northline Mobile”) and clearly labels itself “Example result”; it is realistic sample content, not a real quote. There is no print stylesheet yet.

## D9. Security choices

**Decision:** The API key exists only in server environment variables. Model text is rendered with `textContent` and DOM nodes, never `innerHTML`. The function validates the data URL, decodes and checks file signatures, caps request and image sizes, uses a timeout, and returns generic mapped errors instead of raw Fireworks response bodies. No permissive CORS headers are added; the endpoint is intended for the same-origin page.

**Why:** Model output is untrusted input, and error bodies can contain details that should not be echoed. A same-origin endpoint with a small, strict input contract is appropriate for a public demo.

**Trade-off:** There is no per-IP rate limiting or CAPTCHA in this version. A public deployment with a real key should add platform-level rate limiting or spend controls in Vercel/Fireworks, since the endpoint is otherwise open to abuse.

## D10. Friendly error handling

**Decision:** The function maps failures to stable codes (`NOT_A_BILL`, `UNREADABLE`, `IMAGE_TOO_LARGE`, `TIMEOUT`, `UPSTREAM_AUTH`, and so on) with plain-language messages. The UI gives each code a short title, shows the message, keeps the photo when a retry could help, and only shows **Try again** for retryable failures. Validation failures such as “not a bill”, an oversized file or an undecodable image go straight to **Choose another photo**. The loading state can be cancelled without losing the selected photo.

**Why:** A bill-reading failure is usually fixed by a better photo or a configuration check, not by a stack trace. Keeping the preview for retryable errors saves a re-upload; hiding a pointless retry avoids frustration. A generation counter and `AbortController` prevent a cancelled request from later overwriting the UI.

**Trade-off:** Messages are English-only and assume a browser with modern `fetch`, `AbortController`, canvas and CSS custom properties. The local-network message mentions `npx vercel dev` because opening the file directly or serving it statically will not provide `/api/decode`.

## D11. Verification approach

**Decision:** Verify with zero added dependencies:

- `node --check api/decode.js` for function syntax.
- A Node harness that loads `api/decode.js` with a mocked `fetch` and mock request/response objects. All checks passed: success, default and overridden model IDs, automatic `reasoning_effort: "none"` for the default and Kimi overrides, omission of `reasoning_effort` for an unknown custom model, bad JSON → one retry → success, bad JSON twice → `BAD_MODEL_OUTPUT`, schema-invalid JSON → retry, `NOT_A_BILL` and `UNREADABLE` without retry, fallback message, no-flag message clearing, missing key, 8 MB limit, WebP rejection, bad image bytes, timeout, network error, streamed-body fallback, and upstream status mapping without leaking upstream details.
- Real Fireworks calls with the `.env.local` key on the sample bill, for the timing table in D3. The clean sample was a 900 × 1200 PNG of the fictional Northline Mobile bill ($116.61, 7 line amounts); a tilted, textured, photo-like version was also tested. Each configuration was checked for JSON validity, normalisation, all seven amounts and the total. Six clean runs each were made for the two DeepSeek Ultra-fast tiers; Kimi K3 Fast and Kimi K3.1 Pro with reasoning off were run twice, and Kimi K3.1 Pro with default reasoning once.
- `npx vercel dev` on port 3001 with the real `.env.local` key and the final 1017 Ultra-fast default. Three POSTs of the sample image through the actual `/api/decode` function returned HTTP 200 in 2.78 s, 2.53 s and 2.54 s, each with all 7 amounts and the $116.61 total correct. A headless Chrome run uploaded the sample through the real UI and showed the result in 3.12 s with 7 lines, flagged items, correct formatted amounts and no page exceptions.
- Context-aware instruction test on `sample-bill-baylink.png` (a 900 × 1320 fixture added to the repo because it was not present in the workspace): a fictional Baylink Communications internet + TV bill with 12 lines and a $244.13 total. It contains a 12-month promo that ended, a confirmed provider-side network outage with a $35 repair charge, a $0 service visit on 11/12/2026 with two Wi-Fi add-ons added the same date, three provider-set TV fees (Broadcast, Regional Sports, HD technology), an autopay credit and government taxes. Direct Fireworks calls with the default 1017 Ultra-fast model and reasoning `none` took **1.84 s, 1.97 s and 2.34 s**, used 3,128 prompt tokens and 1,363–1,430 completion tokens with 0 reasoning tokens, and got all 12 amounts plus the total correct every time. All three runs produced the same 7 flags with the intended types: Fiber 1 Gig plan `check/promo_ended`; Outage repair charge `dispute/provider_outage`; both same-date add-ons `check/upsell`; Broadcast, Regional Sports and HD fees each `check/fee`; the other 5 lines stayed `none`. The service-visit explanation named the two same-day add-ons, and the drafted message asked about a new promotion or retention offer, removal or credit for the outage charge, whether the add-ons were required, and the TV fees. Through the actual `/api/decode` function with `npx vercel dev`, two runs took **3.93 s and 3.23 s** with 12/12 amounts, the correct total and the same 7 flags. The real browser UI run took **3.46 s** and rendered the new labels “Promo ended”, “Provider-side issue” and “Possible upsell” with no page exceptions.
- Earlier zero-key checks still apply: `GET /api/decode` → 405; placeholder key → `UPSTREAM_AUTH`; mocked `/api/decode` UI flows for preview → loading → result, no-flag/all-clear state, not-a-bill and retryable errors, retry with the same photo, theme toggle, “Decode another”, and the real function’s auth-error path. The resize path was exercised with a 3200 × 2200, 5.9 MB noisy JPEG: it was sent as a 2000 × 1375 JPEG of about 1.53 MB (about 2.05 MB of JSON), well under Vercel’s limit. Headless rendered checks covered light and dark themes and desktop and 390 px mobile widths. In the headless run the copy button exercised its “Select & copy” fallback because programmatic clicks do not grant real clipboard activation; the normal path uses `navigator.clipboard.writeText` with an `execCommand` fallback for real clicks.

**Why:** The project intentionally has no test dependencies. A small harness, real Fireworks timing runs and a real browser catch contract, latency, accuracy and layout issues without adding tooling. There is no committed automated test suite; if the project grows, adding one would be a reasonable, explicitly discussed change.

## D12. Known limitations and possible next steps

- One image at a time; no PDF input or multi-page handling.
- No history or saved results (by design).
- No rate limiting or abuse protection in-app.
- Typical ranges are model estimates, not a live pricing database.
- The default DeepSeek V4.1 Flash 1017 Ultra-fast tier is generally available. The slightly faster, cheaper DeepSeek V4.1 Flash 1214 Ultra-fast tier is a Fireworks **Preview** endpoint; opt in with `FIREWORKS_MODEL=accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast` if Preview is acceptable.
- Reasoning is disabled automatically only for DeepSeek V4.1 and Kimi K3/K3.1 families; a slower override may need its own reasoning setting if it supports one.
- English-only UI and output.
- No automated test suite committed; verification is manual/harness-based.
- `npx vercel dev` is a dev-time CLI download, not a project dependency.

If any of these change — especially adding a dependency, a build step, persistence, or a second API route — record the reason here and ask first.
