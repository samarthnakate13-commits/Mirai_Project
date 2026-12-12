import React, { createContext, useContext, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';

const ForecastingChatContext = createContext(null);

export const ForecastingChatProvider = ({ children }) => {
  const { user } = useAuth();

  // Pure in-memory state: Survives navigation between admin tabs,
  // but resets on full page reload / refresh to show default welcome state.
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');

  // Clear any legacy localStorage or sessionStorage chat keys on load
  useEffect(() => {
    try {
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('forecasting_chat')) {
          localStorage.removeItem(key);
        }
      });
      sessionStorage.removeItem('forecasting_chat');
    } catch {
      // ignore
    }
  }, []);

  // Clear chat if user logs out
  useEffect(() => {
    if (!user) {
      setMessages([]);
      setQuery('');
      setLoading(false);
    }
  }, [user]);

  const clearChat = () => {
    setMessages([]);
    setQuery('');
    setLoading(false);
  };

  return (
    <ForecastingChatContext.Provider
      value={{
        messages,
        setMessages,
        loading,
        setLoading,
        query,
        setQuery,
        clearChat,
      }}
    >
      {children}
    </ForecastingChatContext.Provider>
  );
};

export const useForecastingChat = () => {
  const context = useContext(ForecastingChatContext);
  if (!context) {
    throw new Error('useForecastingChat must be used within a ForecastingChatProvider');
  }
  return context;
};
