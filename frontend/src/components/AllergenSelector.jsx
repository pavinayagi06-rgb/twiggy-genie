import React, { useState } from 'react';
import { Plus, X, AlertTriangle } from 'lucide-react';
import { t } from '../utils/i18n.js';

export const PREDEFINED_ALLERGENS = ['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'];

function normalizeEntry(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/^_+|_+$/g, '');
}

function formatAllergenLabel(code) {
  return String(code || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export default function AllergenSelector({ lang = 'en', value = [], onChange }) {
  const [customInput, setCustomInput] = useState('');

  const selected = Array.isArray(value) ? value : [];
  const customSelected = selected.filter((a) => !PREDEFINED_ALLERGENS.includes(a));

  const togglePredefined = (code) => {
    const next = selected.includes(code)
      ? selected.filter((item) => item !== code)
      : [...selected, code];
    onChange(next);
  };

  const removeAllergen = (code) => {
    onChange(selected.filter((item) => item !== code));
  };

  const addCustom = () => {
    const normalized = normalizeEntry(customInput);
    if (!normalized) return;
    if (!selected.includes(normalized)) {
      onChange([...selected, normalized]);
    }
    setCustomInput('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addCustom();
    }
  };

  return (
    <div className="allergen-selector">
      {/* Predefined Allergen Pills */}
      <div className="allergen-grid">
        {PREDEFINED_ALLERGENS.map((a) => {
          const active = selected.includes(a);
          return (
            <button
              key={a}
              type="button"
              className={`allergen-pill ${active ? 'selected' : ''}`}
              onClick={() => togglePredefined(a)}
              aria-pressed={active}
            >
              {active ? '✓ ' : '+ '}
              {formatAllergenLabel(a)}
            </button>
          );
        })}
      </div>

      {/* Add Custom Allergy Input */}
      <div className="custom-allergy-row">
        <input
          id="custom-allergy-input"
          type="text"
          className="field-input custom-allergy-input"
          placeholder={t(lang, 'customAllergyPlaceholder')}
          aria-label={t(lang, 'addCustomAllergy')}
          value={customInput}
          onChange={(e) => setCustomInput(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button
          id="add-custom-allergy-btn"
          type="button"
          className="btn btn-primary btn-sm"
          style={{ minHeight: 38, padding: '0 14px', flexShrink: 0 }}
          onClick={addCustom}
          disabled={!normalizeEntry(customInput)}
        >
          <Plus size={14} /> {t(lang, 'addAllergyBtn')}
        </button>
      </div>

      {/* Active Combined Allergies (Predefined + Custom) as Removable Chips */}
      {selected.length > 0 && (
        <div className="active-allergies-wrap" aria-label="Selected allergies">
          <span className="active-allergies-label">{t(lang, 'selectedAllergies')}</span>
          <div className="active-allergies-chips">
            {selected.map((a) => {
              const isCustom = !PREDEFINED_ALLERGENS.includes(a);
              return (
                <span
                  key={a}
                  className={`allergy-chip ${isCustom ? 'custom' : ''}`}
                  title={isCustom ? t(lang, 'customAllergyNote') : undefined}
                >
                  <span>{formatAllergenLabel(a)}</span>
                  <button
                    type="button"
                    className="allergy-chip-remove"
                    onClick={() => removeAllergen(a)}
                    aria-label={`Remove ${formatAllergenLabel(a)}`}
                  >
                    <X size={12} />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      )}

      {customSelected.length > 0 && (
        <div className="custom-allergy-notice" role="note">
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{t(lang, 'customAllergyNote')}</span>
        </div>
      )}
    </div>
  );
}
