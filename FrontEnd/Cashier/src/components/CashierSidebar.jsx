import React from 'react';
import { motion } from 'framer-motion';
import { Package, ShoppingBag, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import miraiCrest from '../assets/logo-crest.png';

export const CashierSidebar = ({ activeNav, setActiveNav }) => {
  const { user, logoutUser } = useAuth();

  const businessName = user?.business_name || 'Mirai Store';
  const fullName = user?.full_name || user?.username || 'Cashier';

  const navItems = [
    {
      id: 'inventory',
      label: 'Inventory Management',
      icon: Package,
    },
    {
      id: 'billing',
      label: 'Billing System / POS',
      icon: ShoppingBag,
    },
  ];

  return (
    <aside
      style={{
        width: '280px',
        height: '100dvh',
        position: 'sticky',
        top: 0,
        backgroundColor: '#FFFFFF',
        borderRight: '1px solid #E3DCCB',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '28px 20px',
        boxSizing: 'border-box',
        zIndex: 20,
        flexShrink: 0,
      }}
    >
      {/* Top Section */}
      <div className="flex flex-col gap-8">
        {/* Mirai Brand + Business Name line */}
        <div className="pb-5 border-b border-[#E3DCCB]">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '50%',
                overflow: 'hidden',
                background: 'transparent',
                border: 'none',
                boxShadow: 'none',
                opacity: 1,
                flexShrink: 0,
              }}
            >
              <img
                src={miraiCrest}
                alt="Mirai Crest"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                  border: 'none',
                  boxShadow: 'none',
                  background: 'transparent',
                  opacity: 1,
                  transform: 'scale(1.04)',
                }}
              />
            </div>
            <div className="flex flex-col">
              <span
                style={{
                  fontFamily: "'Cormorant Garamond', Georgia, serif",
                  fontWeight: 600,
                  fontSize: '20px',
                  letterSpacing: '0.12em',
                  color: '#111111',
                  lineHeight: 1,
                  textTransform: 'uppercase',
                }}
              >
                MIRAI
              </span>
              <span
                style={{
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '9.5px',
                  fontWeight: 600,
                  letterSpacing: '0.2em',
                  color: '#6B665C',
                  marginTop: '3px',
                  lineHeight: 1,
                  textTransform: 'uppercase',
                }}
              >
                BUSINESS INTELLIGENCE
              </span>
            </div>
          </div>

          {/* Business Name from user/database data */}
          {businessName && (
            <div className="mt-3.5 pl-1 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D9541E] shrink-0" />
              <p
                className="text-[12px] font-semibold text-[#111111] truncate tracking-tight"
                title={businessName}
              >
                {businessName}
              </p>
            </div>
          )}
        </div>

        {/* Navigation Section */}
        <nav className="flex flex-col gap-1.5">
          <div className="text-[11px] font-bold text-[#6B665C] uppercase tracking-[0.16em] px-3 mb-2 font-ui">
            MAIN MENU
          </div>

          {navItems.map((item, index) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;

            return (
              <motion.button
                key={item.id}
                onClick={() => setActiveNav(item.id)}
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{
                  duration: 0.4,
                  delay: 0.1 + index * 0.08,
                  ease: [0.22, 1, 0.36, 1],
                }}
                whileHover={{ x: 3 }}
                whileTap={{ scale: 0.98 }}
                className="relative w-full h-[48px] rounded-[14px] px-4 flex items-center gap-3.5 text-[15px] font-medium transition-colors text-left"
                style={{
                  color: isActive ? '#FFFFFF' : '#6B665C',
                  backgroundColor: 'transparent',
                }}
              >
                {/* Sliding active pill via Framer Motion layoutId */}
                {isActive && (
                  <motion.div
                    layoutId="cashier-sidebar-active-pill"
                    className="absolute inset-0 rounded-[14px] bg-[#111111] shadow-[0_4px_16px_rgba(17,17,17,0.12)]"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  >
                    {/* Orange 3px left indicator */}
                    <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[24px] rounded-r-full bg-[#D9541E]" />
                  </motion.div>
                )}

                {/* Inactive hover background */}
                {!isActive && (
                  <div className="absolute inset-0 rounded-[14px] hover:bg-[#F3EEE3] transition-colors -z-10" />
                )}

                {/* Icon & Label */}
                <Icon
                  className="w-5 h-5 shrink-0 relative z-10 transition-colors"
                  style={{
                    color: isActive ? '#D9541E' : '#6B665C',
                  }}
                />
                <span className="truncate relative z-10 font-semibold text-[14.5px]">
                  {item.label}
                </span>
              </motion.button>
            );
          })}
        </nav>
      </div>

      {/* Bottom User Info & Sign Out (Pinned to bottom) */}
      <div className="mt-auto pt-5 border-t border-[#E3DCCB] flex flex-col gap-3">
        {/* User Card */}
        <div className="p-3.5 rounded-[18px] bg-[#FAF7F0] border border-[#E3DCCB] flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-[rgba(217,84,30,0.14)] text-[#D9541E] font-bold text-[14px] flex items-center justify-center shrink-0 font-heading">
            {fullName.charAt(0).toUpperCase()}
          </div>
          <div className="overflow-hidden flex-1">
            <div className="text-[13px] font-bold text-[#111111] truncate font-ui leading-tight">
              {fullName}
            </div>
            <div className="mt-1">
              <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-[#111111] text-[#111111] text-[10.5px] font-semibold tracking-wide uppercase font-ui">
                Cashier
              </span>
            </div>
          </div>
        </div>

        {/* Sign Out Button: Outlined ink pill */}
        <motion.button
          onClick={logoutUser}
          whileHover={{ scale: 1.01 }}
          whileTap={{ scale: 0.98 }}
          className="w-full h-[44px] rounded-full border border-[#111111] bg-white text-[#111111] font-semibold text-[13.5px] flex items-center justify-center gap-2 hover:bg-[#111111] hover:text-[#F3EEE3] transition-all duration-200 shadow-sm"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </motion.button>
      </div>
    </aside>
  );
};
