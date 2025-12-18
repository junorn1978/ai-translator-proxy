// index.js (2025 Dual-Core Unified Version)
// Supports OpenAI (Responses API) and Gemini (Google GenAI)
// Switch via .env: AI_PROVIDER=gemini OR AI_PROVIDER=openai

require('dotenv').config();

const express = require('express');
const cors = require('cors');
// Import Deepgram route (Ensure deepgramRoute.js exists in the same directory)
const deepgramRoute = require('./deepgramRoute'); 

// Import SDKs
const OpenAI = require('openai');
const { GoogleGenAI } = require('@google/genai');

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '100kb' }));

/* =========================
 * 1. Environment Variables & Configuration
 * ========================= */
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';
const VALID_API_KEY = process.env.VALID_API_KEY;

// Determine which model to use (Default: gemini)
const AI_PROVIDER = (process.env.AI_PROVIDER || 'gemini').toLowerCase(); 

// Model Name Configuration
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const GEMINI_MODEL = 'gemini-2.5-flash';

function validateEnv() {
  const commonVars = ['VALID_API_KEY'];
  const missing = commonVars.filter(k => !process.env[k]);

  // Check keys based on the selected provider
  if (AI_PROVIDER === 'openai') {
    if (!process.env.OPENAI_API_KEY) missing.push('OPENAI_API_KEY');
  } else {
    if (!process.env.GEMINI_API_KEY) missing.push('GEMINI_API_KEY');
  }

  if (missing.length > 0) {
    const missingVars = missing.join(', ');

    console.error('');
    console.error('==============================================================');
    console.error('[FATAL] Configuration Error / 設定錯誤 / 設定エラー');
    console.error('==============================================================');
    console.error('');
    console.error('【繁體中文】');
    console.error(`  • 錯誤：目前的 AI_PROVIDER 設定為 "${AI_PROVIDER}"，但缺少必要的環境變數。`);
    console.error(`  • 缺少的變數：${missingVars}`);
    console.error('  • 請打開 .env 檔案，確認是否已填入對應的 API Key。');
    console.error('');
    console.error('【日本語】');
    console.error(`  • エラー：現在の AI_PROVIDER は "${AI_PROVIDER}" ですが、必要な環境変数が不足しています。`);
    console.error(`  • 不足している変数：${missingVars}`);
    console.error('  • .env ファイルを開き、正しい API Key が入力されているか確認してください。');
    console.error('');
    console.error('【English】');
    console.error(`  • Error: Current AI_PROVIDER is "${AI_PROVIDER}", but required variables are missing.`);
    console.error(`  • Missing variables: ${missingVars}`);
    console.error('  • Please check your .env file and ensure the API Keys are set correctly.');
    console.error('');
    console.error('==============================================================');
    process.exit(1);
  }
}
validateEnv();

/* =========================
 * 2. Shared Tools (Glossary & Sanitization)
 * ========================= */

// --- Glossary / Vocabulary List ---
const termDict = {
  "初見さん": { "zh-TW": "初見桑", en: "First-time visitor", id: "First-time visitor", ko: "초견님" },
  "スパチャ": { "zh-TW": "斗內", en: "Super Chat", id: "Super Chat", ko: "슈퍼챗" },
  "あつもり": { "zh-TW": "動物森友會", en: "Animal Crossing", id: "Animal Crossing", ko: "모여봐요 동물의 숲" },
  "あつ森": { "zh-TW": "動物森友會", en: "Animal Crossing", id: "Animal Crossing", ko: "모여봐요 동물의 숲" },
  "敦盛": { "zh-TW": "動物森友會", en: "Animal Crossing", id: "Animal Crossing", ko: "모여봐요 동물의 숲" },
  "艦これ": { "zh-TW": "艦隊收藏", en: "Kantai Collection", id: "Kantai Collection", ko: "함대 컬렉션" },
  "ないすパ": { "zh-TW": "超級留言讚", en: "Nice Super Chat", id: "Nice Super Chat", ko: "슈퍼챗 감사합니다" },
  "リアルタイムアタック": { "zh-TW": "即時衝刺", en: "RTA", id: "RTA", ko: "리얼타임 어택" },
};

function getRelevantTerms(text, lang) {
  const relevantTerms = {};
  let total = 0;
  const MAX_TERMS = 100; 
  for (const term in termDict) {
    if (total >= MAX_TERMS) break;
    const translation = termDict[term][lang];
    if (!translation) continue;
    if (text.includes(term)) {
      relevantTerms[term] = translation;
      total++;
    }
  }
  return relevantTerms;
}

// --- System Prompts (Unified JSON format) ---
const systemPrompts = {
  'zh-TW': `翻譯規則：
先將語句修正後再翻譯，修正內容包括但不限於語法錯誤、拼字錯誤、標點符號錯誤等。
僅輸出 JSON，且必須符合 { "translation": "..." } 結構。
原文為日文時，除非有指定否則不生成主詞，如你、我、他、她。
若提供詞彙對應表，優先使用對應表的翻譯，格式為 [原文]:[譯文]。
性行為/政治敏感詞→*** (例: 希特勒→***)。`,
  en: `Translation rules:
Output only valid JSON with structure { "translation": "..." }.
sexual/politically sensitive terms → *** (e.g., Hitler → ***).
If the source is Japanese with an omitted subject, keep it omitted.
If a glossary is provided, follow it with priority, format: [source]:[target].`,
  ja: `翻訳ルール：
1) JSON形式 { "translation": "..." } のみを出力すること。
2) 性的・政治的に敏感な語は *** に置換。
3) 用語集がある場合はそれを最優先で用いる（形式：[原文]:[訳語]）。`
};

function getSystemPrompt(targetLang) {
  return systemPrompts[targetLang === 'zh-TW' ? 'zh-TW' : (targetLang === 'ja' ? 'ja' : 'en')];
}

// --- Safety & Sanitization Tools ---
function sanitizePromptInput(text) {
  if (text == null) return '';
  let s = String(text).replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 5000);
  s = s.replace(/[「」『』]/g, '"');
  return s;
}

function safeParseTranslation(raw, maxLen = 10000) {
  if (!raw || typeof raw !== 'string') throw new Error('Empty LLM output');
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '');
  
  // Attempt to parse JSON (Compatible with markdown blocks)
  let obj;
  try {
    const jsonStr = cleaned.replace(/^```json\s*/, '').replace(/^```\s*/, '').replace(/\s*```$/, '');
    obj = JSON.parse(jsonStr);
  } catch (e) {
    throw new Error('Invalid JSON format from LLM');
  }

  if (typeof obj.translation !== 'string') throw new Error('Invalid translation shape');
  const sanitized = obj.translation
    .replace(/<script[^>]*>.*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '');
  return sanitized.slice(0, maxLen);
}

function maskLog(str, maxLen = 60) {
  if (!str) return '[empty]';
  const s = String(str);
  const clipped = s.slice(0, maxLen);
  return clipped.replace(/password|token|api[-_\s]*key/gi, '***') + (s.length > maxLen ? '...' : '');
}

// --- Prompt Builder ---
function buildUserPromptSafe(text, lang, previousText = null) {
  const safeText = sanitizePromptInput(text);
  const customTerms = getRelevantTerms(safeText, lang);
  
  const dictInstruction = Object.keys(customTerms).length
    ? `使用以下詞彙對應（僅針對 ${lang}）：\n${
        Object.entries(customTerms).map(([k, v]) => `[${k}]:[${v}]`).join('\n')
      }\n`
    : '';

  let contextInstruction = '';
  if (previousText && typeof previousText === 'string' && previousText.trim().length > 0) {
    const safePrev = sanitizePromptInput(previousText).slice(0, 500); 
    contextInstruction = `參考前文情境（Context）："${safePrev}"\n`;
  }

  return `${dictInstruction}${contextInstruction}將以下文字翻譯成${lang}：\n---\n${safeText}\n---\n只輸出 JSON 物件 { "translation": "譯文" }，無其他文字。`;
}

/* =========================
 * 3. AI Service Core (Strategy Pattern)
 * ========================= */

// --- Strategy A: Gemini Service ---
class GeminiService {
  constructor() {
    this.client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    console.log(`[Init] Loaded Gemini Service (Model: ${GEMINI_MODEL})`);
  }

  async translate(text, targetLang, previousText) {
    const systemInstruction = getSystemPrompt(targetLang);
    const userPrompt = buildUserPromptSafe(text, targetLang, previousText);

    const response = await this.client.models.generateContent({
      model: GEMINI_MODEL,
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      config: {
        systemInstruction: systemInstruction,
        thinkingConfig: { thinkingBudget: 0 },
        maxOutputTokens: 1000,
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['translation'],
          properties: { translation: { type: 'string' } }
        },
      },
    });

    const raw = response.text?.trim?.() ?? '';
    return safeParseTranslation(raw);
  }
}

// --- Strategy B: OpenAI Service ---
class OpenAIService {
  constructor() {
    this.client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    console.log(`[Init] Loaded OpenAI Service (Model: ${OPENAI_MODEL})`);
  }

  async translate(text, targetLang, previousText) {
    const systemInstruction = getSystemPrompt(targetLang);
    const userPrompt = buildUserPromptSafe(text, targetLang, previousText);

    // Use OpenAI Responses API (2025)
    const resp = await this.client.responses.create({
      model: OPENAI_MODEL,
      input: [
        { role: 'system', content: [{ type: 'input_text', text: systemInstruction }] },
        { role: 'user',   content: [{ type: 'input_text', text: userPrompt }] }
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'translation_payload',
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['translation'],
            properties: {
              translation: { type: 'string' }
            }
          },
          strict: true
        }
      },
      max_output_tokens: 400,
      temperature: 0
    });

    const raw = (resp.output_text || '').trim();
    if (!raw) throw new Error('Empty response from OpenAI');

    return safeParseTranslation(raw);
  }
}

// --- Initialize selected service ---
let aiService;
try {
  if (AI_PROVIDER === 'openai') {
    aiService = new OpenAIService();
  } else {
    aiService = new GeminiService();
  }
} catch (e) {
  console.error('[FATAL] Failed to initialize AI Service:', e);
  process.exit(1);
}

/* =========================
 * 4. Express Middleware (CORS, Logging & RateLimit)
 * ========================= */
const LOCAL_ALLOWED_PORTS = new Set(['8080', '8081', '8082', '8083']);
const WEB_WHITELIST = new Set([
  "http://localhost:8080",
  "http://localhost:8081",
  "http://localhost:8082",
  "http://localhost:8083",
  "[https://junorn1978.github.io](https://junorn1978.github.io)",
]);

function parseIds(envName) {
  return new Set((process.env[envName] || '').split(',').map(s => s.trim()).filter(Boolean));
}
const EXT_IDS_PROD = parseIds('EXT_IDS_PROD');
const EXT_IDS_DEV  = parseIds('EXT_IDS_DEV');

function isAllowedExtensionOrigin(origin) {
  if (!origin?.startsWith('chrome-extension://')) return false;
  const id = origin.slice('chrome-extension://'.length);
  return IS_PROD ? EXT_IDS_PROD.has(id) : (EXT_IDS_PROD.has(id) || EXT_IDS_DEV.has(id));
}
function isLoopbackIp(ip) {
  const v = String(ip || '').replace(/^::ffff:/, '');
  return v === '127.0.0.1' || v === '::1';
}
function isLocalHostHeader(hostHeader) {
  if (!hostHeader) return false;
  const [host, port] = hostHeader.split(':');
  const hostOk = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const portOk = LOCAL_ALLOWED_PORTS.has(port || '');
  return hostOk && portOk;
}
function isLocalLoopbackOriginUrl(originUrl) {
  try {
    const u = new URL(originUrl);
    const hostOk = (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1');
    const portOk = LOCAL_ALLOWED_PORTS.has(u.port);
    const schemeOk = (u.protocol === 'http:');
    return hostOk && portOk && schemeOk;
  } catch { return false; }
}

const corsOptionsDelegate = (req, callback) => {
  const origin = req.headers.origin;
  if (!origin) {
    if (isLoopbackIp(req.ip) && isLocalHostHeader(req.headers.host)) {
      return callback(null, { origin: false });
    }
    console.warn('[CORS] block no-origin', req.ip, req.headers.host);
    return callback(new Error('Not allowed by CORS'));
  }
  if (isAllowedExtensionOrigin(origin) || isLocalLoopbackOriginUrl(origin) || WEB_WHITELIST.has(origin)) {
    return callback(null, {
      origin: true,
      methods: ['GET','POST','OPTIONS'],
      allowedHeaders: ['Content-Type','x-api-key','Authorization'],
      credentials: false,
      optionsSuccessStatus: 204,
    });
  }
  console.warn('[CORS] block origin = %s', origin);
  return callback(new Error('Not allowed by CORS'));
};

app.use(cors(corsOptionsDelegate));
app.options(/.*/, cors(corsOptionsDelegate));

// Logging Middleware
app.use((req, _res, next) => {
  try {
    const safe = { ...(req.body || {}) };
    if (typeof safe.text === 'string' && safe.text.length > 100) safe.text = safe.text.slice(0, 100) + '...';
    delete safe.apiKey; delete safe.userId;
    console.log('\n[DEBUG]', req.method, req.path, 'Origin:', req.headers.origin, 'Body:', safe);
  } catch {}
  next();
});

// Rate Limit (Token Bucket)
const buckets = new Map();
const throttles = new Map();
function rateLimitTokenBucket({ capacity, refillPerSec, minIntervalMs = 0, keyFn }) {
  return function (req, res, next) {
    const key = keyFn(req);
    const now = Date.now();
    
    // Throttling
    if (minIntervalMs > 0) {
      const lastAt = throttles.get(key) || 0;
      if (now - lastAt < minIntervalMs) {
        return res.status(429).json({ error: 'Too Many Requests (Throttled)', sequenceId: req.body?.sequenceId });
      }
    }
    // Token Bucket
    let b = buckets.get(key);
    if (!b) { b = { tokens: capacity, last: now }; buckets.set(key, b); }
    const elapsedSec = (now - b.last) / 1000;
    b.tokens = Math.min(capacity, b.tokens + elapsedSec * refillPerSec);
    b.last = now;

    if (b.tokens < 1) {
      return res.status(429).json({ error: 'Rate limit exceeded', sequenceId: req.body?.sequenceId });
    }
    b.tokens -= 1;
    throttles.set(key, now);
    next();
  };
}
const translateLimiter = rateLimitTokenBucket({
  capacity: 180, refillPerSec: 1, minIntervalMs: 50,
  keyFn: (req) => (req.headers['x-api-key'] || '').toString() || req.ip
});

/* =========================
 * 5. Routes
 * ========================= */

// Deepgram Route (Temporary Key)
app.use('/deepgram', deepgramRoute);

// Translation Wrapper
async function translateText(text, targetLang, previousText = null) {
  if (!text || ['','っ','っ。','。'].includes(text.trim())) return '';
  return await aiService.translate(text, targetLang, previousText);
}

app.post('/translate', translateLimiter, async (req, res) => {
  const apiKey = (req.headers['x-api-key'] || '').toString();
  if (!VALID_API_KEY || apiKey !== VALID_API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { text, targetLangs, sequenceId = null, previousText = null } = req.body || {};
  if (!text || !targetLangs || !Array.isArray(targetLangs)) {
    return res.status(400).json({ error: "Invalid parameters", sequenceId });
  }

  try {
    const contextLog = previousText ? `(Ctx: ${maskLog(previousText, 15)})` : '';
    console.info(`[INFO] [${AI_PROVIDER.toUpperCase()}] 翻譯: ${maskLog(text)} ${contextLog} -> ${targetLangs}`);

    const translations = await Promise.all(
      targetLangs.map(lang => translateText(text, lang, previousText))
    );

    return res.json({ translations, sequenceId });
  } catch (error) {
    console.error(`[ERROR] [${AI_PROVIDER}]`, error?.message || error);
    // Error Classification
    const msg = error?.message || '';
    let clientMsg = IS_PROD ? 'Service Temporarily Unavailable' : msg;
    if (msg.includes('401') || /api key/i.test(msg)) clientMsg = '[API Key Error]';
    if (msg.includes('429') || /quota|rate/i.test(msg)) clientMsg = '[Quota Exceeded]';

    return res.status(500).json({
      error: clientMsg,
      code: '500',
      sequenceId
    });
  }
});

/* =========================
 * 6. Start Server
 * ========================= */
const server = app.listen(PORT, HOST, () => {
  console.log(`[BOOT] Server listening on http://localhost:${PORT}`);
  console.log(`[BOOT] Environment: ${NODE_ENV}`);
  console.log(`[BOOT] AI Provider: ${AI_PROVIDER.toUpperCase()}`);
  if (AI_PROVIDER === 'openai') console.log(`       Model: ${OPENAI_MODEL}`);
  if (AI_PROVIDER === 'gemini') console.log(`       Model: ${GEMINI_MODEL}`);
  
  console.log('\n[READY] 使用說明 / 使用方法 / Usage Guide');
  console.log('--------------------------------------------------------------');
  console.log('');
  console.log('【繁體中文】');
  console.log(`  •ハムハム字幕アトリエ：翻訳クラウド接続 請輸入 → ${VALID_API_KEY}://localhost:${PORT}`);
  console.log('');
  console.log(`  •HamHam即時翻譯 (手動設定)：翻譯 API URL 請輸入 → http://localhost:${PORT}/translate`);
  console.log(`                               x-api-key 欄位輸入 → ${VALID_API_KEY}`);
  console.log('');
  console.log('  •翻譯時請勿關閉此視窗，關閉後翻譯服務將停止運作。');
  console.log('');
  console.log('【日本語】');
  console.log(`  •ハムハム字幕アトリエ：翻訳クラウド接続に入力 → ${VALID_API_KEY}://localhost:${PORT}`);
  console.log('');
  console.log(`  •HamHamリアルタイム翻訳 (手動設定)：翻訳APIのURLに入力 → http://localhost:${PORT}/translate`);
  console.log(`                                      x-api-key に入力 → ${VALID_API_KEY}`);
  console.log('');
  console.log('  •翻訳の時に、このウィンドウを閉じないでください。閉じるとサービスが停止します。');
  console.log('');
  console.log('【English】');
  console.log(`  • HamHam Subtitle Atelier: Translation Cloud Link enter → ${VALID_API_KEY}://localhost:${PORT}`);
  console.log('');
  console.log(`  • HamHam Realtime Translate (Manual):Translation API URL enter → http://localhost:${PORT}/translate`);
  console.log(`                                             x-api-key enter → ${VALID_API_KEY}`);
  console.log('');
  console.log('  • Do not close this window — the services will stop when it is closed.');
  console.log('');
  console.log('--------------------------------------------------------------');
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error('');
    console.error('==============================================================');
    console.error(`[FATAL] PORT ${PORT} error / 埠號被占用 / ポートエラー`);
    console.error('==============================================================');
    console.error('');
    console.error('【繁體中文】');
    console.error(`  • PORT ${PORT} 已被占用。`);
    console.error('  • 請確認是否有其他後端視窗未關閉，或修改 .env 的 PORT 設定。');
    console.error('');
    console.error('【日本語】');
    console.error(`  • PORT ${PORT} は既に使用されています。`);
    console.error('  • 他のプログラム（または別の黒い画面）が起動していないか確認するか、');
    console.error('    .env ファイルの PORT 番号を変更してください。');
    console.error('');
    console.error('【English】');
    console.error(`  • PORT ${PORT} is already in use.`);
    console.error('  • Please check if another backend instance is running,');
    console.error('    or change the PORT variable in your .env file.');
    console.error('');
    console.error('==============================================================');
    process.exit(1);
  } else {
    console.error('[ERROR] Server error:', e);
  }
});