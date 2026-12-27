import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  ShieldCheck,
  ShieldAlert,
  Clock,
  Flame,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Mic,
  MicOff,
  Volume2,
  Square,
  Pause,
  Play,
  X,
  RotateCcw,
} from 'lucide-react';
import { VOICE_LANGUAGES, VOICE_RATES } from '../utils/voice.js';
import { FRIENDLY_TOOL_STEPS, getDishImage, handleImgError } from '../utils/foodMedia.js';
import { t } from '../utils/i18n.js';

function renderInline(text) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**')) {
      return <strong key={i}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('`') && tok.endsWith('`')) {
      return <code key={i}>{tok.slice(1, -1)}</code>;
    }
    if (tok.startsWith('*') && tok.endsWith('*')) {
      return <em key={i}>{tok.slice(1, -1)}</em>;
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function FormattedText({ content }) {
  if (!content) return null;
  const lines = content.split('\n');
  const blocks = [];
  let listBuf = [];

  const flushList = (key) => {
    if (listBuf.length) {
      blocks.push(
        <ul key={`ul-${key}`}>
          {listBuf.map((li, idx) => (
            <li key={idx}>{renderInline(li)}</li>
          ))}
        </ul>
      );
      listBuf = [];
    }
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList(idx);
      return;
    }
    if (trimmed.startsWith('- ')) {
      listBuf.push(trimmed.slice(2));
    } else {
      flushList(idx);
      blocks.push(<p key={`p-${idx}`}>{renderInline(trimmed)}</p>);
    }
  });
  flushList('end');
  return <>{blocks}</>;
}

const STARTER_CHIPS = [
  { emoji: '🍛', label: 'Find veg food', prompt: 'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian' },
  { emoji: '🥘', label: 'Biryani under ₹350', prompt: 'Chicken biryani under ₹350' },
  { emoji: '🥗', label: 'Jain food', prompt: 'Get me a light Jain lunch' },
  { emoji: '🌶️', label: 'Less spicy', prompt: 'Swap for something less spicy' },
  { emoji: '🛒', label: 'View my cart', prompt: 'Show me the total' },
  { emoji: '📦', label: 'Track order', prompt: 'Track my order' },
];

const FOLLOWUP_CHIPS = [
  { emoji: '➕', text: 'Make it two' },
  { emoji: '💰', text: 'Make it cheaper' },
  { emoji: '🌶️', text: 'Swap for something less spicy' },
  { emoji: '🛒', text: 'Show me the total' },
  { emoji: '📍', text: 'Track my order' },
];

export default function ChatPanel({
  lang,
  profile,
  messages,
  streaming,
  statusText,
  onSendMessage,
  onAddDish,
  onConfirmPreview,
  onResetChat,
  activePreviewId,
  voice,
  draftFromVoice,
  onConsumeDraftFromVoice,
}) {
  const [input, setInput] = useState('');
  const [hvChecks, setHvChecks] = useState({});
  const scrollRef = useRef(null);

  useEffect(() => {
    if (draftFromVoice) {
      setInput(draftFromVoice);
      onConsumeDraftFromVoice?.();
    }
  }, [draftFromVoice, onConsumeDraftFromVoice]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streaming, statusText, voice?.interimTranscript]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || streaming) return;
    setInput('');
    onSendMessage(text);
  };

  const hasMessages = messages.length > 0;
  const engVoices = (voice?.voices || []).filter((v) =>
    /^(en|ta|hi|kn|te)/i.test(v.lang || '')
  );

  return (
    <section className="chat-panel" aria-label="Twiggy Genie AI Chat">
      {profile && (
        <div className="profile-ribbon">
          <div className="ribbon-tags">
            <span className={`tag ${profile.diet === 'jain' ? 'tag-jain' : profile.diet === 'veg' ? 'tag-veg' : 'tag-nonveg'}`}>
              {profile.jain || profile.diet === 'jain' ? `🌿 ${t(lang, 'filterJain')}` : profile.diet === 'veg' ? `🥗 ${t(lang, 'filterVeg')}` : profile.diet.toUpperCase()}
            </span>
            <span className="tag tag-neutral">📍 {profile.city}</span>
            {profile.budget ? <span className="tag tag-neutral">💰 ₹{profile.budget}</span> : null}
            {(profile.allergens || []).map((a) => (
              <span key={a} className="tag tag-nonveg">
                ✕ {a.replace('_', ' ')}
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <div className="voice-mode-toggle" id="voice-mode-toggle" role="group" aria-label="Voice or Text mode">
              <button
                id="mode-voice-btn"
                type="button"
                className={`voice-mode-btn ${voice?.voiceMode ? 'active' : ''}`}
                onClick={() => voice.setVoiceMode(true)}
              >
                <Volume2 size={12} /> {t(lang, 'voiceOn')}
              </button>
              <button
                id="mode-text-btn"
                type="button"
                className={`voice-mode-btn ${!voice?.voiceMode ? 'active' : ''}`}
                onClick={() => voice.setVoiceMode(false)}
              >
                {t(lang, 'textOnly')}
              </button>
            </div>
            <button
              id="reset-chat-btn"
              type="button"
              className="btn btn-sm"
              onClick={onResetChat}
              title={t(lang, 'clear')}
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </div>
      )}

      {voice?.voiceMode && (
        <div className="voice-settings-bar" id="voice-settings-bar">
          <label className="voice-auto-label">
            🌐
            <select
              id="voice-lang-select"
              className="voice-mini-select"
              value={voice.language}
              onChange={(e) => voice.setLanguage(e.target.value)}
            >
              {VOICE_LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label className="voice-auto-label">
            ⚡
            <select
              id="voice-rate-select"
              className="voice-mini-select"
              aria-label="Speech speed"
              value={voice.rate}
              onChange={(e) => voice.setRate(Number(e.target.value))}
            >
              {VOICE_RATES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          {engVoices.length > 0 && (
            <select
              id="voice-choice-select"
              className="voice-mini-select"
              value={voice.selectedVoiceURI}
              onChange={(e) => voice.setSelectedVoiceURI(e.target.value)}
              style={{ maxWidth: 150 }}
              aria-label="Choose speaking voice"
            >
              <option value="">Auto Voice</option>
              {engVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          )}
          <label className="voice-auto-label">
            <input
              type="checkbox"
              checked={voice.autoSend}
              onChange={(e) => voice.setAutoSend(e.target.checked)}
            />
            {t(lang, 'autoSend')}
          </label>
        </div>
      )}

      <div className="chat-scroll" ref={scrollRef}>
        {!hasMessages && (
          <div className="welcome-hero">
            <div className="welcome-avatar" aria-hidden="true">🍛</div>
            <h2>{t(lang, 'voiceTitle')}</h2>
            <p>{t(lang, 'voiceSub')}</p>
            <div className="prompt-grid">
              {STARTER_CHIPS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="prompt-chip"
                  onClick={() => onSendMessage(p.prompt)}
                >
                  <span className="prompt-emoji">{p.emoji}</span>
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, idx) => {
          const isActivePreview =
            msg.preview &&
            msg.preview.confirmation_id &&
            msg.preview.confirmation_id === activePreviewId;
          const isHV = Boolean(msg.preview?.requires_high_value_confirmation);
          const hvChecked = Boolean(hvChecks[msg.preview?.confirmation_id]);
          const isThisSpeaking = voice?.isSpeaking && voice?.speakingMessageId === msg.id;

          return (
            <div key={msg.id || idx} className={`msg-row ${msg.role}`}>
              <div className="msg-bubble">
                {msg.role === 'user' ? msg.content : <FormattedText content={msg.content} />}
              </div>

              {msg.role === 'user' && msg.viaVoice && (
                <div className="msg-meta">
                  <span className="tag tag-accent">
                    <Mic size={10} /> Voice
                  </span>
                </div>
              )}

              {/* Simple friendly visual progress steps instead of raw logs */}
              {msg.role === 'assistant' && msg.tool_trace?.length > 0 && (
                <div className="simple-progress">
                  {msg.tool_trace.map((tr, i) => {
                    const meta = FRIENDLY_TOOL_STEPS[tr.tool] || { label: tr.tool, labelTa: tr.tool };
                    return (
                      <span
                        key={`${tr.tool}-${i}`}
                        className={`progress-chip ${tr.status === 'error' ? 'err' : 'ok'}`}
                        title={tr.summary}
                      >
                        <CheckCircle2 size={11} /> {lang === 'ta' ? meta.labelTa : meta.label}
                      </span>
                    );
                  })}
                </div>
              )}

              {msg.role === 'assistant' && (
                <div className="msg-meta">
                  {voice?.ttsSupported && msg.content && (
                    <button
                      type="button"
                      className={`tts-btn ${isThisSpeaking ? 'active' : ''}`}
                      onClick={() =>
                        isThisSpeaking ? voice.stopSpeaking() : voice.speak(msg.content, msg.id)
                      }
                    >
                      {isThisSpeaking ? <Square size={10} /> : <Volume2 size={11} />}
                      {isThisSpeaking ? t(lang, 'stop') : t(lang, 'listen')}
                    </button>
                  )}
                  {msg.ignored_injection && (
                    <span className="tag tag-veg">
                      <ShieldCheck size={11} /> Safe (injection ignored)
                    </span>
                  )}
                  {msg.refused && (
                    <span className="tag tag-warn">
                      <ShieldAlert size={11} /> Guardrail active
                    </span>
                  )}
                </div>
              )}

              {/* Visual Dish Cards inside chat */}
              {msg.role === 'assistant' && msg.dishes?.length > 0 && (
                <div className="inline-cards">
                  {msg.dishes.slice(0, 4).map((d) => (
                    <article key={d.id} className="dish-photo-card">
                      <div className="dish-photo-wrap" style={{ aspectRatio: '16 / 9' }}>
                        <img
                          src={getDishImage(d.name, d.restaurant_cuisine)}
                          alt={d.name}
                          loading="lazy"
                          onError={handleImgError}
                        />
                        <span
                          className="img-badge-tl"
                          style={{
                            color: d.jain_friendly ? 'var(--jain)' : d.veg_type === 'veg' ? 'var(--green)' : 'var(--red)',
                          }}
                        >
                          <span className="diet-dot" style={{ marginRight: 4 }} />
                          {d.jain_friendly ? t(lang, 'filterJain') : d.veg_type === 'veg' ? t(lang, 'filterVeg') : d.veg_type.toUpperCase()}
                        </span>
                      </div>
                      <div className="dish-photo-body">
                        <div className="dish-title-row">
                          <span className="dish-name">{d.name}</span>
                          <span className="dish-price">₹{d.price}</span>
                        </div>
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
                          <span><Flame size={10} color="var(--orange)" /> {d.spice_level}/5</span>
                          {d.eta_minutes ? <span><Clock size={10} /> {d.eta_minutes}m</span> : null}
                        </div>
                        <div className="dish-card-foot">
                          <span style={{ fontSize: '0.68rem', color: d.allergens?.length ? 'var(--red)' : d.unverified_allergens?.length ? 'var(--amber)' : 'var(--green)', fontWeight: 600 }}>
                            {d.allergens?.length
                              ? `Allergen: ${d.allergens.join(', ')}`
                              : d.unverified_allergens?.length
                                ? `${t(lang, 'cannotVerify')}: ${d.unverified_allergens.map((a) => a.replace('_', ' ')).join(', ')}`
                                : t(lang, 'allergenFree')}
                          </span>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => onAddDish(d)}
                            disabled={streaming}
                          >
                            <Plus size={12} /> {t(lang, 'add')}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {/* Explicit Confirmation Card */}
              {msg.role === 'assistant' && isActivePreview && (
                <div className={`confirm-banner ${isHV ? 'high-value' : ''}`}>
                  <div className="confirm-banner-head">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {isHV ? <AlertTriangle size={16} color="var(--amber)" /> : <CheckCircle2 size={16} color="var(--green)" />}
                      {t(lang, 'previewTitle')} · {msg.preview.confirmation_id}
                    </span>
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                      ₹{msg.preview.total} · {msg.preview.eta_minutes} {t(lang, 'min')}
                    </span>
                  </div>
                  {isHV && (
                    <label className="hv-check">
                      <input
                        type="checkbox"
                        checked={hvChecked}
                        onChange={(e) =>
                          setHvChecks((prev) => ({
                            ...prev,
                            [msg.preview.confirmation_id]: e.target.checked,
                          }))
                        }
                      />
                      {t(lang, 'confirmHV')}
                    </label>
                  )}
                  <div className="confirm-actions">
                    <button
                      type="button"
                      className="btn btn-success btn-sm"
                      disabled={streaming || (isHV && !hvChecked)}
                      onClick={() => onConfirmPreview(msg.preview.confirmation_id, isHV && hvChecked)}
                    >
                      <CheckCircle2 size={14} />
                      {isHV ? t(lang, 'confirmHVBtn') : t(lang, 'confirmOrder')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={streaming}
                      onClick={() => onSendMessage('Make it cheaper')}
                    >
                      💰 Cheaper
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {streaming && (
          <div className="thinking-bar" id="processing-indicator">
            <span className="spinner" />
            <span>{statusText || t(lang, 'processing')}</span>
          </div>
        )}
      </div>

      <div className="composer-wrap">
        {voice?.isListening && (
          <div className="voice-status-banner listening" id="voice-listening-banner" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
              <div className="voice-wave" aria-hidden="true">
                <span /><span /><span /><span />
              </div>
              <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                <strong>{t(lang, 'listening')}</strong>{' '}
                <span>{voice.interimTranscript || t(lang, 'voiceSub')}</span>
              </div>
            </div>
            <button type="button" className="btn btn-danger btn-sm" onClick={voice.stopListening}>
              <Square size={11} /> {t(lang, 'stop')}
            </button>
          </div>
        )}

        {!voice?.isListening && voice?.isSpeaking && (
          <div className="voice-status-banner speaking" id="voice-speaking-banner" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="voice-wave" aria-hidden="true">
                <span /><span /><span /><span />
              </div>
              <strong>{voice.isPaused ? t(lang, 'pause') : t(lang, 'speaking')}</strong>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-sm" onClick={voice.pauseOrResumeSpeaking}>
                {voice.isPaused ? <Play size={12} /> : <Pause size={12} />}
                {voice.isPaused ? t(lang, 'resume') : t(lang, 'pause')}
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={voice.stopSpeaking}>
                <Square size={11} /> {t(lang, 'stop')}
              </button>
            </div>
          </div>
        )}

        {voice?.voiceError && (
          <div className="voice-status-banner error" id="voice-error-banner" role="alert">
            <span>{voice.voiceError}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={voice.clearVoiceError}
              style={{ padding: '2px 6px' }}
              aria-label="Dismiss"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {voice && !voice.sttSupported && !voice.voiceError && (
          <div className="voice-status-banner fallback" id="voice-fallback-banner">
            <span>{t(lang, 'voiceFallback')}</span>
          </div>
        )}

        <div className="followup-strip">
          {FOLLOWUP_CHIPS.map((c) => (
            <button
              key={c.text}
              type="button"
              className="followup-btn"
              disabled={streaming}
              onClick={() => onSendMessage(c.text)}
            >
              {c.emoji} {c.text}
            </button>
          ))}
        </div>

        <form className="composer-form" onSubmit={handleSubmit}>
          <input
            id="chat-input"
            type="text"
            className="composer-input"
            placeholder={voice?.isListening ? t(lang, 'listening') : t(lang, 'chatPlaceholder')}
            value={voice?.isListening && voice?.interimTranscript ? voice.interimTranscript : input}
            onChange={(e) => setInput(e.target.value)}
            disabled={streaming || voice?.isListening}
          />
          <button
            id="voice-mic-btn"
            type="button"
            className={`mic-btn ${voice?.isListening ? 'listening' : ''} ${
              voice && !voice.sttSupported ? 'unsupported' : ''
            }`}
            onClick={() => {
              if (!voice) return;
              if (!voice.voiceMode) voice.setVoiceMode(true);
              voice.toggleListening();
            }}
            disabled={streaming}
            aria-label={voice?.isListening ? t(lang, 'stop') : t(lang, 'tapToSpeak')}
            title={voice?.isListening ? t(lang, 'stop') : t(lang, 'tapToSpeak')}
          >
            {voice?.isListening ? <MicOff size={20} /> : <Mic size={20} />}
          </button>
          <button
            id="chat-send-btn"
            type="submit"
            className="btn btn-primary"
            style={{ minHeight: 44 }}
            disabled={streaming || voice?.isListening || !input.trim()}
          >
            <Send size={15} /> {t(lang, 'send')}
          </button>
        </form>
      </div>
    </section>
  );
}
