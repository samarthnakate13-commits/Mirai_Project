import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AdminSidebar } from './AdminSidebar';
import { DashboardView } from './DashboardView';
import { ForecastingView } from './ForecastingView';
import { AdminOrderHistoryView } from './AdminOrderHistoryView';
import { StockLevelsView } from './StockLevelsView';
import { ExpensesView } from './ExpensesView';
import { ForecastingChatProvider } from '../context/ForecastingChatContext';

export const AdminView = ({ onToast }) => {
  const [activeNav, setActiveNav] = useState('dashboard'); // 'dashboard' | 'forecasting' | 'order-history' | 'stock-levels' | 'staff'

  const navigateToStockLevels = () => setActiveNav('stock-levels');

  const renderView = () => {
    switch (activeNav) {
      case 'dashboard':
        return (
          <DashboardView
            onToast={onToast}
            onNavigateStockLevels={navigateToStockLevels}
          />
        );
      case 'forecasting':
        return (
          <ForecastingView
            onToast={onToast}
            onNavigateStockLevels={navigateToStockLevels}
          />
        );
      case 'order-history':
        return (
          <AdminOrderHistoryView
            onToast={onToast}
            onNavigateStockLevels={navigateToStockLevels}
          />
        );
      case 'stock-levels':
        return (
          <StockLevelsView
            onToast={onToast}
            onNavigateStockLevels={navigateToStockLevels}
          />
        );
      case 'expenses':
        return (
          <ExpensesView
            onToast={onToast}
            onNavigateStockLevels={navigateToStockLevels}
          />
        );
      default:
        return (
          <DashboardView
            onToast={onToast}
            onNavigateStockLevels={navigateToStockLevels}
          />
        );
    }
  };

  const isForecasting = activeNav === 'forecasting';

  return (
    <ForecastingChatProvider>
      <div
        style={{
          height: '100dvh',
          display: 'grid',
          gridTemplateColumns: '280px minmax(0, 1fr)',
          overflow: 'hidden',
          backgroundColor: '#F3EEE3',
          color: '#111111',
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        {/* Sticky Full-Height Sidebar (280px) */}
        <AdminSidebar activeNav={activeNav} setActiveNav={setActiveNav} />

        {/* Main Content Area (Only this area scrolls) */}
        <main
          style={{
            height: '100dvh',
            overflowY: isForecasting ? 'hidden' : 'auto',
            overflowX: 'hidden',
            backgroundColor: '#F3EEE3',
            padding: isForecasting
              ? 'clamp(14px, 1.8vw, 24px)'
              : 'clamp(24px, 3vw, 48px)',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              maxWidth: '1400px',
              margin: '0 auto',
              width: '100%',
              height: isForecasting ? '100%' : 'auto',
              display: isForecasting ? 'flex' : 'block',
              flexDirection: isForecasting ? 'column' : 'initial',
              minHeight: 0,
            }}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={activeNav}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className={isForecasting ? 'h-full flex-1 flex flex-col min-h-0' : 'w-full'}
              >
                {renderView()}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </ForecastingChatProvider>
  );
};
