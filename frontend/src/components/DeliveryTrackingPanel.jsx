import React from 'react';
import {
  CheckCircle2,
  ChefHat,
  Package,
  Bike,
  Navigation,
  PartyPopper,
  Clock,
  MapPin,
  RefreshCw,
  XCircle,
  FastForward,
  Info,
  Store,
  UserCheck,
} from 'lucide-react';
import { NO_ORDERS_IMAGE, getCuisineImage, getDishImage, handleImgError } from '../utils/foodMedia.js';
import { t } from '../utils/i18n.js';

export const DELIVERY_STAGES = [
  { key: 'CONFIRMED', icon: CheckCircle2, labelKey: 'stConfirmed' },
  { key: 'PREPARING', icon: ChefHat, labelKey: 'stPreparing' },
  { key: 'PACKED', icon: Package, labelKey: 'stPacked' },
  { key: 'PICKED_UP', icon: Bike, labelKey: 'stPickedUp' },
  { key: 'OUT_FOR_DELIVERY', icon: Navigation, labelKey: 'stOnWay' },
  { key: 'DELIVERED', icon: PartyPopper, labelKey: 'stDelivered' },
];

export function getStageIndex(status) {
  if (status === 'PLACED' || status === 'CONFIRMED') return 0;
  if (status === 'ARRIVING_SOON' || status === 'OUT_FOR_DELIVERY') return 4;
  const idx = DELIVERY_STAGES.findIndex((s) => s.key === status);
  return idx >= 0 ? idx : 0;
}

export function getStageLabel(lang, status) {
  if (status === 'CANCELLED') return t(lang, 'stCancelled');
  const stage = DELIVERY_STAGES[getStageIndex(status)];
  return stage ? t(lang, stage.labelKey) : status;
}

export default function DeliveryTrackingPanel({
  lang,
  orders,
  busy,
  onTrackOrder,
  onCancelOrder,
  onAdvanceDemo,
  onStartOrdering,
}) {
  const activeOrders = (orders || []).filter((o) => o.status !== 'CANCELLED');
  const cancelledOrders = (orders || []).filter((o) => o.status === 'CANCELLED');

  return (
    <div className="main-scroll" id="tracking-dashboard-view">
      <div className="dash-header-row">
        <div>
          <h2 className="dash-page-title">
            <Navigation size={22} color="var(--orange)" />
            <span>{t(lang, 'navTracking')}</span>
          </h2>
          <p className="dash-page-sub">
            {activeOrders.length} {t(lang, 'activeOrdersCount')} · {t(lang, 'activeOrdersTitle')}
          </p>
        </div>
        <span className="info-pill">
          <Info size={13} /> {t(lang, 'demoTrackingNotice')}
        </span>
      </div>

      {(!orders || orders.length === 0) && (
        <div className="pastel-empty-card">
          <img src={NO_ORDERS_IMAGE} alt={t(lang, 'noOrders')} className="empty-illustration" />
          <h3>{t(lang, 'noOrders')}</h3>
          <p>{t(lang, 'noOrdersSub')}</p>
          <button type="button" className="btn btn-primary" onClick={onStartOrdering}>
            <Store size={15} /> {t(lang, 'navRestaurants')}
          </button>
        </div>
      )}

      <div className="tracking-grid">
        {activeOrders.map((order) => {
          const curIdx = getStageIndex(order.status);
          const pct = Math.round(((curIdx + 1) / DELIVERY_STAGES.length) * 100);
          const canCancel = order.status === 'PLACED' || order.status === 'CONFIRMED';
          const isDelivered = order.status === 'DELIVERED';
          const firstItem = order.items?.[0];
          const CurrentIcon = DELIVERY_STAGES[curIdx]?.icon || CheckCircle2;
          const thumbSrc = firstItem?.name
            ? getDishImage(firstItem.name, undefined, order.restaurant_id)
            : getCuisineImage(undefined, order.restaurant_id);

          return (
            <article key={order.order_id} className="tracking-card">
              <div className="tracking-card-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 13, minWidth: 0 }}>
                  <img
                    className="tracking-thumb"
                    src={thumbSrc}
                    alt={order.restaurant_name}
                    loading="eager"
                    onError={handleImgError}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="order-id-label">
                      {t(lang, 'orderNumber')} #{order.order_id}
                    </div>
                    <h3 className="tracking-rest-name">{order.restaurant_name}</h3>
                    <div className="tracking-meta-row">
                      <span><Clock size={12} /> {order.eta_minutes} {t(lang, 'min')}</span>
                      <span className="dot-sep" />
                      <strong>₹{order.total}</strong>
                    </div>
                  </div>
                </div>

                <span className={`tag status-pill ${isDelivered ? 'tag-veg' : curIdx >= 3 ? 'tag-info' : 'tag-warn'}`}>
                  <CurrentIcon size={13} />
                  <span>{getStageLabel(lang, order.status)}</span>
                </span>
              </div>

              {/* Overall Progress Bar */}
              <div className="progress-track" aria-label={`Order progress ${pct}%`}>
                <div className={`progress-fill ${isDelivered ? 'delivered' : ''}`} style={{ width: `${pct}%` }} />
              </div>

              {/* 6-Stage Professional Visual Timeline */}
              <div className="timeline-6">
                {DELIVERY_STAGES.map((st, idx) => {
                  const Icon = st.icon;
                  const done = idx < curIdx || (idx === curIdx && isDelivered);
                  const current = idx === curIdx && !isDelivered;
                  return (
                    <div
                      key={st.key}
                      className={`timeline-step ${done ? 'done' : ''} ${current ? 'current' : ''}`}
                    >
                      <div className="timeline-dot">
                        <Icon size={15} strokeWidth={2.2} />
                      </div>
                      <span>{t(lang, st.labelKey)}</span>
                    </div>
                  );
                })}
              </div>

              {/* Ordered Items & Partner Details */}
              <div className="tracking-details">
                <div>
                  <div className="detail-label">{t(lang, 'itemsLabel')}</div>
                  <div className="detail-val">
                    {(order.items || []).map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                  </div>
                </div>
                <div>
                  <div className="detail-label">{t(lang, 'partnerLabel')}</div>
                  <div className="detail-val" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <UserCheck size={13} color={curIdx >= 3 ? 'var(--green)' : 'var(--ink-muted)'} />
                    <span>{curIdx >= 3 ? t(lang, 'partnerDemo') : '—'}</span>
                  </div>
                </div>
                <div>
                  <div className="detail-label">{t(lang, 'delivery')}</div>
                  <div className="detail-val" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <MapPin size={13} color="var(--orange)" style={{ flexShrink: 0 }} />
                    <span>{order.delivery_address}</span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="tracking-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => onTrackOrder(order.order_id)}
                >
                  <RefreshCw size={13} /> {t(lang, 'trackOrder')}
                </button>
                {!isDelivered && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => onAdvanceDemo(order.order_id)}
                    title={t(lang, 'demoTrackingNotice')}
                  >
                    <FastForward size={13} /> {t(lang, 'advanceDemoBtn')}
                  </button>
                )}
                {canCancel && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={busy}
                    onClick={() => onCancelOrder(order.order_id)}
                  >
                    <XCircle size={13} /> {t(lang, 'cancelOrder')}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {cancelledOrders.length > 0 && (
        <div>
          <h3 className="section-heading" style={{ marginBottom: 8 }}>
            <span>{t(lang, 'stCancelled')} ({cancelledOrders.length})</span>
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
            {cancelledOrders.map((o) => (
              <div key={o.order_id} className="section-card" style={{ opacity: 0.78 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem', fontWeight: 700 }}>{o.order_id}</span>
                  <span className="tag tag-nonveg">{t(lang, 'stCancelled')}</span>
                </div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700 }}>{o.restaurant_name} · ₹{o.total}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
