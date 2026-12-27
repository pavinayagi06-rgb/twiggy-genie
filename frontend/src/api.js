const API_BASE = '/api';

async function parseResponse(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.detail;
    const msg =
      typeof detail === 'string'
        ? detail
        : detail?.message || data?.message || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.code = detail?.code || data?.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function fetchHealth() {
  return parseResponse(await fetch(`${API_BASE}/health`));
}

export async function fetchUsers() {
  return parseResponse(await fetch(`${API_BASE}/users`));
}

export async function updateUserProfile(userId, payload) {
  return parseResponse(
    await fetch(`${API_BASE}/users/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
}

export async function fetchRestaurants(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== false) {
      qs.set(k, String(v));
    }
  });
  return parseResponse(await fetch(`${API_BASE}/restaurants?${qs.toString()}`));
}

export async function fetchRestaurantMenu(restaurantId, params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== false) {
      qs.set(k, String(v));
    }
  });
  return parseResponse(
    await fetch(`${API_BASE}/restaurants/${encodeURIComponent(restaurantId)}/menu?${qs.toString()}`)
  );
}

export async function fetchCart(userId) {
  return parseResponse(await fetch(`${API_BASE}/cart/${encodeURIComponent(userId)}`));
}

export async function addDishToCart(userId, dishId, quantity = 1) {
  return parseResponse(
    await fetch(`${API_BASE}/cart/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, dish_id: dishId, quantity }),
    })
  );
}

export async function updateCartItemQty(userId, dishId, quantity) {
  return parseResponse(
    await fetch(`${API_BASE}/cart/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, dish_id: dishId, quantity }),
    })
  );
}

export async function removeCartItem(userId, dishId) {
  return parseResponse(
    await fetch(`${API_BASE}/cart/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, dish_id: dishId }),
    })
  );
}

export async function clearCart(userId) {
  return parseResponse(
    await fetch(`${API_BASE}/cart/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    })
  );
}

export async function previewOrderApi(userId) {
  return parseResponse(
    await fetch(`${API_BASE}/orders/preview?user_id=${encodeURIComponent(userId)}`, {
      method: 'POST',
    })
  );
}

export async function placeOrderApi(userId, confirmationId, highValueConfirmed = false) {
  return parseResponse(
    await fetch(`${API_BASE}/orders/place`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: userId,
        confirmation_id: confirmationId,
        high_value_confirmed: highValueConfirmed,
      }),
    })
  );
}

export async function fetchOrders(userId) {
  return parseResponse(await fetch(`${API_BASE}/orders/${encodeURIComponent(userId)}`));
}

export async function fetchDishes(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== false) {
      qs.set(k, String(v));
    }
  });
  return parseResponse(await fetch(`${API_BASE}/dishes?${qs.toString()}`));
}

export async function advanceDemoOrderStatus(userId, orderId) {
  return parseResponse(
    await fetch(
      `${API_BASE}/orders/${encodeURIComponent(orderId)}/demo-status?user_id=${encodeURIComponent(userId)}`,
      { method: 'POST' }
    )
  );
}

export async function cancelOrderApi(userId, orderId) {
  return parseResponse(
    await fetch(`${API_BASE}/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, reason: 'Cancelled from UI' }),
    })
  );
}

/**
 * Consume Server-Sent Events (SSE) from /api/agent/chat/stream.
 */
export async function streamAgentChat(payload, onEvent) {
  const res = await fetch(`${API_BASE}/agent/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Streaming chat failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx;
    while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
      const rawBlock = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 2);
      if (!rawBlock) continue;

      let eventType = 'message';
      let dataStr = '';
      for (const line of rawBlock.split('\n')) {
        if (line.startsWith('event:')) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;
      try {
        onEvent(eventType, JSON.parse(dataStr));
      } catch {
        // Ignore malformed SSE frame
      }
    }
  }
}
