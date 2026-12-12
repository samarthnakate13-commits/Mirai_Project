import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, Check, Loader2 } from 'lucide-react';

export const MiraiSelect = ({
  value,
  onChange,
  options = [],
  placeholder = 'Select option...',
  leadingIcon = null,
  name,
  disabled = false,
  variant = 'field', // 'field' | 'pill'
  className = '',
  loading = false,
  required = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [popoverCoords, setPopoverCoords] = useState({ top: 0, left: 0, width: 170, flipsUp: false });

  const triggerRef = useRef(null);
  const popoverRef = useRef(null);

  // Normalize options: allow either primitives or { value, label, icon? }
  const normalizedOptions = options.map((opt) => {
    if (typeof opt === 'object' && opt !== null) {
      return {
        value: opt.value,
        label: opt.label ?? String(opt.value),
        icon: opt.icon ?? null,
      };
    }
    return {
      value: opt,
      label: String(opt),
      icon: null,
    };
  });

  // Value matcher (handles strings, numbers, floats like 3 vs "3.0")
  const isMatch = (val1, val2) => {
    if (val1 === val2) return true;
    if (String(val1).toLowerCase() === String(val2).toLowerCase()) return true;
    const n1 = parseFloat(val1);
    const n2 = parseFloat(val2);
    if (!isNaN(n1) && !isNaN(n2) && n1 === n2) return true;
    return false;
  };

  // Find active option
  const selectedOption = normalizedOptions.find((opt) => isMatch(opt.value, value));

  // Update popover coordinates
  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popoverHeight = Math.min(normalizedOptions.length * 48 + 16, 280);
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;

    const flipsUp = spaceBelow < popoverHeight + 12 && spaceAbove > spaceBelow;
    const popoverWidth = Math.max(rect.width, 170);

    // Keep within viewport horizontally
    let left = rect.left;
    if (left + popoverWidth > window.innerWidth - 12) {
      left = window.innerWidth - popoverWidth - 12;
    }
    if (left < 12) left = 12;

    setPopoverCoords({
      top: flipsUp ? rect.top - popoverHeight - 6 : rect.bottom + 6,
      left,
      width: popoverWidth,
      flipsUp,
    });
  }, [normalizedOptions.length]);

  // Open / Close handlers
  const openMenu = () => {
    if (disabled || loading) return;
    updatePosition();
    setIsOpen(true);
    const currIdx = normalizedOptions.findIndex((opt) => isMatch(opt.value, value));
    setFocusedIndex(currIdx >= 0 ? currIdx : 0);
  };

  const closeMenu = () => {
    setIsOpen(false);
    setFocusedIndex(-1);
  };

  const toggleMenu = () => {
    if (isOpen) closeMenu();
    else openMenu();
  };

  // Select an option
  const handleSelect = (opt) => {
    if (disabled) return;
    if (onChange) {
      onChange({
        target: {
          name: name || '',
          value: opt.value,
        },
      });
    }
    closeMenu();
    if (triggerRef.current) triggerRef.current.focus();
  };

  // Handle outside click & scroll
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e) => {
      if (
        triggerRef.current &&
        !triggerRef.current.contains(e.target) &&
        popoverRef.current &&
        !popoverRef.current.contains(e.target)
      ) {
        closeMenu();
      }
    };

    const handleScrollOrResize = () => {
      updatePosition();
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen, updatePosition]);

  // Keyboard navigation
  const handleKeyDown = (e) => {
    if (disabled || loading) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev + 1) % normalizedOptions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev - 1 + normalizedOptions.length) % normalizedOptions.length);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (focusedIndex >= 0 && focusedIndex < normalizedOptions.length) {
        handleSelect(normalizedOptions[focusedIndex]);
      }
    }
  };

  // Render Pill Variant (Order History / Status chips)
  if (variant === 'pill') {
    const s = String(value || '').toLowerCase();
    let pillStyle = 'bg-[rgba(217,84,30,0.12)] border-[rgba(217,84,30,0.25)] text-[#D9541E]';
    let chevronColor = '#D9541E';

    if (s === 'delivered') {
      pillStyle = 'bg-[#111111] text-white border-transparent';
      chevronColor = '#FFFFFF';
    } else if (s === 'cancelled') {
      pillStyle = 'bg-[#FAF7F0] border-[#E3DCCB] text-[#6B665C] opacity-75';
      chevronColor = '#6B665C';
    }

    return (
      <div className={`relative inline-block ${className}`}>
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled || s === 'cancelled'}
          onClick={toggleMenu}
          onKeyDown={handleKeyDown}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          className={`h-[40px] rounded-full text-[12.5px] font-semibold flex items-center gap-2 pl-3.5 pr-9 font-ui transition-all relative border focus:outline-none ${
            isOpen ? 'ring-2 ring-[#D9541E]/40 border-[#D9541E]' : ''
          } ${disabled || s === 'cancelled' ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:opacity-95'} ${pillStyle}`}
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            selectedOption?.icon || leadingIcon
          )}

          <span className="truncate">{selectedOption?.label || placeholder}</span>

          {/* Chevron inside pill on the right */}
          <ChevronDown
            className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 transition-transform duration-200 pointer-events-none"
            style={{
              color: chevronColor,
              transform: isOpen ? 'translateY(-50%) rotate(180deg)' : 'translateY(-50%) rotate(0deg)',
            }}
          />
        </button>

        {/* Portal Popover */}
        {isOpen &&
          createPortal(
            <div
              ref={popoverRef}
              style={{
                position: 'fixed',
                top: `${popoverCoords.top}px`,
                left: `${popoverCoords.left}px`,
                width: `${popoverCoords.width}px`,
                zIndex: 99999,
              }}
              role="listbox"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.97, y: popoverCoords.flipsUp ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.15, ease: 'easeOut' }}
                className="bg-white rounded-[14px] border border-[#E3DCCB] shadow-[0_16px_48px_rgba(17,17,17,0.14)] p-1.5 max-h-[280px] overflow-y-auto"
              >
                {normalizedOptions.map((opt, idx) => {
                  const isSelected = isMatch(opt.value, value);
                  const isFocused = idx === focusedIndex;
                  return (
                    <div
                      key={String(opt.value)}
                      onClick={() => handleSelect(opt)}
                      onMouseEnter={() => setFocusedIndex(idx)}
                      role="option"
                      aria-selected={isSelected}
                      className={`h-[42px] px-3.5 rounded-[10px] text-[13.5px] font-ui flex items-center justify-between cursor-pointer transition-colors ${
                        isFocused || isSelected ? 'bg-[#F3EEE3]' : 'hover:bg-[#F3EEE3]'
                      } ${isSelected ? 'font-bold text-[#111111]' : 'font-medium text-[#111111]'}`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                        <span className="truncate">{opt.label}</span>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-[#D9541E] shrink-0 ml-2" />}
                    </div>
                  );
                })}
              </motion.div>
            </div>,
            document.body
          )}
      </div>
    );
  }

  // Render Field Variant (Forms, Modals, Billing Settings)
  return (
    <div className={`relative w-full ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={toggleMenu}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`w-full h-[52px] rounded-[14px] border bg-[#FAF7F0] text-[15px] lg:text-[16px] text-[#111111] font-ui flex items-center justify-between transition-all relative focus:outline-none ${
          leadingIcon ? 'pl-11' : 'pl-4'
        } pr-12 ${
          isOpen
            ? 'border-[#D9541E] ring-[3px] ring-[rgba(217,84,30,0.20)]'
            : 'border-[#E3DCCB] hover:border-[#111111]/30'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        {/* Leading Icon */}
        {leadingIcon && (
          <div className="absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none text-[#6B665C]">
            {leadingIcon}
          </div>
        )}

        {/* Selected Label */}
        <span className={`truncate ${!selectedOption ? 'text-[#6B665C]/60' : 'text-[#111111] font-medium'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>

        {/* Custom Chevron Indicator */}
        <ChevronDown
          className="w-[18px] h-[18px] absolute right-4 top-1/2 -translate-y-1/2 text-[#6B665C] transition-transform duration-200 pointer-events-none"
          style={{
            transform: isOpen ? 'translateY(-50%) rotate(180deg)' : 'translateY(-50%) rotate(0deg)',
          }}
        />
      </button>

      {/* Hidden input for HTML form validation if required */}
      {required && (
        <input
          tabIndex={-1}
          autoComplete="off"
          style={{ opacity: 0, width: 0, height: 0, position: 'absolute' }}
          value={value || ''}
          onChange={() => {}}
          required={required}
        />
      )}

      {/* Popover Menu via React Portal */}
      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: `${popoverCoords.top}px`,
              left: `${popoverCoords.left}px`,
              width: `${popoverCoords.width}px`,
              zIndex: 99999,
            }}
            role="listbox"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: popoverCoords.flipsUp ? 4 : -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
              className="bg-white rounded-[14px] border border-[#E3DCCB] shadow-[0_16px_48px_rgba(17,17,17,0.14)] p-1.5 max-h-[280px] overflow-y-auto"
            >
              {normalizedOptions.map((opt, idx) => {
                const isSelected = isMatch(opt.value, value);
                const isFocused = idx === focusedIndex;
                return (
                  <div
                    key={String(opt.value)}
                    onClick={() => handleSelect(opt)}
                    onMouseEnter={() => setFocusedIndex(idx)}
                    role="option"
                    aria-selected={isSelected}
                    className={`h-[44px] px-3.5 rounded-[10px] text-[15px] font-ui flex items-center justify-between cursor-pointer transition-colors ${
                      isFocused || isSelected ? 'bg-[#F3EEE3]' : 'hover:bg-[#F3EEE3]'
                    } ${isSelected ? 'font-bold text-[#111111]' : 'text-[#111111]'}`}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                      <span className="truncate">{opt.label}</span>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-[#D9541E] shrink-0 ml-2" />}
                  </div>
                );
              })}
            </motion.div>
          </div>,
          document.body
        )}
    </div>
  );
};
