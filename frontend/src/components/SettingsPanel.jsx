import React, { useState, useEffect } from 'react';
import { Save, Settings, Globe, ShieldCheck } from 'lucide-react';
import { SUPPORTED_LANGUAGES, t } from '../utils/i18n.js';
import { VOICE_RATES } from '../utils/voice.js';
import AllergenSelector from './AllergenSelector.jsx';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];

export default function SettingsPanel({ lang, onSelectLang, profile, onSaveProfile, voice }) {
  const [form, setForm] = useState({
    name: '',
    diet: 'veg',
    jain: false,
    allergens: [],
    city: 'Bengaluru',
    budget: '',
    address: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setForm({
        name: profile.name || '',
        diet: profile.diet || 'veg',
        jain: Boolean(profile.jain || profile.diet === 'jain'),
        allergens: [...(profile.allergens || [])],
        city: profile.city || 'Bengaluru',
        budget: profile.budget ?? '',
        address: profile.address || '',
      });
    }
  }, [profile]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveProfile({
        name: form.name,
        diet: form.jain ? 'jain' : form.diet,
        jain: form.jain,
        allergens: form.allergens,
        city: form.city,
        budget: form.budget === '' ? null : Number(form.budget),
        address: form.address,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="main-scroll" id="settings-view">
      <div className="dash-header-row">
        <h2 className="dash-page-title">
          <Settings size={22} color="var(--orange)" />
          <span>{t(lang, 'settingsTitle')}</span>
        </h2>
      </div>

      <div className="settings-grid">
        <form onSubmit={submit} className="section-card">
          <h3 className="section-title">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={15} color="var(--green)" />
              {t(lang, 'dietLabel')} &amp; {t(lang, 'addressLabel')}
            </span>
          </h3>

          <label className="field-label">
            {t(lang, 'nameLabel')}
            <input className="field-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field-label">
              {t(lang, 'cityLabel')}
              <select className="field-input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })}>
                {CITIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className="field-label">
              {t(lang, 'dietLabel')}
              <select
                className="field-input"
                value={form.jain ? 'jain' : form.diet}
                onChange={(e) => setForm({ ...form, diet: e.target.value, jain: e.target.value === 'jain' })}
              >
                <option value="veg">{t(lang, 'filterVeg')}</option>
                <option value="jain">{t(lang, 'filterJain')}</option>
                <option value="egg">{t(lang, 'eggLabel')}</option>
                <option value="nonveg">{t(lang, 'filterNonVeg')}</option>
              </select>
            </label>
          </div>

          <label className="field-label">
            {t(lang, 'budgetLabel')}
            <input className="field-input" type="number" min="0" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} />
          </label>

          <div className="field-label">
            {t(lang, 'allergensLabel')}
            <AllergenSelector
              lang={lang}
              value={form.allergens}
              onChange={(allergens) => setForm((prev) => ({ ...prev, allergens }))}
            />
          </div>

          <label className="field-label">
            {t(lang, 'addressLabel')}
            <textarea className="field-input" rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </label>

          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Save size={15} /> {saving ? '…' : t(lang, 'saveProfile')}
          </button>
        </form>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="section-card">
            <h3 className="section-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Globe size={15} color="var(--orange)" /> {t(lang, 'languageLabel')}
              </span>
            </h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
              {SUPPORTED_LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  className={`filter-pill ${lang === l.code ? 'active-all' : ''}`}
                  onClick={() => onSelectLang(l.code)}
                >
                  {l.native}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', paddingTop: 6 }}>
              <label className="voice-auto-label">
                {t(lang, 'voiceControls')}
                <select className="voice-mini-select" value={voice.rate} onChange={(e) => voice.setRate(Number(e.target.value))}>
                  {VOICE_RATES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </label>
              <label className="voice-auto-label">
                <input type="checkbox" checked={voice.voiceMode} onChange={(e) => voice.setVoiceMode(e.target.checked)} />
                {t(lang, 'voiceOn')}
              </label>
              <label className="voice-auto-label">
                <input type="checkbox" checked={voice.autoSend} onChange={(e) => voice.setAutoSend(e.target.checked)} />
                {t(lang, 'autoSend')}
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
