import React from 'react';
import {
  Mic,
  MicOff,
  Square,
  Pause,
  Play,
  Volume2,
  VolumeX,
  MessageCircle,
  Globe,
  Sparkles,
  Utensils,
  Leaf,
  Flame,
  Plus,
  ShoppingBag,
  MapPin,
} from 'lucide-react';
import { VOICE_LANGUAGES, VOICE_RATES } from '../utils/voice.js';
import { VOICE_SAMPLES_BY_LANG, t } from '../utils/i18n.js';

const CHIP_ICONS = [Utensils, Leaf, Flame, Plus, ShoppingBag, MapPin];

export default function VoiceOrderPanel({
  lang,
  voice,
  streaming,
  lastUserTranscript = '',
  lastAssistantReply = '',
  onSendVoicePhrase,
  onSwitchToChat,
}) {
  const isListening = Boolean(voice?.isListening);
  const isSpeaking = Boolean(voice?.isSpeaking);
  const suggestions = VOICE_SAMPLES_BY_LANG[lang] || VOICE_SAMPLES_BY_LANG.en;

  const orbStateClass = isListening ? 'listening' : streaming ? 'processing' : isSpeaking ? 'speaking' : '';
  const stateLabel = isListening
    ? t(lang, 'listening')
    : streaming
      ? t(lang, 'processing')
      : isSpeaking
        ? t(lang, 'speaking')
        : t(lang, 'voiceReady');

  const activeTranscript = voice?.interimTranscript || lastUserTranscript;

  return (
    <div className="voice-screen" id="voice-order-screen">
      {/* Clean Title + Language Selector + Voice On/Off */}
      <div className="voice-header">
        <div className="voice-title-row">
          <span className="voice-title-icon" aria-hidden="true">
            <Sparkles size={20} />
          </span>
          <h2>{t(lang, 'voiceTitle')}</h2>
        </div>

        <div className="voice-toolbar">
          <div className="lang-select-wrap">
            <Globe size={14} color="var(--orange)" className="lang-select-icon" aria-hidden="true" />
            <select
              id="voice-screen-lang-select"
              className="filter-select"
              style={{ paddingLeft: 32 }}
              aria-label="Voice recognition language"
              value={voice.language}
              onChange={(e) => {
                voice.stopSpeaking();
                voice.setLanguage(e.target.value);
              }}
            >
              {VOICE_LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <select
            className="filter-select"
            aria-label="Speech speed"
            value={voice.rate}
            onChange={(e) => voice.setRate(Number(e.target.value))}
          >
            {VOICE_RATES.map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>

          <button
            id="voice-toggle-btn"
            type="button"
            className={`filter-pill ${voice.voiceMode ? 'active-veg' : ''}`}
            onClick={() => {
              if (!voice.voiceMode) voice.unlockTTS();
              voice.setVoiceMode(!voice.voiceMode);
            }}
          >
            {voice.voiceMode ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <span>{voice.voiceMode ? t(lang, 'voiceOn') : t(lang, 'voiceOff')}</span>
          </button>

          <button type="button" className="btn btn-sm" onClick={onSwitchToChat}>
            <MessageCircle size={14} /> {t(lang, 'textOnly')}
          </button>
        </div>
      </div>

      {/* Centerpiece Voice Orb with Animated Audio Rings & Explicit State */}
      <div className="voice-stage">
        <div className={`voice-orb-halo ${orbStateClass}`} aria-hidden="true" />
        <div className={`voice-orb-halo outer ${orbStateClass}`} aria-hidden="true" />
        <button
          id="voice-screen-orb-btn"
          type="button"
          className={`voice-orb ${orbStateClass}`}
          disabled={streaming}
          onClick={() => {
            voice.unlockTTS();
            if (!voice.voiceMode) voice.setVoiceMode(true);
            voice.toggleListening();
          }}
          aria-label={isListening ? t(lang, 'tapToStop') : t(lang, 'speakNow')}
        >
          {isListening ? <MicOff size={42} strokeWidth={2.2} /> : <Mic size={44} strokeWidth={2.2} />}
        </button>

        <div className={`voice-state-pill ${orbStateClass}`} role="status" aria-live="polite">
          {(isListening || isSpeaking) && (
            <div className="voice-wave" aria-hidden="true">
              <span /><span /><span /><span />
            </div>
          )}
          {streaming && <span className="spinner" style={{ width: 13, height: 13 }} />}
          <span>{stateLabel}</span>
        </div>

        {isSpeaking && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={voice.pauseOrResumeSpeaking}>
              {voice.isPaused ? <Play size={13} /> : <Pause size={13} />}
              {voice.isPaused ? t(lang, 'resume') : t(lang, 'pause')}
            </button>
            <button
              id="voice-stop-speaking-btn"
              type="button"
              className="btn btn-danger btn-sm"
              onClick={voice.stopSpeaking}
            >
              <Square size={12} /> {t(lang, 'stopSpeaking')}
            </button>
          </div>
        )}
      </div>

      {/* Live Transcript & AI Response Card */}
      {(activeTranscript || lastAssistantReply || voice?.voiceError || !voice.sttSupported || (voice.voiceMode && voice.ttsSupported && !voice.ttsVoiceAvailable)) && (
        <div className="voice-convo-card">
          {activeTranscript && (
            <div className="voice-bubble user">
              <span className="voice-bubble-tag"><Mic size={11} /> {isListening ? t(lang, 'listening') : t(lang, 'navVoice')}</span>
              <p>{activeTranscript}</p>
            </div>
          )}
          {lastAssistantReply && !streaming && (
            <div className="voice-bubble assistant">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className="voice-bubble-tag"><Sparkles size={11} /> Twiggy Genie</span>
                {voice.ttsSupported && (
                  <button
                    type="button"
                    className={`tts-btn ${isSpeaking ? 'active' : ''}`}
                    onClick={() => {
                      voice.unlockTTS();
                      if (isSpeaking) voice.stopSpeaking();
                      else voice.speak(lastAssistantReply, 'voice-screen-latest');
                    }}
                  >
                    {isSpeaking ? <Square size={10} /> : <Volume2 size={11} />}
                    {isSpeaking ? t(lang, 'stop') : t(lang, 'listen')}
                  </button>
                )}
              </div>
              <p>{lastAssistantReply.replace(/\*\*|`/g, '').slice(0, 320)}</p>
            </div>
          )}
          {voice?.voiceError && (
            <div className="voice-status-banner error" role="alert">
              <span>{voice.voiceError}</span>
            </div>
          )}
          {!voice.sttSupported && !voice?.voiceError && (
            <div className="voice-status-banner fallback">
              <span>{t(lang, 'voiceFallback')}</span>
            </div>
          )}
          {voice.voiceMode && voice.ttsSupported && !voice.ttsVoiceAvailable && (
            <div className="voice-status-banner fallback">
              <span>{t(lang, 'ttsLangFallback')}</span>
            </div>
          )}
        </div>
      )}

      {/* Quick Phrase Chips */}
      <div className="voice-suggestions">
        <div className="voice-suggestions-label">{t(lang, 'trySaying')}</div>
        <div className="voice-phrase-grid">
          {suggestions.map((s, idx) => {
            const Icon = CHIP_ICONS[idx % CHIP_ICONS.length];
            return (
              <button
                key={s.label}
                type="button"
                className="voice-phrase-chip"
                disabled={streaming}
                onClick={() => {
                  voice.unlockTTS();
                  onSendVoicePhrase(s.text);
                }}
              >
                <span className="voice-chip-icon" aria-hidden="true">
                  <Icon size={15} />
                </span>
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
