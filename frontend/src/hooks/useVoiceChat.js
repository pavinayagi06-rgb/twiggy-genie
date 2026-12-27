import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cleanTextForSpeech,
  formatSpeechError,
  getSpeechRecognitionConstructor,
  hasMatchingTtsVoice,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  pickPreferredVoice,
  splitSpeechChunks,
} from '../utils/voice.js';

/**
 * React hook wrapping Web Speech Recognition (STT) and Speech Synthesis (TTS).
 * Supports two-way voice conversation with chunked Chrome-safe TTS, autoplay unlock,
 * mic-feedback echo prevention, and graceful fallbacks when voices are unavailable.
 */
export default function useVoiceChat({ onFinalTranscript }) {
  const sttSupported = isSpeechRecognitionSupported();
  const ttsSupported = isSpeechSynthesisSupported();

  const [voiceMode, setVoiceMode] = useState(true); // Auto-speak AI replies when true
  const [language, setLanguage] = useState('en-IN');
  const [rate, setRate] = useState(1.0);
  const [autoSend, setAutoSend] = useState(true);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState('');
  const [voices, setVoices] = useState([]);

  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState(null);

  const recognitionRef = useRef(null);
  const transcriptBufRef = useRef('');
  const latestCombinedRef = useRef('');
  const speechRunIdRef = useRef(0);
  const micTimerRef = useRef(null);
  const onFinalRef = useRef(onFinalTranscript);

  useEffect(() => {
    onFinalRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  // Load available TTS voices (Chrome loads asynchronously via voiceschanged)
  useEffect(() => {
    if (!ttsSupported) return undefined;
    const synth = window.speechSynthesis;
    const syncVoices = () => {
      const list = synth.getVoices() || [];
      setVoices(list);
    };
    syncVoices();
    synth.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      synth.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, [ttsSupported]);

  const stopSpeaking = useCallback(() => {
    speechRunIdRef.current += 1;
    if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore cancel race
      }
    }
    setIsSpeaking(false);
    setIsPaused(false);
    setSpeakingMessageId(null);
  }, [ttsSupported]);

  /**
   * Synchronously prime SpeechSynthesis inside a user gesture so async SSE replies
   * are permitted to speak aloud by Chrome/Safari autoplay policies.
   */
  const unlockTTS = useCallback(() => {
    if (!ttsSupported) return;
    try {
      const synth = window.speechSynthesis;
      if (synth.paused) synth.resume();
      const primer = new SpeechSynthesisUtterance('');
      primer.volume = 0;
      synth.speak(primer);
    } catch {
      // non-fatal
    }
  }, [ttsSupported]);

  const pauseOrResumeSpeaking = useCallback(() => {
    if (!ttsSupported || !isSpeaking) return;
    const synth = window.speechSynthesis;
    if (synth.paused) {
      synth.resume();
      setIsPaused(false);
    } else {
      synth.pause();
      setIsPaused(true);
    }
  }, [ttsSupported, isSpeaking]);

  const speak = useCallback(
    (rawText, messageId = null) => {
      if (!ttsSupported) return;
      const clean = cleanTextForSpeech(rawText, language);
      if (!clean) return;

      // Ensure microphone is closed before speaking so the AI never listens to itself
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
        setIsListening(false);
      }

      stopSpeaking();
      const runId = speechRunIdRef.current;
      const synth = window.speechSynthesis;
      const available = synth.getVoices() || voices;
      const chosen = selectedVoiceURI
        ? available.find((v) => v.voiceURI === selectedVoiceURI)
        : pickPreferredVoice(available, language);

      const chunks = splitSpeechChunks(clean, 175);
      if (!chunks.length) return;

      setIsSpeaking(true);
      setIsPaused(false);
      setSpeakingMessageId(messageId);

      const speakChunk = (idx) => {
        if (runId !== speechRunIdRef.current) return;
        if (idx >= chunks.length) {
          setIsSpeaking(false);
          setIsPaused(false);
          setSpeakingMessageId(null);
          return;
        }
        const utterance = new SpeechSynthesisUtterance(chunks[idx]);
        utterance.lang = chosen?.lang || language;
        utterance.rate = rate;
        if (chosen) utterance.voice = chosen;

        utterance.onend = () => {
          if (runId === speechRunIdRef.current) {
            speakChunk(idx + 1);
          }
        };
        utterance.onerror = () => {
          if (runId === speechRunIdRef.current) {
            setIsSpeaking(false);
            setIsPaused(false);
            setSpeakingMessageId(null);
          }
        };
        utterance.onpause = () => {
          if (runId === speechRunIdRef.current) setIsPaused(true);
        };
        utterance.onresume = () => {
          if (runId === speechRunIdRef.current) setIsPaused(false);
        };

        try {
          synth.speak(utterance);
        } catch {
          setIsSpeaking(false);
          setIsPaused(false);
          setSpeakingMessageId(null);
        }
      };

      speakChunk(0);
    },
    [ttsSupported, stopSpeaking, language, rate, voices, selectedVoiceURI]
  );

  const stopListening = useCallback(() => {
    if (micTimerRef.current) {
      clearTimeout(micTimerRef.current);
      micTimerRef.current = null;
    }
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // ignore if already stopped
      }
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(() => {
    setVoiceError('');
    if (!sttSupported) {
      setVoiceError(
        'Your browser does not support built-in Speech Recognition (try Chrome or Edge). You can still type and hear Voice Replies.'
      );
      return;
    }

    // Unlock TTS on this user gesture and stop active playback so Genie never hears itself
    unlockTTS();
    const wasSpeaking = isSpeaking;
    stopSpeaking();
    transcriptBufRef.current = '';
    latestCombinedRef.current = '';
    setInterimTranscript('');

    const begin = () => {
      const SpeechRecognition = getSpeechRecognitionConstructor();
      const rec = new SpeechRecognition();
      rec.lang = language;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setIsListening(true);
        setVoiceError('');
      };

      rec.onresult = (event) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const txt = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalChunk += `${txt} `;
          } else {
            interimChunk += txt;
          }
        }
        if (finalChunk.trim()) {
          transcriptBufRef.current = `${transcriptBufRef.current} ${finalChunk.trim()}`.trim();
        }
        const combined = `${transcriptBufRef.current} ${interimChunk}`.trim();
        latestCombinedRef.current = combined;
        setInterimTranscript(combined);
      };

      rec.onerror = (event) => {
        const msg = formatSpeechError(event.error);
        if (msg) setVoiceError(msg);
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
        const finalText = (transcriptBufRef.current || latestCombinedRef.current).trim();
        transcriptBufRef.current = '';
        latestCombinedRef.current = '';
        setInterimTranscript('');
        if (finalText && onFinalRef.current) {
          onFinalRef.current(finalText, { autoSend });
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch (err) {
        setIsListening(false);
        setVoiceError(`Could not start microphone: ${err?.message || 'Unknown error'}`);
      }
    };

    if (wasSpeaking) {
      // Short buffer prevents mic from picking up tail end of speaker audio
      micTimerRef.current = setTimeout(begin, 160);
    } else {
      begin();
    }
  }, [sttSupported, language, stopSpeaking, unlockTTS, autoSend, isSpeaking]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  // Stop all audio when switching to voice-off mode
  const handleSetVoiceMode = useCallback(
    (enabled) => {
      setVoiceMode(enabled);
      if (!enabled) {
        stopSpeaking();
      }
    },
    [stopSpeaking]
  );

  // Clean up on unmount
  useEffect(() => {
    return () => {
      speechRunIdRef.current += 1;
      if (micTimerRef.current) clearTimeout(micTimerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
      if (ttsSupported) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [ttsSupported]);

  const ttsVoiceAvailable = ttsSupported && hasMatchingTtsVoice(voices, language);

  return {
    sttSupported,
    ttsSupported,
    ttsVoiceAvailable,
    voiceMode,
    setVoiceMode: handleSetVoiceMode,
    language,
    setLanguage,
    rate,
    setRate,
    autoSend,
    setAutoSend,
    voices,
    selectedVoiceURI,
    setSelectedVoiceURI,
    isListening,
    interimTranscript,
    voiceError,
    clearVoiceError: () => setVoiceError(''),
    isSpeaking,
    isPaused,
    speakingMessageId,
    unlockTTS,
    startListening,
    stopListening,
    toggleListening,
    speak,
    stopSpeaking,
    pauseOrResumeSpeaking,
  };
}
