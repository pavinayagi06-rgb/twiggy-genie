import React from 'react';
import { SlidersHorizontal, Volume2, VolumeX, Square, ShoppingBag, MapPin, Globe } from 'lucide-react';
import { SUPPORTED_LANGUAGES, t } from '../utils/i18n.js';

export default function Header({
  lang,
  onSelectLang,
  health,
  profile,
  users,
  activeUserId,
  onSelectUser,
  onOpenProfile,
  voiceMode,
  onToggleVoiceMode,
  isSpeaking,
  onStopSpeaking,
  cartCount,
  onOpenMobileCart,
}) {
  const firstName = (profile?.name || 'Friend').split(' ')[0];

  return (
    <header className="app-header">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <div style={{ minWidth: 0 }}>
          <h1 className="header-greeting">
            {t(lang, 'greeting')}, <span>{firstName}</span>
          </h1>
          <p className="brand-sub" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className={`status-dot ${health?.mongodb_connected ? '' : 'warn'}`} />
            <MapPin size={11} color="var(--orange)" />
            <span>{profile?.city || 'Bengaluru'}</span>
            {health ? (
              <>
                <span style={{ opacity: 0.45 }}>•</span>
                <span>{health.restaurants_count} {t(lang, 'restaurantsCount')}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <div className="header-controls">
        <div className="lang-select-wrap">
          <Globe size={14} color="var(--orange)" className="lang-select-icon" aria-hidden="true" />
          <select
            id="language-select"
            className="lang-select"
            aria-label="Select dashboard language"
            value={lang}
            onChange={(e) => onSelectLang(e.target.value)}
          >
            {SUPPORTED_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.native}
              </option>
            ))}
          </select>
        </div>

        {isSpeaking ? (
          <button
            id="header-stop-speaking-btn"
            type="button"
            className="btn btn-danger btn-sm"
            onClick={onStopSpeaking}
            title={t(lang, 'stop')}
          >
            <Square size={11} /> {t(lang, 'stop')}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-icon btn-sm"
            onClick={() => onToggleVoiceMode(!voiceMode)}
            title={voiceMode ? t(lang, 'mute') : t(lang, 'voiceOn')}
            aria-label={voiceMode ? 'Mute voice replies' : 'Enable voice replies'}
          >
            {voiceMode ? <Volume2 size={15} color="var(--green)" /> : <VolumeX size={15} color="var(--ink-muted)" />}
          </button>
        )}

        <select
          id="user-profile-select"
          className="profile-select"
          aria-label="Select user profile"
          value={activeUserId}
          onChange={(e) => onSelectUser(e.target.value)}
        >
          {users.map((u) => (
            <option key={u.user_id} value={u.user_id}>
              {u.name}
            </option>
          ))}
        </select>

        <button
          id="edit-profile-btn"
          type="button"
          className="btn btn-icon btn-sm"
          onClick={onOpenProfile}
          title={t(lang, 'settingsTitle')}
          aria-label={t(lang, 'settingsTitle')}
        >
          <SlidersHorizontal size={14} />
        </button>

        <button
          type="button"
          className="btn btn-primary btn-sm mobile-cart-trigger"
          onClick={onOpenMobileCart}
          aria-label={t(lang, 'cart')}
        >
          <ShoppingBag size={14} /> {cartCount || 0}
        </button>
      </div>
    </header>
  );
}
