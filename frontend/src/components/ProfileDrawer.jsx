import React, { useState, useEffect } from 'react';
import { X, Save } from 'lucide-react';
import AllergenSelector from './AllergenSelector.jsx';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];

export default function ProfileDrawer({ lang = 'en', profile, onClose, onSave }) {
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

  if (!profile) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        name: form.name,
        diet: form.jain ? 'jain' : form.diet,
        jain: form.jain,
        allergens: form.allergens,
        city: form.city,
        budget: form.budget === '' ? null : Number(form.budget),
        address: form.address,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Edit user profile">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.3rem' }}>
            Dietary & Safety Profile
          </h2>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
          Updating these settings immediately enforces hard backend guardrails and invalidates any pending order confirmation.
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label className="field-label">
            Display Name
            <input
              className="field-input"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>

          <label className="field-label">
            City
            <select
              className="field-input"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="field-label">
            Dietary Preference
            <select
              className="field-input"
              value={form.jain ? 'jain' : form.diet}
              onChange={(e) => {
                const val = e.target.value;
                setForm({ ...form, diet: val, jain: val === 'jain' });
              }}
            >
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain (strict jain_friendly)</option>
              <option value="egg">Eggetarian</option>
              <option value="nonveg">Non-Vegetarian</option>
            </select>
          </label>

          <div className="field-label">
            Blocked Allergens
            <AllergenSelector
              lang={lang}
              value={form.allergens}
              onChange={(allergens) => setForm((prev) => ({ ...prev, allergens }))}
            />
          </div>

          <label className="field-label">
            Default Budget Limit (₹, optional)
            <input
              className="field-input"
              type="number"
              min="0"
              placeholder="No limit"
              value={form.budget}
              onChange={(e) => setForm({ ...form, budget: e.target.value })}
            />
          </label>

          <label className="field-label">
            Delivery Address
            <textarea
              className="field-input"
              rows={2}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </label>

          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Save size={15} />
            {saving ? 'Saving…' : 'Save Profile'}
          </button>
        </form>
      </div>
    </div>
  );
}
