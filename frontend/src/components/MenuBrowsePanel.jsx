import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Plus,
  Clock,
  Flame,
  ShieldAlert,
  ShieldCheck,
  Store,
  Leaf,
  Star,
  AlertTriangle,
  UtensilsCrossed,
} from 'lucide-react';
import { fetchDishes } from '../api.js';
import { CUISINE_META, getDishImage, handleImgError } from '../utils/foodMedia.js';
import { CUISINE_TRANSLATIONS, t } from '../utils/i18n.js';

export default function MenuBrowsePanel({
  lang,
  profile,
  cart,
  busy,
  onAddDish,
  onUpdateQty,
  onRemoveItem,
}) {
  const [cuisine, setCuisine] = useState('All');
  const [dietFilter, setDietFilter] = useState('all');
  const [maxPrice, setMaxPrice] = useState('');
  const [search, setSearch] = useState('');
  const [dishes, setDishes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const loadDishes = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetchDishes({
        user_id: profile.user_id,
        city: profile.city,
        cuisine: cuisine !== 'All' ? cuisine : undefined,
        diet_filter: dietFilter !== 'all' ? dietFilter : undefined,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        query: search.trim() || undefined,
        limit: 48,
      });
      setDishes(res.dishes || []);
    } catch (err) {
      setDishes([]);
      setLoadError(err?.message || t(lang, 'errGeneric'));
    } finally {
      setLoading(false);
    }
  }, [profile, cuisine, dietFilter, maxPrice, search, lang]);

  useEffect(() => {
    loadDishes();
  }, [loadDishes]);

  const getQty = (id) => {
    const hit = (cart?.items || []).find((i) => i.dish_id === id);
    return hit ? hit.quantity : 0;
  };

  const labelCuisine = (c) => CUISINE_TRANSLATIONS[lang]?.[c] || c;

  return (
    <div className="main-scroll" id="menu-browse-view">
      <div className="dash-header-row">
        <div>
          <h2 className="dash-page-title">
            <UtensilsCrossed size={22} color="var(--orange)" />
            <span>{t(lang, 'navMenu')}</span>
          </h2>
          <p className="dash-page-sub">
            {profile?.city} · {dishes.length} {t(lang, 'dishesCount')} · {t(lang, 'multiRestBadge')}
          </p>
        </div>
      </div>

      <div className="filter-bar">
        <div className="search-box">
          <Search size={15} color="var(--ink-muted)" />
          <input
            type="text"
            placeholder={t(lang, 'searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <button
          type="button"
          className={`filter-pill ${dietFilter === 'veg' ? 'active-veg' : ''}`}
          onClick={() => setDietFilter(dietFilter === 'veg' ? 'all' : 'veg')}
        >
          <span className="diet-indicator veg" /> {t(lang, 'filterVeg')}
        </button>
        <button
          type="button"
          className={`filter-pill ${dietFilter === 'nonveg' ? 'active-nonveg' : ''}`}
          onClick={() => setDietFilter(dietFilter === 'nonveg' ? 'all' : 'nonveg')}
        >
          <span className="diet-indicator nonveg" /> {t(lang, 'filterNonVeg')}
        </button>
        <button
          type="button"
          className={`filter-pill ${dietFilter === 'jain' ? 'active-jain' : ''}`}
          onClick={() => setDietFilter(dietFilter === 'jain' ? 'all' : 'jain')}
        >
          <Leaf size={13} /> {t(lang, 'filterJain')}
        </button>
        <select className="filter-select" value={cuisine} onChange={(e) => setCuisine(e.target.value)}>
          {CUISINE_META.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id === 'All' ? t(lang, 'allCuisines') : labelCuisine(c.id)}
            </option>
          ))}
        </select>
        <select className="filter-select" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)}>
          <option value="">{t(lang, 'priceAll')}</option>
          <option value="150">{t(lang, 'priceUnder150')}</option>
          <option value="300">{t(lang, 'priceUnder300')}</option>
          <option value="500">{t(lang, 'priceUnder500')}</option>
        </select>
      </div>

      {loadError && !loading && (
        <div className="voice-status-banner error" role="alert">
          <span>{loadError}</span>
        </div>
      )}

      {loading ? (
        <div className="thinking-bar" style={{ justifyContent: 'center', padding: 36 }}>
          <span className="spinner" /> {t(lang, 'processing')}
        </div>
      ) : (
        <div className="menu-grid">
          {dishes.map((d) => {
            const blocked = Boolean(d.safety_blocked_reasons?.length);
            const qty = getQty(d.id);
            return (
              <article key={d.id} className={`dish-photo-card ${blocked ? 'blocked' : ''}`}>
                <div className="dish-photo-wrap">
                  <img
                    src={getDishImage(d.name, d.restaurant_cuisine, d.id)}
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
                    <span className="diet-dot" />
                    {d.jain_friendly ? t(lang, 'filterJain') : d.veg_type === 'veg' ? t(lang, 'filterVeg') : d.veg_type.toUpperCase()}
                  </span>
                  <span className="img-badge-tr rating-badge">
                    <Star size={11} fill="currentColor" /> {d.rating}
                  </span>
                </div>
                <div className="dish-photo-body">
                  <div className="dish-title-row">
                    <span className="dish-name">{d.name}</span>
                    <span className="dish-price">₹{d.price}</span>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--ink-muted)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Store size={11} color="var(--orange)" /> {d.restaurant_name}
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <span className="tag tag-neutral"><Flame size={10} color="var(--orange)" /> {d.spice_level}/5</span>
                    {d.eta_minutes ? <span className="tag tag-neutral"><Clock size={10} /> {d.eta_minutes} {t(lang, 'min')}</span> : null}
                  </div>
                  <div className={`dish-safety-line ${d.allergens?.length ? 'has-allergen' : d.unverified_allergens?.length ? 'unverified' : 'safe'}`}>
                    {d.allergens?.length ? (
                      <>
                        <AlertTriangle size={12} /> {d.allergens.join(', ')}
                      </>
                    ) : d.unverified_allergens?.length ? (
                      <>
                        <AlertTriangle size={12} /> {t(lang, 'cannotVerify')}: {d.unverified_allergens.map((a) => a.replace('_', ' ')).join(', ')}
                      </>
                    ) : (
                      <>
                        <ShieldCheck size={12} /> {t(lang, 'allergenFree')}
                      </>
                    )}
                  </div>
                  {blocked && (
                    <div className="dish-safety-line has-allergen">
                      <ShieldAlert size={13} /> {t(lang, 'blockedSafety')}
                    </div>
                  )}
                  <div className="dish-card-foot">
                    <span style={{ fontSize: '0.68rem', color: 'var(--ink-muted)', fontFamily: 'var(--font-mono)' }}>{d.id}</span>
                    {qty > 0 ? (
                      <div className="qty-controls">
                        <button type="button" className="qty-btn" disabled={busy} onClick={() => (qty <= 1 ? onRemoveItem(d.id) : onUpdateQty(d.id, qty - 1))}>−</button>
                        <span className="qty-val">{qty}</span>
                        <button type="button" className="qty-btn" disabled={busy || blocked} onClick={() => onUpdateQty(d.id, qty + 1)}>+</button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className={`btn btn-sm ${blocked ? '' : 'btn-primary'}`}
                        disabled={busy || blocked}
                        onClick={() => onAddDish(d)}
                      >
                        <Plus size={13} /> {t(lang, 'add')}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
