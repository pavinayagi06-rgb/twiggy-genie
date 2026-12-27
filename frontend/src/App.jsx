import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  ShoppingBag,
  Home,
  Store,
  UtensilsCrossed,
  MapPin,
  Mic,
  X,
} from 'lucide-react';
import Sidebar from './components/Sidebar.jsx';
import Header from './components/Header.jsx';
import ProfileDrawer from './components/ProfileDrawer.jsx';
import DiscoverPanel from './components/DiscoverPanel.jsx';
import MenuBrowsePanel from './components/MenuBrowsePanel.jsx';
import DeliveryTrackingPanel from './components/DeliveryTrackingPanel.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import VoiceOrderPanel from './components/VoiceOrderPanel.jsx';
import CartOrderPanel from './components/CartOrderPanel.jsx';
import SettingsPanel from './components/SettingsPanel.jsx';
import useVoiceChat from './hooks/useVoiceChat.js';
import { SUPPORTED_LANGUAGES, t } from './utils/i18n.js';
import {
  fetchHealth,
  fetchUsers,
  updateUserProfile,
  fetchCart,
  addDishToCart,
  updateCartItemQty,
  removeCartItem,
  clearCart,
  previewOrderApi,
  placeOrderApi,
  fetchOrders,
  cancelOrderApi,
  advanceDemoOrderStatus,
  streamAgentChat,
} from './api.js';

export default function App() {
  const [lang, setLang] = useState('en');
  const [activeView, setActiveView] = useState('home'); // home | restaurants | menu | orders | tracking | voice | chat | settings
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [health, setHealth] = useState(null);
  const [users, setUsers] = useState([]);
  const [activeUserId, setActiveUserId] = useState('u_aarav');
  const [sessionId, setSessionId] = useState(() => `ses_u_aarav_${Date.now()}`);
  const [profileOpen, setProfileOpen] = useState(false);

  const [messages, setMessages] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [traces, setTraces] = useState([]);
  const [draftFromVoice, setDraftFromVoice] = useState('');

  const [cart, setCart] = useState(null);
  const [preview, setPreview] = useState(null);
  const [orders, setOrders] = useState([]);
  const [activeOrder, setActiveOrder] = useState(null);
  const [recentOrderId, setRecentOrderId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const sendMessageRef = useRef(null);

  const voice = useVoiceChat({
    onFinalTranscript: (transcript, { autoSend }) => {
      if (autoSend && sendMessageRef.current) {
        sendMessageRef.current(transcript, { viaVoice: true });
      } else {
        setDraftFromVoice(transcript);
        setActiveView('chat');
      }
    },
  });

  const activeProfile = users.find((u) => u.user_id === activeUserId) || null;
  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const activeOrdersCount = (orders || []).filter((o) => o.status !== 'CANCELLED' && o.status !== 'DELIVERED').length;

  const showToast = useCallback((msg, kind = 'info') => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 3500);
  }, []);

  const refreshUserState = useCallback(async (uid) => {
    try {
      const [c, o] = await Promise.all([fetchCart(uid), fetchOrders(uid)]);
      setCart(c);
      setOrders(o.orders || []);
      setActiveOrder(o.orders?.length ? o.orders[0] : null);
      if (!c.active_confirmation_id) {
        setPreview(null);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [showToast]);

  useEffect(() => {
    (async () => {
      try {
        const [h, u] = await Promise.all([fetchHealth(), fetchUsers()]);
        setHealth(h);
        const userList = u.users || [];
        setUsers(userList);
        if (userList.length) {
          setActiveUserId(userList[0].user_id);
          setSessionId(`ses_${userList[0].user_id}_${Date.now()}`);
          await refreshUserState(userList[0].user_id);
        }
      } catch (err) {
        showToast(`Backend error: ${err.message}`, 'error');
      }
    })();
  }, [refreshUserState, showToast]);

  const handleSelectLang = (code) => {
    const match = SUPPORTED_LANGUAGES.find((l) => l.code === code) || SUPPORTED_LANGUAGES[0];
    setLang(match.code);
    voice.setLanguage(match.speechLang);
  };

  const handleSelectUser = async (uid) => {
    voice.stopSpeaking();
    if (voice.isListening) voice.stopListening();
    setActiveUserId(uid);
    setSessionId(`ses_${uid}_${Date.now()}`);
    setMessages([]);
    setTraces([]);
    setPreview(null);
    setRecentOrderId(null);
    await refreshUserState(uid);
  };

  const handleResetChat = () => {
    voice.stopSpeaking();
    if (voice.isListening) voice.stopListening();
    setSessionId(`ses_${activeUserId}_${Date.now()}`);
    setMessages([]);
    setTraces([]);
    setStatusText('');
  };

  const handleSaveProfile = async (payload) => {
    const updated = await updateUserProfile(activeUserId, payload);
    setUsers((prev) => prev.map((u) => (u.user_id === activeUserId ? updated : u)));
    setPreview(null);
    await refreshUserState(activeUserId);
    showToast(t(lang, 'savedMsg'), 'info');
  };

  const handleSendMessage = async (text, opts = {}) => {
    if (voice.voiceMode || opts.viaVoice) {
      voice.unlockTTS();
    }
    voice.stopSpeaking();
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const userMsg = { id: `u-${stamp}`, role: 'user', content: text, viaVoice: Boolean(opts.viaVoice) };
    const assistantId = `a-${stamp}`;
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', content: '', tool_trace: [], dishes: [], restaurants: [] },
    ]);
    setStreaming(true);
    setStatusText(t(lang, 'processing'));

    let finalSpokenReply = '';
    try {
      await streamAgentChat(
        {
          user_id: activeUserId,
          session_id: sessionId,
          message: text,
          confirmation_id: opts.confirmationId || null,
          explicit_confirm: Boolean(opts.explicitConfirm),
          high_value_confirmed: Boolean(opts.highValueConfirmed),
        },
        (eventType, data) => {
          if (eventType === 'status') {
            if (data.session_id) setSessionId(data.session_id);
          } else if (eventType === 'tool_call') {
            setTraces((prev) => [...prev, data]);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, tool_trace: [...(m.tool_trace || []), data] } : m
              )
            );
          } else if (eventType === 'dishes') {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, dishes: data.dishes } : m))
            );
          } else if (eventType === 'restaurants') {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, restaurants: data.restaurants } : m))
            );
          } else if (eventType === 'cart') {
            setCart(data.cart);
          } else if (eventType === 'preview') {
            setPreview(data.preview);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, preview: data.preview } : m))
            );
          } else if (eventType === 'order') {
            setActiveOrder(data.order);
            setRecentOrderId(data.order.order_id);
            setOrders((prev) => [data.order, ...prev.filter((o) => o.order_id !== data.order.order_id)]);
            if (data.order.status === 'PLACED' || data.order.status === 'CONFIRMED') setPreview(null);
          } else if (eventType === 'token') {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + data.text } : m))
            );
          } else if (eventType === 'error') {
            finalSpokenReply = data.message || t(lang, 'errGeneric');
            showToast(finalSpokenReply, 'error');
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: finalSpokenReply } : m))
            );
          } else if (eventType === 'done') {
            finalSpokenReply = data.reply || finalSpokenReply;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: data.reply || m.content,
                      mode: data.mode,
                      ignored_injection: Boolean(data.ignored_injection),
                      refused: Boolean(data.refused),
                      preview: data.preview || m.preview,
                    }
                  : m
              )
            );
            if (data.cart) setCart(data.cart);
            if (data.preview) setPreview(data.preview);
            if (data.order) setActiveOrder(data.order);
          }
        }
      );
      await refreshUserState(activeUserId);
      if ((voice.voiceMode || opts.viaVoice) && finalSpokenReply) {
        voice.speak(finalSpokenReply, assistantId);
      }
    } catch (err) {
      showToast(err.message, 'error');
      const errMsg = `Error: ${err.message}`;
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, content: errMsg } : m))
      );
      if (voice.voiceMode || opts.viaVoice) {
        voice.speak(err.message, assistantId);
      }
    } finally {
      setStreaming(false);
      setStatusText('');
    }
  };
  sendMessageRef.current = handleSendMessage;

  const handleAddDish = async (dish) => {
    setBusy(true);
    try {
      const res = await addDishToCart(activeUserId, dish.id, 1);
      setCart(res.cart);
      setPreview(null);
      setRecentOrderId(null);
      showToast(`${t(lang, 'added')}: ${dish.name} ✓`, 'info');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateQty = async (dishId, qty) => {
    setBusy(true);
    try {
      const res = await updateCartItemQty(activeUserId, dishId, qty);
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveItem = async (dishId) => {
    setBusy(true);
    try {
      const res = await removeCartItem(activeUserId, dishId);
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClearCart = async () => {
    setBusy(true);
    try {
      const res = await clearCart(activeUserId);
      setCart(res.cart);
      setPreview(null);
      showToast(t(lang, 'cartEmpty'), 'info');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewOrder = async () => {
    setBusy(true);
    try {
      const pv = await previewOrderApi(activeUserId);
      setPreview(pv);
      showToast(`${t(lang, 'previewTitle')}: ${pv.confirmation_id}`, 'info');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async (confirmationId, highValueConfirmed) => {
    setBusy(true);
    try {
      const order = await placeOrderApi(activeUserId, confirmationId, highValueConfirmed);
      setActiveOrder(order);
      setRecentOrderId(order.order_id);
      setOrders((prev) => [order, ...prev]);
      setPreview(null);
      await refreshUserState(activeUserId);
      showToast(`${t(lang, 'orderNumber')} ${order.order_id} ✓`, 'info');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = async (orderId) => {
    setBusy(true);
    try {
      const res = await cancelOrderApi(activeUserId, orderId);
      setActiveOrder(res.order);
      await refreshUserState(activeUserId);
      showToast(`${t(lang, 'orderNumber')} ${orderId} · ${t(lang, 'stCancelled')}`, 'info');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAdvanceDemoStatus = async (orderId) => {
    setBusy(true);
    try {
      const res = await advanceDemoOrderStatus(activeUserId, orderId);
      setActiveOrder(res.order);
      await refreshUserState(activeUserId);
      showToast(`${orderId} → ${res.order.status}`, 'info');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTrackOrder = (id) => {
    setActiveView('tracking');
    handleSendMessage(`Track my order ${id}`);
  };

  const handleConfirmViaChat = (confirmationId, highValueConfirmed) => {
    handleSendMessage(
      highValueConfirmed ? 'Yes, I confirm this high-value order over ₹2,000' : 'Confirm order',
      { confirmationId, explicitConfirm: true, highValueConfirmed }
    );
  };

  const handleSelectView = (view) => {
    setActiveView(view);
    setMobileCartOpen(false);
  };

  return (
    <div className="dashboard-shell">
      <Sidebar
        lang={lang}
        activeView={activeView === 'chat' ? 'voice' : activeView}
        onSelectView={handleSelectView}
        activeOrdersCount={activeOrdersCount}
        cartCount={cart?.item_count || 0}
      />

      <div className="dashboard-main">
        <Header
          lang={lang}
          onSelectLang={handleSelectLang}
          health={health}
          profile={activeProfile}
          users={users}
          activeUserId={activeUserId}
          onSelectUser={handleSelectUser}
          onOpenProfile={() => setProfileOpen(true)}
          voiceMode={voice.voiceMode}
          onToggleVoiceMode={voice.setVoiceMode}
          isSpeaking={voice.isSpeaking}
          onStopSpeaking={voice.stopSpeaking}
          cartCount={cart?.item_count || 0}
          onOpenMobileCart={() => setMobileCartOpen(true)}
        />

        {toast && (
          <div
            role="status"
            style={{
              position: 'fixed',
              top: 68,
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '9px 18px',
              borderRadius: '999px',
              background: toast.kind === 'error' ? 'var(--red)' : 'var(--ink)',
              color: '#fff',
              fontSize: '0.82rem',
              fontWeight: 700,
              zIndex: 70,
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            {toast.msg}
          </div>
        )}

        <main className="workspace">
          <div className="main-view">
            {activeView === 'home' && (
              <DiscoverPanel
                lang={lang}
                profile={activeProfile}
                cart={cart}
                orders={orders}
                showHomeSummary={true}
                busy={busy || streaming}
                onAddDish={handleAddDish}
                onUpdateQty={handleUpdateQty}
                onRemoveItem={handleRemoveItem}
                onOpenChat={() => setActiveView('chat')}
                onOpenVoice={() => setActiveView('voice')}
                onOpenTracking={() => setActiveView('tracking')}
              />
            )}

            {activeView === 'restaurants' && (
              <DiscoverPanel
                lang={lang}
                profile={activeProfile}
                cart={cart}
                orders={orders}
                showHomeSummary={false}
                busy={busy || streaming}
                onAddDish={handleAddDish}
                onUpdateQty={handleUpdateQty}
                onRemoveItem={handleRemoveItem}
                onOpenChat={() => setActiveView('chat')}
                onOpenVoice={() => setActiveView('voice')}
                onOpenTracking={() => setActiveView('tracking')}
              />
            )}

            {activeView === 'menu' && (
              <MenuBrowsePanel
                lang={lang}
                profile={activeProfile}
                cart={cart}
                busy={busy || streaming}
                onAddDish={handleAddDish}
                onUpdateQty={handleUpdateQty}
                onRemoveItem={handleRemoveItem}
              />
            )}

            {activeView === 'orders' && (
              <div className="main-scroll" id="orders-page-view">
                <div className="dash-header-row">
                  <div>
                    <h2 className="dash-page-title">
                      <ShoppingBag size={22} color="var(--orange)" />
                      <span>{t(lang, 'navOrders')}</span>
                    </h2>
                    <p className="dash-page-sub">{t(lang, 'multiRestBadge')}</p>
                  </div>
                </div>
                <CartOrderPanel
                  lang={lang}
                  cart={cart}
                  preview={preview}
                  activeOrder={activeOrder}
                  orders={orders}
                  recentOrderId={recentOrderId}
                  busy={busy || streaming}
                  onUpdateQty={handleUpdateQty}
                  onRemoveItem={handleRemoveItem}
                  onClearCart={handleClearCart}
                  onPreviewOrder={handlePreviewOrder}
                  onPlaceOrder={handlePlaceOrder}
                  onCancelOrder={handleCancelOrder}
                  onTrackOrder={handleTrackOrder}
                  onOpenTracking={() => setActiveView('tracking')}
                />
              </div>
            )}

            {activeView === 'tracking' && (
              <DeliveryTrackingPanel
                lang={lang}
                orders={orders}
                busy={busy || streaming}
                onTrackOrder={handleTrackOrder}
                onCancelOrder={handleCancelOrder}
                onAdvanceDemo={handleAdvanceDemoStatus}
                onStartOrdering={() => setActiveView('restaurants')}
              />
            )}

            {activeView === 'voice' && (
              <VoiceOrderPanel
                lang={lang}
                voice={voice}
                streaming={streaming}
                lastUserTranscript={lastUserMsg?.content || ''}
                lastAssistantReply={lastAssistantMsg?.content || ''}
                onSendVoicePhrase={(txt) => handleSendMessage(txt, { viaVoice: true })}
                onSwitchToChat={() => {
                  voice.setVoiceMode(false);
                  setActiveView('chat');
                }}
              />
            )}

            {activeView === 'chat' && (
              <ChatPanel
                lang={lang}
                profile={activeProfile}
                messages={messages}
                streaming={streaming}
                statusText={statusText}
                onSendMessage={handleSendMessage}
                onAddDish={handleAddDish}
                onConfirmPreview={handleConfirmViaChat}
                onResetChat={handleResetChat}
                activePreviewId={preview?.confirmation_id}
                voice={voice}
                draftFromVoice={draftFromVoice}
                onConsumeDraftFromVoice={() => setDraftFromVoice('')}
              />
            )}

            {activeView === 'settings' && (
              <SettingsPanel
                lang={lang}
                onSelectLang={handleSelectLang}
                profile={activeProfile}
                onSaveProfile={handleSaveProfile}
                voice={voice}
              />
            )}
          </div>

          {/* Clean Customer Side Panel — Cart & Active Orders */}
          <aside className={`side-panel ${mobileCartOpen ? 'mobile-open' : ''}`} aria-label="Cart and Active Orders">
            {mobileCartOpen && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ margin: '10px 14px 0', alignSelf: 'flex-end' }}
                onClick={() => setMobileCartOpen(false)}
              >
                <X size={13} /> {t(lang, 'back')}
              </button>
            )}

            <CartOrderPanel
              lang={lang}
              cart={cart}
              preview={preview}
              activeOrder={activeOrder}
              orders={orders}
              recentOrderId={recentOrderId}
              busy={busy || streaming}
              onUpdateQty={handleUpdateQty}
              onRemoveItem={handleRemoveItem}
              onClearCart={handleClearCart}
              onPreviewOrder={handlePreviewOrder}
              onPlaceOrder={handlePlaceOrder}
              onCancelOrder={handleCancelOrder}
              onTrackOrder={handleTrackOrder}
              onOpenTracking={() => setActiveView('tracking')}
            />
          </aside>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button
          type="button"
          className={activeView === 'home' ? 'active' : ''}
          onClick={() => handleSelectView('home')}
        >
          <Home size={18} />
          <span>{t(lang, 'navHome')}</span>
        </button>
        <button
          type="button"
          className={activeView === 'restaurants' ? 'active' : ''}
          onClick={() => handleSelectView('restaurants')}
        >
          <Store size={18} />
          <span>{t(lang, 'navRestaurants')}</span>
        </button>
        <button
          type="button"
          className={activeView === 'menu' ? 'active' : ''}
          onClick={() => handleSelectView('menu')}
        >
          <UtensilsCrossed size={18} />
          <span>{t(lang, 'navMenu')}</span>
        </button>
        <button
          type="button"
          className={activeView === 'tracking' ? 'active' : ''}
          onClick={() => handleSelectView('tracking')}
        >
          <MapPin size={18} />
          <span>{t(lang, 'navTracking')}</span>
        </button>
        <button
          type="button"
          className={activeView === 'voice' || activeView === 'chat' ? 'active' : ''}
          onClick={() => handleSelectView('voice')}
        >
          <Mic size={18} />
          <span>{t(lang, 'navVoice')}</span>
        </button>
      </nav>

      {profileOpen && (
        <ProfileDrawer
          lang={lang}
          profile={activeProfile}
          onClose={() => setProfileOpen(false)}
          onSave={handleSaveProfile}
        />
      )}
    </div>
  );
}
