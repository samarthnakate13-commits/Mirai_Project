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

  const [allTimeOrders, setAllTimeOrders] = useState(0);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [loggedExpenses, setLoggedExpenses] = useState(0);
  const [expensesCache, setExpensesCache] = useState({});

  const [financeRecords, setFinanceRecords] = useState([]);
  const [recentOrders, setRecentOrders] = useState([]);
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const toMonthKey = (rec) =>
    `${Number(rec.order_year)}-${String(Number(rec.order_month)).padStart(2, '0')}`;

  const formatShortMonth = (rec) => {
    const mIdx = Math.max(0, Math.min(11, (Number(rec.order_month) || 1) - 1));
    const yStr = rec.order_year ? String(rec.order_year).slice(-2) : '26';
    return `${MONTH_NAMES[mIdx]} '${yStr}`;
  };

  const fetchMonthExpenses = async (monthKey) => {
    if (!monthKey) return 0;
    try {
      const expSummary = await apiCall(`/expenses/summary?month=${monthKey}`);
      const val = Number(expSummary?.total || 0);
      setExpensesCache((prev) => ({ ...prev, [monthKey]: val }));
      return val;
    } catch (_) {
      return 0;
    }
  };

  const loadDashboardData = async () => {
    setLoading(true);
    setError('');

    try {
      try {
        const countRes = await apiCall('/billing/orders-count');
        setAllTimeOrders(countRes.total_orders ?? 0);
      } catch (_) {
        const allBilling = await apiCall('/billing/?skip=0&limit=1000');
        const groupedAll = groupOrdersById(Array.isArray(allBilling) ? allBilling : []);
        setAllTimeOrders(groupedAll.length);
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
        const latestKey = toMonthKey(latest);
        const targetKey =
          selectedMonth && sortedFinance.some((r) => toMonthKey(r) === selectedMonth)
            ? selectedMonth
            : latestKey;
        setSelectedMonth(targetKey);
        const monthLogged = await fetchMonthExpenses(targetKey);
        setLoggedExpenses(monthLogged);
      } else {
        setSelectedMonth('');
        setLoggedExpenses(0);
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

  useEffect(() => {
    if (!selectedMonth) return;
    if (Object.prototype.hasOwnProperty.call(expensesCache, selectedMonth)) {
      setLoggedExpenses(expensesCache[selectedMonth]);
      return;
    }
    let cancelled = false;
    fetchMonthExpenses(selectedMonth).then((val) => {
      if (!cancelled) {
        setLoggedExpenses(val);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedMonth]);

  const formattedChartData = financeRecords.map((item) => {
    const monthLabel = formatShortMonth(item);
    return {
      monthKey: toMonthKey(item),
      month: monthLabel,
      revenue: Number(item.monthly_revenue || 0),
      orders: Number(item.total_orders || 0),
    };
  });

  const latestRecord =
    financeRecords.length > 0 ? financeRecords[financeRecords.length - 1] : null;
  const selectedRecord =
    financeRecords.find((r) => toMonthKey(r) === selectedMonth) || latestRecord;
  const selectedLabel = selectedRecord ? formatShortMonth(selectedRecord) : 'No data';
  const isLatestSelected =
    selectedRecord && latestRecord && toMonthKey(selectedRecord) === toMonthKey(latestRecord);

  const selectedOrders = Number(selectedRecord?.total_orders ?? 0);
  const selectedRevenue = Number(selectedRecord?.monthly_revenue ?? 0);
  const selectedGrossProfit = Number(selectedRecord?.gross_profit ?? 0);
  const selectedRecurringCosts =
    Number(selectedRecord?.rent_cost || 0) +
    Number(selectedRecord?.salary_cost || 0) +
    Number(selectedRecord?.marketing_cost || 0);
  const selectedTotalExpenses = selectedRecurringCosts + Number(loggedExpenses || 0);
  const selectedNetProfit = selectedGrossProfit - selectedTotalExpenses;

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
      label: selectedRecord ? `Orders in ${selectedLabel}` : 'TOTAL ORDERS',
      rawNum: selectedOrders,
      prefix: '',
      decimals: 0,
      icon: ShoppingBag,
      iconTile: 'bg-[rgba(217,84,30,0.12)] text-[#D9541E]',
      caption: selectedRecord
        ? `Recorded orders in ${selectedLabel}`
        : 'No monthly data recorded',
    },
    {
      id: 'gross-profit',
      label: 'GROSS PROFIT',
      rawNum: selectedGrossProfit,
      prefix: '₹',
      decimals: 2,
      icon: TrendingUp,
      iconTile: 'bg-[#111111] text-white',
      caption: `Gross margin for ${selectedLabel}`,
    },
    {
      id: 'net-profit',
      label: 'NET PROFIT',
      rawNum: selectedNetProfit,
      prefix: '₹',
      decimals: 2,
      icon: Wallet,
      iconTile: 'bg-[#FAF7F0] text-[#111111] border border-[#E3DCCB]',
      caption: `after ₹${Number(selectedTotalExpenses).toLocaleString('en-IN', { maximumFractionDigits: 2 })} in total expenses`,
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
              <span>
                {isLatestSelected ? `${selectedLabel} (latest recorded)` : selectedLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Column: Solid Ink Selected Month Revenue Card */}
          <div className="lg:col-span-4 flex">
            <div className="w-full h-full flex flex-col justify-center p-6 rounded-[22px] bg-[#111111] text-[#F3EEE3] shadow-md relative overflow-hidden">
              <div className="flex items-center justify-between text-[#FAF7F0]/70 text-xs font-bold uppercase tracking-wider mb-2 font-ui">
                <span className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#D9541E] animate-pulse shrink-0" />
                  {selectedRecord ? `${selectedLabel} Revenue` : 'CURRENT MONTH REVENUE'}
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
                      value={selectedRevenue}
                      prefix="₹"
                      decimals={2}
                    />
                  </div>
                  <p className="text-[11.5px] text-[#FAF7F0]/60 pt-2 font-medium font-ui">
                    Live recorded transactions •{' '}
                    {isLatestSelected ? `${selectedLabel} (latest recorded)` : selectedLabel}
                  </p>
                  <div className="mt-4 pt-3 border-t border-white/15 flex items-center justify-between text-[11.5px] text-[#FAF7F0]/75 font-ui">
                    <span>Total orders till now</span>
                    <span className="font-bold text-[#F3EEE3] tabular-nums">
                      {Number(allTimeOrders || 0).toLocaleString('en-IN')}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right Column: Clean Bar Chart */}
          <div
            className="lg:col-span-8 h-72 w-full [&_svg]:outline-none [&_svg:focus]:outline-none [&_.recharts-wrapper]:outline-none [&_.recharts-surface]:outline-none"
            style={{ cursor: 'pointer', outline: 'none' }}
          >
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
                  style={{ cursor: 'pointer', outline: 'none' }}
                  onClick={(state) => {
                    if (!state) return;
                    const byPayload = state?.activePayload?.[0]?.payload?.monthKey;
                    const byLabel = state?.activeLabel
                      ? displayedChartData.find((d) => d.month === state.activeLabel)?.monthKey
                      : null;
                    const idx =
                      typeof state?.activeTooltipIndex === 'number'
                        ? state.activeTooltipIndex
                        : -1;
                    const byIndex = idx >= 0 ? displayedChartData[idx]?.monthKey : null;
                    const mk = byPayload || byLabel || byIndex;
                    if (mk) setSelectedMonth(mk);
                  }}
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
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const d = payload[0].payload;
                      return (
                        <div
                          style={{
                            backgroundColor: '#FFFFFF',
                            borderRadius: '14px',
                            border: '1px solid #E3DCCB',
                            color: '#111111',
                            boxShadow: '0 8px 24px rgba(17,17,17,0.08)',
                            fontSize: '12px',
                            fontFamily: 'Inter',
                            padding: '10px 14px',
                          }}
                        >
                          <div className="font-bold text-[#111111] mb-1">{d.month}</div>
                          <div className="text-[#111111] tabular-nums">
                            Revenue: <span className="font-bold">₹{Number(d.revenue || 0).toLocaleString('en-IN')}</span>
                          </div>
                          <div className="text-[#6B665C] tabular-nums">
                            Orders: <span className="font-semibold text-[#111111]">{Number(d.orders || 0).toLocaleString('en-IN')}</span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="revenue"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={44}
                    minPointSize={4}
                    isAnimationActive={true}
                    className="cursor-pointer"
                    background={(props) => {
                      const { x, y, width, height, payload } = props || {};
                      if (!payload || payload.monthKey !== selectedMonth) return null;
                      return (
                        <rect
                          x={x}
                          y={y}
                          width={width}
                          height={height}
                          rx={6}
                          fill="rgba(217, 84, 30, 0.12)"
                        />
                      );
                    }}
                    onClick={(barData) => {
                      const mk = barData?.monthKey || barData?.payload?.monthKey;
                      if (mk) setSelectedMonth(mk);
                    }}
                  >
                    {displayedChartData.map((entry, index) => {
                      const isSelected = entry.monthKey === selectedMonth;
                      return (
                        <Cell
                          key={`cell-${index}`}
                          fill={isSelected ? '#D9541E' : '#111111'}
                          className="cursor-pointer"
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
