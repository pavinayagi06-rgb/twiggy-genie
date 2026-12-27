/**
 * Realistic local food photography mapping (stored under public/images/)
 * with cohesive SVG illustrations and graceful fallback handling.
 */

export const FALLBACK_IMAGE = '/images/fallback-food.svg';
export const HERO_IMAGE = '/images/hero.jpg';
export const EMPTY_CART_IMAGE = '/images/empty-cart.svg';
export const ORDER_SUCCESS_IMAGE = '/images/order-success.svg';
export const NO_ORDERS_IMAGE = '/images/no-orders.svg';

export const CUISINE_META = [
  { id: 'All', label: 'All', image: '/images/hero.jpg' },
  { id: 'Biryani', label: 'Biryani', image: '/images/biryani.jpg' },
  { id: 'South Indian', label: 'South Indian', image: '/images/masala-dosa.jpg' },
  { id: 'North Indian', label: 'North Indian', image: '/images/paneer-tikka.jpg' },
  { id: 'Chinese', label: 'Chinese', image: '/images/hakka-noodles.jpg' },
  { id: 'Street Food', label: 'Street Food', image: '/images/pav-bhaji.jpg' },
  { id: 'Desserts', label: 'Desserts', image: '/images/desserts.jpg' },
  { id: 'Healthy', label: 'Healthy', image: '/images/healthy.jpg' },
  { id: 'Seafood', label: 'Seafood', image: '/images/seafood.jpg' },
];

const CUISINE_GALLERY = {
  biryani: ['/images/biryani.jpg', '/images/paneer-tikka.jpg'],
  'south indian': ['/images/masala-dosa.jpg', '/images/idli-vada.jpg', '/images/south-indian.jpg'],
  'north indian': ['/images/paneer-tikka.jpg', '/images/north-indian.jpg'],
  chinese: ['/images/hakka-noodles.jpg', '/images/chinese.jpg'],
  'street food': ['/images/pav-bhaji.jpg', '/images/street-food.jpg'],
  desserts: ['/images/desserts.jpg'],
  healthy: ['/images/healthy.jpg'],
  seafood: ['/images/seafood.jpg'],
};

function stableIndex(seed, length) {
  if (!seed || length <= 1) return 0;
  let hash = 0;
  const s = String(seed);
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) % 997;
  }
  return hash % length;
}

export function getCuisineImage(cuisine, restaurantId = '') {
  if (!cuisine) return HERO_IMAGE;
  const gallery = CUISINE_GALLERY[String(cuisine).toLowerCase()];
  if (!gallery || !gallery.length) return FALLBACK_IMAGE;
  return gallery[stableIndex(restaurantId, gallery.length)];
}

export function getDishImage(dishName, cuisine, dishId = '') {
  const low = String(dishName || '').toLowerCase();
  if (/dosa|uttapam/.test(low)) return '/images/masala-dosa.jpg';
  if (/idli|vada|upma|pongal/.test(low)) return '/images/idli-vada.jpg';
  if (/sambar|lemon rice/.test(low)) return '/images/south-indian.jpg';
  if (/biryani|pulao/.test(low)) return '/images/biryani.jpg';
  if (/prawn|crab|fish|coastal/.test(low)) return '/images/seafood.jpg';
  if (/brownie|jamun|rasmalai|custard|chikki|kheer|sweet/.test(low)) return '/images/desserts.jpg';
  if (/noodle|hakka|manchurian/.test(low)) return '/images/hakka-noodles.jpg';
  if (/fried rice|chilli paneer|kung pao|schezwan/.test(low)) return '/images/chinese.jpg';
  if (/pav bhaji|dahi puri|pani puri|bhel|dabeli/.test(low)) return '/images/pav-bhaji.jpg';
  if (/vada pav|kathi roll|chaat|samosa/.test(low)) return '/images/street-food.jpg';
  if (/salad|khichdi|sprouts|grilled chicken bowl|bowl/.test(low)) return '/images/healthy.jpg';
  if (/chettinad|chicken|mutton|korma|tandoori/.test(low)) return '/images/north-indian.jpg';
  if (/paneer|tikka|butter|naan/.test(low)) return '/images/paneer-tikka.jpg';
  if (/rogan|dal|chole|paratha|jeera|thali|curry/.test(low)) return '/images/north-indian.jpg';
  return getCuisineImage(cuisine, dishId);
}

export function priceBandLabel(band) {
  const n = Math.max(1, Math.min(4, Number(band || 2)));
  return '₹'.repeat(n);
}

export function handleImgError(e) {
  if (e?.currentTarget && !e.currentTarget.dataset.fallbackApplied) {
    e.currentTarget.dataset.fallbackApplied = '1';
    e.currentTarget.src = FALLBACK_IMAGE;
  }
}

export const FRIENDLY_TOOL_STEPS = {
  search_restaurants: { key: 'search', label: 'Finding open restaurants', labelTa: 'உணவகங்களை தேடுகிறது' },
  get_menu: { key: 'menu', label: 'Checking safe menu', labelTa: 'மெனுவை சரிபார்க்கிறது' },
  add_to_cart: { key: 'cart', label: 'Updating your cart', labelTa: 'கூடையில் சேர்க்கிறது' },
  view_cart: { key: 'bag', label: 'Checking cart & profile', labelTa: 'கூடையை பார்க்கிறது' },
  preview_order: { key: 'preview', label: 'Preparing order preview', labelTa: 'ஆர்டர் முன்னோட்டம்' },
  place_order: { key: 'check', label: 'Placing confirmed order', labelTa: 'ஆர்டர் செய்கிறது' },
  track_order: { key: 'pin', label: 'Checking order status', labelTa: 'ஆர்டர் நிலை பார்க்கிறது' },
  cancel_order: { key: 'cancel', label: 'Cancelling order', labelTa: 'ரத்து செய்கிறது' },
};
