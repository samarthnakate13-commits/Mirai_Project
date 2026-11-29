import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  History,
  RefreshCw,
  Search,
  FileText,
  Loader2,
  AlertCircle,
  CheckCircle,
  Clock,
  Truck,
  ShoppingCart,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { apiCall, API_BASE_URL } from '../config/api';
import { AlertBell } from './AlertBell';

const PAGE_SIZE = 50;

// Collapses flat per-product transaction rows into one row per order_id.
const groupOrdersById = (rows) => {
  const map = new Map();

  for (const row of rows) {
    const existing = map.get(row.order_id);

    if (!existing) {
      map.set(row.order_id, {
        ...row,
        total_price: Number(row.total_price || 0),
        item_count: 1,
        products: [
          {
            product_id: row.product_id,
            product_count: row.product_count,
            product_categories: row.product_categories,
          },
        ],
      });
    } else {
      existing.total_price += Number(row.total_price || 0);
      existing.item_count += 1;
      existing.products.push({
        product_id: row.product_id,
        product_count: row.product_count,
        product_categories: row.product_categories,
      });
    }
  }

  return Array.from(map.values());
};

export const AdminOrderHistoryView = ({ onNavigateStockLevels }) => {
  const [orders, setOrders] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('all');

  const fetchOrders = async (targetPage = page) => {
    setLoading(true);
    setError('');
    try {
      try {
        const countRes = await apiCall('/billing/orders-count');
        setTotalCount(countRes.total_orders ?? 0);
      } catch (_) {}

      const skip = (targetPage - 1) * PAGE_SIZE;
      const data = await apiCall(`/billing/?skip=${skip}&limit=${PAGE_SIZE}`);
      setOrders(groupOrdersById(data || []));
    } catch (err) {
      setError(err.message || 'Failed to fetch order history records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders(page);
  }, [page]);

  const handlePageChange = (newPage) => {
    if (newPage < 1) return;
    setPage(newPage);
  };

  const getStatusBadge = (status) => {
    const s = (status || 'processing').toLowerCase();
    if (s === 'delivered') {
      return {
        pillStyle: 'bg-[#111111] text-white border-transparent',
        icon: <CheckCircle className="w-3.5 h-3.5 text-[#FAF7F0]" />,
        label: 'Delivered',
      };
    }
    if (s === 'shipped') {
      return {
        pillStyle: 'bg-[rgba(217,84,30,0.12)] text-[#D9541E] border-[rgba(217,84,30,0.25)]',
        icon: <Truck className="w-3.5 h-3.5 text-[#D9541E]" />,
        label: 'Shipped',
      };
    }
    return {
      pillStyle: 'bg-[#FAF7F0] text-[#6B665C] border-[#E3DCCB]',
      icon: <Clock className="w-3.5 h-3.5 text-[#6B665C]" />,
      label: s || 'Processing',
    };
  };

  const filteredOrders = orders.filter((ord) => {
    const status = (ord.order_status || 'processing').toLowerCase();
    if (activeTab !== 'all' && status !== activeTab) {
      return false;
    }
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      const matchId = (ord.order_id || '').toLowerCase().includes(query);
      const matchName = (ord.customer_name || '').toLowerCase().includes(query);
      const matchPhone = (ord.customer_phone || '').toLowerCase().includes(query);
      return matchId || matchName || matchPhone;
    }
    return true;
  });

  const filterTabs = [
    { id: 'all', label: 'All Orders', count: orders.length },
    {
      id: 'processing',
      label: 'Processing',
      count: orders.filter((o) => (o.order_status || 'processing').toLowerCase() === 'processing').length,
    },
    {
      id: 'shipped',
      label: 'Shipped',
      count: orders.filter((o) => (o.order_status || '').toLowerCase() === 'shipped').length,
    },
    {
      id: 'delivered',
      label: 'Delivered',
      count: orders.filter((o) => (o.order_status || '').toLowerCase() === 'delivered').length,
    },
  ];

  const totalPages = Math.max(1, Math.ceil((totalCount || orders.length) / PAGE_SIZE));

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="space-y-6 pb-10"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-[#D9541E] uppercase tracking-wider mb-1 font-ui">
            <History className="w-4 h-4 text-[#D9541E]" />
            <span>AUDIT TRAIL & LOGS</span>
          </div>
          <h1 className="text-[34px] sm:text-[40px] font-extrabold text-[#111111] tracking-tight font-heading leading-tight">
            Order History
          </h1>
          <p className="text-xs text-[#6B665C] mt-0.5 font-ui">
            Administrative audit ledger of all recorded transactions
            {totalCount > 0 && ` • ${totalCount.toLocaleString('en-IN')} total transactions on file`}
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => fetchOrders(page)}
            disabled={loading}
            className="h-[38px] inline-flex items-center gap-2 px-5 rounded-full border border-[#111111] bg-white text-[#111111] font-semibold text-xs hover:bg-[#111111] hover:text-[#F3EEE3] transition-all duration-200 cursor-pointer shadow-sm font-ui"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D9541E] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Orders</span>
          </motion.button>
          <AlertBell onNavigateStockLevels={onNavigateStockLevels} />
        </div>
      </div>

      {/* Filter Tabs & Search Controls */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 bg-white p-3 rounded-[20px] border border-[#E3DCCB] shadow-sm font-ui">
        {/* Status Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          {filterTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative px-4 py-2 rounded-full text-xs font-semibold transition-all duration-200 shrink-0 flex items-center gap-2 cursor-pointer ${
                  isActive
                    ? 'bg-[#111111] text-white shadow-xs'
                    : 'text-[#6B665C] hover:text-[#111111] hover:bg-[#FAF7F0]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-[#FAF7F0] border border-[#E3DCCB] text-[#6B665C]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-80 shrink-0">
          <Search className="w-4 h-4 text-[#6B665C] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search customer, ID, phone..."
            className="w-full pl-10 pr-8 py-2 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] text-xs font-medium text-[#111111] placeholder-[#6B665C] focus:outline-none focus:border-[#111111] focus:bg-white transition-all"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#6B665C] hover:text-[#111111] cursor-pointer"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Main Orders Table Card */}
      <div className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center space-y-3 font-ui">
            <Loader2 className="w-8 h-8 text-[#D9541E] animate-spin" />
            <p className="text-xs font-semibold text-[#6B665C]">Loading order records...</p>
          </div>
        ) : error ? (
          <div className="py-16 px-6 text-center space-y-3 font-ui">
            <AlertCircle className="w-8 h-8 text-[#D9541E] mx-auto" />
            <p className="text-xs font-semibold text-[#111111]">{error}</p>
            <button
              onClick={() => fetchOrders(page)}
              className="px-5 py-2 rounded-full border border-[#111111] text-xs font-semibold text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="py-20 px-6 text-center space-y-3 font-ui">
            <div className="w-12 h-12 rounded-full bg-[#FAF7F0] text-[#6B665C] flex items-center justify-center mx-auto border border-[#E3DCCB]">
              <ShoppingCart className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-[#111111]">No matching orders found</h3>
            <p className="text-xs text-[#6B665C] max-w-sm mx-auto">
              {searchQuery || activeTab !== 'all'
                ? 'Try clearing your search query or selecting a different status filter tab.'
                : 'No order billing records exist in the database yet.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E3DCCB] bg-white text-[11px] font-bold text-[#6B665C] uppercase tracking-wider font-ui">
                  <th className="py-4 px-6 whitespace-nowrap">ORDER ID</th>
                  <th className="py-4 px-4 whitespace-nowrap">CUSTOMER DETAILS</th>
                  <th className="py-4 px-4">PRODUCT DETAILS</th>
                  <th className="py-4 px-4 whitespace-nowrap">TOTAL PRICE</th>
                  <th className="py-4 px-4 whitespace-nowrap">ORDER STATUS</th>
                  <th className="py-4 px-4 whitespace-nowrap">ORDER DATE</th>
                  <th className="py-4 px-6 text-right whitespace-nowrap">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3DCCB]/60 text-xs font-ui">
                {filteredOrders.map((ord) => {
                  const badge = getStatusBadge(ord.order_status);
                  const formattedDate = ord.order_date
                    ? new Date(ord.order_date).toLocaleDateString('en-IN', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      }) + (ord.order_time ? ` ${ord.order_time}` : '')
                    : '-';

                  return (
                    <tr
                      key={ord.order_id}
                      className="hover:bg-[#FAF7F0] transition-colors group cursor-default"
                    >
                      <td className="py-4 px-6 font-mono font-bold text-[#111111] group-hover:text-[#D9541E] transition-colors whitespace-nowrap">
                        {ord.order_id}
                      </td>

                      <td className="py-4 px-4 font-semibold text-[#111111]">
                        <div>{ord.customer_name || 'Walk-in Customer'}</div>
                        {ord.customer_phone ? (
                          <div className="text-[11px] text-[#6B665C] font-normal mt-0.5">
                            📞 {ord.customer_phone}
                          </div>
                        ) : (
                          <div className="text-[11px] text-[#6B665C] font-normal italic">
                            No phone
                          </div>
                        )}
                      </td>

                      <td className="py-4 px-4 font-medium text-[#111111]">
                        {ord.item_count > 1 ? (
                          <div className="space-y-0.5">
                            <span className="font-mono text-[#111111]">
                              {ord.products[0]?.product_id}
                            </span>
                            <span className="ml-2 text-[#6B665C] font-bold">
                              × {ord.products[0]?.product_count}
                            </span>
                            <span className="block text-[10.5px] text-[#6B665C] font-semibold">
                              +{ord.item_count - 1} more item
                              {ord.item_count - 1 > 1 ? 's' : ''}
                            </span>
                          </div>
                        ) : (
                          <>
                            <span className="font-mono text-[#111111]">
                              {ord.product_id || 'PROD'}
                            </span>
                            {ord.product_count && (
                              <span className="ml-2 text-[#6B665C] font-bold">
                                × {ord.product_count}
                              </span>
                            )}
                            {ord.product_categories && (
                              <span className="block text-[10.5px] text-[#6B665C] capitalize">
                                Category: {ord.product_categories}
                              </span>
                            )}
                          </>
                        )}
                      </td>

                      <td className="py-4 px-4 font-bold text-[#111111] text-sm whitespace-nowrap">
                        ₹
                        {Number(ord.total_price || 0).toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                        })}
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-semibold ${badge.pillStyle}`}
                        >
                          {badge.icon}
                          <span className="capitalize">{badge.label}</span>
                        </span>
                      </td>

                      <td className="py-4 px-4 text-[#6B665C] font-medium whitespace-nowrap">
                        {formattedDate}
                      </td>

                      <td className="py-4 px-6 text-right whitespace-nowrap">
                        <motion.button
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          type="button"
                          onClick={() => {
                            window.open(`${API_BASE_URL}/billing/${ord.order_id}/invoice`, '_blank');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#111111] bg-white hover:bg-[#111111] hover:text-[#F3EEE3] text-[#111111] font-semibold text-xs transition-all shadow-xs cursor-pointer font-ui"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#D9541E]" />
                          <span>Invoice</span>
                        </motion.button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        <div className="p-4 border-t border-[#E3DCCB] bg-white flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#6B665C] font-ui">
          <div>
            Showing <span className="font-bold text-[#111111]">{filteredOrders.length}</span> records
            {totalCount > 0 && (
              <span>
                {' '}
                • Page <span className="font-bold text-[#111111]">{page}</span> of{' '}
                <span className="font-bold text-[#111111]">{totalPages}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => handlePageChange(page - 1)}
              disabled={page <= 1 || loading}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#E3DCCB] bg-[#FAF7F0] text-[#111111] font-semibold hover:bg-[#111111] hover:text-[#F3EEE3] disabled:opacity-40 disabled:pointer-events-none transition-all cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>
            <span className="px-2 font-bold text-[#111111]">
              {page} / {totalPages}
            </span>
            <button
              onClick={() => handlePageChange(page + 1)}
              disabled={page >= totalPages || loading}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#E3DCCB] bg-[#FAF7F0] text-[#111111] font-semibold hover:bg-[#111111] hover:text-[#F3EEE3] disabled:opacity-40 disabled:pointer-events-none transition-all cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
