import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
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
  Receipt,
  Zap,
  Wrench,
  Trash2,
  Plus,
  ChevronDown,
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
import { AlertBell } from './AlertBell';

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const formatMonthLabel = (yyyyMm) => {
  if (!yyyyMm || !yyyyMm.includes('-')) return yyyyMm || '';
  const [y, m] = yyyyMm.split('-');
  const mIdx = Math.max(0, Math.min(11, (parseInt(m, 10) || 1) - 1));
  return `${MONTH_NAMES[mIdx]} '${y.slice(-2)}`;
};

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

const AnimatedCounter = ({ value, prefix = '₹', decimals = 0, resetKey = '' }) => {
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    const endVal = Number(value) || 0;
    if (prefersReducedMotion()) {
      setDisplayValue(endVal);
      return;
    }

    let startTimestamp = null;
    const startVal = 0;
    const duration = 800;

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
  }, [value, resetKey]);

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

// Plain SVG Donut chart (no external chart library)
const CategoryDonut = ({
  electricityTotal,
  maintenanceTotal,
  total,
  drawn,
  hoveredCategory,
  onHoverCategory,
  resetKey,
}) => {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const elecPct = total > 0 ? electricityTotal / total : 0;
  const maintPct = total > 0 ? maintenanceTotal / total : 0;
  const elecDash = elecPct * circumference;
  const maintDash = maintPct * circumference;

  // Mid-angles in screen coordinates (starting at 12 o'clock = -PI/2, clockwise)
  const elecMidAngle = -Math.PI / 2 + (elecPct * 2 * Math.PI) / 2;
  const maintMidAngle =
    -Math.PI / 2 + elecPct * 2 * Math.PI + (maintPct * 2 * Math.PI) / 2;

  const getSliceTransform = (name, midAngle) => {
    if (hoveredCategory !== name || prefersReducedMotion()) return 'translate(0px, 0px)';
    const dx = Math.cos(midAngle) * 6;
    const dy = Math.sin(midAngle) * 6;
    return `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
  };

  const getSliceOpacity = (name) => {
    if (!hoveredCategory) return 1;
    return hoveredCategory === name ? 1 : 0.6;
  };

  const hoveredAmount =
    hoveredCategory === 'Electricity'
      ? electricityTotal
      : hoveredCategory === 'Maintenance'
      ? maintenanceTotal
      : total;

  const hoveredPct =
    hoveredCategory === 'Electricity'
      ? Math.round(elecPct * 100)
      : hoveredCategory === 'Maintenance'
      ? Math.round(maintPct * 100)
      : 100;

  return (
    <div className="w-full max-w-[180px] aspect-square mx-auto relative flex items-center justify-center">
      <svg viewBox="-10 -10 140 140" className="w-full h-full overflow-visible">
        {total <= 0 ? (
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#E3DCCB"
            strokeWidth="14"
          />
        ) : (
          <>
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="#FAF7F0"
              strokeWidth="14"
            />
            {maintenanceTotal > 0 && (
              <g
                style={{
                  transform: getSliceTransform('Maintenance', maintMidAngle),
                  opacity: getSliceOpacity('Maintenance'),
                  transition: 'transform 200ms ease, opacity 200ms ease',
                  cursor: 'pointer',
                }}
                onMouseEnter={() => onHoverCategory('Maintenance')}
                onMouseLeave={() => onHoverCategory(null)}
              >
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke="#111111"
                  strokeWidth={hoveredCategory === 'Maintenance' ? 17 : 14}
                  strokeDasharray={`${drawn ? maintDash : 0} ${circumference}`}
                  strokeDashoffset={-elecDash}
                  transform="rotate(-90 60 60)"
                  style={{
                    transition: prefersReducedMotion()
                      ? 'none'
                      : 'stroke-dasharray 800ms cubic-bezier(0.22, 1, 0.36, 1), stroke-width 200ms ease',
                  }}
                />
              </g>
            )}
            {electricityTotal > 0 && (
              <g
                style={{
                  transform: getSliceTransform('Electricity', elecMidAngle),
                  opacity: getSliceOpacity('Electricity'),
                  transition: 'transform 200ms ease, opacity 200ms ease',
                  cursor: 'pointer',
                }}
                onMouseEnter={() => onHoverCategory('Electricity')}
                onMouseLeave={() => onHoverCategory(null)}
              >
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke="#D9541E"
                  strokeWidth={hoveredCategory === 'Electricity' ? 17 : 14}
                  strokeDasharray={`${drawn ? elecDash : 0} ${circumference}`}
                  strokeDashoffset={0}
                  transform="rotate(-90 60 60)"
                  style={{
                    transition: prefersReducedMotion()
                      ? 'none'
                      : 'stroke-dasharray 800ms cubic-bezier(0.22, 1, 0.36, 1), stroke-width 200ms ease',
                  }}
                />
              </g>
            )}
          </>
        )}
      </svg>

      {/* Centered ring hole text */}
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
        {total <= 0 ? (
          <div className="max-w-[84px] text-[11px] font-semibold text-[#6B665C] leading-tight">
            <div>No expenses</div>
            <div>yet</div>
          </div>
        ) : hoveredCategory ? (
          <div className="max-w-[92px]">
            <div className="text-[9px] font-bold text-[#D9541E] uppercase tracking-wider truncate">
              {hoveredCategory}
            </div>
            <div className="text-base font-serif text-[#111111] leading-tight tabular-nums">
              ₹{Number(hoveredAmount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
            <div className="text-[10px] font-semibold text-[#6B665C] tabular-nums">
              {hoveredPct}%
            </div>
          </div>
        ) : (
          <div className="max-w-[92px]">
            <div className="text-[9px] font-bold text-[#6B665C] uppercase tracking-wider">
              TOTAL
            </div>
            <div className="text-lg font-serif text-[#111111] leading-tight tabular-nums">
              <AnimatedCounter value={total} prefix="₹" decimals={0} resetKey={resetKey} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const ExpensesView = ({ onNavigateStockLevels, onToast }) => {
  const [financeRecords, setFinanceRecords] = useState([]);
  const [latestRecord, setLatestRecord] = useState(null);
  const [latestLabel, setLatestLabel] = useState("Oct '26 (latest recorded)");
  const [currentCosts, setCurrentCosts] = useState({
    marketing_cost: 0,
    salary_cost: 0,
    rent_cost: 0,
  });

  // Inline edit state for recurring costs
  const [editingField, setEditingField] = useState(null);
  const [inputValue, setInputValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Logged expenses state (keyed by month for exact per-month lookup)
  const [selectedMonth, setSelectedMonth] = useState('');
  const [expensesList, setExpensesList] = useState([]);
  const [allEntriesModalOpen, setAllEntriesModalOpen] = useState(false);
  const [summaryByMonth, setSummaryByMonth] = useState({});
  const [monthlyExpenses, setMonthlyExpenses] = useState([]);

  // Add expense form state (4 fields only)
  const todayStr = new Date().toISOString().slice(0, 10);
  const currentMonthKey = todayStr.slice(0, 7);
  const [expenseDate, setExpenseDate] = useState(todayStr);
  const [expenseCategory, setExpenseCategory] = useState('Electricity');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseNote, setExpenseNote] = useState('');
  const [formError, setFormError] = useState('');
  const [submittingExpense, setSubmittingExpense] = useState(false);

  // Delete confirm state
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Section 6d donut animation & hover state
  const [chartDrawn, setChartDrawn] = useState(false);
  const [hoveredCategory, setHoveredCategory] = useState(null);

  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonthNum = today.getMonth() + 1;

  const fetchMonthDetails = async (monthKey) => {
    if (!monthKey) return;
    const [listRes, summaryRes, monthlyRes] = await Promise.all([
      apiCall(`/expenses/?month=${encodeURIComponent(monthKey)}`),
      apiCall(`/expenses/summary?month=${encodeURIComponent(monthKey)}`),
      apiCall('/expenses/monthly'),
    ]);
    setExpensesList(Array.isArray(listRes) ? listRes : []);
    if (summaryRes) {
      setSummaryByMonth((prev) => ({ ...prev, [monthKey]: summaryRes }));
    }
    setMonthlyExpenses(Array.isArray(monthlyRes) ? monthlyRes : []);
  };

  const fetchAllData = async (overrideMonth = null) => {
    setLoading(true);
    setError('');

    try {
      const [allRecords, monthlyRes] = await Promise.all([
        apiCall('/finance/'),
        apiCall('/expenses/monthly'),
      ]);

      const sortedFinance = (allRecords || []).sort((a, b) => {
        const yearA = Number(a.order_year) || 0;
        const yearB = Number(b.order_year) || 0;
        if (yearA !== yearB) return yearA - yearB;
        const monthA = Number(a.order_month) || 0;
        const monthB = Number(b.order_month) || 0;
        return monthA - monthB;
      });

      setFinanceRecords(sortedFinance);
      setMonthlyExpenses(Array.isArray(monthlyRes) ? monthlyRes : []);

      let defaultMonthKey = currentMonthKey;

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
        defaultMonthKey = `${Number(latest.order_year)}-${String(Number(latest.order_month)).padStart(2, '0')}`;
      } else {
        setLatestRecord(null);
        setLatestLabel('No cost data recorded yet');
        setCurrentCosts({ marketing_cost: 0, salary_cost: 0, rent_cost: 0 });
      }

      const activeMonth = overrideMonth || selectedMonth || defaultMonthKey;
      if (!selectedMonth) {
        setSelectedMonth(activeMonth);
      }
      await fetchMonthDetails(activeMonth);
    } catch (err) {
      setError(err.message || 'Failed to fetch operational expenses.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllData();
  }, []);

  const handleMonthFilterChange = async (e) => {
    const nextMonth = e.target.value;
    setSelectedMonth(nextMonth);
    setAllEntriesModalOpen(false);
    setConfirmDeleteId(null);
    try {
      await fetchMonthDetails(nextMonth);
    } catch (err) {
      onToast?.(err.message || 'Failed to load month expenses', 'error');
    }
  };

  // Recurring cost inline edit handlers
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
      await fetchAllData(selectedMonth);
      setEditingField(null);
      setInputValue('');
    } catch (err) {
      setSaveError(err.message || 'Failed to save cost.');
    } finally {
      setSaving(false);
    }
  };

  // Add expense handler
  const handleAddExpense = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!expenseDate) {
      setFormError('Please select an expense date.');
      return;
    }
    if (!expenseCategory) {
      setFormError('Please select a category (Electricity or Maintenance).');
      return;
    }
    const parsedAmt = Number(expenseAmount);
    if (!expenseAmount || Number.isNaN(parsedAmt) || parsedAmt <= 0) {
      setFormError('Amount must be greater than 0.');
      return;
    }

    setSubmittingExpense(true);
    try {
      await apiCall('/expenses/', {
        method: 'POST',
        body: JSON.stringify({
          expense_date: expenseDate,
          category: expenseCategory,
          amount: parsedAmt,
          note: expenseNote.trim() || null,
        }),
      });

      const targetMonth = expenseDate.slice(0, 7);
      setExpenseAmount('');
      setExpenseNote('');
      setExpenseDate(todayStr);
      setSelectedMonth(targetMonth);
      await fetchAllData(targetMonth);
      onToast?.('Expense logged successfully.', 'success');
    } catch (err) {
      setFormError(err.message || 'Failed to add expense.');
    } finally {
      setSubmittingExpense(false);
    }
  };

  const handleDeleteExpense = async (id) => {
    setDeletingId(id);
    try {
      await apiCall(`/expenses/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      await fetchAllData(selectedMonth);
      onToast?.('Expense removed.', 'success');
    } catch (err) {
      onToast?.(err.message || 'Failed to delete expense.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  // Available months: /expenses/monthly + chart months (financeRecords) + current month
  const monthOptions = useMemo(() => {
    const set = new Set([currentMonthKey]);
    financeRecords.forEach((f) => {
      if (f.order_year && f.order_month) {
        set.add(`${Number(f.order_year)}-${String(Number(f.order_month)).padStart(2, '0')}`);
      }
    });
    monthlyExpenses.forEach((m) => {
      if (m.month) set.add(m.month);
    });
    if (selectedMonth) set.add(selectedMonth);
    return Array.from(set)
      .sort()
      .reverse()
      .map((m) => ({ value: m, label: formatMonthLabel(m) }));
  }, [financeRecords, monthlyExpenses, selectedMonth, currentMonthKey]);

  // ONE shared recurring total + ONE shared outflow(month) function for 6b & 6e
  const recurringTotal =
    Number(currentCosts.marketing_cost || 0) +
    Number(currentCosts.salary_cost || 0) +
    Number(currentCosts.rent_cost || 0);

  const outflow = (month) => recurringTotal + Number(summaryByMonth[month]?.total ?? 0);

  const activeSummary = summaryByMonth[selectedMonth] || {
    month: selectedMonth,
    total: 0,
    count: 0,
    by_category: [
      { category: 'Electricity', total: 0 },
      { category: 'Maintenance', total: 0 },
    ],
  };

  const summaryTotal = Number(activeSummary.total ?? 0);
  const selectedMonthOutflow = outflow(selectedMonth);

  // Combined chart data: finance recurring costs + logged expenses by YYYY-MM
  const chartData = useMemo(() => {
    const map = new Map();

    for (const item of financeRecords) {
      const y = Number(item.order_year) || 2026;
      const m = Number(item.order_month) || 1;
      const key = `${y}-${String(m).padStart(2, '0')}`;
      map.set(key, {
        key,
        month: formatMonthLabel(key),
        marketing: Number(item.marketing_cost || 0),
        salary: Number(item.salary_cost || 0),
        rent: Number(item.rent_cost || 0),
        logged: 0,
      });
    }

    for (const exp of monthlyExpenses) {
      const key = exp.month;
      if (map.has(key)) {
        map.get(key).logged = Number(exp.total || 0);
      } else {
        map.set(key, {
          key,
          month: formatMonthLabel(key),
          marketing: 0,
          salary: 0,
          rent: 0,
          logged: Number(exp.total || 0),
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [financeRecords, monthlyExpenses]);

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

  // Horizontal category breakdown values & % share
  const electricityTotal =
    activeSummary.by_category?.find((c) => c.category === 'Electricity')?.total || 0;
  const maintenanceTotal =
    activeSummary.by_category?.find((c) => c.category === 'Maintenance')?.total || 0;

  const biggestEntry = useMemo(() => {
    if (!expensesList || expensesList.length === 0) return null;
    return expensesList.reduce(
      (max, cur) => (Number(cur.amount || 0) > Number(max.amount || 0) ? cur : max),
      expensesList[0]
    );
  }, [expensesList]);

  const visibleEntries = expensesList.slice(0, 3);

  const renderEntryRow = (entry, compact = false) => {
    const isConfirming = confirmDeleteId === entry.id;
    const cellPy = compact ? 'py-4' : 'py-2.5';
    return (
      <tr key={entry.id} className="hover:bg-[#FAF7F0] transition-colors">
        <td className={`${cellPy} px-3 font-medium text-[#111111] whitespace-nowrap tabular-nums`}>
          {entry.expense_date}
        </td>
        <td className={`${cellPy} px-3 whitespace-nowrap`}>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              entry.category === 'Electricity'
                ? 'bg-[rgba(217,84,30,0.12)] text-[#D9541E] border-[rgba(217,84,30,0.25)]'
                : 'bg-[#FAF7F0] text-[#111111] border-[#E3DCCB]'
            }`}
          >
            {entry.category === 'Electricity' ? (
              <Zap className="w-3 h-3" />
            ) : (
              <Wrench className="w-3 h-3" />
            )}
            <span>{entry.category}</span>
          </span>
        </td>
        <td className={`${cellPy} px-3 text-[#6B665C] truncate max-w-[200px]`}>
          {entry.note || '—'}
        </td>
        <td className={`${cellPy} px-3 text-right font-bold text-[#111111] tabular-nums whitespace-nowrap`}>
          ₹{Number(entry.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
        </td>
        <td className={`${cellPy} px-3 text-right whitespace-nowrap`}>
          {isConfirming ? (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleDeleteExpense(entry.id)}
                disabled={deletingId === entry.id}
                className="px-2.5 py-1 rounded-full bg-[#D9541E] text-white text-[11px] font-bold hover:bg-[#BF4615] cursor-pointer"
              >
                {deletingId === entry.id ? '...' : 'Confirm'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-2.5 py-1 rounded-full border border-[#E3DCCB] bg-white text-[#6B665C] text-[11px] font-semibold hover:text-[#111111] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDeleteId(entry.id)}
              className="p-1.5 rounded-full text-[#6B665C] hover:text-[#D9541E] hover:bg-white transition-colors cursor-pointer"
              title="Delete expense"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </td>
      </tr>
    );
  };

  // Close floating entries panel on Escape
  useEffect(() => {
    if (!allEntriesModalOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setAllEntriesModalOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [allEntriesModalOpen]);

  // Trigger donut + bars animation on mount and when selectedMonth or summaryTotal changes
  useEffect(() => {
    if (prefersReducedMotion()) {
      setChartDrawn(true);
      return;
    }
    setChartDrawn(false);
    const raf = requestAnimationFrame(() => {
      const raf2 = requestAnimationFrame(() => {
        setChartDrawn(true);
      });
      return () => cancelAnimationFrame(raf2);
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedMonth, summaryTotal]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="flex flex-col gap-4 pb-8"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-[#D9541E] uppercase tracking-wider mb-1 font-ui">
            <Receipt className="w-4 h-4 text-[#D9541E]" />
            <span>OPERATIONAL EXPENSES</span>
          </div>
          <h1 className="text-[34px] sm:text-[40px] font-extrabold text-[#111111] tracking-tight font-heading leading-tight">
            Expenses
          </h1>
          <p className="text-xs text-[#6B665C] mt-0.5 font-ui">
            Recurring monthly costs and logged electricity &amp; maintenance expenses for {latestLabel}
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => fetchAllData(selectedMonth)}
            disabled={loading}
            className="h-[38px] inline-flex items-center gap-2 px-5 rounded-full border border-[#111111] bg-white text-[#111111] font-semibold text-xs hover:bg-[#111111] hover:text-[#F3EEE3] transition-all duration-200 cursor-pointer shadow-sm font-ui"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D9541E] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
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
            onClick={() => fetchAllData(selectedMonth)}
            className="underline font-bold hover:text-[#111111] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* 6a) Section: Recurring monthly costs */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[18px] font-extrabold text-[#111111] font-heading tracking-tight">
            Recurring monthly costs
          </h2>
          <span className="text-xs text-[#6B665C] font-ui">{latestLabel}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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
                className="bg-white rounded-[20px] border border-[#E3DCCB] p-5 shadow-sm flex flex-col justify-between transition-shadow hover:shadow-md"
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
                        <div className="text-[40px] sm:text-[44px] font-normal text-[#111111] tracking-tight font-serif leading-none">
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
                    className={`w-11 h-11 rounded-[12px] flex items-center justify-center shrink-0 ${card.iconTile}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-[#E3DCCB] text-[11.5px] text-[#6B665C] font-ui font-medium flex items-center justify-between">
                  <span>{card.description}</span>
                  <span className="px-2.5 py-0.5 rounded-full font-bold text-[10px] bg-[#FAF7F0] border border-[#E3DCCB] text-[#6B665C] uppercase tracking-wider">
                    Monthly
                  </span>
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* 6b) Stat strip for the selected month (same grid-cols-3 gap-3 as 6a, py-3) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3 font-ui">
        <div className="bg-white rounded-[18px] border border-[#E3DCCB] px-5 py-3 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-[#6B665C] uppercase tracking-wider">
              Logged expenses ({formatMonthLabel(selectedMonth)})
            </div>
            <div className="text-2xl font-normal font-serif text-[#111111] mt-0.5 tabular-nums">
              ₹{summaryTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </div>
          </div>
          <div className="w-9 h-9 rounded-[10px] bg-[rgba(217,84,30,0.12)] text-[#D9541E] flex items-center justify-center">
            <Zap className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white rounded-[18px] border border-[#E3DCCB] px-5 py-3 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-[#6B665C] uppercase tracking-wider">
              Total outflow ({formatMonthLabel(selectedMonth)})
            </div>
            <div className="text-2xl font-normal font-serif text-[#111111] mt-0.5 tabular-nums">
              ₹{selectedMonthOutflow.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </div>
          </div>
          <div className="w-9 h-9 rounded-[10px] bg-[#111111] text-white flex items-center justify-center">
            <Receipt className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white rounded-[18px] border border-[#E3DCCB] px-5 py-3 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-[#6B665C] uppercase tracking-wider">
              Entries logged
            </div>
            <div className="text-2xl font-normal font-serif text-[#111111] mt-0.5 tabular-nums">
              {activeSummary.count || 0}
            </div>
          </div>
          <div className="w-9 h-9 rounded-[10px] bg-[#FAF7F0] border border-[#E3DCCB] text-[#111111] flex items-center justify-center">
            <Wrench className="w-4 h-4" />
          </div>
        </div>
      </section>

      {/* 6c) & 6d) Electricity and maintenance + This month by category */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* 6c Card */}
        <div className="lg:col-span-8 h-full bg-white rounded-[20px] border border-[#E3DCCB] p-5 flex flex-col gap-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E3DCCB]">
            <div>
              <div className="text-xs font-bold text-[#D9541E] uppercase tracking-widest mb-0.5 font-ui">
                LOGGED BILLS
              </div>
              <h2 className="text-[20px] font-extrabold text-[#111111] font-heading tracking-tight">
                Electricity and maintenance
              </h2>
            </div>

            {/* Real <select> month filter pill */}
            <div className="relative font-ui">
              <select
                value={selectedMonth}
                onChange={handleMonthFilterChange}
                aria-label="Filter expenses by month"
                className="appearance-none h-9 pl-4 pr-9 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] hover:border-[#111111] text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#111111] cursor-pointer transition-colors"
              >
                {monthOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#6B665C] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          {/* 2x2 field grid + right-aligned auto-width Add expense button */}
          <form onSubmit={handleAddExpense} className="space-y-3 font-ui">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                aria-label="Expense date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                required
                className="w-full h-12 px-3.5 rounded-[12px] bg-[#FAF7F0] border border-[#E3DCCB] text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#111111] focus:bg-white transition-all"
              />

              <div className="relative">
                <select
                  aria-label="Expense category"
                  value={expenseCategory}
                  onChange={(e) => setExpenseCategory(e.target.value)}
                  className="appearance-none w-full h-12 pl-3.5 pr-9 rounded-[12px] bg-[#FAF7F0] border border-[#E3DCCB] text-xs font-semibold text-[#111111] focus:outline-none focus:border-[#111111] focus:bg-white cursor-pointer transition-all"
                >
                  <option value="Electricity">Electricity</option>
                  <option value="Maintenance">Maintenance</option>
                </select>
                <ChevronDown className="w-4 h-4 text-[#6B665C] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <input
                type="number"
                aria-label="Expense amount"
                min="0.01"
                step="0.01"
                placeholder="Amount (₹)"
                value={expenseAmount}
                onChange={(e) => setExpenseAmount(e.target.value)}
                className="w-full h-12 px-3.5 rounded-[12px] bg-[#FAF7F0] border border-[#E3DCCB] text-xs font-semibold text-[#111111] placeholder-[#6B665C] focus:outline-none focus:border-[#111111] focus:bg-white transition-all tabular-nums"
              />

              <input
                type="text"
                aria-label="Expense note"
                placeholder="Note (optional)"
                value={expenseNote}
                onChange={(e) => setExpenseNote(e.target.value)}
                className="w-full h-12 px-3.5 rounded-[12px] bg-[#FAF7F0] border border-[#E3DCCB] text-xs font-medium text-[#111111] placeholder-[#6B665C] focus:outline-none focus:border-[#111111] focus:bg-white transition-all"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-semibold text-[#A63812]">
                {formError && <span>{formError}</span>}
              </div>
              <motion.button
                type="submit"
                disabled={submittingExpense}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="h-12 px-6 rounded-[12px] bg-[#D9541E] hover:bg-[#BF4615] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {submittingExpense ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Add expense</span>
              </motion.button>
            </div>
          </form>

          {/* Entries area: flex-1 flex-col with constant-height 3-row box + bottom View all slot */}
          <div className="flex-1 flex flex-col">
            <div className="h-[198px] flex flex-col">
              {expensesList.length === 0 ? (
                <div className="flex-1 flex items-center justify-center px-4 text-center rounded-[14px] bg-[#FAF7F0] border border-dashed border-[#E3DCCB] text-xs font-medium text-[#6B665C] font-ui">
                  Log an electricity or maintenance bill above to start tracking this month.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse font-ui">
                    <thead>
                      <tr className="border-b border-[#E3DCCB] text-[11px] font-bold text-[#6B665C] uppercase tracking-wider">
                        <th className="py-2 px-3 whitespace-nowrap">Date</th>
                        <th className="py-2 px-3 whitespace-nowrap">Category</th>
                        <th className="py-2 px-3">Note</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">Amount</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE9DA] text-xs">
                      {visibleEntries.map((entry) => renderEntryRow(entry, true))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div
              className={`mt-auto py-3 h-[42px] flex items-center justify-center font-ui ${
                expensesList.length > 3 ? 'border-t border-[#E3DCCB]' : ''
              }`}
            >
              {expensesList.length > 3 && (
                <button
                  type="button"
                  onClick={() => setAllEntriesModalOpen(true)}
                  className="text-xs font-bold text-[#D9541E] hover:text-[#111111] transition-colors cursor-pointer"
                >
                  View all ({expensesList.length})
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 6d) This month by category: header -> donut -> two thin bars -> Biggest entry (mt-auto) */}
        <div className="lg:col-span-4 h-full flex flex-col bg-white rounded-[20px] border border-[#E3DCCB] p-5 shadow-sm font-ui">
          <div className="pb-2.5 mb-3 border-b border-[#E3DCCB] flex items-end justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-[#D9541E] uppercase tracking-widest mb-0.5">
                CATEGORY SPLIT
              </div>
              <h3 className="text-[18px] font-extrabold text-[#111111] font-heading">
                This month by category
              </h3>
              <p className="text-xs text-[#6B665C] mt-0.5">{formatMonthLabel(selectedMonth)}</p>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-bold text-[#6B665C] uppercase tracking-wider">
                Month total
              </div>
              <div className="text-2xl font-serif text-[#111111] leading-none tabular-nums">
                ₹{summaryTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          <div className="flex-1 flex flex-col justify-between py-2 gap-4">
            <div className="my-2 flex items-center justify-center">
              <CategoryDonut
                electricityTotal={electricityTotal}
                maintenanceTotal={maintenanceTotal}
                total={summaryTotal}
                drawn={chartDrawn}
                hoveredCategory={hoveredCategory}
                onHoverCategory={setHoveredCategory}
                resetKey={selectedMonth}
              />
            </div>

            <div className="flex flex-col gap-3 pb-1">
              {[
                { name: 'Electricity', total: electricityTotal, barColor: '#D9541E' },
                { name: 'Maintenance', total: maintenanceTotal, barColor: '#111111' },
              ].map((cat) => {
                const pct = summaryTotal > 0 ? Math.round((cat.total / summaryTotal) * 100) : 0;
                const isHighlighted = hoveredCategory === cat.name;
                const isDimmed = hoveredCategory && !isHighlighted;
                return (
                  <div
                    key={cat.name}
                    onMouseEnter={() => summaryTotal > 0 && setHoveredCategory(cat.name)}
                    onMouseLeave={() => setHoveredCategory(null)}
                    style={{ opacity: isDimmed ? 0.6 : 1, transition: 'opacity 200ms ease' }}
                    className={`space-y-1 rounded-[10px] p-1.5 -mx-1.5 cursor-pointer transition-colors ${
                      isHighlighted ? 'bg-[#FAF7F0]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#111111] flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: cat.barColor }}
                        />
                        <span>{cat.name}</span>
                      </span>
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="text-[11px] font-semibold text-[#6B665C]">{pct}%</span>
                        <span className="font-bold text-[#111111]">
                          <AnimatedCounter
                            value={cat.total}
                            prefix="₹"
                            decimals={0}
                            resetKey={selectedMonth}
                          />
                        </span>
                      </div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#FAF7F0] border border-[#E3DCCB] overflow-hidden">
                      <div
                        style={{
                          width: chartDrawn ? `${pct}%` : '0%',
                          backgroundColor: cat.barColor,
                          transition: prefersReducedMotion()
                            ? 'none'
                            : 'width 800ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                        className="h-full rounded-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-auto pt-3 border-t border-[#E3DCCB] flex items-center justify-between text-xs">
            <span className="font-semibold text-[#6B665C]">Biggest entry</span>
            {biggestEntry ? (
              <span className="font-bold text-[#111111] tabular-nums truncate max-w-[180px]">
                {biggestEntry.category} · ₹
                {Number(biggestEntry.amount || 0).toLocaleString('en-IN', {
                  maximumFractionDigits: 2,
                })}
              </span>
            ) : (
              <span className="font-medium text-[#6B665C]">None yet</span>
            )}
          </div>
        </div>
      </div>

      {/* 6e) Month-over-Month Cost Categories Chart */}
      <motion.div
        whileHover={{ y: -1 }}
        transition={{ duration: 0.2 }}
        className="bg-white rounded-[20px] border border-[#E3DCCB] p-5 space-y-4 shadow-sm"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#E3DCCB] gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-[#D9541E] uppercase tracking-widest mb-0.5 font-ui">
              <BarChart3 className="w-4 h-4 text-[#D9541E]" />
              <span>COST COMPARISON TREND</span>
            </div>
            <h2 className="text-[20px] font-extrabold text-[#111111] font-heading tracking-tight">
              Month-over-Month Cost Categories
            </h2>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto font-ui">
            <div className="text-xs font-semibold text-[#6B665C] bg-[#FAF7F0] border border-[#E3DCCB] px-3.5 py-1.5 rounded-full">
              Total Current Outflow:{' '}
              <span className="font-bold text-[#111111] tabular-nums">
                ₹{selectedMonthOutflow.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>

        <div className="h-80 w-full pt-1">
          {loading ? (
            <div className="h-full w-full flex flex-col items-center justify-center bg-[#FAF7F0] rounded-[16px] border border-dashed border-[#E3DCCB]">
              <div className="w-8 h-8 rounded-full border-2 border-[#D9541E] border-t-transparent animate-spin mb-2" />
              <span className="text-xs font-semibold text-[#6B665C] font-ui">
                Loading cost comparison chart...
              </span>
            </div>
          ) : chartData.length === 0 ? (
            <div className="h-full w-full flex flex-col items-center justify-center bg-[#FAF7F0] rounded-[16px] text-center p-4">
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
                    name,
                  ]}
                />
                <Legend
                  wrapperStyle={{ paddingTop: '16px', fontSize: '12px', fontWeight: 600, fontFamily: 'Inter' }}
                  iconType="circle"
                />
                <Bar
                  dataKey="marketing"
                  name="Marketing"
                  fill="#D9541E"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={24}
                  isAnimationActive={true}
                />
                <Bar
                  dataKey="salary"
                  name="Salary"
                  fill="#111111"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={24}
                  isAnimationActive={true}
                />
                <Bar
                  dataKey="rent"
                  name="Rent"
                  fill="#B8AD96"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={24}
                  isAnimationActive={true}
                />
                <Bar
                  dataKey="logged"
                  name="Logged expenses"
                  fill="#6B665C"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={24}
                  isAnimationActive={true}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </motion.div>

      {/* Floating Panel Modal for View all (N) entries */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {allEntriesModalOpen && (
              <div
                onClick={() => setAllEntriesModalOpen(false)}
                className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111111]/45"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-3xl bg-white border border-[#E3DCCB] rounded-[24px] shadow-[0_20px_60px_rgba(17,17,17,0.18)] overflow-hidden font-ui"
                >
                  <div className="px-6 py-4 bg-[#FAF7F0] border-b border-[#E3DCCB] flex items-center justify-between">
                    <div>
                      <div className="text-[11px] font-bold text-[#D9541E] uppercase tracking-widest">
                        {formatMonthLabel(selectedMonth)}
                      </div>
                      <h3 className="text-[18px] font-extrabold text-[#111111] font-heading">
                        All logged expenses ({expensesList.length})
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAllEntriesModalOpen(false)}
                      aria-label="Close all expenses panel"
                      className="p-2 rounded-full hover:bg-[#E3DCCB]/40 text-[#6B665C] hover:text-[#111111] transition-colors cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="max-h-[70vh] overflow-y-auto px-6 py-4">
                    {expensesList.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[#6B665C]">
                        No logged expenses for {formatMonthLabel(selectedMonth)}.
                      </div>
                    ) : (
                      <table className="w-full text-left border-collapse font-ui">
                        <thead className="sticky top-0 bg-white z-10">
                          <tr className="border-b border-[#E3DCCB] text-[11px] font-bold text-[#6B665C] uppercase tracking-wider">
                            <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Category</th>
                            <th className="py-2.5 px-3">Note</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Amount</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFE9DA] text-xs">
                          {expensesList.map((entry) => renderEntryRow(entry, false))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </motion.div>
  );
};
