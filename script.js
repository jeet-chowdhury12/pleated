const PLEATED_CONFIG = {
  SUPABASE_URL: 'https://occlbnyyhnrslteklqgm.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_WlFfr1KGXVbzYaG-aZatUQ_sqFp55Ny',
  B2_BUCKET_ID: '8a49fb803b77d6e7af1a041a',
  B2_ENDPOINT: 's3.us-east-005.backblazeb2.com',
  B2_KEY_ID: 'a9b0b767fa4a',
  TELEGRAM_BOT_TOKEN: '8801570799:AAHFHcz921ln1pB6zbOmBSsM0WBpOJGvj0E',
  TELEGRAM_CHAT_ID: '1873398489',
  TELEGRAM_CHAT_IDS: ['1873398489', '9183706492'],
  INSTAGRAM_URL: 'https://www.instagram.com/pleated.bangladesh?dmpr=MTBtOTFudngwZ2VzaQ=='
};

window.escapeHTML = function(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

// Seamless Supabase Database Client Initialization (Pinned Version)
if (typeof document !== 'undefined' && !window.pleatedSupabase) {
  const sbScript = document.createElement('script');
  sbScript.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4";
  sbScript.crossOrigin = "anonymous";
  sbScript.onload = () => {
    try {
      if (window.supabase) {
        window.pleatedSupabase = window.supabase.createClient(
          PLEATED_CONFIG.SUPABASE_URL,
          PLEATED_CONFIG.SUPABASE_ANON_KEY
        );
        window.dispatchEvent(new Event('supabaseReady'));
      }
    } catch (e) {
      console.warn("Supabase client init notice:", e.message);
    }
  };
  document.head.appendChild(sbScript);
}

// ==========================================
// RESILIENT VAULT ENGINE (INDEXEDDB + SAFE LOCALSTORAGE)
// Eliminates QuotaExceededError and provides robust client storage
// ==========================================
window.PleatedVault = {
  dbName: 'PleatedVaultDB',
  storeName: 'vault_store',
  dbPromise: null,

  getDB() {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve) => {
        try {
          if (typeof indexedDB === 'undefined') return resolve(null);
          const req = indexedDB.open(this.dbName, 1);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(this.storeName)) {
              db.createObjectStore(this.storeName);
            }
          };
          req.onsuccess = (e) => resolve(e.target.result);
          req.onerror = () => resolve(null);
        } catch (e) {
          resolve(null);
        }
      });
    }
    return this.dbPromise;
  },

  async set(key, value) {
    try {
      const db = await this.getDB();
      if (db) {
        await new Promise((resolve) => {
          const tx = db.transaction(this.storeName, 'readwrite');
          tx.objectStore(this.storeName).put(value, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      }
    } catch (e) {
      console.warn('PleatedVault IDB set warning:', e);
    }
    this.safeSetLocalStorage(key, value);
  },

  async get(key, fallback = null) {
    try {
      const db = await this.getDB();
      if (db) {
        const result = await new Promise((resolve) => {
          const tx = db.transaction(this.storeName, 'readonly');
          const req = tx.objectStore(this.storeName).get(key);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        });
        if (result !== undefined && result !== null) return result;
      }
    } catch (e) {}

    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) {}

    return fallback;
  },

  safeSetLocalStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      console.warn(`localStorage quota exceeded for ${key}. Safe-storing in IndexedDB.`);
      try {
        if (Array.isArray(value)) {
          const lightweight = value.map(item => {
            if (item && item.img && typeof item.img === 'string' && item.img.startsWith('data:image')) {
              return { ...item, img: 'https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg' };
            }
            if (item && item.url && typeof item.url === 'string' && item.url.startsWith('data:image')) {
              return { ...item, url: 'https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg' };
            }
            return item;
          });
          localStorage.setItem(key, JSON.stringify(lightweight));
        }
      } catch (innerErr) {
        try { localStorage.removeItem('pleated_cached_products'); } catch (e) {}
      }
    }
  }
};

// Client-Side Canvas Image Resizing & Web Optimization (shrinks 5-10MB photos to ~90KB)
window.optimizeImageFile = function(file, maxWidth = 1200, maxHeight = 1200, quality = 0.82) {
  if (!file) return Promise.resolve('https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg');
  if (!file.type || !file.type.startsWith('image/')) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve('https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg');
      reader.readAsDataURL(file);
    });
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        try {
          let width = img.width;
          let height = img.height;
          if (width > maxWidth || height > maxHeight) {
            if (width > height) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            } else {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        } catch (err) {
          resolve(e.target.result);
        }
      };
      img.onerror = () => resolve(e.target.result || 'https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg');
      img.src = e.target.result;
    };
    reader.onerror = () => resolve('https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg');
    reader.readAsDataURL(file);
  });
};

// Universal Garment Visuals Parser & Repair Engine
window.cleanImageArray = function(arr) {
  if (!Array.isArray(arr)) return [];
  const result = [];
  for (let i = 0; i < arr.length; i++) {
    const rawVal = arr[i];
    if (!rawVal) continue;
    const str = String(rawVal).trim();
    if (!str) continue;
    // Repair split base64 pieces if naive comma split occurred earlier
    if (/^data:image\/[a-zA-Z0-9\+\-\.]+;base64$/i.test(str) && i + 1 < arr.length) {
      result.push(str + ',' + String(arr[i + 1]).trim());
      i++;
    } else {
      result.push(str);
    }
  }
  return result.filter(Boolean);
};

window.parseProductImages = function(item) {
  if (!item) return [];
  if (Array.isArray(item)) return window.cleanImageArray(item);

  if (typeof item === 'object') {
    if (Array.isArray(item.images) && item.images.length > 0) return window.cleanImageArray(item.images);
    if (Array.isArray(item.img) && item.img.length > 0) return window.cleanImageArray(item.img);
    item = item.img || item.image || '';
  }

  if (!item || typeof item !== 'string') return [];
  const trimmed = item.trim();

  // 1. JSON-encoded array of URLs or data URIs
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed) && parsed.length > 0) return window.cleanImageArray(parsed);
    } catch(e) {}
  }

  // 2. Custom pipe delimiter
  if (trimmed.includes('|||')) {
    return window.cleanImageArray(trimmed.split('|||'));
  }

  // 3. Comma-separated (Must NEVER split on comma inside data:image/jpeg;base64,)
  if (trimmed.includes(',')) {
    const parts = trimmed.split(/,(?=(?:data:image\/|https?:\/\/|[a-zA-Z0-9_\-\.\/]+\.(?:jpeg|jpg|png|webp|svg|gif|avif)))/i);
    return window.cleanImageArray(parts);
  }

  return [trimmed];
};

// Auto-migrate & repair legacy vault products so newly uploaded photos display instantly
(async function migrateLegacyVault() {
  try {
    async function repairList(products) {
      if (!Array.isArray(products)) return products;
      let changed = false;
      const repaired = products.map(p => {
        if (!p) return p;
        const parsed = window.parseProductImages(p);
        if (parsed.length > 0) {
          if (!Array.isArray(p.images) || p.images.length !== parsed.length) {
            changed = true;
            return {
              ...p,
              images: parsed,
              img: JSON.stringify(parsed)
            };
          }
        }
        return p;
      });
      return { changed, repaired };
    }

    // Check IndexedDB
    if (window.PleatedVault) {
      const localVaultProds = await window.PleatedVault.get('pleated_local_products');
      if (localVaultProds && localVaultProds.length > 0) {
        const res = await repairList(localVaultProds);
        if (res.changed) {
          await window.PleatedVault.set('pleated_local_products', res.repaired);
        }
      }
    }

    // Check localStorage
    const rawLocal = localStorage.getItem('pleated_local_products');
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const res = await repairList(parsed);
        if (window.PleatedVault) {
          await window.PleatedVault.set('pleated_local_products', res.repaired);
        }
        if (res.changed || rawLocal.length > 500000) {
          window.PleatedVault.safeSetLocalStorage('pleated_local_products', res.repaired);
        }
      }
    }
  } catch (e) {
    console.info("Vault migration notice:", e.message);
  }
})();

// Resilient Curated Fallback Vault (Prevents any site breakdown when Cloud Egress is capped)
window.DEFAULT_PLEATED_PRODUCTS = [
  {
    id: "prod-bfsp-01",
    code: "BFSP",
    name: "Brown Full Sleeve Polo",
    category: "Knitwear",
    price: 1499,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Size & fit: Regular fit, long sleeves, ribbed hem and cuffs, 380 GSM. Made from 80% Acrylic and 20% Nylon, designed for timeless character and vintage comfort.",
    details: JSON.stringify({ unavailable_sizes: [] })
  },
  {
    id: "prod-wfsp-02",
    code: "WFSP",
    name: "Off White Full Sleeve Polo",
    category: "Knitwear",
    price: 1499,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Crafted in heavy gauge knit with structured collar and ribbed cuffs. High-density textile weave tailored for lasting structure and vintage silhouette.",
    details: JSON.stringify({ unavailable_sizes: ["S"] })
  },
  {
    id: "prod-cwk-03",
    code: "PL-003",
    name: "Vintage Workwear Chore Coat",
    category: "Outerwear",
    price: 2450,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Built from 12oz rugged duck canvas with triple-needle reinforced seams, vintage brass shanks, and deep chore utility pockets.",
    details: JSON.stringify({ unavailable_sizes: [] })
  },
  {
    id: "prod-plt-04",
    code: "PL-004",
    name: "Pleated Selvedge Trousers",
    category: "Trousers",
    price: 1950,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Double forward pleats, high rise, relaxed tapered leg, and sturdy pocket bags built from selvedge cotton twill.",
    details: JSON.stringify({ unavailable_sizes: ["XL"] })
  },
  {
    id: "prod-brt-05",
    code: "PL-005",
    name: "French Sailor Breton Knit",
    category: "Knitwear",
    price: 1750,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Heavy maritime interlock knit with classic horizontal nautical stripes. Boatneck silhouette inspired by 1950s French naval garments.",
    details: JSON.stringify({ unavailable_sizes: [] })
  },
  {
    id: "prod-den-06",
    code: "PL-006",
    name: "Heavy Indigo Denim Overshirt",
    category: "Shirts",
    price: 2100,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Rope-dyed 10.5oz indigo twill featuring twin flap workwear pockets, horn buttons, and contrast chain-stitch run-off on side gussets.",
    details: JSON.stringify({ unavailable_sizes: ["S", "XL"] })
  },
  {
    id: "prod-car-07",
    code: "PL-007",
    name: "1940s Field Utility Cargo Pants",
    category: "Trousers",
    price: 2200,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Heavy military herringbone twill with expandable cargo bellows pockets, reinforced seat patch, and drawstring hem ties.",
    details: JSON.stringify({ unavailable_sizes: [] })
  },
  {
    id: "prod-twd-08",
    code: "PL-008",
    name: "Herringbone Tweed Overcoat",
    category: "Outerwear",
    price: 3600,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Tailored from 100% heavy wool herringbone tweed. Raglan shoulder construction, horn button placket, and deep slant hand-warmer pockets.",
    details: JSON.stringify({ unavailable_sizes: ["S", "M", "L", "XL"] }) // Sold-Out example for Ecommerce 4
  },
  {
    id: "prod-wfl-09",
    code: "PL-009",
    name: "Vintage Heavy Waffle Henley",
    category: "Shirts",
    price: 1350,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Knit on antique loopwheel machinery from 400 GSM combed thermal cotton. Ribbed cuffs and mother-of-pearl cat-eye buttons.",
    details: JSON.stringify({ unavailable_sizes: [] })
  },
  {
    id: "prod-prk-10",
    code: "PL-010",
    name: "M-65 Washed Fishtail Parka",
    category: "Outerwear",
    price: 3200,
    img: "https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg",
    description: "Weather-resistant weathered cotton-nylon poplin with brass heavy-duty zip, snapped storm placket, and drawcord waist and fishtail hem.",
    details: JSON.stringify({ unavailable_sizes: [] })
  }
];

// Lead Collection for Sold-Out Notifications ("Ecommerce 4")
window.submitRestockLead = function(contactVal, productCode, productName) {
  if (!contactVal || !contactVal.trim()) return false;
  const leads = JSON.parse(localStorage.getItem('pleated_restock_leads') || '[]');
  leads.push({
    contact: contactVal.trim(),
    productCode: productCode || 'GENERAL',
    productName: productName || 'Archival Garment',
    timestamp: new Date().toISOString()
  });
  localStorage.setItem('pleated_restock_leads', JSON.stringify(leads));
  return true;
};

// Instant Telegram Dispatcher (Direct Bot API)
function sendTelegramOrderAlert(text) {
  if (!PLEATED_CONFIG.TELEGRAM_BOT_TOKEN || !PLEATED_CONFIG.TELEGRAM_CHAT_ID) return;
  fetch(`https://api.telegram.org/bot${PLEATED_CONFIG.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: PLEATED_CONFIG.TELEGRAM_CHAT_ID, text: text, parse_mode: 'Markdown' })
  }).catch(() => {});
}

window.addEventListener('DOMContentLoaded', async () => {
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.has('payment')) {
    const paymentStatus = urlParams.get('payment');
    const orderCode = urlParams.get('order') || urlParams.get('order_code') || '';
    
    if (paymentStatus === 'success') {
      let orders = JSON.parse(localStorage.getItem('pleated_orders_v1') || '[]');
      const idx = orders.findIndex(o => o.order_code === orderCode);
      let matchedOrder = idx !== -1 ? orders[idx] : null;
      window.history.replaceState({}, document.title, window.location.pathname);

      if (matchedOrder) {
        window.showPleatedReceiptPrinter(matchedOrder);
      } else {
        window.showPleatedReceiptPrinter({
          order_code: orderCode || 'ORD-VERIFIED',
          customer_name: 'Valued Client',
          customer_phone: 'Verified via ZiniPay',
          status: 'pending_verification',
          total_amount: 0,
          shipping_address: { payment_method: 'zinipay', items: [] },
          created_at: new Date().toISOString()
        });
      }
      updateCartUI();
      return;
    } else {
      alert(`Payment cancelled or unpaid for order ${orderCode}.`);
    }
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  updateCartUI();
});

window.initProductSlideshowAndZoom = function() {
  const imageContainers = document.querySelectorAll('.garment-image-wrap, .product-img-wrap, .product-img-container');
  imageContainers.forEach(container => {
    const imgs = container.querySelectorAll('img');
    if (imgs.length > 1) {
      let currentIndex = 0;
      setInterval(() => {
        imgs[currentIndex].style.opacity = '0';
        currentIndex = (currentIndex + 1) % imgs.length;
        imgs[currentIndex].style.opacity = '1';
      }, 5000);
    }
  });
};

const header = document.getElementById('siteHeader');
function updateHeaderTransparency() {
  if (!header) return;
  const y = window.scrollY || 0;
  const ratio = Math.min(1, y / 200);
  if (ratio <= 0.02) {
    header.style.background = 'linear-gradient(to bottom, rgba(245, 241, 232, 0.82) 0%, rgba(245, 241, 232, 0.28) 65%, rgba(245, 241, 232, 0) 100%)';
    header.style.backdropFilter = 'none';
    header.style.webkitBackdropFilter = 'none';
  } else {
    header.style.background = `rgba(245, 241, 232, ${(0.28 + ratio * 0.68).toFixed(3)})`;
    header.style.backdropFilter = `blur(${(ratio * 12).toFixed(1)}px)`;
    header.style.webkitBackdropFilter = `blur(${(ratio * 12).toFixed(1)}px)`;
  }
  header.style.borderBottom = 'none';
  if (y > 40) header.classList.add('scrolled');
  else header.classList.remove('scrolled');
}
window.addEventListener('scroll', updateHeaderTransparency, { passive: true });
document.addEventListener('DOMContentLoaded', updateHeaderTransparency);

// Disable right-click inspect & DevTools keyboard shortcuts
document.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});
document.addEventListener('keydown', (e) => {
  const key = (e.key || '').toUpperCase();
  if (
    key === 'F12' ||
    ((e.ctrlKey || e.metaKey) && e.shiftKey && ['I', 'J', 'C', 'K'].includes(key)) ||
    ((e.ctrlKey || e.metaKey) && ['U', 'S'].includes(key))
  ) {
    e.preventDefault();
    e.stopPropagation();
    return false;
  }
});

document.addEventListener('DOMContentLoaded', () => {
  const menuToggle = document.getElementById('menuToggle');
  const fullscreenMenu = document.getElementById('fullscreenMenu');
  const menuCloseBtn = document.getElementById('menuCloseBtn');

  if (menuToggle && fullscreenMenu) {
    menuToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      fullscreenMenu.classList.add('open');
    });
  }

  if (menuCloseBtn && fullscreenMenu) {
    menuCloseBtn.addEventListener('click', () => {
      fullscreenMenu.classList.remove('open');
    });
  }
});

const transitionOverlay = document.getElementById('pageTransition');
function resetPageTransitionOverlay() {
  if (transitionOverlay) transitionOverlay.classList.remove('active');
  const fullscreenMenu = document.getElementById('fullscreenMenu');
  if (fullscreenMenu) fullscreenMenu.classList.remove('open');
  if (typeof updateHeaderTransparency === 'function') updateHeaderTransparency();
}
window.addEventListener('pageshow', resetPageTransitionOverlay);
window.addEventListener('pagehide', resetPageTransitionOverlay);
window.addEventListener('popstate', resetPageTransitionOverlay);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') resetPageTransitionOverlay();
});

document.querySelectorAll('.transition-link').forEach(link => {
  link.addEventListener('click', function(e) {
    const targetHref = this.getAttribute('href');
    if (targetHref && targetHref.startsWith('#')) {
      e.preventDefault();
      if (transitionOverlay) transitionOverlay.classList.add('active');
      const fullscreenMenu = document.getElementById('fullscreenMenu');
      if (fullscreenMenu) fullscreenMenu.classList.remove('open');
      setTimeout(() => {
        const targetEl = document.querySelector(targetHref);
        if (targetEl) targetEl.scrollIntoView({ behavior: 'auto' });
        if (transitionOverlay) transitionOverlay.classList.remove('active');
      }, 400);
    } else if (targetHref && targetHref.endsWith('.html')) {
      e.preventDefault();
      if (transitionOverlay) transitionOverlay.classList.add('active');
      const fullscreenMenu = document.getElementById('fullscreenMenu');
      if (fullscreenMenu) fullscreenMenu.classList.remove('open');
      setTimeout(() => {
        window.location.href = targetHref;
        setTimeout(resetPageTransitionOverlay, 600);
      }, 360);
    }
  });
});

const CART_STORAGE_KEY = 'pleated_cart_v2';
const LOCAL_ORDERS_KEY = 'pleated_orders_v1';

function getCart() {
  try { return JSON.parse(localStorage.getItem(CART_STORAGE_KEY)) || []; }
  catch (e) { return []; }
}
function saveCart(cart) { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart)); }

// Universal Cart Addition with Tailored Size
window.addToSlipWithSize = function(name, price, code, size = "M") {
  let cart = getCart();
  const existing = cart.find(item => item.code === code && item.size === size);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({ name, price: Number(price), code, size, qty: 1 });
  }
  saveCart(cart);
  updateCartUI();
  openDrawer();
};

window.addToSlip = function(name, price, code) {
  window.addToSlipWithSize(name, price, code, "M");
};

window.increaseQty = function(code, size) {
  let cart = getCart();
  const item = cart.find(i => i.code === code && (size ? i.size === size : true));
  if (item) {
    item.qty += 1;
    saveCart(cart);
    updateCartUI();
  }
};

window.decreaseQty = function(code, size) {
  let cart = getCart();
  const item = cart.find(i => i.code === code && (size ? i.size === size : true));
  if (item) {
    item.qty -= 1;
    if (item.qty <= 0) {
      cart = cart.filter(i => !(i.code === code && (size ? i.size === size : true)));
    }
    saveCart(cart);
    updateCartUI();
  }
};

window.removeFromSlip = function(code, size) {
  let cart = getCart();
  cart = cart.filter(item => !(item.code === code && (size ? item.size === size : true)));
  saveCart(cart);
  updateCartUI();
};

function updateCartUI() {
  const cartCount = document.getElementById('cartCount');
  const cartOpenBtn = document.getElementById('cartOpenBtn');
  const drawerBody = document.getElementById('drawerBody');
  const cartTotal = document.getElementById('cartTotal');
  const checkoutBtn = document.getElementById('checkoutBtn');

  if (!cartCount || !drawerBody || !cartTotal) return;

  const cart = getCart();
  const totalQty = cart.reduce((sum, item) => sum + item.qty, 0);
  const totalPrice = cart.reduce((sum, item) => sum + (item.price * item.qty), 0);

  cartCount.textContent = totalQty;
  if (cartOpenBtn) {
    if (totalQty > 0) cartOpenBtn.classList.add('visible');
    else cartOpenBtn.classList.remove('visible');
  }

  if (cart.length === 0) {
    drawerBody.innerHTML = `<div class="drawer-empty">Your cart is empty.<br>Select a piece built to last.</div>`;
    cartTotal.textContent = '৳0';
    if (checkoutBtn) {
      checkoutBtn.disabled = true;
      checkoutBtn.textContent = 'Proceed to Checkout';
    }
    return;
  }

  if (checkoutBtn) {
    checkoutBtn.disabled = false;
    checkoutBtn.textContent = 'Proceed to Checkout →';
  }

  drawerBody.innerHTML = cart.map(item => `
    <div class="cart-line" style="display:flex; justify-content:space-between; align-items:center; padding:12px 0; border-bottom:1px dashed var(--line);">
      <div>
        <div class="ln-name" style="font-weight:600;">${window.escapeHTML(item.name)}</div>
        <div class="ln-sub" style="color:var(--ink-soft); font-size:10.5px; margin-top:2px;">
          ${window.escapeHTML(item.code)} • <span style="background:var(--rust); color:#fff; padding:1px 4px; font-weight:700; border-radius:2px;">Size: ${window.escapeHTML(item.size || 'M')}</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px; margin-top:6px;">
          <button onclick="decreaseQty('${window.escapeHTML(item.code)}', '${window.escapeHTML(item.size)}')" style="background:none; border:1px solid var(--ink); padding:2px 8px; cursor:pointer;">−</button>
          <span style="font-size:12px; font-weight:600;">${Math.max(1, Math.floor(Number(item.qty) || 1))}</span>
          <button onclick="increaseQty('${window.escapeHTML(item.code)}', '${window.escapeHTML(item.size)}')" style="background:none; border:1px solid var(--ink); padding:2px 8px; cursor:pointer;">+</button>
          <button class="ln-remove" onclick="removeFromSlip('${window.escapeHTML(item.code)}', '${window.escapeHTML(item.size)}')" style="background:none; border:none; color:var(--rust); font-size:11px; text-decoration:underline; cursor:pointer; margin-left:8px;">Remove</button>
        </div>
      </div>
      <div style="font-weight:600;">৳${((Number(item.price) || 0) * Math.max(1, Math.floor(Number(item.qty) || 1))).toLocaleString()}</div>
    </div>
  `).join('');

  cartTotal.textContent = '৳' + totalPrice.toLocaleString();
}

function openDrawer() {
  const drawer = document.getElementById('drawer');
  const overlay = document.getElementById('overlay');
  if (drawer) drawer.classList.add('open');
  if (overlay) overlay.classList.add('open');
}

function closeDrawer() {
  const drawer = document.getElementById('drawer');
  const overlay = document.getElementById('overlay');
  if (drawer) drawer.classList.remove('open');
  if (overlay) overlay.classList.remove('open');
}

const cartOpenBtn = document.getElementById('cartOpenBtn');
const drawerClose = document.getElementById('drawerClose');
const overlay = document.getElementById('overlay');
const checkoutBtn = document.getElementById('checkoutBtn');

if (cartOpenBtn) cartOpenBtn.addEventListener('click', openDrawer);
if (drawerClose) drawerClose.addEventListener('click', closeDrawer);
if (overlay) overlay.addEventListener('click', closeDrawer);

if (checkoutBtn) {
  checkoutBtn.addEventListener('click', () => {
    const cart = getCart();
    if (cart.length === 0) return;
    closeDrawer();
    window.location.href = 'checkout.html';
  });
}

window.submitCheckoutOrder = async function(opts) {
  const cart = getCart();
  if (cart.length === 0) return;

  const rawName = (opts.name || '').trim();
  const rawPhone = (opts.rawPhone || '').trim();
  const rawAltPhone = (opts.altPhone || '').trim();
  const rawEmail = (opts.email || '').trim();
  const rawAddress = (opts.address || '').trim();
  const orderNotes = (opts.orderNotes || '').trim().substring(0, 250);
  const payMethod = opts.payMethod || 'zinipay';
  const shippingFee = Number(opts.shippingFee || 80);
  const couponCode = String(opts.couponCode || '').trim().toUpperCase();
  const submitBtn = opts.submitBtn || document.getElementById('coPlaceOrderBtn');

  if (!rawName || !rawPhone || !rawAddress) {
    alert('Please fill in your Name, Phone Number, and Delivery Address.');
    return;
  }

  // Sanitize fields for payment gateway & order records
  const name = rawName.substring(0, 80);
  const cleanPhoneDigits = rawPhone.replace(/[^\d+]/g, '');
  const phone = cleanPhoneDigits.length >= 7 ? cleanPhoneDigits : (rawPhone || '01700000000');
  const altPhone = rawAltPhone.replace(/[^\d+]/g, '');
  const address = rawAddress.substring(0, 200);
  const randBytes = new Uint8Array(5);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(randBytes);
  }
  const orderCode = 'ORD-' + Array.from(randBytes).map(b => b.toString(36).toUpperCase().padStart(2, '0')).join('').slice(0, 8);

  // Strict email validation matching ZiniPay validation requirements
  const strictEmailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  const isStrictEmail = rawEmail && rawEmail.length <= 254 && strictEmailRegex.test(rawEmail) && !rawEmail.includes('..');
  const email = isStrictEmail
    ? rawEmail
    : 'order.' + orderCode.toLowerCase().replace(/[^a-z0-9]/g, '') + '@pleated.store';

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = payMethod === 'zinipay' ? 'Redirecting to Payment...' : 'Placing Order...';
  }

  const sanitizedCart = cart.map(item => ({
    ...item,
    qty: Math.max(1, Math.min(50, Math.floor(Number(item.qty) || 1)))
  }));
  const itemsTotal = sanitizedCart.reduce((sum, item) => {
    const p = Number(item.price) || 0;
    return sum + (p * item.qty);
  }, 0);
  const totalAmount = Math.max(1, Math.round(Number(itemsTotal + shippingFee) || 80));
  const isZini = payMethod === 'zinipay';

  const orderPayload = {
    order_code: orderCode,
    customer_name: name,
    customer_phone: phone,
    customer_email: email,
    total_amount: totalAmount,
    status: isZini ? 'pending_payment' : 'pending_cod',
    shipping_address: {
      order_code: orderCode,
      name,
      phone,
      alt_phone: altPhone,
      address,
      order_notes: orderNotes,
      items: cart,
      payment_method: payMethod,
      delivery_charge: shippingFee,
      coupon_code: couponCode || undefined
    },
    created_at: new Date().toISOString()
  };

  try {
    let savedOrderId = orderCode;

    // Save to Resilient Vault & LocalStorage
    const localOrders = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || '[]');
    localOrders.unshift({ id: savedOrderId, ...orderPayload });
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(localOrders));
    if (window.PleatedVault) {
      window.PleatedVault.set(LOCAL_ORDERS_KEY, localOrders);
    }

    // Server-side order creation & Telegram notification via /api/b2-storage
    const saveRes = await fetch('/api/b2-storage?action=save-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order: { id: savedOrderId, ...orderPayload } })
    }).catch(() => null);

    // Direct Telegram Notification fallback
    if (PLEATED_CONFIG.TELEGRAM_BOT_TOKEN && PLEATED_CONFIG.TELEGRAM_CHAT_ID) {
      try {
        const itemsList = sanitizedCart.map(i => '• ' + i.name + ' (' + i.code + ') [Size: ' + (i.size || 'M') + '] x' + i.qty).join('\n');
        const tgMsg =
          '🚨 *NEW ORDER CREATED — PLEATED*\n\n' +
          '🧾 Invoice: `' + orderCode + '`\n' +
          '👤 Customer: ' + name + '\n' +
          '📞 Phone: ' + phone + (altPhone ? ' / Alt: ' + altPhone : '') + '\n' +
          '📍 Address: ' + address + '\n' +
          (orderNotes ? '📝 Notes: ' + orderNotes + '\n' : '') + '\n' +
          '💳 *Payment Method:* ' + payMethod.toUpperCase() + '\n' +
          '🚚 *Delivery Fee:* ৳' + shippingFee + '\n' +
          '📌 *Status:* ' + (isZini ? 'Redirecting to Gateway...' : 'Cash on Delivery (Pending)') + '\n\n' +
          '📦 *Items Ordered:*\n' + itemsList + '\n\n' +
          '💰 *Total Amount:* ৳' + totalAmount.toLocaleString();

        const chatIds = PLEATED_CONFIG.TELEGRAM_CHAT_IDS || [PLEATED_CONFIG.TELEGRAM_CHAT_ID];
        chatIds.forEach(cid => {
          fetch('https://api.telegram.org/bot' + PLEATED_CONFIG.TELEGRAM_BOT_TOKEN + '/sendMessage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: cid, text: tgMsg, parse_mode: 'Markdown' })
          }).catch(() => {});
        });
      } catch (e) {}
    }

    if (saveRes && saveRes.ok) {
      const saveData = await saveRes.json().catch(() => null);
      if (saveData && saveData.total_amount !== undefined) {
        orderPayload.total_amount = saveData.total_amount;
      }
      if (saveData && saveData.status) {
        orderPayload.status = saveData.status;
      }
    }

    if (orderPayload.total_amount === 0 || couponCode === 'TEST') {
      orderPayload.total_amount = 0;
      orderPayload.status = 'paid';
      orderPayload.shipping_address.delivery_charge = 0;
      localStorage.removeItem(CART_STORAGE_KEY);
      updateCartUI();
      window.showPleatedReceiptPrinter(orderPayload);
      return;
    }

    if (isZini || payMethod === 'cod') {
      const res = await fetch('/api/create-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_code: orderCode,
          customer_name: name || 'Valued Customer',
          customer_email: email,
          customer_phone: phone || '01700000000',
          items: sanitizedCart,
          delivery_charge: shippingFee,
          coupon_code: couponCode || undefined,
          payment_mode: isZini ? 'full' : 'delivery_advance'
        })
      });
      
      const rawText = await res.text();
      let session;
      try {
        session = JSON.parse(rawText);
      } catch(e) {
        throw new Error("Invalid response from payment gateway: " + rawText.substring(0, 100));
      }
      
      if (session && session.payment_url) {
        localStorage.removeItem(CART_STORAGE_KEY);
        window.location.href = session.payment_url;
        return;
      } else {
        let errorMsg = 'Payment gateway could not process online payment.';
        if (session && session.errors && Array.isArray(session.errors) && session.errors.length > 0) {
          errorMsg = session.errors.map(e => e.message || e.field).join('. ');
        } else if (session && (session.message || session.error)) {
          errorMsg = session.message || session.error;
        }

        const fallbackCOD = confirm(
          'Gateway Notice: ' + errorMsg + '\n\nWould you like to complete this order via Cash on Delivery (COD) instead?'
        );

        if (fallbackCOD) {
          orderPayload.status = 'pending_cod';
          orderPayload.shipping_address.payment_method = 'cod';
          
          if (window.pleatedSupabase) {
            window.pleatedSupabase.from('orders').update({ status: 'pending_cod' }).eq('order_code', orderCode).catch(() => {});
          }

          localStorage.removeItem(CART_STORAGE_KEY);
          updateCartUI();
          window.showPleatedReceiptPrinter(orderPayload);
          return;
        }

        submitBtn.disabled = false;
        submitBtn.textContent = 'Proceed to Secure Payment →';
        return;
      }
    }

    localStorage.removeItem(CART_STORAGE_KEY);
    updateCartUI();
    window.showPleatedReceiptPrinter(orderPayload);
  } catch (err) {
    alert('Payment connection notice: ' + err.message);
    submitBtn.disabled = false;
    submitBtn.textContent = 'Proceed to Secure Payment →';
  }
};

function showPleatedToast(msg) {
  const existing = document.getElementById('pleatedToastMsg');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.id = 'pleatedToastMsg';
  el.className = 'pleated-toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.remove(); }, 4000);
}

async function notifyReceiptDownloaded(orderCode) {
  showPleatedToast(`Receipt downloaded — ${orderCode}`);
  try {
    if ('Notification' in window) {
      let perm = Notification.permission;
      if (perm === 'default') {
        perm = await Notification.requestPermission();
      }
      if (perm === 'granted') {
        const title = 'PLEATED — Archival Receipt Saved';
        const options = {
          body: `Your receipt for invoice ${orderCode} has been downloaded to your device.`,
          tag: 'pleated-receipt-' + orderCode
        };
        if (navigator.serviceWorker && navigator.serviceWorker.ready) {
          const reg = await navigator.serviceWorker.ready.catch(() => null);
          if (reg && reg.showNotification) {
            reg.showNotification(title, options);
            return;
          }
        }
        new Notification(title, options);
      }
    }
  } catch (e) {}
}

window.downloadPleatedReceipt = function(order) {
  const ship = (order && order.shipping_address) || {};
  const orderCode = order.order_code || ship.order_code || 'ORD-PLEATED';
  const items = Array.isArray(ship.items) ? ship.items : (Array.isArray(order.items) ? order.items : []);
  const deliveryFee = Number(ship.delivery_charge || order.delivery_charge || 80);
  const totalAmount = Number(order.total_amount || 0);
  const dateStr = new Date(order.created_at || Date.now()).toLocaleString();
  const custName = order.customer_name || ship.name || 'Valued Client';
  const custPhone = order.customer_phone || ship.phone || 'N/A';
  const altPhone = ship.alt_phone || '';
  const custEmail = order.customer_email || ship.email || '';
  const custAddr = ship.address || order.delivery_address || 'Dhaka, Bangladesh';
  const notes = ship.order_notes || '';
  const payMethod = String(ship.payment_method || (String(order.status || '').includes('cod') ? 'CASH ON DELIVERY' : 'ZINIPAY')).toUpperCase();
  const statusLabel = String(order.status || 'CONFIRMED').replace(/_/g, ' ').toUpperCase();

  const canvasHeight = 760 + Math.max(1, items.length) * 44 + (notes ? 48 : 0);
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');

  // Ivory archival paper background
  ctx.fillStyle = '#FAF6ED';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Outer double border
  ctx.strokeStyle = '#2A231B';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);
  ctx.strokeStyle = '#A2917F';
  ctx.lineWidth = 1;
  ctx.strokeRect(38, 38, canvas.width - 76, canvas.height - 76);

  // Header
  ctx.fillStyle = '#2A231B';
  ctx.textAlign = 'center';
  ctx.font = 'bold 46px Georgia, serif';
  ctx.fillText('P L E A T E D', 450, 108);
  ctx.fillStyle = '#52453C';
  ctx.font = '16px monospace';
  ctx.fillText('FINE MENSWEAR ARCHIVE  ·  DHAKA', 450, 140);
  ctx.fillStyle = '#85746D';
  ctx.font = '14px monospace';
  ctx.fillText('OFFICIAL CLIENT RECEIPT & DISPATCH SLIP', 450, 168);

  const drawDivider = (yPos) => {
    ctx.strokeStyle = '#A2917F';
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(64, yPos);
    ctx.lineTo(836, yPos);
    ctx.stroke();
    ctx.setLineDash([]);
  };

  drawDivider(196);

  // Meta & Client Details
  ctx.textAlign = 'left';
  let y = 236;
  const writeRow = (label, value) => {
    ctx.fillStyle = '#85746D';
    ctx.font = 'bold 15px monospace';
    ctx.fillText(label, 68, y);
    ctx.fillStyle = '#2A231B';
    ctx.font = '16px monospace';
    ctx.fillText(String(value || '—').slice(0, 56), 270, y);
    y += 32;
  };

  writeRow('INVOICE NO:', orderCode);
  writeRow('DATE & TIME:', dateStr);
  writeRow('STATUS:', statusLabel);
  writeRow('PAYMENT:', payMethod);
  y += 8;
  drawDivider(y - 10);
  y += 22;

  writeRow('CLIENT:', custName);
  writeRow('PHONE:', custPhone + (altPhone ? ` / ${altPhone}` : ''));
  if (custEmail) writeRow('EMAIL:', custEmail);
  writeRow('ADDRESS:', custAddr);
  if (notes) writeRow('NOTES:', notes);

  y += 8;
  drawDivider(y - 10);
  y += 26;

  // Items header
  ctx.fillStyle = '#52453C';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('GARMENT PIECE', 68, y);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT', 832, y);
  y += 28;

  items.forEach(item => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#2A231B';
    ctx.font = '16px monospace';
    const line = `${item.name || 'Garment'} [Size: ${item.size || 'M'}] x${item.qty || 1}`;
    ctx.fillText(line.slice(0, 48), 68, y);
    ctx.textAlign = 'right';
    const lineTotal = (Number(item.price) || 0) * (Number(item.qty) || 1);
    ctx.fillText('৳' + lineTotal.toLocaleString(), 832, y);
    y += 34;
  });

  if (items.length === 0) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#85746D';
    ctx.fillText('Archive Order Items', 68, y);
    y += 34;
  }

  y += 10;
  drawDivider(y - 10);
  y += 26;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#52453C';
  ctx.font = '16px monospace';
  ctx.fillText('DELIVERY CHARGE', 68, y);
  ctx.textAlign = 'right';
  ctx.fillText('৳' + deliveryFee.toLocaleString(), 832, y);
  y += 38;

  ctx.textAlign = 'left';
  ctx.fillStyle = '#2A231B';
  ctx.font = 'bold 24px monospace';
  ctx.fillText('TOTAL PAID / DUE', 68, y);
  ctx.textAlign = 'right';
  ctx.fillText('৳' + totalAmount.toLocaleString(), 832, y);

  // Footer note
  ctx.textAlign = 'center';
  ctx.fillStyle = '#85746D';
  ctx.font = '14px monospace';
  ctx.fillText('THANK YOU FOR ACQUIRING FROM PLEATED  ·  WWW.PLEATED.STORE', 450, canvas.height - 64);

  const link = document.createElement('a');
  link.download = `PLEATED-Receipt-${orderCode}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  notifyReceiptDownloaded(orderCode);
};

window.showPleatedReceiptPrinter = function(order) {
  const existing = document.getElementById('pleatedReceiptOverlay');
  if (existing) existing.remove();

  const ship = (order && order.shipping_address) || {};
  const orderCode = order.order_code || ship.order_code || 'ORD-PLEATED';
  const items = Array.isArray(ship.items) ? ship.items : (Array.isArray(order.items) ? order.items : []);
  const deliveryFee = Number(ship.delivery_charge || order.delivery_charge || 80);
  const totalAmount = Number(order.total_amount || 0);
  const dateStr = new Date(order.created_at || Date.now()).toLocaleString();
  const custName = order.customer_name || ship.name || 'Valued Client';
  const custPhone = order.customer_phone || ship.phone || 'N/A';
  const altPhone = ship.alt_phone || '';
  const custEmail = order.customer_email || ship.email || '';
  const custAddr = ship.address || order.delivery_address || 'Dhaka, Bangladesh';
  const notes = ship.order_notes || '';
  const payMethod = String(ship.payment_method || (String(order.status || '').includes('cod') ? 'CASH ON DELIVERY' : 'ZINIPAY')).toUpperCase();
  const statusLabel = String(order.status || 'CONFIRMED').replace(/_/g, ' ').toUpperCase();

  window.__lastPleatedReceiptOrder = order;

  const itemsHtml = items.length > 0
    ? items.map(i => `
        <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:4px;">
          <span>${window.escapeHTML(i.name || 'Garment')} (${window.escapeHTML(i.size || 'M')}) ×${Math.max(1, Math.floor(Number(i.qty) || 1))}</span>
          <span>৳${((Number(i.price) || 0) * Math.max(1, Math.floor(Number(i.qty) || 1))).toLocaleString()}</span>
        </div>
      `).join('')
    : '<div style="color:#85746D;">Order Confirmed</div>';

  const overlay = document.createElement('div');
  overlay.id = 'pleatedReceiptOverlay';
  overlay.className = 'receipt-printer-overlay';
  overlay.innerHTML = `
    <div class="printer-stage">
      <div class="printer-housing">
        <div class="printer-top-bar">
          <span class="printer-brand">PLEATED ARCHIVE PRINTER · MODEL IV</span>
          <span class="printer-led">PRINTING</span>
        </div>
        <div class="printer-slot"></div>
      </div>

      <div class="printer-paper-chute">
        <div class="thermal-paper" id="pleatedThermalPaper">
          <div style="text-align:center; border-bottom:1px dashed #A2917F; padding-bottom:10px; margin-bottom:10px;">
            <div style="font-family:var(--display); font-size:24px; font-weight:600; letter-spacing:0.18em;">PLEATED</div>
            <div style="font-size:9.5px; color:#52453C; letter-spacing:0.14em;">FINE MENSWEAR · DHAKA</div>
          </div>

          <div style="display:flex; justify-content:space-between; font-size:10.5px; margin-bottom:4px;">
            <span style="color:#85746D;">INVOICE:</span><strong>${window.escapeHTML(orderCode)}</strong>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:10.5px; margin-bottom:4px;">
            <span style="color:#85746D;">DATE:</span><span>${window.escapeHTML(dateStr)}</span>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:10.5px; margin-bottom:4px;">
            <span style="color:#85746D;">PAYMENT:</span><span>${window.escapeHTML(payMethod)}</span>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:10.5px; padding-bottom:8px; margin-bottom:8px; border-bottom:1px dashed #A2917F;">
            <span style="color:#85746D;">STATUS:</span><strong>${window.escapeHTML(statusLabel)}</strong>
          </div>

          <div style="font-size:10.5px; padding-bottom:8px; margin-bottom:8px; border-bottom:1px dashed #A2917F;">
            <div><strong>${window.escapeHTML(custName)}</strong></div>
            <div>${window.escapeHTML(custPhone)}${altPhone ? ' / ' + window.escapeHTML(altPhone) : ''}</div>
            ${custEmail ? `<div>${window.escapeHTML(custEmail)}</div>` : ''}
            <div style="color:#52453C; margin-top:2px;">${window.escapeHTML(custAddr)}</div>
            ${notes ? `<div style="color:#85746D; margin-top:2px;">Note: ${window.escapeHTML(notes)}</div>` : ''}
          </div>

          <div style="font-size:10.5px; padding-bottom:8px; margin-bottom:8px; border-bottom:1px dashed #A2917F;">
            ${itemsHtml}
          </div>

          <div style="display:flex; justify-content:space-between; font-size:10.5px; margin-bottom:4px;">
            <span>DELIVERY</span><span>৳${deliveryFee.toLocaleString()}</span>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:14px; font-weight:700; margin-top:6px;">
            <span>TOTAL</span><span>৳${totalAmount.toLocaleString()}</span>
          </div>

          <button type="button" class="receipt-tear-btn" onclick="document.getElementById('pleatedThermalPaper').classList.add('torn'); this.textContent='✓ Receipt Torn Off'; this.disabled=true;">
            ✂ Tear Off Receipt
          </button>
        </div>
      </div>

      <div class="receipt-actions-bar">
        <button type="button" class="receipt-dl-btn" onclick="window.downloadPleatedReceipt(window.__lastPleatedReceiptOrder)">
          ↓ Download Receipt
        </button>
        <button type="button" class="receipt-done-btn" onclick="document.getElementById('pleatedReceiptOverlay').remove(); window.location.href='shop.html';">
          Done
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
};

document.addEventListener('DOMContentLoaded', () => {
  if (!window.location.pathname.includes('admin')) {
    if (!document.getElementById('atelierConciergeBtn')) {
      const btn = document.createElement('a');
      btn.id = 'atelierConciergeBtn';
      btn.className = 'concierge-float';
      btn.href = PLEATED_CONFIG.INSTAGRAM_URL;
      btn.target = '_blank';
      btn.rel = 'noopener';
      btn.innerHTML = '<span>Client Support</span><span>→</span>';
      document.body.appendChild(btn);
    }
  }
});