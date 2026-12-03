import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, ShoppingCart, Trash2, Plus, Minus, User, Phone, MapPin, CreditCard, Star, Loader2, History, FilePlus, AlertCircle, FileText, Check, Sparkles } from 'lucide-react';
import { apiCall, API_BASE_URL } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { OrderHistoryView } from './OrderHistoryView';
import { MiraiSelect } from './MiraiSelect';

// Animated Counter component using requestAnimationFrame for currency tweening
const AnimatedCurrency = ({ value, className = '' }) => {
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    let startTimestamp = null;
    const startValue = displayValue;
    const endValue = Number(value) || 0;
    const duration = 450;

    if (startValue === endValue) return;

    const step = (timestamp) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      const current = startValue + (endValue - startValue) * progress;
      setDisplayValue(current);
      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        setDisplayValue(endValue);
      }
    };

    const animId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(animId);
  }, [value]);

  return (
    <span className={className}>
      ₹{Number(displayValue).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
    </span>
  );
};

export const BillingView = ({ onToast }) => {
  const { user } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState('new_bill'); // 'new_bill' | 'order_history'

  // Products loaded from backend
  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(false);

  // Search & Auto-complete state
  const [productSearch, setProductSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef(null);

  // Bill items state
  const [billItems, setBillItems] = useState([]);

  // Customer Details state
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerCity, setCustomerCity] = useState('');
  const [customerState, setCustomerState] = useState('');
  const [isExistingCustomer, setIsExistingCustomer] = useState(false);
  const [checkingCustomer, setCheckingCustomer] = useState(false);

  // Payment & Rating & Status state
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [reviewScore, setReviewScore] = useState(5.0);
  const [discount, setDiscount] = useState(0);
  const [orderStatus, setOrderStatus] = useState('Processing');

  // Checkout submission loading
  const [submittingBill, setSubmittingBill] = useState(false);
  const [billSuccessModal, setBillSuccessModal] = useState(null);

  // Customer field validation state
  const [customerTouched, setCustomerTouched] = useState({ name: false, phone: false });
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const normalizePhone = (raw) => {
    let s = (raw || '').replace(/\s+/g, '');
    if (s.startsWith('+91')) s = s.slice(3);
    return s;
  };

  const validateCustomerName = (raw) => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return 'Enter the customer name';
    if (trimmed.length < 2) return 'Name must be at least 2 characters';
    if (!/^[A-Za-z .-]+$/.test(trimmed)) {
      return 'Use letters, spaces, dot (.) or hyphen (-) only';
    }
    return '';
  };

  const validateCustomerPhone = (raw) => {
    const cleaned = normalizePhone(raw);
    if (!cleaned) return 'Enter the customer phone number';
    if (!/^[6-9]\d{9}$/.test(cleaned)) {
      return 'Enter a valid 10-digit mobile number (starts with 6-9)';
    }
    return '';
  };

  const nameError = validateCustomerName(customerName);
  const phoneError = validateCustomerPhone(customerPhone);
  const isCustomerValid = !nameError && !phoneError;

  // Fetch product inventory for POS
  const loadProducts = async () => {
    setLoadingProducts(true);
    try {
      const data = await apiCall('/products/');
      setProducts(data || []);
    } catch (err) {
      console.error('Failed to load products for billing', err);
    } finally {
      setLoadingProducts(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Customer lookup by phone number
  const handlePhoneBlurOrSearch = async (phoneVal) => {
    const cleanPhone = phoneVal.trim();
    if (!cleanPhone || cleanPhone.length < 5) {
      setIsExistingCustomer(false);
      return;
    }

    setCheckingCustomer(true);
    try {
      const res = await apiCall(`/customers/phone/${encodeURIComponent(cleanPhone)}`);
      if (res && res.length > 0) {
        const latest = res[res.length - 1];
        setCustomerName(latest.customer_name || '');
        setCustomerCity(latest.customer_city || '');
        setCustomerState(latest.customer_state || '');
        setIsExistingCustomer(true);
      } else {
        setIsExistingCustomer(false);
      }
    } catch (_err) {
      setIsExistingCustomer(false);
    } finally {
      setCheckingCustomer(false);
    }
  };

  // Filter products by search term
  const searchMatches = products.filter((p) => {
    if (!productSearch.trim()) return false;
    const q = productSearch.toLowerCase();
    return (
      (p.product_id && p.product_id.toLowerCase().includes(q)) ||
      (p.product_name && p.product_name.toLowerCase().includes(q)) ||
      (p.category && p.category.toLowerCase().includes(q))
    );
  });

  // Add product to bill
  const handleAddProductToBill = (prod) => {
    if (prod.current_stock <= 0) {
      onToast(`"${prod.product_name}" is out of stock!`, 'warning');
      return;
    }

    setBillItems((prev) => {
      const existingIndex = prev.findIndex((item) => item.product_id === prod.product_id);
      if (existingIndex > -1) {
        const updated = [...prev];
        const currentQty = updated[existingIndex].quantity;
        if (currentQty + 1 > prod.current_stock) {
          onToast(`Cannot add more than available stock (${prod.current_stock}).`, 'warning');
          return prev;
        }
        updated[existingIndex].quantity = currentQty + 1;
        return updated;
      } else {
        return [
          ...prev,
          {
            product_id: prod.product_id,
            product_name: prod.product_name,
            category: prod.category || 'General',
            selling_price: prod.selling_price || 0,
            quantity: 1,
            max_stock: prod.current_stock || 0,
            reorder_level: prod.reorder_level ?? 10,
          },
        ];
      }
    });

    setProductSearch('');
    setShowDropdown(false);
  };

  // Update line item quantity
  const handleQuantityChange = (productId, newQty) => {
    setBillItems((prev) =>
      prev.map((item) => {
        if (item.product_id === productId) {
          const qty = Math.max(1, Math.min(newQty, item.max_stock));
          return { ...item, quantity: qty };
        }
        return item;
      })
    );
  };

  // Remove line item
  const handleRemoveItem = (productId) => {
    setBillItems((prev) => prev.filter((item) => item.product_id !== productId));
  };

  const handleClearBill = () => {
    setBillItems([]);
    setCustomerPhone('');
    setCustomerName('');
    setCustomerCity('');
    setCustomerState('');
    setIsExistingCustomer(false);
    setCustomerTouched({ name: false, phone: false });
    setSubmitAttempted(false);
    setProductSearch('');
    setDiscount(0);
  };

  // Calculate bill total amount
  const calculateSubtotal = () => {
    return billItems.reduce((sum, item) => sum + item.selling_price * item.quantity, 0);
  };

  const calculateTotalAmount = () => {
    const subtotal = calculateSubtotal();
    const disc = parseFloat(discount) || 0;
    return Math.max(0, subtotal - disc);
  };

  // Submit & Generate Bill
  const handleGenerateBill = async () => {
    setSubmitAttempted(true);

    if (billItems.length === 0) {
      onToast('Please add at least one product to generate a bill.', 'warning');
      return;
    }

    if (!isCustomerValid) {
      return;
    }

    for (const item of billItems) {
      if (item.quantity > item.max_stock) {
        onToast(`Quantity for ${item.product_name} exceeds current stock (${item.max_stock}).`, 'error');
        return;
      }
    }

    setSubmittingBill(true);

    try {
      const payload = {
        customer_name: customerName.trim(),
        customer_phone: normalizePhone(customerPhone),
        customer_city: customerCity.trim() || undefined,
        customer_state: customerState.trim() || undefined,
        items: billItems.map((item) => ({
          product_id: item.product_id,
          product_count: item.quantity,
          product_categories: item.category || 'General',
        })),
        total_freight: 0.0,
        discount: parseFloat(discount) || 0.0,
        payment_value: calculateTotalAmount(),
        payment_type: paymentMethod,
        review_score: parseFloat(reviewScore) || 5.0,
      };

      const createdRows = await apiCall('/billing/', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const orderId = createdRows?.[0]?.order_id;
      const warnings = Array.isArray(createdRows)
        ? createdRows[0]?.low_stock_warnings || []
        : createdRows?.low_stock_warnings || [];

      if (warnings.length > 0) {
        const names = warnings.map((w) => w.product_name).join(', ');
        onToast(`Low stock after this sale: ${names}`, 'warning');
      }

      if (orderStatus !== 'Processing' && orderId) {
        try {
          await apiCall(`/billing/${orderId}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ order_status: orderStatus.toLowerCase() }),
          });
        } catch (statusErr) {
          console.error(`Failed to set status for ${orderId}`, statusErr);
          onToast(`Order ${orderId} created, but status update failed.`, 'warning');
        }
      }

      const totalAmount = calculateTotalAmount();

      setBillSuccessModal({
        orderId: orderId || 'ORD',
        itemCount: billItems.length,
        totalAmount,
        customerName: customerName.trim(),
        paymentMethod,
      });

      onToast(`Bill generated successfully! Order #${orderId}`, 'success');

      handleClearBill();
      loadProducts();
    } catch (err) {
      onToast(err.message || 'Failed to generate bill.', 'error');
    } finally {
      setSubmittingBill(false);
    }
  };

  const subtotal = calculateSubtotal();
  const totalAmount = calculateTotalAmount();
  const discountVal = parseFloat(discount) || 0;

  return (
    <div className="space-y-7">
      {/* Header & Sub-Navigation Tabs */}
      <motion.div
        initial={{ opacity: 0, y: -14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div>
          <h1 className="text-[38px] lg:text-[44px] font-heading font-extrabold text-[#111111] tracking-[-0.025em] leading-[1.05]">
            Billing System / POS
          </h1>
          <p className="text-[16px] text-[#6B665C] mt-1.5 font-ui">
            Quick checkout, customer registration, and live order processing
          </p>
        </div>

        {/* Mirai Segmented Sub-Tabs: Container #E9E2D3, Selected Ink Pill */}
        <div className="p-1 bg-[#E9E2D3] rounded-full flex items-center shadow-inner self-start sm:self-auto">
          <button
            onClick={() => setActiveSubTab('new_bill')}
            className={`relative px-6 py-2.5 rounded-full text-[14px] font-semibold transition-colors flex items-center gap-2 font-ui ${
              activeSubTab === 'new_bill' ? 'text-white' : 'text-[#6B665C] hover:text-[#111111]'
            }`}
          >
            {activeSubTab === 'new_bill' && (
              <motion.div
                layoutId="cashier-billing-subtab"
                className="absolute inset-0 bg-[#111111] rounded-full shadow-[0_2px_8px_rgba(17,17,17,0.16)]"
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              />
            )}
            <FilePlus
              className="w-4 h-4 relative z-10"
              style={{ color: activeSubTab === 'new_bill' ? '#D9541E' : '#6B665C' }}
            />
            <span className="relative z-10">New Bill</span>
          </button>

          <button
            onClick={() => setActiveSubTab('order_history')}
            className={`relative px-6 py-2.5 rounded-full text-[14px] font-semibold transition-colors flex items-center gap-2 font-ui ${
              activeSubTab === 'order_history' ? 'text-white' : 'text-[#6B665C] hover:text-[#111111]'
            }`}
          >
            {activeSubTab === 'order_history' && (
              <motion.div
                layoutId="cashier-billing-subtab"
                className="absolute inset-0 bg-[#111111] rounded-full shadow-[0_2px_8px_rgba(17,17,17,0.16)]"
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              />
            )}
            <History
              className="w-4 h-4 relative z-10"
              style={{ color: activeSubTab === 'order_history' ? '#D9541E' : '#6B665C' }}
            />
            <span className="relative z-10">Order History</span>
          </button>
        </div>
      </motion.div>

      {/* Main Tab Content */}
      <AnimatePresence mode="wait">
        {activeSubTab === 'order_history' ? (
          <motion.div
            key="order_history"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <OrderHistoryView onToast={onToast} />
          </motion.div>
        ) : (
          <motion.div
            key="new_bill"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-7"
          >
            {/* Left 8 Columns: Search, Bill Items, Customer, Payment */}
            <div className="lg:col-span-8 space-y-7">
              {/* Card 1: Search & Add Products (Card Stagger 1) */}
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-[0_12px_40px_rgba(17,17,17,0.06)] p-6 lg:p-7 relative"
              >
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-9 h-9 rounded-full bg-[rgba(217,84,30,0.12)] text-[#D9541E] flex items-center justify-center">
                    <Search className="w-4 h-4 stroke-[2.5]" />
                  </div>
                  <div>
                    <h2 className="text-[18px] font-heading font-extrabold text-[#111111]">
                      Search & Add Products
                    </h2>
                    <p className="text-[13px] text-[#6B665C] font-ui">
                      Type product name, barcode ID, or category to add to current bill
                    </p>
                  </div>
                </div>

                <div className="relative" ref={dropdownRef}>
                  <input
                    type="text"
                    placeholder="Search by Product Name, ID, or Category..."
                    value={productSearch}
                    onFocus={() => {
                      setSearchFocused(true);
                      setShowDropdown(true);
                    }}
                    onBlur={() => setSearchFocused(false)}
                    onChange={(e) => {
                      setProductSearch(e.target.value);
                      setShowDropdown(true);
                    }}
                    className="w-full h-[54px] pl-12 pr-5 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] placeholder:text-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui"
                  />
                  <Search
                    className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 transition-colors pointer-events-none"
                    style={{ color: searchFocused ? '#D9541E' : '#6B665C' }}
                  />

                  {/* Dropdown Menu */}
                  {showDropdown && productSearch.trim().length > 0 && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="absolute left-0 right-0 top-full mt-2 bg-white border border-[#E3DCCB] rounded-[18px] shadow-[0_16px_48px_rgba(17,17,17,0.12)] z-30 max-h-72 overflow-y-auto divide-y divide-[#EFE9DA]"
                    >
                      {searchMatches.length === 0 ? (
                        <div className="p-4 text-center text-[13px] text-[#6B665C] font-ui">
                          No matching products found in inventory catalog.
                        </div>
                      ) : (
                        searchMatches.map((prod) => (
                          <div
                            key={prod.product_id}
                            onClick={() => handleAddProductToBill(prod)}
                            className="p-3.5 hover:bg-[#FAF7F0] cursor-pointer flex items-center justify-between transition-colors font-ui"
                          >
                            <div className="flex flex-col">
                              <span className="text-[14.5px] font-semibold text-[#111111]">
                                {prod.product_name}
                              </span>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[12px] font-medium text-[#6B665C]">
                                  {prod.product_id}
                                </span>
                                <span className="text-[12px] text-[#6B665C]">|</span>
                                <span className="text-[12px] font-medium text-[#6B665C]">
                                  {prod.category}
                                </span>
                              </div>
                            </div>

                            <div className="text-right">
                              <div className="text-[15px] font-bold text-[#111111] tabular-nums">
                                ₹{Number(prod.selling_price || 0).toFixed(2)}
                              </div>
                              <span
                                className={`text-[11.5px] font-semibold ${
                                  prod.current_stock <= 0
                                    ? 'text-[#D9541E]'
                                    : prod.current_stock < 5
                                    ? 'text-[#D9541E]'
                                    : 'text-[#6B665C]'
                                }`}
                              >
                                {prod.current_stock <= 0 ? 'Out of Stock' : `${prod.current_stock} in stock`}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </motion.div>
                  )}
                </div>
              </motion.div>

              {/* Card 2: Bill Items Cart (Card Stagger 2) */}
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-[0_12px_40px_rgba(17,17,17,0.06)] p-6 lg:p-7"
              >
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[rgba(217,84,30,0.12)] text-[#D9541E] flex items-center justify-center">
                      <ShoppingCart className="w-4 h-4 stroke-[2.5]" />
                    </div>
                    <div>
                      <h2 className="text-[18px] font-heading font-extrabold text-[#111111]">
                        Bill Items
                      </h2>
                      <p className="text-[13px] text-[#6B665C] font-ui">
                        Products added to the current customer checkout order
                      </p>
                    </div>
                  </div>

                  {billItems.length > 0 && (
                    <button
                      onClick={handleClearBill}
                      className="text-[13px] font-semibold text-[#6B665C] hover:text-[#D9541E] transition-colors font-ui"
                    >
                      Clear All
                    </button>
                  )}
                </div>

                {billItems.length === 0 ? (
                  /* Empty Bill State with gentle floating loop */
                  <div className="py-16 text-center space-y-3">
                    <motion.div
                      animate={{ y: [-4, 4, -4] }}
                      transition={{ duration: 3.5, repeat: Infinity, ease: 'easeInOut' }}
                      className="w-16 h-16 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] text-[#111111] flex items-center justify-center mx-auto"
                    >
                      <ShoppingCart className="w-7 h-7 stroke-[1.8]" />
                    </motion.div>
                    <h3 className="text-[16px] font-heading font-extrabold text-[#111111]">
                      Your bill cart is empty
                    </h3>
                    <p className="text-[14px] text-[#6B665C] max-w-xs mx-auto font-ui">
                      Search and select items from above to build this checkout ticket.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#EFE9DA]">
                    <AnimatePresence>
                      {billItems.map((item) => (
                        <motion.div
                          key={item.product_id}
                          layout
                          initial={{ opacity: 0, x: -14 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: 14 }}
                          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                          className="py-4 flex items-center justify-between gap-4 font-ui"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-[15px] font-semibold text-[#111111] truncate">
                                {item.product_name}
                              </h4>
                              {item.max_stock <= (item.reorder_level ?? 10) && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[rgba(217,84,30,0.12)] border border-[rgba(217,84,30,0.25)] text-[#D9541E] text-[11px] font-bold whitespace-nowrap">
                                  Only {item.max_stock} left
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-[12.5px] text-[#6B665C]">
                              <span className="tabular-nums">₹{Number(item.selling_price).toFixed(2)} each</span>
                              <span>•</span>
                              <span>{item.category}</span>
                            </div>
                          </div>

                          {/* Quantity Selector: Minus & Plus */}
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleQuantityChange(item.product_id, item.quantity - 1)}
                              className="w-8 h-8 rounded-full border border-[#E3DCCB] bg-[#FAF7F0] text-[#111111] hover:bg-[#111111] hover:text-white flex items-center justify-center transition-colors"
                              title="Decrease Quantity"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>

                            <span className="w-9 text-center font-bold text-[14.5px] text-[#111111] tabular-nums">
                              {item.quantity}
                            </span>

                            <button
                              onClick={() => handleQuantityChange(item.product_id, item.quantity + 1)}
                              disabled={item.quantity >= item.max_stock}
                              className="w-8 h-8 rounded-full border border-[#E3DCCB] bg-[#FAF7F0] text-[#111111] hover:bg-[#111111] hover:text-white flex items-center justify-center transition-colors disabled:opacity-40"
                              title="Increase Quantity"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* Line Total with subtle scale pulse */}
                          <motion.div
                            key={item.quantity}
                            initial={{ scale: 1.08 }}
                            animate={{ scale: 1 }}
                            transition={{ duration: 0.25 }}
                            className="w-24 text-right font-bold text-[16px] text-[#111111] tabular-nums"
                          >
                            ₹{(item.selling_price * item.quantity).toFixed(2)}
                          </motion.div>

                          {/* Remove button */}
                          <button
                            onClick={() => handleRemoveItem(item.product_id)}
                            className="p-2 text-[#6B665C] hover:text-[#D9541E] transition-colors rounded-full"
                            title="Remove item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </motion.div>

              {/* Card 3: Customer Details (Card Stagger 3) */}
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-[0_12px_40px_rgba(17,17,17,0.06)] p-6 lg:p-7"
              >
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[rgba(217,84,30,0.12)] text-[#D9541E] flex items-center justify-center">
                      <User className="w-4 h-4 stroke-[2.5]" />
                    </div>
                    <div>
                      <h2 className="text-[18px] font-heading font-extrabold text-[#111111]">
                        Customer Details
                      </h2>
                      <p className="text-[13px] text-[#6B665C] font-ui">
                        Enter phone number to auto-fill returning customer details
                      </p>
                    </div>
                  </div>

                  {isExistingCustomer && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FAF7F0] border border-[#111111] text-[#111111] text-[12px] font-semibold">
                      <Check className="w-3.5 h-3.5" />
                      <span>Existing Customer</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Phone Number */}
                  <div>
                    <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                      PHONE NUMBER <span className="text-[#D9541E]">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="e.g. 9876543210"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        onBlur={(e) => {
                          setCustomerTouched((prev) => ({ ...prev, phone: true }));
                          handlePhoneBlurOrSearch(normalizePhone(e.target.value));
                        }}
                        className={`w-full h-[52px] pl-11 pr-4 bg-[#FAF7F0] border rounded-[14px] text-[15px] text-[#111111] placeholder:text-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui ${
                          (customerTouched.phone || submitAttempted) && phoneError
                            ? 'border-[#D9541E]'
                            : 'border-[#E3DCCB]'
                        }`}
                      />
                      <Phone className="w-4 h-4 text-[#6B665C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                      {checkingCustomer && (
                        <Loader2 className="w-4 h-4 text-[#D9541E] animate-spin absolute right-4 top-1/2 -translate-y-1/2" />
                      )}
                    </div>
                    {(customerTouched.phone || submitAttempted) && phoneError && (
                      <p className="mt-1.5 text-[12px] font-semibold text-[#D9541E] font-ui">
                        {phoneError}
                      </p>
                    )}
                  </div>

                  {/* Customer Name */}
                  <div>
                    <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                      CUSTOMER NAME <span className="text-[#D9541E]">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Rahul Sharma"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      onBlur={() => setCustomerTouched((prev) => ({ ...prev, name: true }))}
                      className={`w-full h-[52px] px-4 bg-[#FAF7F0] border rounded-[14px] text-[15px] text-[#111111] placeholder:text-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui ${
                        (customerTouched.name || submitAttempted) && nameError
                          ? 'border-[#D9541E]'
                          : 'border-[#E3DCCB]'
                      }`}
                    />
                    {(customerTouched.name || submitAttempted) && nameError && (
                      <p className="mt-1.5 text-[12px] font-semibold text-[#D9541E] font-ui">
                        {nameError}
                      </p>
                    )}
                  </div>

                  {/* Customer City */}
                  <div>
                    <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                      CITY
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Mumbai"
                      value={customerCity}
                      onChange={(e) => setCustomerCity(e.target.value)}
                      className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] placeholder:text-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui"
                    />
                  </div>

                  {/* Customer State */}
                  <div>
                    <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                      STATE
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Maharashtra"
                      value={customerState}
                      onChange={(e) => setCustomerState(e.target.value)}
                      className="w-full h-[52px] px-4 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] text-[15px] text-[#111111] placeholder:text-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-[3px] focus:ring-[rgba(217,84,30,0.20)] transition-all font-ui"
                    />
                  </div>
                </div>
              </motion.div>

              {/* Card 4: Payment & Order Settings (Card Stagger 4) */}
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.32, ease: [0.22, 1, 0.36, 1] }}
                className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-[0_12px_40px_rgba(17,17,17,0.06)] p-6 lg:p-7"
              >
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-9 h-9 rounded-full bg-[rgba(217,84,30,0.12)] text-[#D9541E] flex items-center justify-center">
                    <CreditCard className="w-4 h-4 stroke-[2.5]" />
                  </div>
                  <div>
                    <h2 className="text-[18px] font-heading font-extrabold text-[#111111]">
                      Payment & Order Settings
                    </h2>
                    <p className="text-[13px] text-[#6B665C] font-ui">
                      Payment method, customer rating, discount, and dispatch status
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Payment Method */}
                  <div>
                    <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                      PAYMENT METHOD
                    </label>
                    <MiraiSelect
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      options={[
                        { value: 'UPI', label: 'UPI / QR Code' },
                        { value: 'credit_card', label: 'Credit Card' },
                        { value: 'debit_card', label: 'Debit Card' },
                        { value: 'boleto', label: 'Cash / Voucher' },
                        { value: 'voucher', label: 'Store Credit' },
                      ]}
                    />
                  </div>

                  {/* Review Score */}
                  <div>
                    <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                      FEEDBACK RATING
                    </label>
                    <MiraiSelect
                      value={reviewScore}
                      onChange={(e) => setReviewScore(parseFloat(e.target.value))}
                      leadingIcon={<Star className="w-5 h-5 text-[#D9541E] fill-[#D9541E] shrink-0" />}
                      options={[
                        { value: 5.0, label: '5.0 - Excellent' },
                        { value: 4.0, label: '4.0 - Good' },
                        { value: 3.0, label: '3.0 - Average' },
                        { value: 2.0, label: '2.0 - Below Avg' },
                        { value: 1.0, label: '1.0 - Poor' },
                      ]}
                    />
                  </div>

                  {/* Order Status */}
                  <div>
                    <label className="block text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1.5">
                      ORDER STATUS
                    </label>
                    <MiraiSelect
                      value={orderStatus}
                      onChange={(e) => setOrderStatus(e.target.value)}
                      options={[
                        { value: 'Processing', label: 'Processing' },
                        { value: 'Shipped', label: 'Shipped' },
                        { value: 'Delivered', label: 'Delivered' },
                      ]}
                    />
                  </div>
                </div>
              </motion.div>
            </div>

            {/* Right 4 Columns: Sticky Order Summary Card */}
            <div className="lg:col-span-4">
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-[0_12px_40px_rgba(17,17,17,0.06)] p-6 lg:p-7 sticky top-6 space-y-6"
              >
                <div className="flex items-center justify-between pb-4 border-b border-[#E3DCCB]">
                  <h2 className="text-[20px] font-heading font-extrabold text-[#111111]">
                    Order Summary
                  </h2>
                  <span className="w-7 h-7 rounded-full bg-[#D9541E] text-white text-[12.5px] font-bold flex items-center justify-center font-heading">
                    {billItems.reduce((acc, i) => acc + i.quantity, 0)}
                  </span>
                </div>

                {/* Subtotal / Discount / Taxes Breakdown */}
                <div className="space-y-3.5 text-[15px] font-ui">
                  <div className="flex justify-between text-[#6B665C]">
                    <span>Cart Subtotal</span>
                    <AnimatedCurrency value={subtotal} className="font-semibold text-[#111111]" />
                  </div>

                  {/* Discount Input & Amount */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[#6B665C]">
                      <span>Discount (₹)</span>
                      <span className="font-semibold text-[#D9541E]">
                        - ₹{Number(discountVal).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      placeholder="Enter discount amount..."
                      value={discount || ''}
                      onChange={(e) => setDiscount(e.target.value)}
                      className="w-full h-[46px] px-3.5 bg-[#FAF7F0] border border-[#E3DCCB] rounded-[12px] text-[14px] text-[#111111] focus:outline-none focus:border-[#D9541E] focus:ring-2 focus:ring-[rgba(217,84,30,0.20)]"
                    />
                  </div>

                  <div className="flex justify-between text-[#6B665C]">
                    <span>Taxes & Freight</span>
                    <span className="font-medium text-[#111111]">Included</span>
                  </div>
                </div>

                {/* Total Amount in Instrument Serif 40px with orange ₹ */}
                <div className="pt-4 border-t border-[#E3DCCB]">
                  <div className="text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] mb-1 font-ui">
                    TOTAL AMOUNT
                  </div>
                  <div className="text-[40px] font-serif font-normal text-[#111111] leading-none tracking-tight">
                    <span className="text-[#D9541E] mr-1">₹</span>
                    {Number(totalAmount).toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="space-y-3 pt-2">
                  <motion.button
                    onClick={handleGenerateBill}
                    disabled={submittingBill || billItems.length === 0 || !isCustomerValid}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    className="w-full h-[52px] rounded-full bg-[#D9541E] hover:bg-[#BF4615] text-white font-bold text-[15.5px] flex items-center justify-center gap-2 shadow-[0_4px_16px_rgba(217,84,30,0.25)] disabled:opacity-40 disabled:cursor-not-allowed transition-all font-ui"
                  >
                    {submittingBill ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <FilePlus className="w-5 h-5" />
                    )}
                    <span>Generate Bill</span>
                  </motion.button>

                  <button
                    onClick={handleClearBill}
                    disabled={billItems.length === 0}
                    className="w-full h-[48px] rounded-full border border-[#111111] bg-white text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] font-semibold text-[14px] transition-colors disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-[#111111]"
                  >
                    Clear Bill
                  </button>
                </div>
              </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bill Success Modal */}
      <AnimatePresence>
        {billSuccessModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111111]/45">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-md bg-white border border-[#E3DCCB] rounded-[24px] p-7 shadow-[0_20px_60px_rgba(17,17,17,0.14)] space-y-5 text-center"
            >
              <div className="w-14 h-14 rounded-full bg-[rgba(217,84,30,0.12)] text-[#D9541E] flex items-center justify-center mx-auto">
                <Check className="w-8 h-8 stroke-[3]" />
              </div>

              <div>
                <h3 className="text-[22px] font-heading font-extrabold text-[#111111]">
                  Bill Generated!
                </h3>
                <p className="text-[14px] text-[#6B665C] mt-1 font-ui">
                  Order <span className="font-bold text-[#111111]">#{billSuccessModal.orderId}</span> has been created successfully.
                </p>
              </div>

              <div className="bg-[#FAF7F0] border border-[#E3DCCB] rounded-[16px] p-4 space-y-2 text-[14px] font-ui text-left">
                <div className="flex justify-between">
                  <span className="text-[#6B665C]">Customer:</span>
                  <span className="font-semibold text-[#111111]">{billSuccessModal.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B665C]">Items Count:</span>
                  <span className="font-semibold text-[#111111]">{billSuccessModal.itemCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B665C]">Payment Mode:</span>
                  <span className="font-semibold text-[#111111] uppercase">{billSuccessModal.paymentMethod}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E3DCCB]">
                  <span className="font-bold text-[#111111]">Total Paid:</span>
                  <span className="font-serif text-[24px] text-[#D9541E] font-normal leading-none">
                    ₹{Number(billSuccessModal.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 pt-2">
                <button
                  onClick={() => {
                    const bName = user?.business_name || '';
                    const bPhone = user?.phone_number || '';
                    const invoiceUrl = `${API_BASE_URL}/billing/${billSuccessModal.orderId}/invoice?business_name=${encodeURIComponent(bName)}&business_phone=${encodeURIComponent(bPhone)}`;
                    window.open(invoiceUrl, '_blank');
                  }}
                  className="h-[52px] w-full rounded-full bg-[#D9541E] hover:bg-[#BF4615] text-white font-bold text-[14.5px] flex items-center justify-center gap-2 shadow-[0_4px_16px_rgba(217,84,30,0.25)] transition-all font-ui"
                >
                  <FileText className="w-4 h-4" />
                  <span>View / Print Invoice (PDF)</span>
                </button>

                <button
                  onClick={() => setBillSuccessModal(null)}
                  className="h-[48px] w-full rounded-full border border-[#111111] bg-white text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] font-semibold text-[14px] transition-colors font-ui"
                >
                  Start New Bill
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
