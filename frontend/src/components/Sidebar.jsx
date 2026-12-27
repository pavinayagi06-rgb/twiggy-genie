import React from 'react';
import {
  Home,
  Store,
  UtensilsCrossed,
  ShoppingBag,
  MapPin,
  Mic,
  Settings,
  Flame,
} from 'lucide-react';
import { t } from '../utils/i18n.js';

export const SIDEBAR_ITEMS = [
  { id: 'home', icon: Home, labelKey: 'navHome' },
  { id: 'restaurants', icon: Store, labelKey: 'navRestaurants' },
  { id: 'menu', icon: UtensilsCrossed, labelKey: 'navMenu' },
  { id: 'orders', icon: ShoppingBag, labelKey: 'navOrders' },
  { id: 'tracking', icon: MapPin, labelKey: 'navTracking' },
  { id: 'voice', icon: Mic, labelKey: 'navVoice' },
  { id: 'settings', icon: Settings, labelKey: 'navSettings' },
];

export default function Sidebar({ lang, activeView, onSelectView, activeOrdersCount, cartCount }) {
  return (
    <aside className="left-sidebar" aria-label="Dashboard navigation">
      <button
        type="button"
        className="sidebar-brand"
        onClick={() => onSelectView('home')}
        aria-label="Twiggy Genie Home"
      >
        <div className="brand-mark" aria-hidden="true">
          <Flame size={20} strokeWidth={2.4} />
        </div>
        <div className="sidebar-brand-text">
          <div className="brand-title">Twiggy Genie</div>
          <div className="brand-sub">{t(lang, 'brandSub')}</div>
        </div>
      </button>

      <nav className="sidebar-nav">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          const badge =
            item.id === 'tracking' && activeOrdersCount > 0
              ? activeOrdersCount
              : item.id === 'orders' && cartCount > 0
                ? cartCount
                : null;
          return (
            <button
              key={item.id}
              id={`sidebar-${item.id}`}
              type="button"
              className={`sidebar-item ${isActive ? 'active' : ''}`}
              onClick={() => onSelectView(item.id)}
              title={t(lang, item.labelKey)}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={18} strokeWidth={2.15} />
              <span className="sidebar-label">{t(lang, item.labelKey)}</span>
              {badge ? <span className="sidebar-badge">{badge}</span> : null}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
