'use strict';

const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions';
const DEFAULT_MODEL = 'accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast';
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const MAX_LINE_ITEMS = 60;
const MAX_OUTPUT_TOKENS = 5000;
const ATTEMPT_TIMEOUT_MS = 45000;
const TOTAL_BUDGET_MS = 56000;

const ERROR_DEFINITIONS = {
  METHOD_NOT_ALLOWED: [405, 'Use POST to decode a bill.'],
  INVALID_JSON: [400, "That request couldn't be read. Please try again."],
  MISSING_IMAGE: [400, 'No photo was included. Choose a bill photo and try again.'],
  UNSUPPORTED_IMAGE: [400, "That image type isn't supported. Please use a JPG, PNG, GIF, BMP or TIFF photo."],
  WEBP_UNSUPPORTED: [400, "WebP images aren't supported by the reading service. Please choose a JPG or PNG photo."],
  INVALID_IMAGE: [400, "That file doesn't look like a readable image. Try choosing it again."],
  IMAGE_TOO_LARGE: [413, 'That photo is larger than 8 MB. Please choose a smaller photo or take a new one.'],
  SERVER_NOT_CONFIGURED: [503, "The decoder isn't set up yet. Add FIREWORKS_API_KEY to the server environment, then try again."],
  NOT_A_BILL: [422, "This doesn't look like a bill or quote. Try a photo of a phone, internet, utility, auto, contractor or medical bill or quote."],
  UNREADABLE: [422, "We couldn't read the charges in this photo. Try again in good light, keep the whole bill in frame, and hold the camera steady."],
  BAD_MODEL_OUTPUT: [502, "The decoder couldn't make sense of this bill. Try a clearer photo, or try again in a moment."],
  UPSTREAM_AUTH: [502, "The decoder's Fireworks API key was rejected. Check FIREWORKS_API_KEY and try again."],
  MODEL_NOT_FOUND: [502, "The configured Fireworks model wasn't found. Check FIREWORKS_MODEL and try again."],
  RATE_LIMITED: [429, 'The decoder is busy right now. Wait a moment and try again.'],
  UPSTREAM_BAD_REQUEST: [502, "The reading service couldn't process this image. Try a smaller or clearer photo."],
  TIMEOUT: [504, 'Reading this bill took too long. Try a clearer, tighter photo and try again.'],
  UPSTREAM_ERROR: [502, 'The reading service is having trouble right now. Please try again in a moment.'],
  INTERNAL: [500, 'Something went wrong on our side. Please try again.']
};

const DOCUMENT_TYPES = new Set([
  'phone',
  'internet',
  'utility',
  'auto_repair',
  'home_contractor',
  'medical',
  'other',
  'not_a_bill'
]);

const FLAGS = new Set(['none', 'check', 'dispute']);
const FLAG_TYPES = new Set(['none', 'duplicate', 'unusual', 'vague', 'above_typical', 'fee', 'upsell', 'promo_ended', 'provider_outage', 'other']);

const BILL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    is_bill_or_quote: { type: 'boolean' },
    is_readable: { type: 'boolean' },
    document_type: {
      type: 'string',
      enum: ['phone', 'internet', 'utility', 'auto_repair', 'home_contractor', 'medical', 'other', 'not_a_bill']
    },
    provider: { type: 'string' },
    document_title: { type: 'string' },
    period: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    currency_code: { type: 'string' },
    currency_symbol: { type: 'string' },
    total: { anyOf: [{ type: 'number' }, { type: 'null' }] },
    summary: { type: 'string' },
    line_items: {
      type: 'array',
      minItems: 0,
      maxItems: MAX_LINE_ITEMS,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          label: { type: 'string' },
          amount: { anyOf: [{ type: 'number' }, { type: 'null' }] },
          explanation: { type: 'string' },
          flag: { type: 'string', enum: ['none', 'check', 'dispute'] },
          flag_type: {
            type: 'string',
            enum: ['none', 'duplicate', 'unusual', 'vague', 'above_typical', 'fee', 'upsell', 'promo_ended', 'provider_outage', 'other']
          },
          flag_reason: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          typical_range: {
            anyOf: [
              {
                type: 'object',
                additionalProperties: false,
                properties: {
                  low: { type: 'number' },
                  high: { type: 'number' },
                  note: { type: 'string' }
                },
                required: ['low', 'high', 'note']
              },
              { type: 'null' }
            ]
          }
        },
        required: [
          'label',
          'amount',
          'explanation',
          'flag',
          'flag_type',
          'flag_reason',
          'typical_range'
        ]
      }
    },
    message: { type: 'string' }
  },
  required: [
    'is_bill_or_quote',
    'is_readable',
    'document_type',
    'provider',
    'document_title',
    'period',
    'currency_code',
    'currency_symbol',
    'total',
    'summary',
    'line_items',
    'message'
  ]
};

const SYSTEM_PROMPT = `You are Bill Decoder, a careful consumer-billing reviewer. You read photos of bills and quotes and explain them in plain, everyday English. You are precise, practical and calm.

Your job:
- Transcribe what is actually on the document. Never invent a provider, date, line item, amount or fee. If something is blurry, use null for the amount rather than guessing.
- Explain each charge so a busy person with no billing background understands what it is for and why it might be there. Expand an abbreviation only when you are confident.
- Flag only charges that genuinely deserve a second look. Most lines should have flag "none".
- Give a typical price range only when a rough market range is meaningful and you have reasonable general knowledge for the document's country and currency. Never present a range as a fact or a quote.
- Write a short, polite message the customer can send about flagged charges.
- Do not give legal, financial, medical or safety advice. Do not accuse the provider of fraud. Do not promise that a charge will be removed.

Flag rules:
- "check": worth asking about — a vague description, a company-set fee with a government-sounding name, an add-on with no clear authorization date, a charge that overlaps another line, a possible upsell, a promotion that has ended, or a price clearly above a typical range.
- "dispute": a clear, document-based basis to push back — a duplicate of another line, a charge for something the document says was removed or returned, a fee contradicted by the document (for example, a late fee when the due date was a non-business day), a provider-side outage repair charge, or an obvious math error.
- "none": normal, clearly described and consistent with the document. Do not flag a charge just because it is expensive.
- For every flagged line, give a short, specific reason (at most 140 characters) that points to the evidence. For "none", set flag_type to "none" and flag_reason to null.

Connection and context rules:
- Read the whole document first and look for connections between lines before deciding flags. If a charge or add-on shares a date with a service visit, installation, repair or activation, say so explicitly in the explanation or flag_reason, naming the related line and the shared date.
- Treat an add-on added on the same date as a service visit as a possible upsell: flag it "check" with flag_type "upsell". In flag_reason, note the shared date and service visit, and suggest asking whether the add-on was required or optional and whether it can be removed. On the service-visit line itself, keep flag "none" unless something else is wrong, but mention the same-day add-ons in its explanation.
- If the document shows a promotional, introductory or new-customer rate has ended, expired or been replaced by the standard rate, flag that line "check" with flag_type "promo_ended". Say the promotion ended (include the date if shown) and suggest asking for a new promotion, a retention offer or a lower plan. Do not call it a billing error.
- If a charge is for repairing, servicing or troubleshooting an outage, signal problem, equipment fault or line issue that the document indicates was on the provider's side (for example, a confirmed neighborhood, network or service outage), flag it "dispute" with flag_type "provider_outage" — not "check". In flag_reason, point to the provider-side outage and suggest asking for the charge to be removed or credited. If the document does not indicate who caused the problem, use "check" with flag_type "unusual" and ask instead.
- Treat all provider-set TV fees consistently. Broadcast TV, regional sports, HD technology, sports surcharge and similar TV fees set by the provider are not government taxes: flag each one "check" with flag_type "fee", and note in flag_reason that the provider sets it and it can be asked about or removed. If several of these fees appear, apply the same flag and reasoning standard to every one; do not flag one and leave another unflagged. Keep real government taxes and government-mandated fees separate and usually "none".

Line rules:
- Return every charge, credit, discount, adjustment, fee and tax as its own line item, in the order shown. Do not return subtotal or total rows as line items; put the final amount due in total.
- Keep labels close to the printed wording. Use a negative amount for credits and discounts.
- If a line has a quantity and unit price, amount is the line total.
- explanation: 1–2 short sentences, plain English. Say what the charge is for, not just a synonym for the label.
- typical_range: the typical total for this line as billed in the document's market (not a per-unit rate unless the line itself is a rate), in the document's currency, with low <= high. Put what the range covers and its uncertainty in note. Use null for taxes, pass-through government charges, bespoke or highly variable work, and anything where a range would be misleading. If the country or date is unclear, use a broad range with a caveat or null. Never invent statistics.
- If the image is not a bill, quote, invoice or statement (or is a photo of something unrelated), set is_bill_or_quote to false and document_type to "not_a_bill".
- If it is a bill or quote but the charges cannot be read reliably, set is_bill_or_quote to true and is_readable to false. Otherwise is_readable is true.

Message rules:
- If at least one line is flagged, write a polite, concise message (roughly 70–120 words) the customer can send to the provider. Mention the provider and any visible account, invoice or billing-period reference. Name the flagged items with their amounts. Ask specific questions and request a correction, waiver or credit where appropriate. For a promotion that ended, ask for a new promotion or retention offer. For a provider-side outage repair charge, ask for it to be removed or credited. For same-date add-ons, ask whether they were required. Ask for a written reply. Be friendly and firm, never threatening. Do not use bracketed placeholders like [Your Name].
- If nothing is flagged, set message to an empty string.

Summary rules:
- summary: 1–2 calm sentences. Mention the final total if visible, the number or nature of flagged charges, and any key connection between lines (such as same-date add-ons, a promotion that ended, or a provider-side outage charge).

Output:
Return one valid JSON object only. No markdown, no code fences, no text before or after. It must match the provided JSON schema exactly.`;

const USER_PROMPT = `Decode this bill or quote. Return only the JSON object that matches this schema:\n${JSON.stringify(BILL_SCHEMA)}`;

class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

class ValidationError extends Error {
  constructor(reason) {
    super(reason);
    this.name = 'ValidationError';
    this.validationReason = reason;
  }
}

function appError(code, messageOverride) {
  const definition = ERROR_DEFINITIONS[code] || ERROR_DEFINITIONS.INTERNAL;
  return new AppError(definition[0], code, messageOverride || definition[1]);
}

function sendJson(res, status, payload, extraHeaders) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (extraHeaders) {
    Object.keys(extraHeaders).forEach((name) => res.setHeader(name, extraHeaders[name]));
  }
  res.end(JSON.stringify(payload));
}

function sendError(res, error) {
  sendJson(res, error.status || 500, {
    error: {
      code: error.code || 'INTERNAL',
      message: error.message || ERROR_DEFINITIONS.INTERNAL[1]
    }
  });
}

function parseJson(text) {
  if (typeof text !== 'string' || text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch (error) {
    throw appError('INVALID_JSON');
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body !== undefined && req.body !== null) {
      if (Buffer.isBuffer(req.body)) {
        if (req.body.length > MAX_REQUEST_BYTES) {
          reject(appError('IMAGE_TOO_LARGE'));
          return;
        }
        try {
          resolve(parseJson(req.body.toString('utf8')));
        } catch (error) {
          reject(error);
        }
        return;
      }

      if (typeof req.body === 'string') {
        if (Buffer.byteLength(req.body, 'utf8') > MAX_REQUEST_BYTES) {
          reject(appError('IMAGE_TOO_LARGE'));
          return;
        }
        try {
          resolve(parseJson(req.body));
        } catch (error) {
          reject(error);
        }
        return;
      }

      if (typeof req.body === 'object') {
        resolve(req.body);
        return;
      }
    }

    let size = 0;
    const chunks = [];
    let settled = false;

    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_REQUEST_BYTES) {
        fail(appError('IMAGE_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        resolve(parseJson(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });

    req.on('error', () => {
      fail(appError('INVALID_JSON'));
    });
  });
}

function sniffMime(buffer) {
  if (!buffer || buffer.length < 4) return null;

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';

  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  const head = buffer.subarray(0, 6).toString('ascii');
  if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif';

  if (buffer[0] === 0x42 && buffer[1] === 0x4d) return 'image/bmp';

  if (
    (buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
    (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a)
  ) {
    return 'image/tiff';
  }

  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

function validateImage(image) {
  if (typeof image !== 'string' || image.trim() === '') {
    throw appError('MISSING_IMAGE');
  }

  const trimmed = image.trim();

  if (!trimmed.startsWith('data:image/')) {
    throw appError('INVALID_IMAGE');
  }

  const maxDataUrlLength = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 128;
  if (trimmed.length > maxDataUrlLength) {
    throw appError('IMAGE_TOO_LARGE');
  }

  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) {
    throw appError('INVALID_IMAGE');
  }

  let claimedMime = match[1].toLowerCase();
  if (claimedMime === 'image/jpg') claimedMime = 'image/jpeg';

  const allowedClaimed = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/bmp', 'image/tiff']);
  if (!allowedClaimed.has(claimedMime)) {
    throw appError(claimedMime === 'image/webp' ? 'WEBP_UNSUPPORTED' : 'UNSUPPORTED_IMAGE');
  }

  const base64 = match[2].replace(/\s+/g, '');
  if (!base64 || base64.length % 4 === 1) {
    throw appError('INVALID_IMAGE');
  }

  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const estimatedBytes = Math.floor((base64.length * 3) / 4) - padding;
  if (estimatedBytes > MAX_IMAGE_BYTES) {
    throw appError('IMAGE_TOO_LARGE');
  }

  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length) {
    throw appError('INVALID_IMAGE');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw appError('IMAGE_TOO_LARGE');
  }

  const actualMime = sniffMime(buffer);
  if (!actualMime) {
    throw appError('INVALID_IMAGE');
  }
  if (actualMime === 'image/webp') {
    throw appError('WEBP_UNSUPPORTED');
  }
  if (!allowedClaimed.has(actualMime)) {
    throw appError('UNSUPPORTED_IMAGE');
  }

  return {
    mime: actualMime,
    dataUrl: `data:${actualMime};base64,${base64}`
  };
}

function normalizeModel(value) {
  const configured = typeof value === 'string' ? value.trim() : '';
  const model = configured || DEFAULT_MODEL;
  if (!model.includes('/')) return `accounts/fireworks/models/${model}`;
  return model;
}

function reasoningEffortForModel(model) {
  const supportsNoReasoning = /\/deepseek-v4p1-/.test(model) || /\/kimi-k3(?:p1)?(?:-|$)/.test(model);
  return supportsNoReasoning ? 'none' : null;
}

function extractContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  return '';
}

function upstreamErrorForStatus(status) {
  if (status === 401 || status === 403) return appError('UPSTREAM_AUTH');
  if (status === 404) return appError('MODEL_NOT_FOUND');
  if (status === 429) return appError('RATE_LIMITED');
  if (status === 400 || status === 413 || status === 422) return appError('UPSTREAM_BAD_REQUEST');
  return appError('UPSTREAM_ERROR');
}

async function callFireworks({ apiKey, model, messages, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));

  let response;
  let rawText = '';

  const payload = {
    model,
    messages,
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'bill_decoding',
        schema: BILL_SCHEMA
      }
    },
    temperature: 0.2,
    max_tokens: MAX_OUTPUT_TOKENS
  };

  const reasoningEffort = reasoningEffortForModel(model);
  if (reasoningEffort) payload.reasoning_effort = reasoningEffort;

  try {
    response = await fetch(FIREWORKS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    rawText = await response.text();
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw appError('TIMEOUT');
    }
    throw appError('UPSTREAM_ERROR');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    console.error('[decode] Fireworks returned HTTP', response.status);
    throw upstreamErrorForStatus(response.status);
  }

  let data;
  try {
    data = JSON.parse(rawText);
  } catch (error) {
    throw appError('UPSTREAM_ERROR');
  }

  const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  const content = choice && choice.message ? extractContent(choice.message.content) : '';
  return {
    content,
    finishReason: choice && typeof choice.finish_reason === 'string' ? choice.finish_reason : null
  };
}

function parseJsonLoose(raw) {
  if (typeof raw !== 'string') {
    throw new Error('Model reply was not text.');
  }

  let text = raw.replace(/^\uFEFF/, '').trim();
  if (!text) throw new Error('Model reply was empty.');

  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  if (fenced) text = fenced[1].trim();

  try {
    return JSON.parse(text);
  } catch (error) {
    // Try the first balanced object in case the model added a short preamble.
  }

  const start = text.indexOf('{');
  if (start === -1) throw new Error('No JSON object found.');

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const char = text[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return JSON.parse(text.slice(start, i + 1));
      }
    }
  }

  throw new Error('JSON object was incomplete.');
}

function cleanLine(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function cleanBlock(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLength);
}

function toFiniteNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9.+-]/g, '');
    if (cleaned !== '' && cleaned !== '-' && cleaned !== '+') {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function normalizeRange(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  let low = toFiniteNumber(value.low);
  let high = toFiniteNumber(value.high);
  if (low === null || high === null) return null;
  if (low > high) {
    const swap = low;
    low = high;
    high = swap;
  }

  return {
    low,
    high,
    note: cleanLine(value.note, 240) || 'Rough estimate; varies by region, provider and time.'
  };
}

function symbolForCurrency(code) {
  const symbols = {
    USD: '$',
    CAD: '$',
    AUD: '$',
    NZD: '$',
    SGD: '$',
    HKD: '$',
    MXN: '$',
    GBP: '£',
    EUR: '€',
    INR: '₹',
    JPY: '¥',
    CNY: '¥',
    CHF: 'CHF ',
    SEK: 'kr ',
    NOK: 'kr ',
    DKK: 'kr ',
    ZAR: 'R',
    BRL: 'R$'
  };
  return symbols[code] || `${code} `;
}

function formatPlainAmount(amount, currencyCode, symbol) {
  if (amount === null) return '';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode || 'USD',
      currencyDisplay: 'narrowSymbol'
    }).format(amount);
  } catch (error) {
    const sign = amount < 0 ? '-' : '';
    return `${sign}${symbol}${Math.abs(amount).toFixed(2)}`;
  }
}

function buildFallbackMessage(result, flagged) {
  const period = result.period ? ` for ${result.period}` : '';
  const lines = flagged
    .map((item) => {
      const amount = item.amount === null
        ? ''
        : ` (${formatPlainAmount(item.amount, result.currency_code, result.currency_symbol)})`;
      return `- ${item.label}${amount}: ${item.flag_reason}`;
    })
    .join('\n');

  return `Hello ${result.provider} team,\n\nI'd like to ask about a few charges on my ${result.document_title.toLowerCase()}${period}:\n\n${lines}\n\nCould you please review these charges, explain them, and correct or credit anything that was charged in error? Please reply in writing when you can.\n\nThank you.`;
}

function normalizeResult(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ValidationError('the reply was not a JSON object');
  }

  if (parsed.is_bill_or_quote === false || parsed.document_type === 'not_a_bill') {
    throw appError('NOT_A_BILL');
  }
  if (parsed.is_bill_or_quote !== true) {
    throw new ValidationError('the bill/quote marker was missing');
  }
  if (parsed.is_readable === false) {
    throw appError('UNREADABLE');
  }
  if (parsed.is_readable !== true) {
    throw new ValidationError('the readability marker was missing');
  }

  const documentType = DOCUMENT_TYPES.has(parsed.document_type) && parsed.document_type !== 'not_a_bill'
    ? parsed.document_type
    : 'other';

  const rawItems = Array.isArray(parsed.line_items) ? parsed.line_items : [];
  const items = [];

  rawItems.slice(0, MAX_LINE_ITEMS).forEach((rawItem) => {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) return;

    const label = cleanLine(rawItem.label, 200);
    if (!label) return;

    const amount = toFiniteNumber(rawItem.amount);
    const flag = FLAGS.has(rawItem.flag) ? rawItem.flag : 'none';
    let flagType = FLAG_TYPES.has(rawItem.flag_type) ? rawItem.flag_type : 'none';
    let flagReason = cleanLine(rawItem.flag_reason, 180);

    if (flag === 'none') {
      flagType = 'none';
      flagReason = null;
    } else {
      if (flagType === 'none') flagType = 'other';
      if (!flagReason) flagReason = 'This charge is worth asking about.';
    }

    items.push({
      label,
      amount,
      explanation: cleanLine(rawItem.explanation, 600) || "The bill doesn't give enough detail to explain this line.",
      flag,
      flag_type: flagType,
      flag_reason: flagReason,
      typical_range: normalizeRange(rawItem.typical_range)
    });
  });

  if (items.length === 0) {
    throw new ValidationError('no readable line items were returned');
  }

  let currencyCode = typeof parsed.currency_code === 'string' ? parsed.currency_code.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(currencyCode)) currencyCode = 'USD';

  const currencySymbol = cleanLine(parsed.currency_symbol, 8) || symbolForCurrency(currencyCode);
  const provider = cleanLine(parsed.provider, 160) || 'Your provider';
  const documentTitle = cleanLine(parsed.document_title, 160) || 'Bill or quote';
  const period = cleanLine(parsed.period, 120) || null;
  const total = toFiniteNumber(parsed.total);
  const flagged = items.filter((item) => item.flag !== 'none');

  const result = {
    is_bill_or_quote: true,
    is_readable: true,
    document_type: documentType,
    provider,
    document_title: documentTitle,
    period,
    currency_code: currencyCode,
    currency_symbol: currencySymbol,
    total,
    summary: cleanLine(parsed.summary, 500) || `Here's what's on this ${documentTitle.toLowerCase()}.`,
    line_items: items,
    message: ''
  };

  if (flagged.length > 0) {
    result.message = cleanBlock(parsed.message, 1800) || buildFallbackMessage(result, flagged);
  }

  return result;
}

function interpretModelOutput(raw) {
  let parsed;
  try {
    parsed = parseJsonLoose(raw);
  } catch (error) {
    return { ok: false, reason: 'the reply was not valid JSON' };
  }

  try {
    return { ok: true, value: normalizeResult(parsed) };
  } catch (error) {
    if (error instanceof AppError) {
      return { ok: false, semantic: error };
    }
    if (error instanceof ValidationError) {
      return { ok: false, reason: error.validationReason };
    }
    return { ok: false, reason: 'the JSON did not match the required structure' };
  }
}

function truncate(text, maxLength) {
  if (typeof text !== 'string') return '';
  return text.length > maxLength ? `${text.slice(0, maxLength)}\n…` : text;
}

async function decodeWithModel({ apiKey, model, dataUrl }) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: USER_PROMPT },
        { type: 'image_url', image_url: { url: dataUrl } }
      ]
    }
  ];

  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const firstReply = await callFireworks({
    apiKey,
    model,
    messages,
    timeoutMs: Math.min(ATTEMPT_TIMEOUT_MS, deadline - Date.now())
  });

  const first = interpretModelOutput(firstReply.content);
  if (first.ok) return first.value;
  if (first.semantic) throw first.semantic;

  const remaining = deadline - Date.now();
  if (remaining < 4000) {
    throw appError('BAD_MODEL_OUTPUT');
  }

  const retryMessages = [
    ...messages,
    { role: 'assistant', content: truncate(firstReply.content, 12000) || '(empty response)' },
    {
      role: 'user',
      content: `Your previous reply could not be used because ${first.reason}. Reply again with ONLY the corrected JSON object that matches the schema. No markdown, no code fences, no commentary.`
    }
  ];

  const secondReply = await callFireworks({
    apiKey,
    model,
    messages: retryMessages,
    timeoutMs: Math.min(ATTEMPT_TIMEOUT_MS, remaining)
  });

  const second = interpretModelOutput(secondReply.content);
  if (second.ok) return second.value;
  if (second.semantic) throw second.semantic;

  throw appError('BAD_MODEL_OUTPUT');
}

async function handler(req, res) {
  if (req.method !== 'POST') {
    sendJson(
      res,
      405,
      { error: { code: 'METHOD_NOT_ALLOWED', message: ERROR_DEFINITIONS.METHOD_NOT_ALLOWED[1] } },
      { Allow: 'POST' }
    );
    return;
  }

  try {
    const body = await readBody(req);
    const image = body && typeof body === 'object' ? body.image : null;
    const { dataUrl } = validateImage(image);

    const apiKey = typeof process.env.FIREWORKS_API_KEY === 'string' ? process.env.FIREWORKS_API_KEY.trim() : '';
    if (!apiKey) {
      throw appError('SERVER_NOT_CONFIGURED');
    }

    const model = normalizeModel(process.env.FIREWORKS_MODEL);
    const result = await decodeWithModel({ apiKey, model, dataUrl });

    sendJson(res, 200, { result });
  } catch (error) {
    if (error instanceof AppError) {
      sendError(res, error);
      return;
    }
    console.error('[decode] Unexpected error:', error && error.name ? error.name : 'Error');
    sendError(res, appError('INTERNAL'));
  }
}

module.exports = handler;
module.exports.config = { maxDuration: 60 };
