import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, Plus, Send, Mic, ArrowUpRight, Cpu, Sun, Moon, RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useForecastingChat } from '../context/ForecastingChatContext';
import { apiCall } from '../config/api';

export const ForecastingView = () => {
  const { user } = useAuth();
  const { messages, setMessages, loading, setLoading, query, setQuery, clearChat } = useForecastingChat();
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('forecasting_theme') || 'dark';
  });
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      localStorage.setItem('forecasting_theme', next);
      return next;
    });
  };

  const fullName = user?.full_name || user?.username || 'Admin';
  const firstName = fullName.split(' ')[0];

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 22 || hour < 5) return `Up late, ${firstName}?`;
    if (hour >= 5 && hour < 12) return `Good morning, ${firstName}`;
    if (hour >= 12 && hour < 17) return `Good afternoon, ${firstName}`;
    return `Good evening, ${firstName}`;
  };

  const samplePrompts = [
    "What will my revenue be next week?",
    "Which stock needs reordering?",
    "Will I make a profit next week?",
    "Give me a business overview"
  ];

  const handleSubmit = async (e) => {
    e?.preventDefault();
    const text = query.trim();
    if (!text || loading) return;

    // Capture the last 6 messages for conversation context before appending user message
    const historyPayload = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.text,
      agent: m.agent,
      data: m.data,
    }));

    setMessages((prev) => [...prev, { role: 'user', text }]);
    setQuery('');
    setLoading(true);

    try {
      const res = await apiCall('/agents/chat', {
        method: 'POST',
        body: JSON.stringify({ message: text, history: historyPayload }),
      });
      setMessages((prev) => [...prev, { role: 'ai', text: res.reply, agent: res.agent, data: res.data }]);
    } catch (err) {
      setMessages((prev) => [...prev, { role: 'ai', text: err.message, error: true }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      data-theme={theme}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      style={{
        backgroundColor: 'var(--bg)',
        color: 'var(--text)',
        borderColor: 'var(--border)',
        boxShadow: 'var(--shadow-main)',
      }}
      className="forecasting-page h-full w-full flex flex-col justify-between relative overflow-hidden rounded-3xl border shadow-2xl"
    >
      {/* Background Decorative Ambient Glows */}
      <div
        style={{ background: 'var(--glow-1)' }}
        className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 rounded-full blur-3xl pointer-events-none"
      />
      <div
        style={{ background: 'var(--glow-2)' }}
        className="absolute bottom-10 right-10 w-72 h-72 rounded-full blur-3xl pointer-events-none"
      />

      {/* Top Header Bar */}
      <div
        style={{
          backgroundColor: 'var(--topbar-bg)',
          borderColor: 'var(--border)',
        }}
        className="flex-shrink-0 w-full px-4 sm:px-6 py-3.5 border-b flex items-center justify-between backdrop-blur-md relative z-20"
      >
        {/* Left: Badge */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-orange-500/10 to-pink-500/10 border border-orange-500/30 text-xs font-semibold text-orange-400">
          <Sparkles className="w-3.5 h-3.5 text-[#f2643a] animate-pulse" />
          <span className="tracking-wide bg-gradient-to-r from-[#f2643a] to-[#ff416c] bg-clip-text text-transparent font-medium">
            AI - Business Insight Demand Forecast
          </span>
        </div>

        {/* Right: Actions (New Chat & Theme Toggle) */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={clearChat}
            style={{
              backgroundColor: 'var(--toggle-bg)',
              borderColor: 'var(--toggle-border)',
              color: 'var(--toggle-text)',
            }}
            className="px-2.5 sm:px-3 py-1.5 rounded-xl border flex items-center gap-1.5 text-xs font-medium cursor-pointer shadow-xs hover:border-orange-500/40 transition-all duration-200 hover:scale-105 active:scale-95"
            title="Start New Chat (Clear History)"
            aria-label="New chat"
          >
            <RotateCcw className="w-3.5 h-3.5 text-orange-400" />
            <span className="hidden sm:inline font-medium">New chat</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            style={{
              backgroundColor: 'var(--toggle-bg)',
              borderColor: 'var(--toggle-border)',
              color: 'var(--toggle-text)',
            }}
            className="px-2.5 sm:px-3 py-1.5 rounded-xl border flex items-center gap-1.5 text-xs font-medium cursor-pointer shadow-xs hover:border-orange-500/40 transition-all duration-200 hover:scale-105 active:scale-95"
            title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            aria-label="Toggle dark/light theme"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-4 h-4 text-amber-400 transition-transform hover:rotate-45" />
                <span className="hidden sm:inline font-medium">Light</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-slate-700 transition-transform hover:-rotate-12" />
                <span className="hidden sm:inline font-medium">Dark</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Scrollable Messages Area */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 relative z-10 flex flex-col">
        {messages.length === 0 && !loading ? (
          /* Empty State Centered in messages area */
          <div className="my-auto flex flex-col items-center justify-center text-center px-4 py-8 max-w-xl mx-auto w-full">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.3 }}
              className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#f2643a] to-[#ff416c] p-0.5 mb-5 shadow-lg shadow-orange-500/20"
            >
              <div
                style={{ backgroundColor: 'var(--surface)' }}
                className="w-full h-full rounded-[14px] flex items-center justify-center"
              >
                <Sparkles className="w-6 h-6 text-[#f2643a]" />
              </div>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.05 }}
              style={{ color: 'var(--text)' }}
              className="text-3xl sm:text-4xl font-semibold tracking-tight mb-3"
            >
              {getGreeting()}
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.1 }}
              style={{ color: 'var(--text-secondary)' }}
              className="text-[15px] sm:text-base leading-[1.6] max-w-md font-normal"
            >
              Ask BizAI to forecast demand trends, optimize inventory, or uncover cost optimizations.
            </motion.p>
          </div>
        ) : (
          /* Active Chat Messages */
          <div className="max-w-[800px] mx-auto w-full space-y-4 py-2 flex flex-col">
            {messages.map((m, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                style={
                  m.role === 'user'
                    ? {
                        backgroundColor: 'var(--user-bubble-bg)',
                        borderColor: 'var(--user-bubble-border)',
                        color: 'var(--user-bubble-text)',
                      }
                    : m.error
                    ? {
                        backgroundColor: 'var(--error-bg)',
                        borderColor: 'var(--error-border)',
                        color: 'var(--error-text)',
                      }
                    : {
                        background: 'var(--ai-bubble-bg)',
                        borderColor: 'var(--ai-bubble-border)',
                        color: 'var(--ai-bubble-text)',
                      }
                }
                className={
                  m.role === 'user'
                    ? 'ml-auto max-w-[85%] sm:max-w-[75%] p-3.5 sm:p-4 rounded-2xl border text-[15px] sm:text-base leading-[1.6] shadow-xs'
                    : 'mr-auto max-w-[95%] sm:max-w-[85%] p-4 sm:p-5 rounded-2xl border text-[15px] sm:text-base leading-[1.6] flex items-start gap-3.5 shadow-xs'
                }
              >
                {m.role === 'ai' && (
                  <div className="w-7 h-7 rounded-lg bg-orange-500/10 border border-orange-500/30 flex items-center justify-center shrink-0 mt-0.5">
                    <Cpu className="w-4 h-4 text-[#f2643a]" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  {m.agent && (
                    <span className="font-semibold text-orange-400 text-xs uppercase tracking-wider block mb-1.5">
                      {m.agent.replace('_', ' ')}
                    </span>
                  )}
                  <p className="whitespace-pre-line leading-[1.6]">{m.text}</p>
                </div>
              </motion.div>
            ))}

            {loading && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-secondary)',
                }}
                className="flex items-center gap-2.5 text-sm p-3.5 rounded-xl border w-fit shadow-xs"
              >
                <Cpu className="w-4 h-4 text-[#f2643a] animate-spin" />
                <span>Agents are analysing your data…</span>
              </motion.div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Pinned Bottom Input Section */}
      <div className="flex-shrink-0 w-full px-4 pt-2 pb-3.5 relative z-10">
        <div className="w-full max-w-[800px] mx-auto flex flex-col items-center">
          {/* Quick Suggestion Chips (shown above the input bar when the chat is empty) */}
          {messages.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="w-full mb-3.5 space-y-2 text-center"
            >
              <div
                style={{ color: 'var(--text-muted)' }}
                className="text-[11px] font-semibold uppercase tracking-wider"
              >
                Suggested Forecast Queries
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {samplePrompts.map((prompt, idx) => (
                  <motion.button
                    key={idx}
                    whileHover={{ scale: 1.02, y: -1 }}
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    onClick={() => setQuery(prompt)}
                    style={{
                      backgroundColor: 'var(--chip-bg)',
                      borderColor: 'var(--chip-border)',
                      color: 'var(--chip-text)',
                    }}
                    className="text-[13px] font-medium border hover:border-orange-500/50 px-3.5 py-2 rounded-full transition-all duration-200 flex items-center gap-1.5 cursor-pointer shadow-xs text-left"
                  >
                    <span>{prompt}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#f2643a] shrink-0" />
                  </motion.button>
                ))}
              </div>
            </motion.div>
          )}

          {/* Input Form Box */}
          <motion.form
            onSubmit={handleSubmit}
            style={{
              backgroundColor: 'var(--input-bg)',
              borderColor: 'var(--input-border)',
            }}
            className="w-full border rounded-2xl p-3 sm:p-4 shadow-xl text-left space-y-2.5 focus-within:border-orange-500/60 focus-within:ring-2 focus-within:ring-orange-500/15 transition-all duration-200 group"
          >
            <textarea
              rows={2}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="Enter your Query"
              style={{ color: 'var(--text)' }}
              className="w-full bg-transparent placeholder-[var(--text-muted)] text-[15px] sm:text-base focus:outline-none resize-none px-2 leading-[1.6] font-normal"
            />

            {/* Bottom Bar inside Input Box */}
            <div
              style={{ borderColor: 'var(--border)' }}
              className="flex items-center justify-between pt-2 border-t px-1"
            >
              {/* Bottom Left Plus Icon */}
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                type="button"
                style={{
                  backgroundColor: 'var(--chip-bg)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-secondary)',
                }}
                className="w-9 h-9 rounded-xl hover:text-[#f2643a] border flex items-center justify-center transition-all duration-200 cursor-pointer"
                title="Add Context or Attachment"
              >
                <Plus className="w-4 h-4" />
              </motion.button>

              {/* Bottom Right Action Icons */}
              <div className="flex items-center gap-2">
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  style={{
                    backgroundColor: 'var(--chip-bg)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                  className="w-9 h-9 rounded-xl hover:text-[#f2643a] border flex items-center justify-center transition-all duration-200 cursor-pointer"
                  title="Voice Input"
                >
                  <Mic className="w-4 h-4" />
                </motion.button>

                <motion.button
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  className="w-9 h-9 rounded-xl btn-gradient text-white flex items-center justify-center shadow-lg shadow-orange-500/25 transition-all duration-200 cursor-pointer hover:scale-105 active:scale-95"
                  title="Submit Query"
                >
                  <Send className="w-4 h-4" />
                </motion.button>
              </div>
            </div>
          </motion.form>

          {/* Caption Below Input */}
          <div
            style={{ color: 'var(--footer-text)' }}
            className="text-center text-[11px] font-medium pt-2 pb-0.5 tracking-wide"
          >
            BizAI Predictive Engine v1.0
          </div>
        </div>
      </div>
    </motion.div>
  );
};
