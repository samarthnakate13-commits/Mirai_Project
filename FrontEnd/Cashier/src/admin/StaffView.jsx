import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Megaphone,
  Users,
  Building,
  RefreshCw,
  AlertCircle,
  BarChart3,
  Pencil,
  Check,
  X,
  Loader2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';
import { apiCall } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { AlertBell } from './AlertBell';

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

// Animated Number Counter Tween for Instrument Serif figures
const AnimatedCounter = ({ value, prefix = '₹', decimals = 0 }) => {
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

export const StaffView = ({ onNavigateStockLevels }) => {
  const { user } = useAuth();
  const businessName = user?.business_name || 'Mirai Enterprise';

  const [financeRecords, setFinanceRecords] = useState([]);
  const [latestRecord, setLatestRecord] = useState(null);
  const [latestLabel, setLatestLabel] = useState("Oct '26 (latest recorded)");
  const [currentCosts, setCurrentCosts] = useState({
    marketing_cost: 0,
    salary_cost: 0,
    rent_cost: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editingField, setEditingField] = useState(null);
  const [inputValue, setInputValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonthNum = today.getMonth() + 1;

  const fetchStaffData = async () => {
    setLoading(true);
    setError('');

    try {
      const allRecords = await apiCall('/finance/');

      const sortedFinance = (allRecords || []).sort((a, b) => {
        const yearA = Number(a.order_year) || 0;
        const yearB = Number(b.order_year) || 0;
        if (yearA !== yearB) return yearA - yearB;
        const monthA = Number(a.order_month) || 0;
        const monthB = Number(b.order_month) || 0;
        return monthA - monthB;
      });

      setFinanceRecords(sortedFinance);

      if (sortedFinance && sortedFinance.length > 0) {
        const latest = sortedFinance[sortedFinance.length - 1];
        setLatestRecord(latest);
        const mIdx = Math.max(0, Math.min(11, (Number(latest.order_month) || 1) - 1));
        const yStr = latest.order_year ? String(latest.order_year).slice(-2) : '26';
        setLatestLabel(`${MONTH_NAMES[mIdx]} '${yStr} (latest recorded)`);
        setCurrentCosts({
          marketing_cost: Number(latest.marketing_cost || 0),
          salary_cost: Number(latest.salary_cost || 0),
          rent_cost: Number(latest.rent_cost || 0),
        });
      } else {
        setLatestRecord(null);
        setLatestLabel('No cost data recorded yet');
        setCurrentCosts({
          marketing_cost: 0,
          salary_cost: 0,
          rent_cost: 0,
        });
      }
    } catch (err) {
      setError(err.message || 'Failed to fetch business cost breakdown.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStaffData();
  }, []);

  const startEdit = (fieldKey, currentAmount) => {
    setEditingField(fieldKey);
    setInputValue(String(currentAmount || 0));
    setSaveError('');
  };

  const cancelEdit = () => {
    setEditingField(null);
    setInputValue('');
    setSaveError('');
  };

  const saveEdit = async (fieldKey, apiFieldName) => {
    const parsed = Number(inputValue);
    if (Number.isNaN(parsed) || parsed < 0) {
      setSaveError('Enter a valid non-negative number.');
      return;
    }

    setSaving(true);
    setSaveError('');
    const targetYear = latestRecord?.order_year || currentYear;
    const targetMonth = latestRecord?.order_month || currentMonthNum;
    try {
      await apiCall(`/finance/${targetYear}/${targetMonth}`, {
        method: 'PATCH',
        body: JSON.stringify({ [apiFieldName]: parsed }),
      });
      await fetchStaffData();
      setEditingField(null);
      setInputValue('');
    } catch (err) {
      setSaveError(err.message || 'Failed to save cost.');
    } finally {
      setSaving(false);
    }
  };

  const chartData = financeRecords.map((item) => {
    const monthNum = Number(item.order_month) || 1;
    const monthIdx = Math.max(0, Math.min(11, monthNum - 1));
    const monthLabel = MONTH_NAMES[monthIdx];
    const yearStr = item.order_year ? String(item.order_year).slice(-2) : '';

    return {
      month: `${monthLabel} '${yearStr}`,
      marketing: Number(item.marketing_cost || 0),
      salary: Number(item.salary_cost || 0),
      rent: Number(item.rent_cost || 0),
    };
  });

  const tickInterval =
    chartData.length > 12 ? Math.max(1, Math.floor(chartData.length / 10)) : 0;

  const costCards = [
    {
      id: 'marketing',
      apiField: 'marketing_cost',
      label: 'MARKETING COST',
      amount: currentCosts.marketing_cost,
      icon: Megaphone,
      iconTile: 'bg-[rgba(217,84,30,0.12)] text-[#D9541E]',
      description: 'Campaigns, ads, & customer acquisition',
    },
    {
      id: 'salary',
      apiField: 'salary_cost',
      label: 'SALARY COST',
      amount: currentCosts.salary_cost,
      icon: Users,
      iconTile: 'bg-[#111111] text-white',
      description: 'Staff payroll, bonuses, & employee benefits',
    },
    {
      id: 'rent',
      apiField: 'rent_cost',
      label: 'RENT COST',
      amount: currentCosts.rent_cost,
      icon: Building,
      iconTile: 'bg-[#FAF7F0] text-[#111111] border border-[#E3DCCB]',
      description: 'Physical lease & store location rent',
    },
  ];

  const totalFixedCosts = costCards.reduce(
    (acc, c) => acc + (Number(c.amount) || 0),
    0
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="space-y-8 pb-10"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-[#D9541E] uppercase tracking-wider mb-1 font-ui">
            <Users className="w-4 h-4 text-[#D9541E]" />
            <span>OPERATIONAL EXPENSES</span>
          </div>
          <h1 className="text-[34px] sm:text-[40px] font-extrabold text-[#111111] tracking-tight font-heading leading-tight">
            Staff & Recurring Costs
          </h1>
          <p className="text-xs text-[#6B665C] mt-0.5 font-ui">
            Fixed business expenses for {latestLabel} (Marketing, Salary, Rent)
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={fetchStaffData}
            disabled={loading}
            className="h-[38px] inline-flex items-center gap-2 px-5 rounded-full border border-[#111111] bg-white text-[#111111] font-semibold text-xs hover:bg-[#111111] hover:text-[#F3EEE3] transition-all duration-200 cursor-pointer shadow-sm font-ui"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D9541E] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Costs</span>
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
            onClick={fetchStaffData}
            className="underline font-bold hover:text-[#111111] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* 3 Cost KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {costCards.map((card, idx) => {
          const Icon = card.icon;
          const isEditing = editingField === card.id;

          return (
            <motion.div
              key={card.id}
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.08, duration: 0.35, ease: 'easeOut' }}
              whileHover={{ y: -2 }}
              className="bg-white rounded-[24px] border border-[#E3DCCB] p-6 shadow-sm flex flex-col justify-between space-y-4 transition-shadow hover:shadow-md"
            >
              <div className="flex items-start justify-between">
                <div className="space-y-1 flex-1">
                  <span className="text-[11px] font-bold text-[#6B665C] uppercase tracking-[0.16em] font-ui">
                    {card.label}
                  </span>

                  {loading ? (
                    <div className="h-10 w-28 bg-[#FAF7F0] border border-[#E3DCCB] rounded-lg animate-pulse my-1" />
                  ) : isEditing ? (
                    <div className="space-y-2 pt-1 font-ui">
                      <div className="flex items-center gap-2">
                        <span className="text-xl font-bold text-[#111111]">₹</span>
                        <input
                          type="number"
                          min="0"
                          autoFocus
                          value={inputValue}
                          onChange={(e) => setInputValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveEdit(card.id, card.apiField);
                            if (e.key === 'Escape') cancelEdit();
                          }}
                          className="w-32 h-11 text-lg font-bold text-[#111111] bg-[#FAF7F0] border border-[#111111] rounded-[10px] px-3 focus:outline-none"
                        />
                        <button
                          onClick={() => saveEdit(card.id, card.apiField)}
                          disabled={saving}
                          className="w-8 h-8 rounded-full bg-[#111111] text-white hover:bg-[#D9541E] flex items-center justify-center transition-all cursor-pointer shrink-0 shadow-xs"
                          title="Save cost"
                        >
                          {saving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          onClick={cancelEdit}
                          disabled={saving}
                          className="w-8 h-8 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] text-[#6B665C] hover:text-[#111111] flex items-center justify-center transition-all cursor-pointer shrink-0"
                          title="Cancel"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      {saveError && (
                        <p className="text-[11px] font-semibold text-[#A63812]">
                          {saveError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5 pt-1">
                      <div className="text-[40px] sm:text-[46px] font-normal text-[#111111] tracking-tight font-serif leading-none">
                        <AnimatedCounter value={card.amount} prefix="₹" decimals={0} />
                      </div>
                      <button
                        onClick={() => startEdit(card.id, card.amount)}
                        className="w-7 h-7 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] hover:border-[#111111] text-[#6B665C] hover:text-[#111111] flex items-center justify-center transition-all cursor-pointer shrink-0"
                        title={`Edit ${card.label}`}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>

                <div
                  className={`w-12 h-12 rounded-[14px] flex items-center justify-center shrink-0 ${card.iconTile}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
              </div>

              <div className="pt-3 border-t border-[#E3DCCB] text-[11.5px] text-[#6B665C] font-ui font-medium flex items-center justify-between">
                <span>{card.description}</span>
                <span className="px-2.5 py-0.5 rounded-full font-bold text-[10px] bg-[#FAF7F0] border border-[#E3DCCB] text-[#6B665C] uppercase tracking-wider">
                  Monthly
                </span>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Grouped Month-over-Month Bar Chart */}
      <motion.div
        whileHover={{ y: -1 }}
        transition={{ duration: 0.2 }}
        className="bg-white rounded-[24px] border border-[#E3DCCB] p-6 lg:p-8 space-y-6 shadow-sm"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E3DCCB] gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#D9541E] uppercase tracking-widest mb-1 font-ui">
              <BarChart3 className="w-4 h-4 text-[#D9541E]" />
              <span>COST COMPARISON TREND</span>
            </div>
            <h2 className="text-[22px] font-extrabold text-[#111111] font-heading tracking-tight">
              Month-over-Month Cost Categories
            </h2>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto font-ui">
            <div className="text-xs font-semibold text-[#6B665C] bg-[#FAF7F0] border border-[#E3DCCB] px-3.5 py-1.5 rounded-full">
              Total Current Outflow:{' '}
              <span className="font-bold text-[#111111]">
                ₹{totalFixedCosts.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>

        <div className="h-80 w-full pt-2">
          {loading ? (
            <div className="h-full w-full flex flex-col items-center justify-center bg-[#FAF7F0] rounded-[18px] border border-dashed border-[#E3DCCB]">
              <div className="w-8 h-8 rounded-full border-2 border-[#D9541E] border-t-transparent animate-spin mb-2" />
              <span className="text-xs font-semibold text-[#6B665C] font-ui">
                Loading cost comparison chart...
              </span>
            </div>
          ) : chartData.length === 0 ? (
            <div className="h-full w-full flex flex-col items-center justify-center bg-[#FAF7F0] rounded-[18px] text-center p-4">
              <p className="text-xs font-bold text-[#6B665C] font-ui">
                No cost data recorded yet
              </p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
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
                  formatter={(val, name) => [
                    `₹${Number(val).toLocaleString('en-IN')}`,
                    name.charAt(0).toUpperCase() + name.slice(1) + ' Cost',
                  ]}
                />
                <Legend
                  wrapperStyle={{ paddingTop: '20px', fontSize: '12px', fontWeight: 600, fontFamily: 'Inter' }}
                  iconType="circle"
                />
                <Bar
                  dataKey="marketing"
                  name="Marketing"
                  fill="#D9541E"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={true}
                />
                <Bar
                  dataKey="salary"
                  name="Salary"
                  fill="#111111"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={true}
                />
                <Bar
                  dataKey="rent"
                  name="Rent"
                  fill="#B8AD96"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={true}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
