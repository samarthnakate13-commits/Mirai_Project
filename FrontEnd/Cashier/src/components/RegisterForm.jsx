import React, { useState, useEffect } from 'react';
import { User, Lock, Building2, Phone, Shield, ArrowLeft, Loader2, Sparkles, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { motion } from 'framer-motion';
import { apiCall } from '../config/api';

export const RegisterForm = ({ onSwitchToLogin, onSuccessMessage }) => {
  const [generatedId, setGeneratedId] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [role, setRole] = useState('Cashier');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Generate a clean preview User ID like USR1042
    const randomId = 'USR' + Math.floor(1000 + Math.random() * 9000);
    setGeneratedId(randomId);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!username.trim() || !password.trim() || !fullName.trim()) {
      setError('Please fill in all required fields (Username, Password, Full Name).');
      return;
    }

    setLoading(true);

    try {
      const payload = {
        user_id: generatedId,
        username: username.trim(),
        password: password.trim(),
        full_name: fullName.trim(),
        business_name: businessName.trim() || 'Mirai Enterprise',
        phone_number: phoneNumber.trim() || ('98' + Math.floor(10000000 + Math.random() * 90000000)),
        role: role, // "Cashier" or "Admin"
      };

      await apiCall('/users/', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      onSuccessMessage('Registration successful! Please log in with your new account.');
      onSwitchToLogin();
    } catch (err) {
      setError(err.message || 'Failed to create account. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full">
      {/* Top Header */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={onSwitchToLogin}
          type="button"
          className="w-10 h-10 rounded-full border border-[#E3DCCB] bg-[#FAF7F0] hover:bg-[#F3EEE3] transition-colors text-[#111111] flex items-center justify-center cursor-pointer"
          title="Back to Sign In"
          aria-label="Back to Sign In"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 className="font-serif text-[34px] sm:text-[38px] text-[#111111] leading-tight">Create Account</h2>
          <p className="font-card text-[14px] text-[#6B665C] mt-0.5">Join Mirai to empower your business operations</p>
        </div>
      </div>

      {error && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-3.5 mb-5 rounded-[14px] bg-[#FAF7F0] border border-red-300 text-red-700 text-xs font-card font-medium flex items-center gap-2"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
          {error}
        </motion.div>
      )}

      <form onSubmit={handleSubmit} className="space-y-[18px]">
        {/* Username & Full Name */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="font-card block text-[11px] font-bold text-[#6B665C] uppercase tracking-wider mb-2">
              USERNAME <span className="text-[#D9541E]">*</span>
            </label>
            <div className="relative">
              <input
                type="text"
                required
                placeholder="e.g. john_doe"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full pl-11 pr-4 h-[52px] bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] font-card text-sm text-[#111111] placeholder-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-2 focus:ring-[#D9541E]/20 transition-all"
              />
              <User className="w-4 h-4 text-[#6B665C] absolute left-3.5 top-[18px]" />
            </div>
          </div>

          <div>
            <label className="font-card block text-[11px] font-bold text-[#6B665C] uppercase tracking-wider mb-2">
              FULL NAME <span className="text-[#D9541E]">*</span>
            </label>
            <div className="relative">
              <input
                type="text"
                required
                placeholder="John Doe"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full pl-11 pr-4 h-[52px] bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] font-card text-sm text-[#111111] placeholder-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-2 focus:ring-[#D9541E]/20 transition-all"
              />
              <User className="w-4 h-4 text-[#6B665C] absolute left-3.5 top-[18px]" />
            </div>
          </div>
        </div>

        {/* Password */}
        <div>
          <label className="font-card block text-[11px] font-bold text-[#6B665C] uppercase tracking-wider mb-2">
            PASSWORD <span className="text-[#D9541E]">*</span>
          </label>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full pl-11 pr-11 h-[52px] bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] font-card text-sm text-[#111111] placeholder-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-2 focus:ring-[#D9541E]/20 transition-all"
            />
            <Lock className="w-4 h-4 text-[#6B665C] absolute left-3.5 top-[18px]" />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3.5 top-[16px] text-[#6B665C] hover:text-[#111111] transition-colors p-1"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Business Name & Phone Number */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="font-card block text-[11px] font-bold text-[#6B665C] uppercase tracking-wider mb-2">
              BUSINESS NAME
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder="e.g. Apex Retail"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="w-full pl-11 pr-4 h-[52px] bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] font-card text-sm text-[#111111] placeholder-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-2 focus:ring-[#D9541E]/20 transition-all"
              />
              <Building2 className="w-4 h-4 text-[#6B665C] absolute left-3.5 top-[18px]" />
            </div>
          </div>

          <div>
            <label className="font-card block text-[11px] font-bold text-[#6B665C] uppercase tracking-wider mb-2">
              PHONE NUMBER
            </label>
            <div className="relative">
              <input
                type="tel"
                placeholder="e.g. 9876543210"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full pl-11 pr-4 h-[52px] bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] font-card text-sm text-[#111111] placeholder-[#6B665C]/60 focus:outline-none focus:border-[#D9541E] focus:ring-2 focus:ring-[#D9541E]/20 transition-all"
              />
              <Phone className="w-4 h-4 text-[#6B665C] absolute left-3.5 top-[18px]" />
            </div>
          </div>
        </div>

        {/* Role Selection */}
        <div>
          <label className="font-card block text-[11px] font-bold text-[#6B665C] uppercase tracking-wider mb-2">
            ROLE
          </label>
          <div className="relative">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full pl-11 pr-10 h-[52px] bg-[#FAF7F0] border border-[#E3DCCB] rounded-[14px] font-card text-sm text-[#111111] focus:outline-none focus:border-[#D9541E] focus:ring-2 focus:ring-[#D9541E]/20 transition-all appearance-none cursor-pointer"
            >
              <option value="Cashier">Cashier</option>
              <option value="Admin">Admin</option>
            </select>
            <Shield className="w-4 h-4 text-[#6B665C] absolute left-3.5 top-[18px] pointer-events-none" />
            <div className="absolute right-4 top-[20px] pointer-events-none text-[#6B665C] text-xs">▼</div>
          </div>
        </div>

        {/* Primary CTA */}
        <button
          type="submit"
          disabled={loading}
          className="w-full h-[56px] rounded-full bg-[#D9541E] hover:bg-[#BF4615] active:scale-[0.98] font-card font-semibold text-[15px] text-white shadow-md transition-all flex items-center justify-center gap-2 mt-4 disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-white" />
              <span>Creating Account...</span>
            </>
          ) : (
            <>
              <span>Create Account</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </form>

      {/* Switch back to Login */}
      <div className="text-center pt-5 mt-5 border-t border-[#E3DCCB]">
        <p className="font-card text-[13px] text-[#6B665C]">
          Already have an account?{' '}
          <button
            onClick={onSwitchToLogin}
            type="button"
            className="font-semibold text-[#D9541E] hover:underline cursor-pointer"
          >
            Sign In
          </button>
        </p>
      </div>
    </div>
  );
};
