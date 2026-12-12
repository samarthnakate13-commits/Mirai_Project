import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  Send,
  Mic,
  ArrowUpRight,
  Sun,
  Moon,
  RotateCcw,
  FileText,
  Download,
  Loader2,
  Calendar,
  AlertCircle,
  Square,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useForecastingChat } from '../context/ForecastingChatContext';
import { useSpeechInput } from '../hooks/useSpeechInput';
import { apiCall, API_BASE_URL } from '../config/api';
import miraiCrest from '../assets/logo-crest.png';
import { AlertBell } from './AlertBell';

const THINKING_STEPS = [
  'Reading your sales data…',
  'Analysing trends…',
  'Checking inventory & finance…',
  'Preparing your answer…',
];

export const ForecastingView = ({ onNavigateStockLevels }) => {
  const { user } = useAuth();
  const { messages, setMessages, loading, setLoading, query, setQuery, clearChat } =
    useForecastingChat();
  const [streaming, setStreaming] = useState(false);
  const [thinkingStep, setThinkingStep] = useState(0);
  const [downloadingUrl, setDownloadingUrl] = useState(null);
  const [downloadError, setDownloadError] = useState(null);
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('forecasting_theme') || 'light';
  });

  const scrollContainerRef = useRef(null);
  const endRef = useRef(null);
  const textareaRef = useRef(null);
  const isAutoScrollEnabled = useRef(true);
  const timeoutRef = useRef(null);
  const stopStreamingRef = useRef(false);

  // Web Speech API hook
  const {
    isListening,
    isSupported: isSpeechSupported,
    error: speechError,
    toggleListening,
    stopListening,
  } = useSpeechInput({
    onTranscript: (newText) => {
      setQuery(newText);
    },
    onEnd: () => {
      setTimeout(() => {
        textareaRef.current?.focus();
      }, 50);
    },
  });

  // Rotate thinking status messages while loading
  useEffect(() => {
    if (!loading) return;
    setThinkingStep(0);
    const interval = setInterval(() => {
      setThinkingStep((prev) => (prev + 1) % THINKING_STEPS.length);
    }, 1200);
    return () => clearInterval(interval);
  }, [loading]);

  // Clean up timeouts on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  const scrollToBottom = useCallback(() => {
    if (isAutoScrollEnabled.current && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, []);

  // Handle user manual scroll: pause auto-scroll if user scrolled up
  const handleScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    const isNearBottom = scrollHeight - scrollTop - clientHeight < 100;
    isAutoScrollEnabled.current = isNearBottom;
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading, streaming, scrollToBottom]);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      localStorage.setItem('forecasting_theme', next);
      return next;
    });
  };

  const fullName = user?.full_name || user?.username || 'Admin';
  const firstName = fullName.split(' ')[0];

  const getGreetingPrefix = () => {
    const hour = new Date().getHours();
    if (hour >= 22 || hour < 5) return 'Up late,';
    if (hour >= 5 && hour < 12) return 'Good morning,';
    if (hour >= 12 && hour < 17) return 'Good afternoon,';
    return 'Good evening,';
  };

  const samplePrompts = [
    'What will my revenue be next week?',
    'Which stock needs reordering?',
    'Will I make a profit next week?',
    'Give me a business overview',
    "Download last month's report",
  ];

  const handleDownloadReport = async (reportData) => {
    if (!reportData?.download_url || downloadingUrl) return;
    setDownloadingUrl(reportData.download_url);
    setDownloadError(null);

    try {
      const url = `${API_BASE_URL}${reportData.download_url}`;
      const headers = {};
      if (user?.token) {
        headers['Authorization'] = `Bearer ${user.token}`;
      }

      const response = await fetch(url, { headers });
      if (!response.ok) {
        let errMsg = `Failed to generate PDF (${response.status})`;
        try {
          const errData = await response.json();
          if (errData.detail) errMsg = errData.detail;
        } catch (_) {}
        throw new Error(errMsg);
      }

      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = reportData.filename || 'Revenue_Report.pdf';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error('Download report error:', err);
      setDownloadError(err.message || 'Failed to download report PDF');
      setTimeout(() => setDownloadError(null), 5000);
    } finally {
      setDownloadingUrl(null);
    }
  };

  // Skip or stop streaming immediately and reveal full answer
  const stopStreaming = useCallback(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    stopStreamingRef.current = true;
    setMessages((prev) => {
      const next = [...prev];
      const last = next[next.length - 1];
      if (last && last.role === 'ai') {
        next[next.length - 1] = {
          ...last,
          text: last.fullText || last.text,
          animated: true,
        };
      }
      return next;
    });
    setStreaming(false);
    setTimeout(scrollToBottom, 40);
  }, [setMessages, scrollToBottom]);

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (streaming) {
      stopStreaming();
      return;
    }

    stopListening();

    const text = query.trim();
    if (!text || loading) return;

    isAutoScrollEnabled.current = true;

    const historyPayload = messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.text,
      agent: m.agent,
      data: m.data,
    }));

    setMessages((prev) => [...prev, { role: 'user', text }]);
    setQuery('');
    setLoading(true);

    const targetDelay = Math.floor(Math.random() * 1500) + 3000;
    const delayPromise = new Promise((resolve) => setTimeout(resolve, targetDelay));

    try {
      const [res] = await Promise.all([
        apiCall('/agents/chat', {
          method: 'POST',
          body: JSON.stringify({ message: text, history: historyPayload }),
        }),
        delayPromise,
      ]);

      const fullReply = res.reply || '';

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

      if (prefersReducedMotion) {
        setMessages((prev) => [
          ...prev,
          {
            role: 'ai',
            text: fullReply,
            agent: res.agent,
            data: res.data,
            animated: true,
          },
        ]);
        setLoading(false);
        return;
      }

      // Tokenise by words and newlines
      const tokens = [];
      const lines = fullReply.split('\n');
      lines.forEach((line, lineIdx) => {
        const words = line.split(/(\s+)/).filter(Boolean);
        words.forEach((w) => tokens.push({ text: w, isNewline: false }));
        if (lineIdx < lines.length - 1) {
          tokens.push({ text: '\n', isNewline: true });
        }
      });

      setMessages((prev) => [
        ...prev,
        {
          role: 'ai',
          text: '',
          fullText: fullReply,
          agent: res.agent,
          data: res.data,
          animated: false,
        },
      ]);
      setLoading(false);
      setStreaming(true);
      stopStreamingRef.current = false;

      let currentText = '';
      let tokenIdx = 0;

      const step = () => {
        if (stopStreamingRef.current || tokenIdx >= tokens.length) {
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last && last.role === 'ai') {
              next[next.length - 1] = {
                ...last,
                text: fullReply,
                animated: true,
              };
            }
            return next;
          });
          setStreaming(false);
          setTimeout(scrollToBottom, 40);
          return;
        }

        const tok = tokens[tokenIdx];
        currentText += tok.text;
        tokenIdx++;

        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === 'ai') {
            next[next.length - 1] = {
              ...last,
              text: currentText,
              animated: false,
            };
          }
          return next;
        });

        scrollToBottom();

        let delay = Math.floor(Math.random() * 10) + 25;
        if (tok.isNewline) {
          delay = 260;
        } else if (tok.text.endsWith('.') || tok.text.endsWith(':') || tok.text.endsWith('!')) {
          delay = 180;
        } else if (tok.text.endsWith(',')) {
          delay = 90;
        }

        timeoutRef.current = setTimeout(step, delay);
      };

      timeoutRef.current = setTimeout(step, 40);
    } catch (err) {
      console.error('Forecasting Chat Error:', err);
      setMessages((prev) => [
        ...prev,
        {
          role: 'ai',
          text: err.message || 'An error occurred while communicating with Mirai.',
          error: true,
          animated: true,
        },
      ]);
      setLoading(false);
      setStreaming(false);
    }
  };

  const handleResetChat = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    stopStreamingRef.current = true;
    stopListening();
    setStreaming(false);
    clearChat();
  };

  const getPlaceholder = () => {
    if (isListening) return 'Listening to your voice...';
    if (streaming) return 'Mirai is replying… (Click Stop or Enter to reveal)';
    return 'Ask Mirai about demand, inventory, revenue, or reports…';
  };

  return (
    <div
      data-theme={theme}
      style={{
        backgroundColor: 'var(--bg)',
        color: 'var(--text)',
        borderColor: 'var(--border)',
        boxShadow: 'var(--shadow-main)',
      }}
      className="forecasting-page h-full w-full flex flex-col justify-between relative overflow-hidden rounded-[24px] border shadow-sm"
    >
      {/* Top Header Bar */}
      <div
        style={{
          backgroundColor: 'var(--topbar-bg)',
          borderColor: 'var(--border)',
        }}
        className="shrink-0 w-full px-5 sm:px-7 py-4 border-b flex flex-wrap items-center justify-between gap-3 relative z-20 font-ui"
      >
        {/* Left: Mirai AI Badge */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[rgba(217,84,30,0.1)] border border-[rgba(217,84,30,0.25)] text-xs font-semibold text-[#D9541E]">
          <Sparkles className="w-3.5 h-3.5 text-[#D9541E]" />
          <span className="tracking-wide">AI - Business Insight Demand Forecast</span>
        </div>

        {/* Right: Actions (New Chat, Theme Toggle, Low-Stock Bell) */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleResetChat}
            style={{
              backgroundColor: 'var(--toggle-bg)',
              borderColor: 'var(--toggle-border)',
              color: 'var(--toggle-text)',
            }}
            className="h-[38px] px-3.5 rounded-full border flex items-center gap-1.5 text-xs font-semibold cursor-pointer shadow-xs hover:border-[#111111] transition-all"
            title="Start New Chat (Clear History)"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#D9541E]" />
            <span className="hidden sm:inline">New chat</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            style={{
              backgroundColor: 'var(--toggle-bg)',
              borderColor: 'var(--toggle-border)',
              color: 'var(--toggle-text)',
            }}
            className="h-[38px] px-3.5 rounded-full border flex items-center gap-1.5 text-xs font-semibold cursor-pointer shadow-xs hover:border-[#111111] transition-all"
            title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-[#D9541E]" />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#6B665C]" />
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </button>

          <AlertBell onNavigateStockLevels={onNavigateStockLevels} />
        </div>
      </div>

      {/* Scrollable Messages Area */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-5 relative z-10 flex flex-col"
      >
        {messages.length === 0 && !loading ? (
          /* Empty State: Mirai Crest + Greeting + Description */
          <div className="my-auto flex flex-col items-center justify-center text-center px-4 py-6 max-w-xl mx-auto w-full">
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                overflow: 'hidden',
                background: 'transparent',
                border: 'none',
                boxShadow: 'none',
                opacity: 1,
                marginBottom: '20px',
                flexShrink: 0,
              }}
            >
              <img
                src={miraiCrest}
                alt="Mirai Crest"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                  border: 'none',
                  boxShadow: 'none',
                  background: 'transparent',
                  opacity: 1,
                  transform: 'scale(1.04)',
                }}
              />
            </div>

            <motion.h1
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.05 }}
              style={{ color: 'var(--text)' }}
              className="text-[38px] sm:text-[48px] font-normal tracking-tight mb-2 font-serif leading-tight"
            >
              {getGreetingPrefix()}{' '}
              <span className="italic text-[#D9541E] font-serif">{firstName}</span>.
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.1 }}
              style={{ color: 'var(--text-secondary)' }}
              className="text-[15px] sm:text-[16px] leading-relaxed max-w-md font-ui"
            >
              Ask Mirai to forecast demand trends, optimize inventory restocks, or uncover cost optimizations.
            </motion.p>
          </div>
        ) : (
          /* Active Chat Messages */
          <div className="max-w-[840px] mx-auto w-full space-y-4 py-2 flex flex-col font-ui">
            {messages.map((m, i) => {
              const isCurrentStreaming = streaming && i === messages.length - 1;
              return (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  onClick={() => {
                    if (isCurrentStreaming) stopStreaming();
                  }}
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
                          backgroundColor: 'var(--ai-bubble-bg)',
                          borderColor: 'var(--ai-bubble-border)',
                          color: 'var(--ai-bubble-text)',
                        }
                  }
                  className={
                    m.role === 'user'
                      ? 'ml-auto max-w-[85%] sm:max-w-[75%] p-4 rounded-[20px] rounded-br-[4px] border text-[15px] leading-relaxed shadow-sm'
                      : `mr-auto max-w-[95%] sm:max-w-[85%] p-5 rounded-[22px] rounded-bl-[4px] border text-[15px] leading-relaxed flex items-start gap-3.5 shadow-sm ${
                          isCurrentStreaming ? 'cursor-pointer' : ''
                        }`
                  }
                  title={isCurrentStreaming ? 'Click to skip animation' : undefined}
                >
                  {m.role === 'ai' && (
                    <div
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        overflow: 'hidden',
                        background: 'transparent',
                        flexShrink: 0,
                        marginTop: '2px',
                      }}
                    >
                      <img
                        src={miraiCrest}
                        alt="Mirai"
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          display: 'block',
                          transform: 'scale(1.04)',
                        }}
                      />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    {m.agent && (
                      <span className="font-semibold text-[#D9541E] text-xs uppercase tracking-wider block mb-1.5 font-ui">
                        {m.agent.replace('_', ' ')}
                      </span>
                    )}

                    <p className="whitespace-pre-line leading-relaxed">
                      {m.text}
                      {isCurrentStreaming && (
                        <span className="inline-block w-2 h-4 ml-1 bg-[#D9541E] animate-pulse align-middle" />
                      )}
                    </p>

                    {/* PDF Report Card: revealed only after animation finishes */}
                    {m.data?.type === 'report' && m.animated !== false && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3 }}
                        style={{
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--border)',
                        }}
                        className="mt-4 p-4 rounded-[18px] border flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-[12px] bg-[rgba(217,84,30,0.12)] border border-[rgba(217,84,30,0.25)] flex items-center justify-center shrink-0 text-[#D9541E]">
                            <FileText className="w-5 h-5" />
                          </div>
                          <div>
                            <div
                              style={{ color: 'var(--text)' }}
                              className="font-bold text-sm sm:text-base leading-snug font-ui"
                            >
                              {m.data.title || 'Monthly Revenue Report'}
                            </div>
                            <div
                              style={{ color: 'var(--text-secondary)' }}
                              className="text-xs flex items-center gap-1.5 mt-0.5 font-ui"
                            >
                              <Calendar className="w-3 h-3 text-[#D9541E]" />
                              <span>{m.data.period}</span>
                              <span className="opacity-40">•</span>
                              <span className="uppercase text-[10px] tracking-wider font-bold text-[#D9541E]">
                                PDF Report
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDownloadReport(m.data)}
                          disabled={downloadingUrl === m.data.download_url}
                          className="bg-[#D9541E] hover:bg-[#C44512] text-white text-xs font-semibold px-4 py-2 rounded-full shadow-sm hover:scale-102 active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-75 disabled:cursor-wait shrink-0 font-ui"
                        >
                          {downloadingUrl === m.data.download_url ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Generating PDF…</span>
                            </>
                          ) : (
                            <>
                              <Download className="w-3.5 h-3.5" />
                              <span>Download PDF</span>
                            </>
                          )}
                        </button>
                      </motion.div>
                    )}
                  </div>
                </motion.div>
              );
            })}

            {/* Assistant Thinking Bubble with Animated Dots and Rotating Status Text */}
            <AnimatePresence>
              {loading && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ duration: 0.25 }}
                  style={{
                    backgroundColor: 'var(--ai-bubble-bg)',
                    borderColor: 'var(--ai-bubble-border)',
                    color: 'var(--ai-bubble-text)',
                  }}
                  className="mr-auto max-w-[85%] p-4 rounded-[20px] rounded-bl-[4px] border flex items-center gap-3.5 shadow-sm font-ui"
                >
                  <div
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      overflow: 'hidden',
                      background: 'transparent',
                      flexShrink: 0,
                    }}
                  >
                    <img
                      src={miraiCrest}
                      alt="Mirai"
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        display: 'block',
                        transform: 'scale(1.04)',
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-medium tracking-wide">
                      {THINKING_STEPS[thinkingStep]}
                    </span>
                    <span className="inline-flex gap-1 items-center ml-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D9541E] animate-bounce [animation-delay:0ms]"></span>
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D9541E] animate-bounce [animation-delay:150ms]"></span>
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D9541E] animate-bounce [animation-delay:300ms]"></span>
                    </span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Pinned Bottom Input Section */}
      <div className="shrink-0 w-full px-4 pt-2 pb-4 relative z-10 font-ui">
        <div className="w-full max-w-[840px] mx-auto flex flex-col items-center">
          {/* Quick Suggestion Chips (shown when chat is empty) */}
          {messages.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="w-full mb-3.5 space-y-2 text-center"
            >
              <div
                style={{ color: 'var(--text-muted)' }}
                className="text-[11px] font-bold uppercase tracking-wider font-ui"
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
                    className="text-[13px] font-medium border hover:border-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] px-4 py-2 rounded-full transition-all duration-200 flex items-center gap-1.5 cursor-pointer shadow-xs text-left group"
                  >
                    <span>{prompt}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#D9541E] group-hover:text-[#D9541E] shrink-0" />
                  </motion.button>
                ))}
              </div>
            </motion.div>
          )}

          {/* Input Form Box */}
          <form
            onSubmit={handleSubmit}
            style={{
              backgroundColor: 'var(--input-bg)',
              borderColor: 'var(--input-border)',
            }}
            className="w-full border rounded-[22px] p-3 sm:p-4 shadow-sm text-left space-y-2 focus-within:border-[#111111] focus-within:bg-white transition-all group"
          >
            <textarea
              ref={textareaRef}
              rows={2}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={getPlaceholder()}
              disabled={loading}
              style={{ color: 'var(--text)' }}
              className="w-full bg-transparent placeholder-[var(--text-muted)] text-[15px] focus:outline-none resize-none px-2 leading-relaxed font-normal disabled:opacity-60"
            />

            {/* Bottom Bar inside Input Box */}
            <div
              style={{ borderColor: 'var(--border)' }}
              className="flex items-center justify-end pt-2 border-t px-1"
            >
              {/* attachments: planned for later */}

              {/* Action Icons (Mic & Send / Stop) */}
              <div className="flex items-center gap-2">
                <motion.button
                  whileHover={{ scale: isSpeechSupported && !loading ? 1.05 : 1 }}
                  whileTap={{ scale: isSpeechSupported && !loading ? 0.95 : 1 }}
                  type="button"
                  disabled={!isSpeechSupported || loading}
                  onClick={() => toggleListening(query)}
                  aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                  title={
                    !isSpeechSupported
                      ? "Voice input isn't supported in this browser. Try Chrome."
                      : isListening
                      ? 'Stop voice input'
                      : 'Start voice input'
                  }
                  style={
                    isListening
                      ? {
                          backgroundColor: '#D9541E',
                          color: '#FFFFFF',
                          borderColor: '#D9541E',
                        }
                      : {
                          backgroundColor: 'var(--chip-bg)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-secondary)',
                        }
                  }
                  className={`w-9 h-9 rounded-[12px] border flex items-center justify-center transition-all duration-200 cursor-pointer ${
                    isListening
                      ? 'ring-4 ring-[#D9541E]/30 shadow-md text-white'
                      : !isSpeechSupported
                      ? 'opacity-40 cursor-not-allowed'
                      : 'hover:text-[#D9541E] hover:border-[#D9541E]'
                  }`}
                >
                  <Mic className={`w-4 h-4 ${isListening ? 'animate-bounce' : ''}`} />
                </motion.button>

                {streaming ? (
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    type="button"
                    onClick={stopStreaming}
                    className="w-9 h-9 rounded-[12px] bg-[#111111] hover:bg-black text-white flex items-center justify-center shadow-sm transition-all duration-200 cursor-pointer"
                    title="Stop Generating"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </motion.button>
                ) : (
                  <motion.button
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.97 }}
                    type="submit"
                    disabled={loading || !query.trim()}
                    className="w-9 h-9 rounded-[12px] bg-[#D9541E] hover:bg-[#C44512] text-white flex items-center justify-center shadow-sm transition-all duration-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Submit Query"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </motion.button>
                )}
              </div>
            </div>
          </form>

          {/* Inline Speech Recognition Error Notification */}
          <AnimatePresence>
            {speechError && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2 }}
                className="w-full flex items-center justify-center gap-1.5 text-xs text-[#A63812] font-medium pt-1 px-2 text-center"
                role="alert"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#D9541E]" />
                <span>{speechError}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Caption Below Input */}
          <div
            style={{ color: 'var(--footer-text)' }}
            className="text-center text-[11px] font-medium pt-2 pb-0.5 tracking-wide font-ui"
          >
            Mirai Predictive Business Intelligence Engine • v2.0
          </div>
        </div>
      </div>

      {/* Download Error Notification Toast */}
      {downloadError && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          style={{
            backgroundColor: 'var(--error-bg)',
            borderColor: 'var(--error-border)',
            color: 'var(--error-text)',
          }}
          className="absolute bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl border flex items-center gap-2 text-xs sm:text-sm shadow-xl max-w-md w-full mx-4 backdrop-blur-md"
        >
          <AlertCircle className="w-4 h-4 text-[#D9541E] shrink-0" />
          <span className="flex-1 font-medium">{downloadError}</span>
        </motion.div>
      )}
    </div>
  );
};
