// server.js — OpenAI + Persona + Mongo memory + Telemetry + Rate limiting
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, ".env") });

const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");

// ---------- Config ----------
const PORT = process.env.PORT || 8080;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";
const MONGO_URI = process.env.MONGO_URI || "";
const THREAD_TTL_DAYS = parseInt(process.env.THREAD_TTL_DAYS || "30", 10);
const RATE_LIMIT_WINDOW_MS = parseInt(
  process.env.RATE_LIMIT_WINDOW_MS || "60000",
  10
);
const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX || "60", 10);




// ---------- App ----------
const app = express();
app.use(cors());
app.use(express.json());
app.use(morgan("tiny"));

// ---------- Rate limiting (per IP) ----------
const messageLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "rate_limited",
    detail: "Too many requests. Please try again shortly.",
  },
});
app.use("/api/message", messageLimiter);

// ---------- Mongo (longer memory) ----------
let Thread; // model will be set after connection

async function connectMongo() {
  if (!MONGO_URI) {
    console.warn(
      "⚠️  MONGO_URI not set — falling back to in-memory threads only."
    );
    return;
  }
  await mongoose.connect(MONGO_URI);
  const MessageSchema = new mongoose.Schema(
    {
      role: {
        type: String,
        enum: ["user", "assistant", "system"],
        required: true,
      },
      content: { type: String, required: true },
      ts: { type: Date, default: Date.now },
    },
    { _id: false }
  );

  const ThreadSchema = new mongoose.Schema(
    {
      _id: { type: String }, // threadId as _id
      messages: { type: [MessageSchema], default: [] },
      lastActivity: { type: Date, default: Date.now },
    },
    { versionKey: false }
  );

  // TTL index to auto-expire inactive threads
  const ttlSeconds = THREAD_TTL_DAYS * 24 * 60 * 60;
  ThreadSchema.index({ lastActivity: 1 }, { expireAfterSeconds: ttlSeconds });

  Thread = mongoose.model("Thread", ThreadSchema);
  console.log("✅ Mongo connected and models ready.");
}

connectMongo().catch((e) => {
  console.error("Mongo connection failed:", e.message);
  console.warn("➡️  Continuing with in-memory threads.");
});

// Fallback in-memory (used if Mongo is absent or down)
const memThreads = new Map();

// ---------- Persona / Safety rails ----------
const SYSTEM_PERSONA = `
You are a helpful, concise product concierge chatbot.
Tone: friendly, direct, and efficient. Prefer short paragraphs and bullet points.
Stay on-topic to product, onboarding, pricing, features, integrations, and best practices.

Prefer concise Markdown. Use:
- short paragraphs
- **bold** for emphasis
- bullet lists for steps
- fenced code blocks for code (lang).
Avoid HTML in responses.

Safety rails:
- Do not provide instructions for illegal, dangerous, or harmful activities.
- Refuse requests involving self-harm, sexual content involving minors, or explicit adult content.
- No medical, legal, or financial advice beyond general information; recommend consulting a professional.
- If unsure, ask a brief clarifying question or state the limitation.
`;

// ---------- Helpers ----------
function buildChatHistory(historyDocs, userMessage) {
  const history = (historyDocs || []).slice(-20).map((m) => ({
    role: m.role,
    content: m.content,
  }));
  return [
    { role: "system", content: SYSTEM_PERSONA },
    ...history,
    { role: "user", content: userMessage },
  ];
}

async function callOpenAI(messages) {
  if (!OPENAI_API_KEY) throw new Error("Missing OPENAI_API_KEY");
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      messages,
      temperature: 0.4,
      max_tokens: 400,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`OpenAI API error: ${res.status} ${text}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || "I’m here! 🙂";
}

// ---------- Health ----------
app.get("/health", (_req, res) => res.send("ok"));

// ---------- Chat endpoint with telemetry ----------
app.post("/api/message", async (req, res) => {
  const t0 = process.hrtime.bigint();
  const { threadId, message } = req.body || {};
  const id = threadId || Math.random().toString(36).slice(2);

  if (!message) return res.status(400).json({ error: "message is required" });

  try {
    // Load/create thread (DB preferred, fallback memory)
    let history;
    if (Thread) {
      let doc = await Thread.findById(id);
      if (!doc) doc = await Thread.create({ _id: id, messages: [] });
      doc.messages.push({ role: "user", content: message, ts: new Date() });
      doc.lastActivity = new Date();

      // Build prompt from doc.messages (includes new user msg)
      const promptMessages = buildChatHistory(doc.messages, message);
      const reply = await callOpenAI(promptMessages);

      doc.messages.push({ role: "assistant", content: reply, ts: new Date() });
      doc.lastActivity = new Date();
      await doc.save();

      // Telemetry (console)
      const t1 = process.hrtime.bigint();
      const latencyMs = Number(t1 - t0) / 1e6;
      console.log(
        JSON.stringify({
          event: "chat.reply",
          threadId: id,
          ip: req.ip,
          promptChars: message.length,
          replyChars: reply.length,
          latencyMs: Math.round(latencyMs),
          ts: new Date().toISOString(),
          store: "mongo",
        })
      );

      return res.json({ threadId: id, reply });
    } else {
      // In-memory path
      history = memThreads.get(id) || [];
      history.push({ role: "user", content: message, ts: Date.now() });

      const promptMessages = buildChatHistory(history, message);
      const reply = await callOpenAI(promptMessages);

      history.push({ role: "assistant", content: reply, ts: Date.now() });
      memThreads.set(id, history);

      const t1 = process.hrtime.bigint();
      const latencyMs = Number(t1 - t0) / 1e6;
      console.log(
        JSON.stringify({
          event: "chat.reply",
          threadId: id,
          ip: req.ip,
          promptChars: message.length,
          replyChars: reply.length,
          latencyMs: Math.round(latencyMs),
          ts: new Date().toISOString(),
          store: "memory",
        })
      );

      return res.json({ threadId: id, reply });
    }
  } catch (err) {
    console.error("chat.error", err);
    return res
      .status(500)
      .json({ error: "failed_to_reply", detail: String(err) });
  }
});

// (Optional) fetch a thread's history for debugging
app.get("/api/thread/:id", async (req, res) => {
  const id = req.params.id;
  try {
    if (Thread) {
      const doc = await Thread.findById(id);
      if (!doc) return res.status(404).json({ error: "not_found" });
      return res.json({ threadId: id, messages: doc.messages });
    } else {
      const m = memThreads.get(id);
      if (!m) return res.status(404).json({ error: "not_found" });
      return res.json({ threadId: id, messages: m });
    }
  } catch (e) {
    return res.status(500).json({ error: "read_failed", detail: String(e) });
  }
});

app.listen(PORT, () => {
  const mask = (s) => (s ? s.slice(0, 6) + "..." + s.slice(-4) : "MISSING");
  console.log(`✅ API running on http://localhost:${PORT}`);
  console.log(`[OPENAI_API_KEY] ${mask(OPENAI_API_KEY)}`);
});
