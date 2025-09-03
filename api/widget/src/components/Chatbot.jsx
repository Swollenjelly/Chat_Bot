import React, { useEffect, useRef, useState } from "react";
import "./Chatbot.css";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export default function Chatbot({
  apiBaseUrl,
  // auth / multi-tenant
  apiKey = "", // <- backend will verify if configured
  tenant = "default",

  // branding & theming
  brandName, // preferred
  title = "ChatBot", // backward compat (used if brandName missing)
  logoSrc = "/bot1.png", // e.g. "/assets/logos/brand.png"
  theme = { accent: "#2563eb" }, // CSS var --cb-blue
  position = "bottom-right", // "bottom-right" | "bottom-left"

  // greetings & quick replies
  greeting1 = "Hello there! 👋 It's nice to meet you!",
  greeting2 = "What brings you here today? Ask me anything. ✨",
  quickReplies = [
    "🛠️ Build AI chatbot",
    "Using ChatBot 👍",
    "I have questions 😊",
    "Just browsing 👀",
  ],

  // memory behavior
  sendFullHistory = false, // if true, also POST prior messages to API
}) {
  const displayName = brandName || title || "ChatBot";

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([
    { role: "assistant", content: greeting1 },
    { role: "assistant", content: greeting2 },
  ]);
  const [input, setInput] = useState("");
  const [threadId, setThreadId] = useState(
    () => localStorage.getItem("cb_threadId") || null
  );
  const [loading, setLoading] = useState(false);
  const bodyRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (bodyRef.current)
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    function onClick(e) {
      const launcher = document.querySelector(".cb-launcher");
      if (!panelRef.current) return;
      const inPanel = panelRef.current.contains(e.target);
      const inLauncher = launcher && launcher.contains(e.target);
      if (!inPanel && !inLauncher) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  async function sendMessage(text) {
    const msg = text?.trim();
    if (!msg || loading) return;

    setMessages((m) => [...m, { role: "user", content: msg }]);
    setInput("");
    setLoading(true);

    try {
      const payload = { threadId, message: msg };
      if (sendFullHistory) {
        // send only user/assistant turns
        payload.history = messages
          .filter((m) => m.role === "user" || m.role === "assistant")
          .map(({ role, content }) => ({ role, content }));
      }

      const res = await fetch(`${apiBaseUrl}/api/message`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey || "",
          "x-tenant": tenant,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (data.threadId) {
        setThreadId(data.threadId);
        localStorage.setItem("cb_threadId", data.threadId);
      }
      if (data.reply) {
        setMessages((m) => [...m, { role: "assistant", content: data.reply }]);
      } else {
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            content: "Hmm, I didn’t get a reply from the server.",
          },
        ]);
      }
    } catch {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: "Oops, I couldn’t reach the server." },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const posClass = position === "bottom-left" ? "bottom-left" : "bottom-right";

  return (
    // apply theme accent via CSS var
    <div style={{ "--cb-blue": theme?.accent || "#2563eb" }}>
      {/* Floating chat button */}
      <button
        className={`cb-launcher ${posClass}`}
        onClick={() => setOpen((o) => !o)}
        aria-label="Open chat"
      >
        <svg viewBox="0 0 24 24" fill="currentColor" width="26" height="26">
          <path d="M2 4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8l-4 4v-4H4a2 2 0 0 1-2-2V4z" />
        </svg>
      </button>

      {open && (
        <div className={`cb-panel ${posClass}`} ref={panelRef}>
          {/* Top bar */}
          <div className="cb-topbar">
            <button className="icon-btn" title="Back">
              ←
            </button>
            <button className="icon-btn" title="Menu">
              ⋯
            </button>

            {/* centered brand pill */}
            <div className="brand-pill">
              <div className="brand-logo">
                <div className="status-dot" aria-hidden="true"></div>
                {/* Replace SVG with your avatar */}
                <img src="/bot1.png" alt="Bot Avatar" className="brand-img" />
              </div>

              <span className="brand-name">{displayName}</span>
            </div>

            <button className="icon-btn right" title="Minimize">
              —
            </button>
          </div>

          {/* Left rail chat icon */}
          {/* <div className="cb-left-rail">
            <div className="rail-bubble">
              <svg
                viewBox="0 0 24 24"
                fill="var(--cb-blue)"
                width="18"
                height="18"
              >
                <path d="M2 4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8l-4 4v-4H4a2 2 0 0 1-2-2V4z" />
              </svg>
            </div>
          </div> */}

          {/* Messages */}
          {/* Messages */}
          <div className="cb-body" ref={bodyRef}>
            {messages.map((m, i) => {
              const isAssistant = m.role === "assistant";
              return (
                <div
                  key={i}
                  className={`msg-row ${isAssistant ? "assistant" : "user"}`}
                >
                  {isAssistant && (
                    <div className="avatar">
                      {logoSrc ? (
                        <img src={logoSrc} alt="brand" />
                      ) : (
                        <svg
                          viewBox="0 0 24 24"
                          width="18"
                          height="18"
                          fill="var(--cb-blue)"
                        >
                          <circle cx="12" cy="12" r="10" />
                        </svg>
                      )}
                    </div>
                  )}

                  <div className={`bubble ${m.role}`}>
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        a: ({ node, ...props }) => (
                          <a
                            {...props}
                            target="_blank"
                            rel="noopener noreferrer"
                          />
                        ),
                        h1: (props) => <h3 {...props} />, // scale headings down to fit bubbles
                        h2: (props) => <h4 {...props} />,
                        h3: (props) => <h5 {...props} />,
                        table: (props) => (
                          <div className="md-table-wrap">
                            <table {...props} />
                          </div>
                        ),
                      }}
                    >
                      {m.content}
                    </ReactMarkdown>
                  </div>
                </div>
              );
            })}

            {/* Typing indicator row with avatar */}
            {loading && (
              <div className="msg-row assistant">
                <div className="avatar">
                  {logoSrc ? (
                    <img src={logoSrc} alt="brand" />
                  ) : (
                    <svg
                      viewBox="0 0 24 24"
                      width="18"
                      height="18"
                      fill="var(--cb-blue)"
                    >
                      <circle cx="12" cy="12" r="10" />
                    </svg>
                  )}
                </div>
                <div className="bubble typing">
                  <span></span>
                  <span></span>
                  <span></span>
                </div>
              </div>
            )}
          </div>

          {/* Quick reply chips */}
          <div className="chips">
            {quickReplies.map((s, i) => (
              <button key={i} className="chip" onClick={() => sendMessage(s)}>
                {s}
              </button>
            ))}
          </div>

          {/* Input */}
          <div className="composer">
            <div className="input-box">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendMessage(input)}
                placeholder="Write a message..."
                disabled={loading}
              />
            </div>
            <button
              className="send-btn"
              onClick={() => sendMessage(input)}
              disabled={!input.trim() || loading}
              title="Send"
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="currentColor"
              >
                <path d="M2 21l21-9L2 3v7l15 2-15 2v7z" />
              </svg>
            </button>
          </div>

          <div className="powered">
            Powered by{" "}
            <span className="brand-mini">
              {/* <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="var(--cb-blue)"
              >
                <circle cx="12" cy="12" r="10" />
              </svg> */}
            </span>
            <span className="powered-name">SOL NEO</span>
          </div>
        </div>
      )}
    </div>
  );
}
