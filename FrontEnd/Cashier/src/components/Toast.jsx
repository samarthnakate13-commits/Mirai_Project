import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

export const Toast = ({ message, type = 'success', onClose, duration = 3000 }) => {
  useEffect(() => {
    if (duration) {
      const timer = setTimeout(() => {
        onClose();
      }, duration);
      return () => clearTimeout(timer);
    }
  }, [duration, onClose]);

  // Mirai Toast Theme: Ink background (#111111), cream text (#F3EEE3), orange accent (#D9541E)
  const getIcon = () => {
    switch (type) {
      case 'error':
        return <XCircle className="w-5 h-5 text-[#D9541E] shrink-0" />;
      case 'warning':
        return <AlertTriangle className="w-5 h-5 text-[#D9541E] shrink-0" />;
      case 'info':
        return <Info className="w-5 h-5 text-[#D9541E] shrink-0" />;
      case 'success':
      default:
        return <CheckCircle2 className="w-5 h-5 text-[#D9541E] shrink-0" />;
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -20, x: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, x: 0, scale: 1 }}
        exit={{ opacity: 0, y: -20, x: 20, scale: 0.95 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="fixed top-6 right-6 z-50 flex items-center gap-3.5 px-5 py-3.5 rounded-full bg-[#111111] text-[#F3EEE3] border border-[#E3DCCB]/20 shadow-[0_12px_36px_rgba(17,17,17,0.25)] max-w-md"
        role="alert"
      >
        <div className="w-7 h-7 rounded-full bg-[#D9541E]/15 flex items-center justify-center shrink-0">
          {getIcon()}
        </div>
        <p className="text-[14px] font-medium text-[#F3EEE3] pr-2 font-ui leading-snug">
          {message}
        </p>
        <button
          onClick={onClose}
          type="button"
          className="p-1 rounded-full text-[#F3EEE3]/60 hover:text-[#F3EEE3] hover:bg-white/10 transition-colors ml-auto shrink-0"
          aria-label="Close notification"
        >
          <X className="w-4 h-4" />
        </button>
      </motion.div>
    </AnimatePresence>
  );
};
