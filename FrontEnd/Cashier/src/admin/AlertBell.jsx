import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, AlertTriangle, ArrowRight } from 'lucide-react';
import { apiCall } from '../config/api';

export const AlertBell = ({ onNavigateStockLevels }) => {
  const [lowStockData, setLowStockData] = useState({ count: 0, items: [] });
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, right: 0 });
  const buttonRef = useRef(null);
  const dropdownRef = useRef(null);

  const fetchLowStock = async () => {
    try {
      const res = await apiCall('/products/low-stock');
      if (res && typeof res.count === 'number') {
        setLowStockData({
          count: res.count,
          items: Array.isArray(res.items) ? res.items : [],
        });
      }
    } catch (_err) {
      // Non-blocking background alert poll
    }
  };

  useEffect(() => {
    fetchLowStock();
    const interval = setInterval(fetchLowStock, 60000);
    return () => clearInterval(interval);
  }, []);

  const updatePosition = () => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    setCoords({
      top: rect.bottom + 8,
      right: Math.max(12, window.innerWidth - rect.right),
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleClickOutside = (e) => {
      if (
        buttonRef.current?.contains(e.target) ||
        dropdownRef.current?.contains(e.target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    if (!open) {
      updatePosition();
    }
    setOpen((prev) => !prev);
  };

  const visibleItems = lowStockData.items.slice(0, 5);

  return (
    <>
      <motion.button
        ref={buttonRef}
        type="button"
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.97 }}
        onClick={handleToggle}
        aria-label="Low stock alerts"
        aria-expanded={open}
        className="relative w-[38px] h-[38px] rounded-full border border-[#111111] bg-white text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] flex items-center justify-center shadow-sm transition-colors duration-200 cursor-pointer shrink-0"
      >
        <Bell className="w-4 h-4" />
        {lowStockData.count > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D9541E] text-white text-[10px] font-bold flex items-center justify-center shadow-xs tabular-nums">
            {lowStockData.count}
          </span>
        )}
      </motion.button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={dropdownRef}
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: `${coords.top}px`,
                  right: `${coords.right}px`,
                  zIndex: 9999,
                }}
                className="w-80 bg-white border border-[#E3DCCB] rounded-[20px] shadow-[0_16px_48px_rgba(17,17,17,0.14)] overflow-hidden font-ui"
              >
                <div className="px-4 py-3 bg-[#FAF7F0] border-b border-[#E3DCCB] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#D9541E]" />
                    <span className="text-xs font-bold text-[#111111] uppercase tracking-wider">
                      Low on stock
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-[rgba(217,84,30,0.12)] text-[#D9541E] text-[11px] font-bold tabular-nums">
                    {lowStockData.count}
                  </span>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-[#EFE9DA]">
                  {visibleItems.length === 0 ? (
                    <div className="p-5 text-center text-xs text-[#6B665C]">
                      All products are above their reorder levels.
                    </div>
                  ) : (
                    visibleItems.map((item) => (
                      <div
                        key={item.product_id}
                        className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF7F0] transition-colors"
                      >
                        <div className="text-xs font-semibold text-[#111111] truncate">
                          {item.product_name}
                        </div>
                        <span className="text-xs font-bold text-[#D9541E] tabular-nums shrink-0">
                          {item.current_stock} left
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="px-4 py-2.5 bg-[#FAF7F0] border-t border-[#E3DCCB]">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onNavigateStockLevels?.();
                    }}
                    className="w-full py-1.5 text-xs font-bold text-[#D9541E] hover:text-[#111111] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>View all {lowStockData.count} in Stock Levels</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
