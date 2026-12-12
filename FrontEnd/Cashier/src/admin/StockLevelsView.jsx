import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Package,
  RefreshCw,
  Search,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { apiCall } from '../config/api';
import { AlertBell } from './AlertBell';

const getStatusInfo = (stock, reorderLevel) => {
  const s = Number(stock ?? 0);
  const r = Number(reorderLevel ?? 10);

  if (s === 0) {
    return {
      rank: 0,
      label: 'Out of stock',
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
      icon: <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />,
    };
  }
  if (s <= r) {
    return {
      rank: 1,
      label: 'Low',
      badgeClass: 'bg-[rgba(217,84,30,0.12)] text-[#D9541E] border-[rgba(217,84,30,0.3)]',
      icon: <AlertTriangle className="w-3.5 h-3.5 text-[#D9541E] shrink-0" />,
    };
  }
  return {
    rank: 2,
    label: 'OK',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
  };
};

export const StockLevelsView = ({ onNavigateStockLevels }) => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const fetchProducts = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiCall('/products/');
      setProducts(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message || 'Failed to load stock levels.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? products.filter(
          (p) =>
            (p.product_id || '').toLowerCase().includes(q) ||
            (p.product_name || '').toLowerCase().includes(q)
        )
      : products;

    return [...filtered].sort((a, b) => {
      const stockA = Number(a.current_stock ?? 0);
      const reorderA = Number(a.reorder_level ?? 10);
      const stockB = Number(b.current_stock ?? 0);
      const reorderB = Number(b.reorder_level ?? 10);

      const rankA = getStatusInfo(stockA, reorderA).rank;
      const rankB = getStatusInfo(stockB, reorderB).rank;
      if (rankA !== rankB) return rankA - rankB;

      const marginA = stockA - reorderA;
      const marginB = stockB - reorderB;
      if (marginA !== marginB) return marginA - marginB;

      return (a.product_id || '').localeCompare(b.product_id || '');
    });
  }, [products, searchQuery]);

  const counts = useMemo(() => {
    let outOfStock = 0;
    let low = 0;
    let ok = 0;
    for (const p of products) {
      const s = Number(p.current_stock ?? 0);
      const r = Number(p.reorder_level ?? 10);
      if (s === 0) outOfStock++;
      else if (s <= r) low++;
      else ok++;
    }
    return { outOfStock, low, ok, total: products.length };
  }, [products]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6 pb-10"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-[#D9541E] uppercase tracking-wider mb-1 font-ui">
            <Package className="w-4 h-4 text-[#D9541E]" />
            <span>INVENTORY MONITORING</span>
          </div>
          <h1 className="text-[34px] sm:text-[40px] font-extrabold text-[#111111] tracking-tight font-heading leading-tight">
            Stock Levels
          </h1>
          <p className="text-xs text-[#6B665C] mt-0.5 font-ui">
            Read-only live inventory levels sorted by urgency against per-product reorder thresholds
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={fetchProducts}
            disabled={loading}
            className="h-[38px] inline-flex items-center gap-2 px-5 rounded-full border border-[#111111] bg-white text-[#111111] font-semibold text-xs hover:bg-[#111111] hover:text-[#F3EEE3] transition-all duration-200 cursor-pointer shadow-sm font-ui"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D9541E] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </motion.button>
          <AlertBell onNavigateStockLevels={onNavigateStockLevels} />
        </div>
      </div>

      {/* Summary & Search Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 bg-white p-3.5 rounded-[20px] border border-[#E3DCCB] shadow-sm font-ui">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] text-xs font-semibold text-[#111111]">
            All: <span className="font-bold tabular-nums">{counts.total}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
            Out of stock: <span className="font-bold tabular-nums">{counts.outOfStock}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[rgba(217,84,30,0.12)] border border-[rgba(217,84,30,0.3)] text-xs font-semibold text-[#D9541E]">
            Low: <span className="font-bold tabular-nums">{counts.low}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
            OK: <span className="font-bold tabular-nums">{counts.ok}</span>
          </span>
        </div>

        <div className="relative w-full md:w-80 shrink-0">
          <Search className="w-4 h-4 text-[#6B665C] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by Product ID or Name..."
            className="w-full pl-10 pr-8 py-2 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] text-xs font-medium text-[#111111] placeholder-[#6B665C] focus:outline-none focus:border-[#111111] focus:bg-white transition-all"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#6B665C] hover:text-[#111111] cursor-pointer"
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Stock Levels Table Card */}
      <div className="bg-white rounded-[24px] border border-[#E3DCCB] shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-12 bg-[#FAF7F0] rounded-xl animate-pulse w-full" />
            ))}
          </div>
        ) : error ? (
          <div className="py-16 px-6 text-center space-y-3 font-ui">
            <AlertCircle className="w-8 h-8 text-[#D9541E] mx-auto" />
            <p className="text-xs font-semibold text-[#111111]">{error}</p>
            <button
              onClick={fetchProducts}
              className="px-5 py-2 rounded-full border border-[#111111] text-xs font-semibold text-[#111111] hover:bg-[#111111] hover:text-[#F3EEE3] cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : filteredAndSorted.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2 font-ui">
            <Package className="w-10 h-10 text-[#6B665C] mx-auto opacity-60" />
            <h3 className="text-sm font-bold text-[#111111]">No matching products</h3>
            <p className="text-xs text-[#6B665C]">
              {searchQuery
                ? 'Try clearing your search query to see all products.'
                : 'No products found in inventory.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAF7F0] border-b border-[#E3DCCB] text-[11px] font-bold text-[#6B665C] uppercase tracking-wider font-ui">
                  <th className="py-4 px-6 whitespace-nowrap">Product ID</th>
                  <th className="py-4 px-5">Product Name</th>
                  <th className="py-4 px-5 whitespace-nowrap">Current Stock</th>
                  <th className="py-4 px-5 whitespace-nowrap">Reorder Level</th>
                  <th className="py-4 px-6 whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE9DA] text-sm font-ui">
                {filteredAndSorted.map((prod) => {
                  const stock = Number(prod.current_stock ?? 0);
                  const reorderLevel = Number(prod.reorder_level ?? 10);
                  const status = getStatusInfo(stock, reorderLevel);

                  return (
                    <tr
                      key={prod.product_id}
                      className="hover:bg-[#FAF7F0] transition-colors"
                    >
                      <td className="py-4 px-6 font-mono font-bold text-[#111111] text-xs whitespace-nowrap">
                        {prod.product_id}
                      </td>
                      <td className="py-4 px-5 font-semibold text-[#111111]">
                        {prod.product_name}
                      </td>
                      <td className="py-4 px-5 font-bold text-[#111111] tabular-nums whitespace-nowrap">
                        {stock} units
                      </td>
                      <td className="py-4 px-5 font-semibold text-[#6B665C] tabular-nums whitespace-nowrap">
                        {reorderLevel} units
                      </td>
                      <td className="py-4 px-6 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${status.badgeClass}`}
                        >
                          {status.icon}
                          <span>{status.label}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </motion.div>
  );
};
