import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Star,
  Clock,
  ArrowLeft,
  ArrowRight,
  Flame,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Mic,
  MessageCircle,
  AlertTriangle,
  MapPin,
  Store,
  Bike,
  Leaf,
  UtensilsCrossed,
  IndianRupee,
} from 'lucide-react';
import { fetchRestaurants, fetchRestaurantMenu } from '../api.js';
import {
  CUISINE_META,
  HERO_IMAGE,
  getCuisineImage,
  getDishImage,
  handleImgError,
  priceBandLabel,
} from '../utils/foodMedia.js';
import { CUISINE_TRANSLATIONS, t } from '../utils/i18n.js';
import { DELIVERY_STAGES, getStageIndex, getStageLabel } from './DeliveryTrackingPanel.jsx';

export default function DiscoverPanel({
  lang,
  profile,
  cart,
  orders = [],
  showHomeSummary = false,
  busy,
  onAddDish,
  onUpdateQty,
  onRemoveItem,
  onOpenChat,
  onOpenVoice,
  onOpenTracking,
}) {
  const [cuisine, setCuisine] = useState('All');
  const [dietFilter, setDietFilter] = useState('all'); // all | veg | nonveg | jain
  const [maxPrice, setMaxPrice] = useState('');
  const [minRating, setMinRating] = useState('');
  const [search, setSearch] = useState('');

  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(false);

  const [selectedRest, setSelectedRest] = useState(null);
  const [menuData, setMenuData] = useState(null);
  const [menuLoading, setMenuLoading] = useState(false);

  const loadRestaurants = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const params = {
        user_id: dietFilter === 'nonveg' ? undefined : profile.user_id,
        city: profile.city,
        cuisine: cuisine !== 'All' ? cuisine : undefined,
        query: search.trim() || undefined,
        veg_only: dietFilter === 'veg',
        jain_only: dietFilter === 'jain',
        max_price: maxPrice ? Number(maxPrice) : undefined,
        include_closed: true,
        limit: 40,
      };
      const res = await fetchRestaurants(params);
      let list = res.restaurants || [];
      if (minRating) {
        list = list.filter((r) => Number(r.rating) >= Number(minRating));
      }
      list.sort((a, b) => Number(b.is_open) - Number(a.is_open) || b.rating - a.rating);
      setRestaurants(list);
    } catch {
      setRestaurants([]);
    } finally {
      setLoading(false);
    }
  }, [profile, cuisine, dietFilter, maxPrice, minRating, search]);

  useEffect(() => {
    if (!selectedRest) {
      loadRestaurants();
    }
  }, [loadRestaurants, selectedRest]);

  useEffect(() => {
    setSelectedRest(null);
    setMenuData(null);
  }, [profile?.user_id, profile?.city]);

  const openMenu = async (rest) => {
    setSelectedRest(rest);
    setMenuLoading(true);
    try {
      const data = await fetchRestaurantMenu(rest.id, {
        user_id: profile?.user_id,
        safe_only: false,
      });
      setMenuData(data);
    } catch {
      setMenuData(null);
    } finally {
      setMenuLoading(false);
    }
  };

  const getCartQty = (dishId) => {
    const hit = (cart?.items || []).find((i) => i.dish_id === dishId);
    return hit ? hit.quantity : 0;
  };

  const labelCuisine = (c) => CUISINE_TRANSLATIONS[lang]?.[c] || c;
  const activeOrders = (orders || []).filter((o) => o.status !== 'CANCELLED');

  // ── Menu View for a selected restaurant ──────────────────────────────────
  if (selectedRest) {
    const r = menuData?.restaurant || selectedRest;
    const rawDishes = menuData?.dishes || [];
    const filteredDishes = rawDishes.filter((d) => {
      if (dietFilter === 'veg' && d.veg_type !== 'veg') return false;
      if (dietFilter === 'nonveg' && d.veg_type !== 'nonveg') return false;
      if (dietFilter === 'jain' && !d.jain_friendly) return false;
      if (maxPrice && d.price > Number(maxPrice)) return false;
      return true;
    });

    return (
      <div className="main-scroll" id="menu-view">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            id="back-to-restaurants-btn"
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setSelectedRest(null);
              setMenuData(null);
            }}
          >
            <ArrowLeft size={14} />
            {t(lang, 'back')}
          </button>
          <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
            {r.city} · {labelCuisine(r.cuisine)}
          </span>
        </div>

        <div className="menu-header-banner">
          <img src={getCuisineImage(r.cuisine, r.id)} alt={`${r.name} ${r.cuisine}`} onError={handleImgError} />
          <div className="menu-header-overlay">
            <div>
              <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.5rem' }}>
                {r.name}
              </h2>
              <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap', fontSize: '0.78rem', fontWeight: 700 }}>
                <span className="tag tag-veg"><Star size={11} fill="currentColor" /> {r.rating}</span>
                <span className="tag tag-neutral"><UtensilsCrossed size={11} /> {labelCuisine(r.cuisine)}</span>
                <span className="tag tag-neutral">{priceBandLabel(r.price_band)}</span>
                {r.estimated_travel_minutes ? (
                  <span className="tag tag-neutral">
                    <Clock size={11} /> ~{r.estimated_travel_minutes + 12} {t(lang, 'min')}
                  </span>
                ) : null}
              </div>
            </div>
            <span className={`tag ${r.is_open ? 'tag-veg' : 'tag-nonveg'}`} style={{ fontSize: '0.78rem', padding: '5px 12px' }}>
              {r.is_open ? t(lang, 'open') : t(lang, 'closed')}
            </span>
          </div>
        </div>

        {!r.is_open && (
          <div className="voice-status-banner error">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
              <AlertTriangle size={15} /> {r.name} ({r.id}) — {t(lang, 'closed')}
            </span>
          </div>
        )}

        <div className="filter-bar">
          {['all', 'veg', 'nonveg', 'jain'].map((df) => (
            <button
              key={df}
              type="button"
              className={`filter-pill ${dietFilter === df ? `active-${df === 'all' ? 'all' : df}` : ''}`}
              onClick={() => setDietFilter(df)}
            >
              {df === 'jain' ? <Leaf size={13} /> : df !== 'all' ? <span className={`diet-indicator ${df}`} /> : null}
              <span>{t(lang, df === 'all' ? 'filterAll' : df === 'veg' ? 'filterVeg' : df === 'nonveg' ? 'filterNonVeg' : 'filterJain')}</span>
            </button>
          ))}
          <select className="filter-select" aria-label="Filter menu by price" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)}>
            <option value="">{t(lang, 'priceAll')}</option>
            <option value="150">{t(lang, 'priceUnder150')}</option>
            <option value="300">{t(lang, 'priceUnder300')}</option>
            <option value="500">{t(lang, 'priceUnder500')}</option>
          </select>
        </div>

        {menuLoading ? (
          <div className="thinking-bar" style={{ justifyContent: 'center', padding: 30 }}>
            <span className="spinner" /> {t(lang, 'processing')}
          </div>
        ) : (
          <div className="menu-grid">
            {filteredDishes.map((d) => {
              const blocked = Boolean(d.safety_blocked_reasons?.length) || !r.is_open;
              const qty = getCartQty(d.id);
              return (
                <article key={d.id} className={`dish-photo-card ${blocked ? 'blocked' : ''}`}>
                  <div className="dish-photo-wrap">
                    <img src={getDishImage(d.name, r.cuisine, d.id)} alt={d.name} loading="lazy" onError={handleImgError} />
                    <span className="img-badge-tl" style={{ color: d.jain_friendly ? 'var(--jain)' : d.veg_type === 'veg' ? 'var(--green)' : 'var(--red)' }}>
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
                    {blocked && d.safety_blocked_reasons?.length > 0 && (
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
                        <button type="button" className={`btn btn-sm ${blocked ? '' : 'btn-primary'}`} disabled={busy || blocked} onClick={() => onAddDish(d)}>
                          <Plus size={13} /> {blocked ? t(lang, 'closed') : t(lang, 'add')}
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

  // ── Home / Restaurants Dashboard View ────────────────────────────────────
  return (
    <div className="main-scroll" id="discover-view">
      {showHomeSummary && (
        <div className="hero-banner">
          <img src={HERO_IMAGE} alt="Fresh Indian food spread" onError={handleImgError} />
          <div className="hero-overlay">
            <h2>{t(lang, 'greeting')}, {(profile?.name || 'Friend').split(' ')[0]}!</h2>
            <p>{t(lang, 'greetingSub')}</p>
            <div className="hero-actions">
              <button type="button" className="btn btn-primary" onClick={onOpenVoice}>
                <Mic size={16} /> {t(lang, 'navVoice')}
              </button>
              <button type="button" className="btn hero-secondary-btn" onClick={onOpenChat}>
                <MessageCircle size={16} /> {t(lang, 'aiChat')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dietary Preference & Allergy Protection Strip */}
      {showHomeSummary && profile && (
        <div className="safety-ribbon">
          <span className="safety-ribbon-lead">
            <ShieldCheck size={15} color="var(--green)" />
            <span>{t(lang, 'safeProfile')}</span>
          </span>
          <div className="safety-ribbon-pills">
            <span className={`tag ${profile.diet === 'jain' ? 'tag-jain' : profile.diet === 'veg' ? 'tag-veg' : 'tag-nonveg'}`}>
              {profile.jain || profile.diet === 'jain' ? t(lang, 'filterJain') : profile.diet === 'veg' ? t(lang, 'filterVeg') : t(lang, 'filterNonVeg')}
            </span>
            {profile.budget ? (
              <span className="tag tag-neutral">
                <IndianRupee size={10} /> {profile.budget}
              </span>
            ) : null}
            {(profile.allergens || []).map((a) => (
              <span key={a} className="tag tag-nonveg">
                <ShieldAlert size={10} /> No {a.replace('_', ' ')}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* KPI Summary Row on Home */}
      {showHomeSummary && (
        <div className="kpi-row">
          <div className="kpi-card pastel-peach" onClick={onOpenTracking} role="button" tabIndex={0}>
            <div className="kpi-icon-box peach">
              <Bike size={21} />
            </div>
            <div>
              <div className="kpi-num">{activeOrders.length}</div>
              <div className="kpi-label">{t(lang, 'activeOrdersTitle')}</div>
            </div>
          </div>
          <div className="kpi-card pastel-mint">
            <div className="kpi-icon-box mint">
              <Store size={20} />
            </div>
            <div>
              <div className="kpi-num">{restaurants.filter((r) => r.is_open).length}</div>
              <div className="kpi-label">{t(lang, 'open')} {t(lang, 'restaurantsCount')}</div>
            </div>
          </div>
          <div className="kpi-card pastel-lavender" onClick={onOpenVoice} role="button" tabIndex={0}>
            <div className="kpi-icon-box lavender">
              <Mic size={20} />
            </div>
            <div>
              <div className="kpi-num">5</div>
              <div className="kpi-label">{t(lang, 'navVoice')}</div>
            </div>
          </div>
        </div>
      )}

      {/* Active Orders Mini Cards on Home */}
      {showHomeSummary && activeOrders.length > 0 && (
        <div>
          <h3 className="section-heading" style={{ marginBottom: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Bike size={16} color="var(--orange)" /> {t(lang, 'activeOrdersTitle')}
            </span>
            <button type="button" className="btn btn-sm" onClick={onOpenTracking}>
              {t(lang, 'viewAll')} <ArrowRight size={13} />
            </button>
          </h3>
          <div className="mini-order-grid">
            {activeOrders.slice(0, 3).map((ord) => {
              const idx = getStageIndex(ord.status);
              const pct = Math.round(((idx + 1) / DELIVERY_STAGES.length) * 100);
              const StageIcon = DELIVERY_STAGES[idx]?.icon || Clock;
              return (
                <div key={ord.order_id} className="mini-order-card" onClick={onOpenTracking} role="button" tabIndex={0}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span className="order-id-label">#{ord.order_id}</span>
                    <span className={`tag status-pill ${ord.status === 'DELIVERED' ? 'tag-veg' : 'tag-warn'}`}>
                      <StageIcon size={11} /> {getStageLabel(lang, ord.status)}
                    </span>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>{ord.restaurant_name}</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                    {(ord.items || []).reduce((s, i) => s + i.quantity, 0)} {t(lang, 'itemsLabel')} · ₹{ord.total} · {ord.eta_minutes} {t(lang, 'min')}
                  </div>
                  <div className="progress-track" style={{ height: 6 }}>
                    <div className={`progress-fill ${ord.status === 'DELIVERED' ? 'delivered' : ''}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Category Photo Strip */}
      <div>
        <h3 className="section-heading" style={{ marginBottom: 8 }}>
          <span>{showHomeSummary ? t(lang, 'categories') : t(lang, 'navRestaurants')}</span>
          <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <MapPin size={12} color="var(--orange)" /> {profile?.city}
          </span>
        </h3>
        <div className="category-strip">
          {CUISINE_META.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`cat-card ${cuisine === cat.id ? 'active' : ''}`}
              onClick={() => setCuisine(cat.id)}
              aria-pressed={cuisine === cat.id}
            >
              <img src={cat.image} alt={cat.label} loading="lazy" onError={handleImgError} />
              <span>{cat.id === 'All' ? t(lang, 'allCuisines') : labelCuisine(cat.id)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Visual Filter Bar */}
      <div className="filter-bar">
        <div className="search-box">
          <Search size={15} color="var(--ink-muted)" />
          <input
            id="discover-search-input"
            type="text"
            placeholder={t(lang, 'searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search food or restaurant"
          />
        </div>

        <button type="button" className={`filter-pill ${dietFilter === 'veg' ? 'active-veg' : ''}`} onClick={() => setDietFilter(dietFilter === 'veg' ? 'all' : 'veg')}>
          <span className="diet-indicator veg" /> {t(lang, 'filterVeg')}
        </button>
        <button type="button" className={`filter-pill ${dietFilter === 'nonveg' ? 'active-nonveg' : ''}`} onClick={() => setDietFilter(dietFilter === 'nonveg' ? 'all' : 'nonveg')}>
          <span className="diet-indicator nonveg" /> {t(lang, 'filterNonVeg')}
        </button>
        <button type="button" className={`filter-pill ${dietFilter === 'jain' ? 'active-jain' : ''}`} onClick={() => setDietFilter(dietFilter === 'jain' ? 'all' : 'jain')}>
          <Leaf size={13} /> {t(lang, 'filterJain')}
        </button>

        <select className="filter-select" aria-label="Filter by price" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)}>
          <option value="">{t(lang, 'priceAll')}</option>
          <option value="150">{t(lang, 'priceUnder150')}</option>
          <option value="300">{t(lang, 'priceUnder300')}</option>
          <option value="500">{t(lang, 'priceUnder500')}</option>
        </select>

        <select className="filter-select" aria-label="Filter by rating" value={minRating} onChange={(e) => setMinRating(e.target.value)}>
          <option value="">{t(lang, 'ratingAll')}</option>
          <option value="4.0">{t(lang, 'rating40')}</option>
          <option value="4.5">{t(lang, 'rating45')}</option>
        </select>
      </div>

      {/* Restaurants Grid */}
      <div>
        <h3 className="section-heading" style={{ marginBottom: 10 }}>
          <span>{t(lang, 'featuredRestaurants')} ({restaurants.length})</span>
        </h3>

        {loading ? (
          <div className="thinking-bar" style={{ justifyContent: 'center', padding: 36 }}>
            <span className="spinner" /> {t(lang, 'processing')}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="section-card empty-state">{t(lang, 'errGeneric')}</div>
        ) : (
          <div className="restaurant-grid">
            {restaurants.map((r) => (
              <article
                key={r.id}
                className={`rest-card ${r.is_open ? '' : 'closed'}`}
                onClick={() => openMenu(r)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && openMenu(r)}
                aria-label={`View menu for ${r.name}`}
              >
                <div className="rest-img-wrap">
                  <img src={getCuisineImage(r.cuisine, r.id)} alt={`${r.name} — ${r.cuisine}`} loading="lazy" onError={handleImgError} />
                  <span className="img-badge-tl">{labelCuisine(r.cuisine)}</span>
                  <span className={`img-badge-tr ${r.is_open ? 'rating-badge' : 'closed'}`}>
                    {r.is_open ? (
                      <>
                        <Star size={11} fill="currentColor" /> {r.rating}
                      </>
                    ) : t(lang, 'closed')}
                  </span>
                </div>
                <div className="rest-body">
                  <h4 className="rest-name">{r.name}</h4>
                  <div className="rest-meta">
                    <span>{priceBandLabel(r.price_band)}</span>
                    <span className="dot-sep" />
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Clock size={12} /> ~{r.min_eta_minutes || (r.estimated_travel_minutes || 10) + 12} {t(lang, 'min')}
                    </span>
                    {r.distance_km ? (<><span className="dot-sep" /><span>{r.distance_km} km</span></>) : null}
                  </div>
                  <div className="rest-foot">
                    <span className={`tag ${r.is_open ? 'tag-veg' : 'tag-nonveg'}`}>{r.is_open ? t(lang, 'open') : t(lang, 'closed')}</span>
                    <span className="rest-cta">
                      {t(lang, 'viewMenu')} <ArrowRight size={13} />
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
