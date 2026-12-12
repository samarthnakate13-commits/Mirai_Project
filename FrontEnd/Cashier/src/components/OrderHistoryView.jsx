import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShoppingCart, RefreshCw, FileText, Loader2, AlertCircle, CheckCircle2, Clock, Truck } from 'lucide-react';
import { apiCall, API_BASE_URL } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { MiraiSelect } from './MiraiSelect';

// Status options: ONLY Processing, Shipped, Delivered. Cancelled removed.
const STATUS_OPTIONS = [
  {
    value: 'processing',
    label: 'Processing',
    icon: <Clock className="w-3.5 h-3.5 text-[#D9541E] shrink-0" />,
  },
  {
    value: 'shipped',
    label: 'Shipped',
    icon: <Truck className="w-3.5 h-3.5 text-[#D9541E] shrink-0" />,
  },
  {
    value: 'delivered',
    label: 'Delivered',
    icon: <CheckCircle2 className="w-3.5 h-3.5 text-white shrink-0" />,
  },
];

export const OrderHistoryView = ({ onToast }) => {
  const { user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);

  // Group flat transaction rows by order_id
  const groupOrdersById = (rows) => {
    const grouped = {};
    for (const row of rows) {
      if (!grouped[row.order_id]) {
        grouped[row.order_id] = {
          ...row,
          total_price: 0,
          item_count: 0,
        };
      }
      grouped[row.order_id].total_price += row.total_price || 0;
      grouped[row.order_id].item_count += 1;
    }
    return Object.values(grouped).sort(
      (a, b) => new Date(b.order_date) - new Date(a.order_date)
    );
  };

  const fetchOrders = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiCall('/billing/?skip=0&limit=50');
      setOrders(groupOrdersById(data || []));
    } catch (err) {
      setError(err.message || 'Failed to fetch order history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  const handleStatusChange = async (orderId, newStatus) => {
    setUpdatingId(orderId);
    try {
      await apiCall(`/billing/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ order_status: newStatus }),
      });
      onToast(`Order ${orderId} status updated to ${newStatus}.`, 'success');
      setOrders((prev) =>
        prev.map((ord) => (ord.order_id === orderId ? { ...ord, order_status: newStatus } : ord))
      );
    } catch (err) {
      onToast(err.message || 'Failed to update order status.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Refresh */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[22px] font-heading font-extrabold text-[#111111]">
            Order History
          </h2>
          <p className="text-[14px] text-[#6B665C] font-ui">
            Recent customer transactions, live order states, and tax invoice records
          </p>
        </div>
        <motion.button
          onClick={fetchOrders}
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.96 }}
          className="h-[44px] w-[44px] rounded-full border border-[#111111] bg-white text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] flex items-center justify-center transition-colors shadow-sm"
          title="Refresh Orders"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </motion.button>
      </div>

      {/* Orders Table Container */}
      <div className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-[0_12px_40px_rgba(17,17,17,0.06)] overflow-hidden">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center space-y-3">
            <Loader2 className="w-8 h-8 text-[#D9541E] animate-spin" />
            <p className="text-[14px] font-semibold text-[#6B665C] font-ui">
              Loading order history records...
            </p>
          </div>
        ) : error ? (
          <div className="py-16 px-6 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-[#D9541E] mx-auto" />
            <p className="text-[14px] font-semibold text-[#111111]">{error}</p>
            <button
              onClick={fetchOrders}
              className="px-5 py-2 rounded-full border border-[#111111] text-[13px] font-semibold text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] transition-colors"
            >
              Retry
            </button>
          </div>
        ) : orders.length === 0 ? (
          <div className="py-20 px-6 text-center space-y-3">
            <div className="w-14 h-14 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] text-[#6B665C] flex items-center justify-center mx-auto">
              <ShoppingCart className="w-6 h-6" />
            </div>
            <h3 className="text-[17px] font-heading font-extrabold text-[#111111]">
              No orders recorded yet
            </h3>
            <p className="text-[14px] text-[#6B665C] font-ui">
              Generated bills will automatically appear in this transaction ledger.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[1010px] w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF7F0] border-b border-[#E3DCCB] text-[12px] font-bold text-[#6B665C] uppercase tracking-[0.08em] font-ui">
                  <th className="py-4 px-6 whitespace-nowrap" style={{ width: '190px' }}>
                    ORDER ID
                  </th>
                  <th className="py-4 px-5 whitespace-nowrap" style={{ width: '220px' }}>
                    CUSTOMER NAME
                  </th>
                  <th className="py-4 px-5 whitespace-nowrap" style={{ width: '210px' }}>
                    DATE & TIME
                  </th>
                  <th className="py-4 px-5 whitespace-nowrap" style={{ width: '130px' }}>
                    TOTAL PRICE
                  </th>
                  <th className="py-4 px-5 whitespace-nowrap" style={{ width: '190px' }}>
                    ORDER STATUS
                  </th>
                  <th className="py-4 px-6 text-right whitespace-nowrap" style={{ width: '170px' }}>
                    INVOICE
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE9DA] text-[15px] font-ui">
                <AnimatePresence>
                  {orders.map((ord, index) => {
                    const isUpdating = updatingId === ord.order_id;
                    const formattedDate = ord.order_date
                      ? new Date(ord.order_date).toLocaleDateString('en-IN', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        }) + (ord.order_time ? ` ${ord.order_time}` : '')
                      : '-';

                    const currentStatus = (ord.order_status || 'processing').toLowerCase();

                    // Stagger only first 15 rows
                    const staggerDelay = index < 15 ? index * 0.025 : 0;

                    return (
                      <motion.tr
                        key={ord.order_id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{
                          duration: 0.3,
                          delay: staggerDelay,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="hover:bg-[#FAF7F0] transition-colors"
                      >
                        {/* Order ID in Inter tabular numbers */}
                        <td className="py-4.5 px-6 font-semibold text-[#111111] tabular-nums whitespace-nowrap">
                          <div>{ord.order_id}</div>
                          {ord.item_count > 1 && (
                            <span className="block text-[12px] text-[#6B665C] font-normal">
                              {ord.item_count} items
                            </span>
                          )}
                        </td>

                        {/* Customer Name */}
                        <td className="py-4.5 px-5 font-semibold text-[#111111] whitespace-nowrap">
                          <div>{ord.customer_name || 'Walk-in Customer'}</div>
                          {ord.customer_phone && (
                            <span className="block text-[12px] text-[#6B665C] font-normal tabular-nums">
                              {ord.customer_phone}
                            </span>
                          )}
                        </td>

                        {/* Date & Time on ONE line */}
                        <td className="py-4.5 px-5 text-[#6B665C] tabular-nums whitespace-nowrap">
                          {formattedDate}
                        </td>

                        {/* Total Price */}
                        <td className="py-4.5 px-5 font-bold text-[#111111] tabular-nums whitespace-nowrap">
                          ₹{Number(ord.total_price || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </td>

                        {/* Order Status: Single Pill Variant MiraiSelect */}
                        <td className="py-4.5 px-5 whitespace-nowrap">
                          <MiraiSelect
                            variant="pill"
                            value={currentStatus}
                            loading={isUpdating}
                            disabled={isUpdating || currentStatus === 'cancelled'}
                            onChange={(e) => handleStatusChange(ord.order_id, e.target.value)}
                            options={STATUS_OPTIONS}
                          />
                        </td>

                        {/* Invoice Button (Never wraps, min-width 150px, height 44px, icon + label on ONE line) */}
                        <td className="py-4.5 px-6 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              const businessName = user?.business_name || '';
                              const businessPhone = user?.phone_number || '';
                              const invoiceUrl = `${API_BASE_URL}/billing/${ord.order_id}/invoice?business_name=${encodeURIComponent(businessName)}&business_phone=${encodeURIComponent(businessPhone)}`;
                              window.open(invoiceUrl, '_blank');
                            }}
                            style={{
                              whiteSpace: 'nowrap',
                              minWidth: '150px',
                              height: '44px',
                              padding: '0 18px',
                            }}
                            className="inline-flex items-center justify-center gap-2 rounded-full border border-[#111111] bg-white hover:bg-[#111111] hover:text-[#F3EEE3] text-[#111111] font-semibold text-[13.5px] transition-colors shadow-sm cursor-pointer"
                          >
                            <FileText className="w-4 h-4 text-[#D9541E] shrink-0" />
                            <span className="whitespace-nowrap">View Invoice</span>
                          </button>
                        </td>
                      </motion.tr>
                    );
                  })}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
