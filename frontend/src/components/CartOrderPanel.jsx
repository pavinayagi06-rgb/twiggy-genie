import React, { useState, useEffect } from 'react';
import {
  ShoppingBag,
  Trash2,
  MapPin,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Package,
  XCircle,
  Store,
} from 'lucide-react';
import {
  EMPTY_CART_IMAGE,
  NO_ORDERS_IMAGE,
  ORDER_SUCCESS_IMAGE,
  getDishImage,
  handleImgError,
} from '../utils/foodMedia.js';
import { DELIVERY_STAGES, getStageIndex, getStageLabel } from './DeliveryTrackingPanel.jsx';
import { t } from '../utils/i18n.js';

export default function CartOrderPanel({
  lang = 'en',
  cart,
  preview,
  orders,
  recentOrderId = null,
  busy,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onPreviewOrder,
  onPlaceOrder,
  onCancelOrder,
  onTrackOrder,
  onOpenTracking,
}) {
  const [hvConfirmed, setHvConfirmed] = useState(false);

  useEffect(() => {
    setHvConfirmed(false);
  }, [preview?.confirmation_id]);

  const items = cart?.items || [];
  const hasItems = items.length > 0;
  const isHV = Boolean(preview?.requires_high_value_confirmation || (cart?.total || 0) > 2000);
  const activeOrders = (orders || []).filter((o) => o.status !== 'CANCELLED').slice(0, 3);
  const restCount = (cart?.restaurants || []).length;

  return (
    <div className="side-scroll">
      {/* Order Success Celebration Card */}
      {recentOrderId && !hasItems && (
        <div className="section-card order-success-card" role="status">
          <img src={ORDER_SUCCESS_IMAGE} alt={t(lang, 'orderConfirmedTitle')} className="success-illustration" />
          <div className="order-success-title">{t(lang, 'orderConfirmedTitle')}</div>
          <div className="order-success-sub">
            {t(lang, 'orderConfirmedSub')} <code>#{recentOrderId}</code>
          </div>
          {onOpenTracking && (
            <button type="button" className="btn btn-success btn-sm" onClick={onOpenTracking}>
              {t(lang, 'trackOrder')}
            </button>
          )}
        </div>
      )}

      {/* Cart Card */}
      <div className="section-card" id="cart-panel">
        <h3 className="section-title">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ShoppingBag size={14} color="var(--orange)" /> {t(lang, 'cart')} {hasItems ? `(${cart.item_count})` : ''}
          </span>
          {hasItems && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onClearCart}
              disabled={busy}
              style={{ padding: '2px 8px', minHeight: 26, fontSize: '0.7rem' }}
            >
              <Trash2 size={11} /> {t(lang, 'clear')}
            </button>
          )}
        </h3>

        {!hasItems ? (
          <div className="empty-state">
            <img src={EMPTY_CART_IMAGE} alt={t(lang, 'cartEmpty')} className="empty-illustration sm" />
            <div style={{ fontWeight: 700, color: 'var(--ink)' }}>{t(lang, 'cartEmpty')}</div>
            <div style={{ fontSize: '0.77rem', marginTop: 2 }}>{t(lang, 'cartEmptySub')}</div>
          </div>
        ) : (
          <>
            {restCount > 1 && (
              <span className="tag tag-info" style={{ alignSelf: 'flex-start' }}>
                <Store size={11} /> {t(lang, 'multiRestBadge')} ({restCount})
              </span>
            )}

            <div>
              {items.map((item) => (
                <div key={item.dish_id} className="cart-item">
                  <img
                    className="cart-thumb"
                    src={getDishImage(item.name, undefined, item.dish_id)}
                    alt={item.name}
                    onError={handleImgError}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.83rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.name}
                    </div>
                    <div style={{ fontSize: '0.69rem', color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 3 }}>
                      <Store size={10} /> {item.restaurant_name} · ₹{item.unit_price}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 4 }}>
                      <div className="qty-controls">
                        <button
                          type="button"
                          className="qty-btn"
                          aria-label={`Decrease quantity of ${item.name}`}
                          disabled={busy}
                          onClick={() =>
                            item.quantity <= 1
                              ? onRemoveItem(item.dish_id)
                              : onUpdateQty(item.dish_id, item.quantity - 1)
                          }
                        >
                          −
                        </button>
                        <span className="qty-val">{item.quantity}</span>
                        <button
                          type="button"
                          className="qty-btn"
                          aria-label={`Increase quantity of ${item.name}`}
                          disabled={busy}
                          onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                        >
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label={`Remove ${item.name}`}
                        disabled={busy}
                        onClick={() => onRemoveItem(item.dish_id)}
                        style={{ padding: '2px 6px', minHeight: 26 }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                  <span style={{ fontSize: '0.86rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                    ₹{item.line_total}
                  </span>
                </div>
              ))}
            </div>

            <div className="totals-table">
              <div className="totals-row">
                <span>{t(lang, 'subtotal')}</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="totals-row">
                <span>{t(lang, 'delivery')}</span>
                <span>{cart.delivery_fee === 0 ? t(lang, 'free') : `₹${cart.delivery_fee}`}</span>
              </div>
              <div className="totals-row">
                <span>{t(lang, 'tax')}</span>
                <span>₹{cart.tax}</span>
              </div>
              <div className="totals-row grand">
                <span>{t(lang, 'total')}</span>
                <span>₹{cart.total}</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.73rem', color: 'var(--ink-soft)' }}>
              {cart.eta_minutes ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Clock size={12} color="var(--orange)" /> {t(lang, 'eta')}{' '}
                  <strong>{cart.eta_minutes} {t(lang, 'min')}</strong>
                </span>
              ) : null}
              {cart.delivery_address ? (
                <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: 5 }}>
                  <MapPin size={12} color="var(--orange)" style={{ marginTop: 2, flexShrink: 0 }} />
                  <span>{cart.delivery_address}</span>
                </span>
              ) : null}
            </div>

            {preview && preview.confirmation_id ? (
              <div
                style={{
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 11px',
                  background: isHV ? 'var(--amber-soft)' : 'var(--green-soft)',
                  border: `1.5px solid ${isHV ? '#f0bc5e' : '#9ddab7'}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: '0.74rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
                  {isHV ? <AlertTriangle size={14} color="var(--amber)" /> : <CheckCircle2 size={14} color="var(--green)" />}
                  {t(lang, 'previewTitle')}: <code style={{ fontFamily: 'var(--font-mono)' }}>{preview.confirmation_id}</code>
                </div>
                {isHV && (
                  <label className="hv-check">
                    <input
                      type="checkbox"
                      checked={hvConfirmed}
                      onChange={(e) => setHvConfirmed(e.target.checked)}
                    />
                    {t(lang, 'confirmHV')}
                  </label>
                )}
                <button
                  id="sidebar-confirm-order-btn"
                  type="button"
                  className="btn btn-success"
                  style={{ width: '100%', minHeight: 44 }}
                  disabled={busy || (isHV && !hvConfirmed)}
                  onClick={() => onPlaceOrder(preview.confirmation_id, isHV && hvConfirmed)}
                >
                  <CheckCircle2 size={16} />
                  {isHV ? t(lang, 'confirmHVBtn') : `${t(lang, 'placeOrder')} · ₹${preview.total}`}
                </button>
              </div>
            ) : (
              <button
                id="sidebar-preview-order-btn"
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', minHeight: 44 }}
                disabled={busy}
                onClick={onPreviewOrder}
              >
                {t(lang, 'previewOrder')} · ₹{cart.total}
              </button>
            )}
          </>
        )}
      </div>

      {/* Multiple Active Orders Summary */}
      <div className="section-card" id="order-tracking-panel">
        <h3 className="section-title">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Package size={14} color="var(--orange)" /> {t(lang, 'activeOrdersTitle')}
          </span>
          {onOpenTracking && activeOrders.length > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '2px 8px', minHeight: 24, fontSize: '0.68rem' }}
              onClick={onOpenTracking}
            >
              {t(lang, 'viewAll')}
            </button>
          )}
        </h3>

        {activeOrders.length === 0 ? (
          <div className="empty-state" style={{ padding: '10px 6px' }}>
            <img src={NO_ORDERS_IMAGE} alt={t(lang, 'noOrders')} className="empty-illustration sm" />
            <div style={{ fontWeight: 700, color: 'var(--ink)' }}>{t(lang, 'noOrders')}</div>
            <div style={{ fontSize: '0.75rem' }}>{t(lang, 'noOrdersSub')}</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {activeOrders.map((ord) => {
              const idx = getStageIndex(ord.status);
              const pct = Math.round(((idx + 1) / DELIVERY_STAGES.length) * 100);
              const canCancel = ord.status === 'PLACED' || ord.status === 'CONFIRMED';
              const StageIcon = DELIVERY_STAGES[idx]?.icon || Package;
              return (
                <div key={ord.order_id} className="side-order-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span className="order-id-label">#{ord.order_id}</span>
                    <span className={`tag status-pill ${ord.status === 'DELIVERED' ? 'tag-veg' : idx >= 3 ? 'tag-info' : 'tag-warn'}`}>
                      <StageIcon size={11} /> {getStageLabel(lang, ord.status)}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink)', fontWeight: 700 }}>
                    {ord.restaurant_name} · ₹{ord.total} · {ord.eta_minutes} {t(lang, 'min')}
                  </div>
                  <div className="progress-track" style={{ height: 6 }}>
                    <div className={`progress-fill ${ord.status === 'DELIVERED' ? 'delivered' : ''}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn btn-sm" style={{ flex: 1, minHeight: 28, fontSize: '0.7rem' }} onClick={() => onTrackOrder(ord.order_id)}>
                      {t(lang, 'trackOrder')}
                    </button>
                    {canCancel && (
                      <button type="button" className="btn btn-danger btn-sm" style={{ minHeight: 28, fontSize: '0.7rem' }} onClick={() => onCancelOrder(ord.order_id)}>
                        <XCircle size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
