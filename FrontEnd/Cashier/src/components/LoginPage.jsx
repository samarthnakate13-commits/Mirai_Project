import React, { useState, useEffect } from 'react';
import {
  User,
  Lock,
  ArrowRight,
  Eye,
  EyeOff,
  Check,
  Loader2,
  X,
  HelpCircle,
  TrendingUp,
  Boxes,
  Receipt,
  Users
} from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { apiCall } from '../config/api';
import { useAuth } from '../context/AuthContext';
import { RegisterForm } from './RegisterForm';
import { FloatingParts } from './FloatingParts';

// Dedicated stylesheet
import './LoginPage.css';

// Assets
import miraiCrest from '../assets/logo-crest.png';
import collageImg from '../assets/collage.png';

export const LoginPage = ({ onSuccessToast }) => {
  const { loginUser } = useAuth();
  const [viewState, setViewState] = useState('login'); // 'login' | 'register'

  // Login Form States (preserved function and variable names)
  const [selectedRole, setSelectedRole] = useState('CASHIER'); // 'CASHIER' | 'ADMIN'
  const [userId, setUserId] = useState(''); // Kept in state per spec
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [shakeKey, setShakeKey] = useState(0);
  const [isSuccessExit, setIsSuccessExit] = useState(false);

  // Active modal state for top nav links ('features' | 'how-it-works' | 'for-msmes' | 'about' | 'learn-more' | null)
  const [activeModal, setActiveModal] = useState(null);

  // Focus tracking for input styling
  const [focusedField, setFocusedField] = useState(null);

  // Mouse parallax state
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [isPageVisible, setIsPageVisible] = useState(true);
  const prefersReducedMotion = useReducedMotion();

  // Track tab visibility to pause floating loops
  useEffect(() => {
    const handleVisibility = () => {
      setIsPageVisible(document.visibilityState !== 'hidden');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Subtle mouse movement parallax for desktop
  const handleMouseMove = (e) => {
    if (prefersReducedMotion || window.innerWidth < 1024) return;
    const { clientWidth, clientHeight } = document.documentElement;
    const x = (e.clientX / clientWidth - 0.5) * 2;
    const y = (e.clientY / clientHeight - 0.5) * 2;
    setMousePos({ x, y });
  };

  // Animated forecast count up starting at 2.35s when card pops in
  const [countNumber, setCountNumber] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion) {
      setCountNumber(1.1);
      return;
    }
    const timer = setTimeout(() => {
      let current = 0;
      const interval = setInterval(() => {
        current += 0.1;
        if (current >= 1.1) {
          setCountNumber(1.1);
          clearInterval(interval);
        } else {
          setCountNumber(Number(current.toFixed(1)));
        }
      }, 50);
      return () => clearInterval(interval);
    }, 2350);
    return () => clearTimeout(timer);
  }, [prefersReducedMotion]);

  // Handle Login Submit (identical endpoint, payload, role validation and redirects)
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!username.trim() || !password.trim()) {
      setError('Please enter both Username and Password.');
      setShakeKey((prev) => prev + 1);
      return;
    }

    setLoading(true);

    try {
      // 1. Call POST /auth/login with { username, password }
      const data = await apiCall('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim(),
          password: password.trim(),
        }),
      });

      // 2. Role validation
      const returnedRole = data.role || 'Cashier';
      if (returnedRole.toLowerCase() !== selectedRole.toLowerCase()) {
        setError(`This account is registered as ${returnedRole}, not ${selectedRole}.`);
        setShakeKey((prev) => prev + 1);
        setLoading(false);
        return;
      }

      // 3. Fetch full user profile to get phone_number
      let userProfile = {};
      try {
        userProfile = await apiCall(`/users/${data.user_id}`);
      } catch (_profileErr) {
        // Non-fatal
      }

      // 4. Merge login response + profile, then trigger smooth exit animation
      const mergedUser = {
        ...data,
        phone_number: userProfile.phone_number ?? null,
      };

      setIsSuccessExit(true);
      setTimeout(() => {
        loginUser(mergedUser);
        if (onSuccessToast) {
          onSuccessToast(`Welcome back, ${data.full_name}! Logged in as ${data.role}.`, 'success');
        }
      }, 350);
    } catch (err) {
      setError(err.message || 'Login failed. Please check your credentials.');
      setShakeKey((prev) => prev + 1);
    } finally {
      setLoading(false);
    }
  };

  // Nav links definitions
  const navLinks = [
    { id: 'features', label: 'Features' },
    { id: 'how-it-works', label: 'How it works' },
    { id: 'for-msmes', label: 'For MSMEs' },
    { id: 'about', label: 'About' },
  ];

  const getModalContent = (id) => {
    switch (id) {
      case 'features':
        return {
          title: 'Predictive Features for Retail',
          description:
            'Mirai combines next-generation weekly sales forecasting, AI inventory anomaly alerts, multi-counter instant POS billing, and real-time customer behavior clustering into one unified workspace.',
          items: [
            { icon: TrendingUp, title: 'Demand Forecasting', desc: 'Accurate revenue prediction trained on small/medium retail datasets.' },
            { icon: Boxes, title: 'Smart Restock Alerts', desc: 'Automatic inventory threshold checks and reorder recommendations.' },
            { icon: Receipt, title: 'Instant POS Billing', desc: 'Lightning-fast checkout with barcode scanning, UPI, and thermal receipts.' },
            { icon: Users, title: 'Customer Insights', desc: 'Purchase frequency, repeat store loyalty, and churn prevention metrics.' }
          ]
        };
      case 'how-it-works':
        return {
          title: 'How Mirai Works',
          description:
            'Every transaction recorded through the Mirai cashier POS seamlessly feeds the predictive business intelligence engine without manual data entry.',
          items: [
            { icon: Receipt, title: '1. Record Sales', desc: 'Cashiers process orders swiftly with automatic stock deduction.' },
            { icon: TrendingUp, title: '2. Continuous Learning', desc: 'Sales trends, customer preferences, and seasonal spikes are indexed.' },
            { icon: Boxes, title: '3. Actionable Insights', desc: 'Admins receive weekly revenue forecasts and proactive inventory advice.' }
          ]
        };
      case 'for-msmes':
        return {
          title: 'Tailored for Growing MSMEs',
          description:
            'Built specifically for general stores, retail shops, and regional enterprises in India. Mirai eliminates costly enterprise ERP bloat and provides lean, actionable intelligence that drives store profitability.',
          items: [
            { icon: TrendingUp, title: 'Festive & Holiday Awareness', desc: 'Calibrated for local Indian festivals, weekly offs, and seasonal rush.' },
            { icon: Boxes, title: 'Zero Cloud Setup Barrier', desc: 'Runs seamlessly in your browser with reliable local data persistence.' }
          ]
        };
      case 'about':
      case 'learn-more':
      default:
        return {
          title: 'About Mirai Business Intelligence',
          description:
            'Mirai (未来, Japanese for "Future") empowers store owners to know tomorrow’s sales today. Created to bridge the gap between traditional retail operations and enterprise-grade predictive analytics.',
          items: [
            { icon: TrendingUp, title: 'Our Mission', desc: 'Empower retail store owners with clear predictive clarity and profitable inventory balance.' },
            { icon: Users, title: 'Made for Pair Teams', desc: 'Dedicated views for Cashiers (fast POS billing) and Store Admins (executive forecasting).' }
          ]
        };
    }
  };

  const modalData = activeModal ? getModalContent(activeModal) : null;

  return (
    <motion.div
      onMouseMove={handleMouseMove}
      initial={{ opacity: 1 }}
      animate={{ opacity: isSuccessExit ? 0 : 1 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="login-root"
    >
      {/* =======================================================================
          FIX 3: Floating Background Isometric Parts (Right 60%, individual motion)
          ======================================================================= */}
      <FloatingParts mousePos={mousePos} isPageVisible={isPageVisible} />

      {/* =======================================================================
          TOP NAVIGATION BAR (Sequence 2: 0.5s fade down)
          ======================================================================= */}
      <motion.header
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="login-header"
      >
        {/* Brand Logo: Crest image (48px) + MIRAI wordmark + BUSINESS INTELLIGENCE */}
        <div className="login-logo">
          <img
            src={miraiCrest}
            alt="Mirai Crest"
            className="login-logo-crest"
          />
          <div className="login-logo-text">
            <span className="login-logo-brand">
              MIRAI
            </span>
            <span className="login-logo-sub">
              BUSINESS INTELLIGENCE
            </span>
          </div>
        </div>

        {/* Center Nav Links (Inter 16-17px, 32px gaps) */}
        <nav className="login-nav">
          {navLinks.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => setActiveModal(link.id)}
              className="login-nav-link"
            >
              <span>{link.label}</span>
              <span className="login-nav-underline" />
            </button>
          ))}
        </nav>

        {/* Far Right "Learn more" Outlined Pill with margin-left: auto */}
        <button
          type="button"
          onClick={() => setActiveModal('learn-more')}
          className="login-learn-more-btn"
        >
          Learn more
        </button>
      </motion.header>

      {/* =======================================================================
          MAIN BODY LAYOUT: Left (1.15fr) & Right (0.85fr)
          ======================================================================= */}
      <main className="login-main">
        {/* -------------------------------------------------------------------
            FIX 1: LEFT COLUMN: Aligned to TOP, headline + paragraph moved up,
            collage panel fills all remaining vertical space down to footer
            ------------------------------------------------------------------- */}
        <div className="login-left-col">
          {/* Main Headline in EXACTLY 2 lines using explicit <br> and word reveal */}
          <h1 className="login-headline">
            {prefersReducedMotion ? (
              <span>
                Know tomorrow's <br />
                sales,{' '}
                <span className="login-headline-today">
                  today.
                  <svg className="login-headline-svg" height="12" viewBox="0 0 160 12" fill="none">
                    <path d="M2 8 C40 2, 110 3, 158 7" stroke="#D9541E" strokeWidth="3.5" strokeLinecap="round" />
                  </svg>
                </span>
              </span>
            ) : (
              <>
                <span className="login-word-mask">
                  <motion.span
                    initial={{ y: '110%', opacity: 0 }}
                    animate={{ y: '0%', opacity: 1 }}
                    transition={{ duration: 0.6, delay: 0.70, ease: [0.22, 1, 0.36, 1] }}
                    style={{ display: 'inline-block', marginRight: '14px' }}
                  >
                    Know
                  </motion.span>
                </span>
                <span className="login-word-mask">
                  <motion.span
                    initial={{ y: '110%', opacity: 0 }}
                    animate={{ y: '0%', opacity: 1 }}
                    transition={{ duration: 0.6, delay: 0.77, ease: [0.22, 1, 0.36, 1] }}
                    style={{ display: 'inline-block' }}
                  >
                    tomorrow's
                  </motion.span>
                </span>
                <br />
                <span className="login-word-mask">
                  <motion.span
                    initial={{ y: '110%', opacity: 0 }}
                    animate={{ y: '0%', opacity: 1 }}
                    transition={{ duration: 0.6, delay: 0.84, ease: [0.22, 1, 0.36, 1] }}
                    style={{ display: 'inline-block', marginRight: '14px' }}
                  >
                    sales,
                  </motion.span>
                </span>
                <span className="login-word-mask">
                  <motion.span
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ duration: 0.6, delay: 1.30, ease: [0.22, 1, 0.36, 1] }}
                    className="login-headline-today"
                  >
                    today.
                    {/* Orange underline draws itself at 1.3s */}
                    <svg className="login-headline-svg" height="12" viewBox="0 0 160 12" fill="none">
                      <motion.path
                        d="M2 8 C40 2, 110 3, 158 7"
                        stroke="#D9541E"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.8, delay: 1.30, ease: 'easeOut' }}
                      />
                    </svg>
                  </motion.span>
                </span>
              </>
            )}
          </h1>

          {/* Sequence 5: Paragraph fades up at 1.5s */}
          <motion.p
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 1.50, ease: 'easeOut' }}
            className="login-paragraph"
          >
            Transform your store operations with smart sales prediction, automated inventory tracking, instant billing POS, and real-time customer insights designed specifically for growing MSMEs.
          </motion.p>

          {/* Sequence 6: Collage Panel & Orange offset block slide up at 1.8s */}
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 1.80, ease: [0.22, 1, 0.36, 1] }}
            className="login-collage-wrapper"
          >
            {/* Solid orange (#D9541E) offset block */}
            <motion.div
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, delay: 1.95, ease: 'easeOut' }}
              className="login-collage-offset-block"
            />

            {/* Framed Collage Container */}
            <div className="login-collage-frame">
              <img
                src={collageImg}
                alt="Business Intelligence Analytics Collage"
                className="login-collage-img"
              />
            </div>

            {/* Sequence 7: Floating Card 1: Next week forecast pops in at 2.2s */}
            <motion.div
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.82 }}
              animate={
                prefersReducedMotion || !isPageVisible
                  ? { opacity: 1, scale: 1, y: 0 }
                  : { opacity: 1, scale: 1, y: [-5, 5, -5] }
              }
              transition={
                prefersReducedMotion || !isPageVisible
                  ? { duration: 0.4, delay: 2.20 }
                  : {
                      scale: { duration: 0.45, delay: 2.20, ease: [0.34, 1.56, 0.64, 1] },
                      opacity: { duration: 0.35, delay: 2.20 },
                      y: { duration: 4.5, repeat: Infinity, ease: 'easeInOut', delay: 2.65 },
                    }
              }
              className="login-floating-card-forecast"
            >
              <div className="login-fc-title">
                Next week forecast
              </div>
              <div className="login-fc-num">
                ₹{countNumber} L
              </div>
              <div className="login-fc-bars">
                {[35, 55, 45, 75, 95].map((val, idx) => (
                  <motion.div
                    key={idx}
                    initial={prefersReducedMotion ? { height: `${val}%` } : { height: 0 }}
                    animate={{ height: `${val}%` }}
                    transition={{
                      duration: 0.5,
                      delay: 2.35 + idx * 0.08,
                      ease: 'easeOut',
                    }}
                    className={`login-fc-bar ${idx === 4 ? 'active' : ''}`}
                  />
                ))}
              </div>
            </motion.div>

            {/* Sequence 7: Floating Card 2: Today at the store pops in at 2.35s */}
            <motion.div
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.82 }}
              animate={
                prefersReducedMotion || !isPageVisible
                  ? { opacity: 1, scale: 1, y: 0 }
                  : { opacity: 1, scale: 1, y: [5, -5, 5] }
              }
              transition={
                prefersReducedMotion || !isPageVisible
                  ? { duration: 0.4, delay: 2.35 }
                  : {
                      scale: { duration: 0.45, delay: 2.35, ease: [0.34, 1.56, 0.64, 1] },
                      opacity: { duration: 0.35, delay: 2.35 },
                      y: { duration: 5.0, repeat: Infinity, ease: 'easeInOut', delay: 2.80 },
                    }
              }
              className="login-floating-card-store"
            >
              <div className="login-store-title">
                Today at the store
              </div>
              <div>
                {[
                  '42 bills generated',
                  'Restock alert: Sugar 5kg',
                  'Top seller: Basmati Rice',
                ].map((item, idx) => (
                  <motion.div
                    key={idx}
                    initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.35, delay: 2.50 + idx * 0.12 }}
                    className="login-store-item"
                  >
                    <div className="login-store-check">
                      <Check style={{ width: 10, height: 10, strokeWidth: 3 }} />
                    </div>
                    <span>{item}</span>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        </div>

        {/* -------------------------------------------------------------------
            RIGHT COLUMN: Login Card (Sequence 1: Slides in FIRST at 0.0s)
            ------------------------------------------------------------------- */}
        <div className="login-right-col">
          <motion.div
            key={shakeKey}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: 60 }}
            animate={
              shakeKey > 0
                ? { x: [0, -10, 10, -6, 6, 0], opacity: 1 }
                : { x: 0, opacity: 1 }
            }
            transition={
              shakeKey > 0
                ? { duration: 0.4, ease: 'easeInOut' }
                : { duration: 0.8, delay: 0.0, ease: [0.22, 1, 0.36, 1] }
            }
            className="login-card"
          >
            <AnimatePresence mode="wait">
              {viewState === 'register' ? (
                <motion.div
                  key="register"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  style={{ maxHeight: '72vh', overflowY: 'auto', paddingRight: '4px' }}
                >
                  <RegisterForm
                    onSwitchToLogin={() => setViewState('login')}
                    onSuccessMessage={(msg) => {
                      if (onSuccessToast) onSuccessToast(msg, 'success');
                    }}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="login"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                >
                  {/* Card Header: Title (Instrument Serif Regular) + Subtitle (DM Sans) */}
                  <div className="login-card-header">
                    <h2 className="login-card-title">
                      Sign in to Mirai
                    </h2>
                    <p className="login-card-subtitle">
                      Select your role and enter your credentials
                    </p>
                  </div>

                  {/* Role Toggle: Cashier | Admin */}
                  <div className="login-role-toggle">
                    <button
                      type="button"
                      onClick={() => setSelectedRole('CASHIER')}
                      className={`login-role-btn ${selectedRole === 'CASHIER' ? 'active' : ''}`}
                    >
                      {selectedRole === 'CASHIER' && (
                        <motion.div
                          layoutId="activeRoleIndicator"
                          transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                          className="login-role-indicator"
                        />
                      )}
                      <span>Cashier</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedRole('ADMIN')}
                      className={`login-role-btn ${selectedRole === 'ADMIN' ? 'active' : ''}`}
                    >
                      {selectedRole === 'ADMIN' && (
                        <motion.div
                          layoutId="activeRoleIndicator"
                          transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                          className="login-role-indicator"
                        />
                      )}
                      <span>Admin</span>
                    </button>
                  </div>

                  {/* Inline Error Message */}
                  {error && (
                    <div className="login-error-alert">
                      <span className="login-error-dot" />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* Login Form */}
                  <form onSubmit={handleLoginSubmit}>
                    {/* USERNAME Field */}
                    <div className="login-field-group">
                      <label
                        className={`login-field-label ${focusedField === 'username' ? 'focused' : ''}`}
                      >
                        USERNAME
                      </label>
                      <div className="login-input-wrap">
                        <User
                          className={`login-input-icon ${focusedField === 'username' ? 'focused' : ''}`}
                        />
                        <input
                          type="text"
                          required
                          placeholder="Enter your username"
                          value={username}
                          onFocus={() => setFocusedField('username')}
                          onBlur={() => setFocusedField(null)}
                          onChange={(e) => setUsername(e.target.value)}
                          className="login-input"
                        />
                      </div>
                    </div>

                    {/* PASSWORD Field */}
                    <div className="login-field-group">
                      <label
                        className={`login-field-label ${focusedField === 'password' ? 'focused' : ''}`}
                      >
                        PASSWORD
                      </label>
                      <div className="login-input-wrap">
                        <Lock
                          className={`login-input-icon ${focusedField === 'password' ? 'focused' : ''}`}
                        />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          placeholder="••••••••"
                          value={password}
                          onFocus={() => setFocusedField('password')}
                          onBlur={() => setFocusedField(null)}
                          onChange={(e) => setPassword(e.target.value)}
                          className="login-input"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="login-password-toggle"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? (
                            <EyeOff style={{ width: 18, height: 18 }} />
                          ) : (
                            <Eye style={{ width: 18, height: 18 }} />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Submit CTA Button */}
                    <button
                      type="submit"
                      disabled={loading}
                      className="login-submit-btn"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="animate-spin" style={{ width: 18, height: 18 }} />
                          <span>Signing in…</span>
                        </>
                      ) : (
                        <>
                          <span>Sign in as {selectedRole === 'CASHIER' ? 'Cashier' : 'Admin'}</span>
                          <ArrowRight style={{ width: 18, height: 18 }} />
                        </>
                      )}
                    </button>
                  </form>

                  {/* Divider */}
                  <div className="login-card-divider" />

                  {/* Create Account Link */}
                  <p className="login-create-account">
                    Don't have an account?{' '}
                    <button
                      type="button"
                      onClick={() => setViewState('register')}
                      className="login-create-account-btn"
                    >
                      Create one
                    </button>
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      </main>

      {/* =======================================================================
          FOOTER (Fades in)
          ======================================================================= */}
      <motion.footer
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5, delay: 2.0 }}
        className="login-footer"
      >
        &copy; 2026 Mirai
      </motion.footer>

      {/* =======================================================================
          NAV MODAL (Features, How it works, For MSMEs, About)
          ======================================================================= */}
      <AnimatePresence>
        {activeModal && modalData && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 50,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveModal(null)}
              style={{
                position: 'absolute',
                inset: 0,
                backgroundColor: 'rgba(17, 17, 17, 0.45)',
              }}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              style={{
                position: 'relative',
                width: '100%',
                maxWidth: '520px',
                backgroundColor: '#FFFFFF',
                borderRadius: '24px',
                padding: '28px',
                boxShadow: '0 25px 60px rgba(0,0,0,0.2)',
                border: '1px solid #E3DCCB',
                zIndex: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', marginBottom: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <img src={miraiCrest} alt="" style={{ height: '36px', width: 'auto', objectFit: 'contain' }} />
                  <h3 style={{ fontFamily: 'Instrument Serif, Georgia, serif', fontSize: '28px', color: '#111111', margin: 0, lineHeight: 1.1 }}>
                    {modalData.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    border: '1px solid #E3DCCB',
                    color: '#6B665C',
                    background: '#FAF7F0',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  aria-label="Close modal"
                >
                  <X style={{ width: 16, height: 16 }} />
                </button>
              </div>

              <p style={{ fontFamily: 'DM Sans, sans-serif', fontSize: '14px', color: '#6B665C', lineHeight: 1.5, marginBottom: '20px' }}>
                {modalData.description}
              </p>

              {modalData.items && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
                  {modalData.items.map((it, idx) => {
                    const IconComp = it.icon || HelpCircle;
                    return (
                      <div
                        key={idx}
                        style={{
                          padding: '12px 14px',
                          borderRadius: '14px',
                          backgroundColor: '#FAF7F0',
                          border: '1px solid #E3DCCB',
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '12px',
                        }}
                      >
                        <div
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '8px',
                            backgroundColor: 'rgba(217, 84, 30, 0.1)',
                            color: '#D9541E',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            marginTop: '2px',
                          }}
                        >
                          <IconComp style={{ width: 16, height: 16 }} />
                        </div>
                        <div>
                          <div style={{ fontFamily: 'DM Sans, sans-serif', fontWeight: 700, fontSize: '13px', color: '#111111' }}>
                            {it.title}
                          </div>
                          <div style={{ fontFamily: 'DM Sans, sans-serif', fontSize: '12px', color: '#6B665C', marginTop: '2px' }}>
                            {it.desc}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={() => setActiveModal(null)}
                style={{
                  width: '100%',
                  height: '44px',
                  borderRadius: '9999px',
                  backgroundColor: '#111111',
                  color: '#F3EEE3',
                  fontFamily: 'DM Sans, sans-serif',
                  fontWeight: 600,
                  fontSize: '14px',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
