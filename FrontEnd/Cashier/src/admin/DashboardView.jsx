import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  TrendingUp,
  DollarSign,
  ShoppingBag,
  RefreshCw,
  AlertCircle,
  Clock,
  Truck,
  CheckCircle,
  Building2,
  Calendar,
  Wallet,
  Filter,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiCall } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { AlertBell } from './AlertBell';

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const groupOrdersById = (rows) => {
  const map = new Map();

  for (const row of rows) {
    const existing = map.get(row.order_id);

    if (!existing) {
      map.set(row.order_id, {
        ...row,
        total_price: Number(row.total_price || 0),
        item_count: 1,
      });
    } else {
      existing.total_price += Number(row.total_price || 0);
      existing.item_count += 1;
    }
  }

  return Array.from(map.values());
};

// Animated Number Counter Tween for Instrument Serif figures
const AnimatedCounter = ({ value, prefix = '', decimals = 0 }) => {
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    let startTimestamp = null;
    const startVal = displayValue;
    const endVal = Number(value) || 0;
    const duration = 750;

    let frameId;
    const step = (timestamp) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      // easeOutExpo
      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      const current = startVal + (endVal - startVal) * ease;
      setDisplayValue(current);
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      }
    };
    frameId = requestAnimationFrame(step);

    return () => {
      if (frameId) cancelAnimationFrame(frameId);
    };
  }, [value]);

  return (
    <span>
      {prefix}
      {Number(displayValue).toLocaleString('en-IN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
    </span>
  );
};

export const DashboardView = ({ onNavigateStockLevels }) => {
  const { user } = useAuth();
  const businessName = user?.business_name || 'Mirai Enterprise';

  const [totalOrders, setTotalOrders] = useState(0);
  const [grossProfit, setGrossProfit] = useState(null);
  const [netProfit, setNetProfit] = useState(null);
  const [loggedExpenses, setLoggedExpenses] = useState(0);
  const [currentMonthRevenue, setCurrentMonthRevenue] = useState(null);
  const [latestLabel, setLatestLabel] = useState("Oct '26 (latest recorded)");

  const [financeRecords, setFinanceRecords] = useState([]);
  const [recentOrders, setRecentOrders] = useState([]);
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboardData = async () => {
    setLoading(true);
    setError('');

    try {
      try {
        const countRes = await apiCall('/billing/orders-count');
        setTotalOrders(countRes.total_orders ?? 0);
      } catch (_) {
        const allBilling = await apiCall('/billing/?skip=0&limit=1000');
        const groupedAll = groupOrdersById(Array.isArray(allBilling) ? allBilling : []);
        setTotalOrders(groupedAll.length);
      }

      const top10Orders = await apiCall('/billing/?skip=0&limit=10');
      const groupedRecent = groupOrdersById(top10Orders || []).slice(0, 10);
      setRecentOrders(groupedRecent);

      const allFinance = await apiCall('/finance/');

      const sortedFinance = (allFinance || []).sort((a, b) => {
        const yearA = Number(a.order_year) || 0;
        const yearB = Number(b.order_year) || 0;
        if (yearA !== yearB) return yearA - yearB;
        const monthA = Number(a.order_month) || 0;
        const monthB = Number(b.order_month) || 0;
        return monthA - monthB;
      });

      setFinanceRecords(sortedFinance);

      if (sortedFinance.length > 0) {
        const latest = sortedFinance[sortedFinance.length - 1];
        const mIdx = Math.max(0, Math.min(11, (Number(latest.order_month) || 1) - 1));
        const yStr = latest.order_year ? String(latest.order_year).slice(-2) : '26';
        setLatestLabel(`${MONTH_NAMES[mIdx]} '${yStr} (latest recorded)`);
        setCurrentMonthRevenue(latest.monthly_revenue ?? 0);
        setGrossProfit(latest.gross_profit ?? 0);

        let monthLoggedExpenses = 0;
        try {
          const monthKey = `${Number(latest.order_year)}-${String(Number(latest.order_month)).padStart(2, '0')}`;
          const expSummary = await apiCall(`/expenses/summary?month=${monthKey}`);
          monthLoggedExpenses = Number(expSummary?.total || 0);
        } catch (_) {
          monthLoggedExpenses = 0;
        }
        setLoggedExpenses(monthLoggedExpenses);
        setNetProfit((latest.net_profit ?? 0) - monthLoggedExpenses);
      } else {
        setLatestLabel('No data recorded');
        setCurrentMonthRevenue(0);
        setGrossProfit(0);
        setLoggedExpenses(0);
        setNetProfit(0);
      }
    } catch (err) {
      setError(err.message || 'Failed to load dashboard metrics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, []);

  const formattedChartData = financeRecords.map((item) => {
    const monthNum = Number(item.order_month) || 1;
    const monthIdx = Math.max(0, Math.min(11, monthNum - 1));
    const monthLabel = MONTH_NAMES[monthIdx];
    const yearStr = item.order_year ? String(item.order_year).slice(-2) : '';

    return {
      month: `${monthLabel} '${yearStr}`,
      revenue: Number(item.monthly_revenue || 0),
    };
  });

  const displayedChartData = showAllMonths
    ? formattedChartData
    : formattedChartData.slice(-12);

  const tickInterval =
    displayedChartData.length > 12
      ? Math.max(1, Math.floor(displayedChartData.length / 10))
      : 0;

  const getStatusBadge = (status) => {
    const s = (status || 'processing').toLowerCase();
    if (s === 'delivered') {
      return {
        pillStyle: 'bg-[#111111] text-white border-transparent',
        icon: <CheckCircle className="w-3 h-3 text-[#FAF7F0]" />,
        label: 'Delivered',
      };
    }
    if (s === 'shipped') {
      return {
        pillStyle: 'bg-[rgba(217,84,30,0.12)] text-[#D9541E] border-[rgba(217,84,30,0.25)]',
        icon: <Truck className="w-3 h-3 text-[#D9541E]" />,
        label: 'Shipped',
      };
    }
    return {
      pillStyle: 'bg-[#FAF7F0] text-[#6B665C] border-[#E3DCCB]',
      icon: <Clock className="w-3 h-3 text-[#6B665C]" />,
      label: s || 'Processing',
    };
  };

  const topMetrics = [
    {
      id: 'total-orders',
      label: 'TOTAL ORDERS',
      rawNum: totalOrders,
      prefix: '',
      decimals: 0,
      icon: ShoppingBag,
      iconTile: 'bg-[rgba(217,84,30,0.12)] text-[#D9541E]',
      caption: 'All-time recorded billing transactions',
    },
    {
      id: 'gross-profit',
      label: 'GROSS PROFIT',
      rawNum: grossProfit || 0,
      prefix: '₹',
      decimals: 2,
      icon: TrendingUp,
      iconTile: 'bg-[#111111] text-white',
      caption: `Gross margin for ${latestLabel}`,
    },
    {
      id: 'net-profit',
      label: 'NET PROFIT',
      rawNum: netProfit || 0,
      prefix: '₹',
      decimals: 2,
      icon: Wallet,
      iconTile: 'bg-[#FAF7F0] text-[#111111] border border-[#E3DCCB]',
      caption: `after INR ${Number(loggedExpenses || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} in logged expenses`,
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="space-y-8 pb-10"
    >
      {/* Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#6B665C] mb-1 font-ui">
            <Building2 className="w-3.5 h-3.5 text-[#D9541E]" />
            <span className="font-bold text-[#111111]">{businessName}</span>
            <span>•</span>
            <span>Admin Control Panel</span>
          </div>
          <h1 className="text-[34px] sm:text-[40px] font-extrabold text-[#111111] tracking-tight font-heading leading-tight">
            Business Overview
          </h1>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={loadDashboardData}
            disabled={loading}
            className="h-[38px] inline-flex items-center gap-2 px-5 rounded-full border border-[#111111] bg-white text-[#111111] font-semibold text-xs hover:bg-[#111111] hover:text-[#F3EEE3] transition-all duration-200 cursor-pointer shadow-sm font-ui"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D9541E] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Data</span>
          </motion.button>
          <AlertBell onNavigateStockLevels={onNavigateStockLevels} />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-[18px] bg-[#FAF0ED] border border-[#E8B4A2] text-[#A63812] flex items-center justify-between text-xs font-medium font-ui">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#D9541E] shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={loadDashboardData}
            className="underline font-bold hover:text-[#111111] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Top 3 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
        {topMetrics.map((metric, idx) => {
          const Icon = metric.icon;
          return (
            <motion.div
              key={metric.id}
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.08, duration: 0.35, ease: 'easeOut' }}
              whileHover={{ y: -2 }}
              className="bg-white rounded-[24px] border border-[#E3DCCB] p-6 shadow-sm flex flex-col justify-between space-y-4 transition-shadow hover:shadow-md"
            >
              <div className="flex items-start justify-between">
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-[#6B665C] uppercase tracking-[0.16em] font-ui">
                    {metric.label}
                  </span>
                  <div className="text-[40px] sm:text-[46px] font-normal text-[#111111] tracking-tight font-serif leading-none pt-1">
                    {loading ? (
                      <div className="h-10 w-28 bg-[#FAF7F0] border border-[#E3DCCB] rounded-lg animate-pulse my-1" />
                    ) : (
                      <AnimatedCounter
                        value={metric.rawNum}
                        prefix={metric.prefix}
                        decimals={metric.decimals}
                      />
                    )}
                  </div>
                </div>
                <div
                  className={`w-12 h-12 rounded-[14px] flex items-center justify-center shrink-0 ${metric.iconTile}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
              </div>

              <div className="pt-3 border-t border-[#E3DCCB] text-[11.5px] text-[#6B665C] font-ui font-medium">
                {metric.caption}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Revenue Trend / Monthly Revenue Section */}
      <motion.div
        whileHover={{ y: -1 }}
        transition={{ duration: 0.2 }}
        className="bg-white rounded-[24px] border border-[#E3DCCB] p-6 lg:p-8 space-y-6 shadow-sm"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E3DCCB] gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#D9541E] uppercase tracking-widest mb-1 font-ui">
              <TrendingUp className="w-4 h-4 text-[#D9541E]" />
              <span>REVENUE TREND</span>
            </div>
            <h2 className="text-[22px] font-extrabold text-[#111111] font-heading tracking-tight">
              Monthly Revenue
            </h2>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto font-ui">
            {formattedChartData.length > 12 && (
              <button
                onClick={() => setShowAllMonths((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111111] bg-[#FAF7F0] border border-[#E3DCCB] hover:bg-[#F3EEE3] px-3.5 py-1.5 rounded-full transition-colors cursor-pointer"
              >
                <Filter className="w-3 h-3 text-[#D9541E]" />
                {showAllMonths ? 'Show Last 12 Months' : 'Show All Months'}
              </button>
            )}
            <div className="flex items-center gap-2 text-xs font-semibold text-[#6B665C] bg-[#FAF7F0] border border-[#E3DCCB] px-3.5 py-1.5 rounded-full">
              <Calendar className="w-3.5 h-3.5 text-[#6B665C]" />
              <span>{latestLabel}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Column: Solid Ink Current Month Revenue Card */}
          <div className="lg:col-span-4 space-y-4">
            <div className="p-6 rounded-[22px] bg-[#111111] text-[#F3EEE3] shadow-md relative overflow-hidden">
              <div className="flex items-center justify-between text-[#FAF7F0]/70 text-xs font-bold uppercase tracking-wider mb-2 font-ui">
                <span className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#D9541E] animate-pulse shrink-0" />
                  CURRENT MONTH REVENUE
                </span>
                <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-[#D9541E]">
                  <DollarSign className="w-4 h-4" />
                </div>
              </div>

              {loading ? (
                <div className="space-y-2 py-2">
                  <div className="h-10 w-40 bg-white/10 rounded-xl animate-pulse" />
                  <div className="h-3 w-28 bg-white/5 rounded-md" />
                </div>
              ) : (
                <>
                  <div className="text-[38px] lg:text-[44px] font-normal tracking-tight text-[#F3EEE3] font-serif leading-none my-2">
                    <AnimatedCounter
                      value={currentMonthRevenue || 0}
                      prefix="₹"
                      decimals={2}
                    />
                  </div>
                  <p className="text-[11.5px] text-[#FAF7F0]/60 pt-2 font-medium font-ui">
                    Live recorded transactions • {latestLabel}
                  </p>
                </>
              )}
            </div>

            <div className="p-4 rounded-[18px] bg-[#FAF7F0] border border-[#E3DCCB] text-[#111111] text-xs space-y-1 font-ui">
              <div className="font-bold text-[#111111] flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#D9541E]" />
                Real-Time Financial Sync
              </div>
              <p className="text-[#6B665C] text-[11.5px] leading-relaxed">
                Sales automatically roll up from cashier billing transactions into monthly financial totals.
              </p>
            </div>
          </div>

          {/* Right Column: Clean Bar Chart */}
          <div className="lg:col-span-8 h-72 w-full">
            {loading ? (
              <div className="h-full w-full flex flex-col items-center justify-center bg-[#FAF7F0] rounded-[18px] border border-dashed border-[#E3DCCB]">
                <div className="w-8 h-8 rounded-full border-2 border-[#D9541E] border-t-transparent animate-spin mb-2" />
                <span className="text-xs font-semibold text-[#6B665C] font-ui">
                  Rendering Revenue Chart...
                </span>
              </div>
            ) : displayedChartData.length === 0 ? (
              <div className="h-full w-full flex flex-col items-center justify-center bg-[#FAF7F0] rounded-[18px] text-center p-4">
                <p className="text-xs font-bold text-[#6B665C] font-ui">
                  No finance records available to chart
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={displayedChartData}
                  margin={{ top: 10, right: 10, left: 10, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E3DCCB" />
                  <XAxis
                    dataKey="month"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#6B665C', fontSize: 11, fontWeight: 600, fontFamily: 'Inter' }}
                    interval={tickInterval}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#6B665C', fontSize: 11, fontFamily: 'Inter' }}
                    tickFormatter={(val) => `₹${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(217, 84, 30, 0.05)' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: '14px',
                      border: '1px solid #E3DCCB',
                      color: '#111111',
                      boxShadow: '0 8px 24px rgba(17,17,17,0.08)',
                      fontSize: '12px',
                      fontFamily: 'Inter',
                      padding: '10px 14px',
                    }}
                    formatter={(value) => [
                      `₹${Number(value).toLocaleString('en-IN')}`,
                      'Revenue',
                    ]}
                  />
                  <Bar
                    dataKey="revenue"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={44}
                    isAnimationActive={true}
                  >
                    {displayedChartData.map((entry, index) => {
                      const isLatest = index === displayedChartData.length - 1;
                      return (
                        <Cell
                          key={`cell-${index}`}
                          fill={isLatest ? '#D9541E' : '#111111'}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </motion.div>

      {/* Recent Orders Section */}
      <motion.div
        whileHover={{ y: -1 }}
        transition={{ duration: 0.2 }}
        className="bg-white rounded-[24px] border border-[#E3DCCB] p-6 lg:p-8 space-y-5 shadow-sm"
      >
        <div className="flex items-center justify-between pb-4 border-b border-[#E3DCCB]">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#D9541E] uppercase tracking-widest mb-1 font-ui">
              <ShoppingBag className="w-4 h-4 text-[#D9541E]" />
              <span>LIVE TRANSACTIONS</span>
            </div>
            <h2 className="text-[22px] font-extrabold text-[#111111] font-heading tracking-tight">
              Recent Orders
            </h2>
          </div>
          <span className="text-xs font-semibold text-[#6B665C] bg-[#FAF7F0] border border-[#E3DCCB] px-3.5 py-1 rounded-full font-ui">
            Latest 10 Orders
          </span>
        </div>

        {loading ? (
          <div className="py-12 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-12 bg-[#FAF7F0] rounded-xl animate-pulse w-full" />
            ))}
          </div>
        ) : recentOrders.length === 0 ? (
          <div className="py-12 text-center text-[#6B665C] text-xs font-medium bg-[#FAF7F0] rounded-[18px] border border-dashed border-[#E3DCCB] font-ui">
            No recent orders recorded in the system yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E3DCCB] text-[11px] font-bold text-[#6B665C] uppercase tracking-wider font-ui">
                  <th className="py-3.5 px-4">ORDER ID</th>
                  <th className="py-3.5 px-4">CUSTOMER</th>
                  <th className="py-3.5 px-4">TOTAL PRICE</th>
                  <th className="py-3.5 px-4">STATUS</th>
                  <th className="py-3.5 px-4 text-right">ORDER DATE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3DCCB]/60 text-xs font-ui">
                {recentOrders.map((ord) => {
                  const badge = getStatusBadge(ord.order_status);
                  const formattedDate = ord.order_date
                    ? new Date(ord.order_date).toLocaleDateString('en-IN', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : '-';

                  return (
                    <tr
                      key={ord.order_id}
                      className="hover:bg-[#FAF7F0] transition-colors group cursor-default"
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-[#111111] group-hover:text-[#D9541E] transition-colors whitespace-nowrap">
                        {ord.order_id}
                        {ord.item_count > 1 && (
                          <span className="ml-2 text-[10px] font-bold text-[#6B665C] bg-[#FAF7F0] border border-[#E3DCCB] px-1.5 py-0.5 rounded-full">
                            {ord.item_count} items
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#111111]">
                        {ord.customer_name || 'Walk-in Customer'}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-[#111111] whitespace-nowrap">
                        ₹
                        {Number(ord.total_price || 0).toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${badge.pillStyle}`}
                        >
                          {badge.icon}
                          <span className="capitalize">{badge.label}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-[#6B665C] font-medium text-right whitespace-nowrap">
                        {formattedDate}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};
