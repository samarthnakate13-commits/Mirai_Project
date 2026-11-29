import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginPage } from './components/LoginPage';
import { CashierSidebar } from './components/CashierSidebar';
import { InventoryView } from './components/InventoryView';
import { BillingView } from './components/BillingView';
import { AdminView } from './admin/AdminView';
import { Toast } from './components/Toast';

const AppContent = () => {
  const { user } = useAuth();
  const [activeNav, setActiveNav] = useState('inventory'); // 'inventory' | 'billing'

  // Toast state
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
  };

  const handleCloseToast = () => {
    setToast(null);
  };

  if (!user) {
    return (
      <>
        <LoginPage onSuccessToast={showToast} />
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={handleCloseToast}
          />
        )}
      </>
    );
  }

  // Admin user dashboard view
  if (user.role?.toLowerCase() === 'admin') {
    return (
      <>
        <AdminView onToast={showToast} />
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={handleCloseToast}
          />
        )}
      </>
    );
  }

  // Cashier Dashboard View (Mirai Theme 100dvh Zero-Scroll Outer Shell)
  return (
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
      {/* Cashier Sticky Full-Height Sidebar (280px) */}
      <CashierSidebar activeNav={activeNav} setActiveNav={setActiveNav} />

      {/* Main Content Area (Only this area scrolls) */}
      <main
        style={{
          height: '100dvh',
          overflowY: 'auto',
          backgroundColor: '#F3EEE3',
          padding: 'clamp(24px, 3vw, 48px)',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ maxWidth: '1400px', margin: '0 auto', width: '100%' }}>
          <AnimatePresence mode="wait">
            {activeNav === 'inventory' ? (
              <motion.div
                key="inventory"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              >
                <InventoryView onToast={showToast} />
              </motion.div>
            ) : (
              <motion.div
                key="billing"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              >
                <BillingView onToast={showToast} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Global Toast */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={handleCloseToast}
        />
      )}
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
