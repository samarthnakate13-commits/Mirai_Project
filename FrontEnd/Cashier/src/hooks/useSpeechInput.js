import { useState, useRef, useEffect, useCallback } from 'react';

/**
 * Custom hook for Web Speech API speech recognition.
 *
 * @param {Object} options
 * @param {Function} options.onTranscript - Callback when new transcript arrives (interim or final)
 * @param {Function} [options.onEnd] - Callback when recognition ends
 * @returns {Object} Speech input controls and state
 */
export const useSpeechInput = ({ onTranscript, onEnd } = {}) => {
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState(null);

  const recognitionRef = useRef(null);
  const isListeningRef = useRef(false);
  const initialTextRef = useRef('');
  const errorTimeoutRef = useRef(null);

  const SpeechRecognition =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  const isSupported = Boolean(SpeechRecognition);

  const clearError = useCallback(() => {
    if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current);
    setError(null);
  }, []);

  const setTimedError = useCallback((msg) => {
    if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current);
    setError(msg);
    errorTimeoutRef.current = setTimeout(() => {
      setError(null);
    }, 4000);
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current && isListeningRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (_) {
        // ignore already stopped
      }
    }
    isListeningRef.current = false;
    setIsListening(false);
  }, []);

  const startListening = useCallback(
    (currentText = '') => {
      if (!isSupported) {
        setTimedError("Voice input isn't supported in this browser. Try Chrome.");
        return;
      }

      // Stop previous instance if any
      stopListening();
      clearError();

      try {
        const recognition = new SpeechRecognition();
        recognition.lang = 'en-IN';
        recognition.interimResults = true;
        recognition.continuous = false;
        recognition.maxAlternatives = 1;

        // Base text to append to
        const trimmed = typeof currentText === 'string' ? currentText.trimEnd() : '';
        initialTextRef.current = trimmed ? `${trimmed} ` : '';

        recognition.onstart = () => {
          isListeningRef.current = true;
          setIsListening(true);
        };

        recognition.onresult = (event) => {
          let transcript = '';
          for (let i = 0; i < event.results.length; i++) {
            transcript += event.results[i][0]?.transcript || '';
          }
          const combined = initialTextRef.current + transcript;
          onTranscript?.(combined);
        };

        recognition.onerror = (event) => {
          const errCode = event.error;
          if (errCode === 'aborted') {
            // Normal user cancellation / manual stop, ignore
            return;
          }

          if (errCode === 'not-allowed' || errCode === 'permission-denied') {
            setTimedError('Microphone access is blocked. Allow it in the browser address bar.');
          } else if (errCode === 'no-speech') {
            setTimedError("I didn't hear anything. Try again.");
          } else if (errCode === 'network') {
            setTimedError('Voice needs an internet connection.');
          } else if (errCode === 'audio-capture') {
            setTimedError('No microphone found.');
          } else {
            setTimedError('Voice recognition error. Try again.');
          }
        };

        recognition.onend = () => {
          isListeningRef.current = false;
          setIsListening(false);
          onEnd?.();
        };

        recognitionRef.current = recognition;
        recognition.start();
      } catch (err) {
        console.error('Failed to start speech recognition:', err);
        isListeningRef.current = false;
        setIsListening(false);
        setTimedError('Unable to start voice input. Please try again.');
      }
    },
    [SpeechRecognition, isSupported, stopListening, clearError, setTimedError, onTranscript, onEnd]
  );

  const toggleListening = useCallback(
    (currentText = '') => {
      if (isListening) {
        stopListening();
      } else {
        startListening(currentText);
      }
    },
    [isListening, startListening, stopListening]
  );

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch (_) {}
      }
      isListeningRef.current = false;
    };
  }, []);

  return {
    isListening,
    isSupported,
    error,
    startListening,
    stopListening,
    toggleListening,
    clearError,
  };
};

