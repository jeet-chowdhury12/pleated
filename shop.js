let liveShopProducts = [];
let liveShopCategories = ["All"];

// Modal Carousel & Touch State
let activeModalImages = [];
let activeModalIndex = 0;
let activeModalProduct = null;
let activeModalColorIndex = 0;
let modalTouchStartX = 0;
let modalTouchEndX = 0;
let selectedGarmentSize = "M"; // Default selection

document.addEventListener('DOMContentLoaded', () => {
  initLiveShop();
});

async function initLiveShop() {
  const productGrid = document.getElementById('productGrid') || document.getElementById('shopProductGrid');
  if (!productGrid) return;
  
  productGrid.innerHTML = '<div style="grid-column: 1/-1; text-align:center; padding: 40px; color: var(--ink-soft); font-family:var(--mono);">Accessing Curated Garment Vault...</div>';

  let deletedIds = [];
  try {
    deletedIds = JSON.parse(localStorage.getItem('pleated_deleted_product_ids') || '[]');
  } catch(e) {}
  if (window.PleatedVault) {
    const vaultDeleted = await window.PleatedVault.get('pleated_deleted_product_ids');
    if (Array.isArray(vaultDeleted)) {
      deletedIds = Array.from(new Set([...deletedIds, ...vaultDeleted]));
    }
  }

  function filterDeleted(list) {
    if (!Array.isArray(list)) return [];
    if (deletedIds.length === 0) return list;
    return list.filter(p => p && !deletedIds.includes(p.id) && !deletedIds.includes(p.code) && !deletedIds.includes(p.name));
  }

  let loadedSuccessfully = false;

  // 1. Try loading from Supabase Storage CDN (Instant, Always-Current Cloud Master)
  try {
    const sbRes = await fetch('https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/products.json?t=' + Date.now());
    if (sbRes.ok) {
      const sbProds = await sbRes.json();
      if (Array.isArray(sbProds) && sbProds.length > 0) {
        liveShopProducts = filterDeleted(sbProds);
        loadedSuccessfully = true;
        if (window.PleatedVault) {
          window.PleatedVault.set('pleated_cached_products', liveShopProducts);
        }
      }
    }
  } catch(e) {}

  // 2. Try loading from Backblaze B2 cloud storage
  if (!loadedSuccessfully) {
    try {
      const b2Res = await fetch('/api/b2-storage?action=get-products');
      if (b2Res.ok) {
        const b2Data = await b2Res.json();
        if (b2Data.products && Array.isArray(b2Data.products) && b2Data.products.length > 0) {
          liveShopProducts = filterDeleted(b2Data.products);
          loadedSuccessfully = true;
          if (window.PleatedVault) {
            window.PleatedVault.set('pleated_cached_products', liveShopProducts);
          }
        }
      }
    } catch (err) {
      console.info("Backblaze B2 cloud fetch notice:", err.message);
    }
  }

  // 3. Resilient Vault Fallback (IndexedDB / Local Vault / Curated Master)
  if (!loadedSuccessfully || liveShopProducts.length === 0) {
    let localProds = null;
    if (window.PleatedVault) {
      localProds = await window.PleatedVault.get('pleated_local_products');
    }
    if (!localProds || localProds.length === 0) {
      try { localProds = JSON.parse(localStorage.getItem('pleated_local_products') || 'null'); } catch(e) {}
    }

    let cachedProds = null;
    if (window.PleatedVault) {
      cachedProds = await window.PleatedVault.get('pleated_cached_products');
    }
    if (!cachedProds || cachedProds.length === 0) {
      try { cachedProds = JSON.parse(localStorage.getItem('pleated_cached_products') || 'null'); } catch(e) {}
    }

    if (localProds && localProds.length > 0) {
      liveShopProducts = filterDeleted(localProds);
    } else if (cachedProds && cachedProds.length > 0) {
      liveShopProducts = filterDeleted(cachedProds);
    } else if (window.DEFAULT_PLEATED_PRODUCTS && window.DEFAULT_PLEATED_PRODUCTS.length > 0) {
      liveShopProducts = filterDeleted(window.DEFAULT_PLEATED_PRODUCTS);
    }

    const uniqueCats = Array.from(new Set(liveShopProducts.map(p => p.category).filter(Boolean)));
    liveShopCategories = ["All", ...uniqueCats];
  }

  const filterBar = document.getElementById('shopFilterBar');
  if (filterBar) {
    filterBar.innerHTML = liveShopCategories.map(c => `
      <button class="filter-btn ${c === 'All' ? 'active' : ''}" onclick="filterProducts('${c}')">${c}</button>
    `).join('');
  }

let activeShopCategory = 'All';
const WISHLIST_STORAGE_KEY = 'pleated_wishlist_v1';

window.getWishlist = function() {
  try { return JSON.parse(localStorage.getItem(WISHLIST_STORAGE_KEY) || '[]'); }
  catch (e) { return []; }
};

window.updateWardrobeBadge = function() {
  const count = window.getWishlist().length;
  const el = document.getElementById('wardrobeCount');
  if (el) el.textContent = count;
};

window.toggleWishlist = function(productId, btnEl) {
  let list = window.getWishlist();
  const idx = list.indexOf(productId);
  if (idx !== -1) {
    list.splice(idx, 1);
  } else {
    list.push(productId);
  }
  localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(list));
  window.updateWardrobeBadge();
  if (btnEl) {
    const saved = list.includes(productId);
    btnEl.classList.toggle('saved', saved);
    btnEl.innerHTML = saved ? '♥' : '♡';
  }
  window.applyShopFilters();
};

window.applyShopFilters = function() {
  let items = [...liveShopProducts];

  if (activeShopCategory !== 'All') {
    items = items.filter(p => (p.category || '').toLowerCase() === activeShopCategory.toLowerCase());
  }

  const inStockOnly = document.getElementById('shopInStockOnly')?.checked;
  if (inStockOnly) {
    items = items.filter(p => {
      const hasColors = Array.isArray(p.colors) && p.colors.length > 0;
      const activeColor = hasColors ? (p.colors[cardColorIndexMap[p.id] || 0] || p.colors[0]) : null;
      const sizesList = (activeColor && Array.isArray(activeColor.sizes) && activeColor.sizes.length > 0)
        ? activeColor.sizes
        : (Array.isArray(p.sizes) && p.sizes.length > 0 ? p.sizes : ['S', 'M', 'L', 'XL']);
      return !sizesList.every(s => isSizeOutOfStock(p, activeColor, s));
    });
  }

  const sortVal = document.getElementById('shopSortSelect')?.value || 'newest';
  if (sortVal === 'price-asc') {
    items.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
  } else if (sortVal === 'price-desc') {
    items.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
  }

  displayProducts(items);
};

  window.updateWardrobeBadge();
  window.applyShopFilters();
}

window.filterProducts = function(category) {
  activeShopCategory = category;
  document.querySelectorAll('#shopFilterBar .filter-btn').forEach(btn => {
    if (btn.textContent === category) btn.classList.add('active');
    else btn.classList.remove('active');
  });
  window.applyShopFilters();
};

window.getUnavailableSizes = function(product) {
  if (!product) return [];
  if (Array.isArray(product.unavailable_sizes)) return product.unavailable_sizes;
  if (typeof product.unavailable_sizes === 'string' && product.unavailable_sizes.trim()) {
    try {
      const parsed = JSON.parse(product.unavailable_sizes);
      if (Array.isArray(parsed)) return parsed;
    } catch(e) {
      return product.unavailable_sizes.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    }
  }
  if (product.details) {
    if (typeof product.details === 'object' && Array.isArray(product.details.unavailable_sizes)) {
      return product.details.unavailable_sizes;
    }
    if (typeof product.details === 'string') {
      try {
        const parsed = JSON.parse(product.details);
        if (Array.isArray(parsed)) return parsed;
        if (parsed && Array.isArray(parsed.unavailable_sizes)) return parsed.unavailable_sizes;
      } catch(e) {
        if (product.details.includes('UNAVAILABLE:')) {
          const match = product.details.match(/UNAVAILABLE:([A-Z,]+)/i);
          if (match) return match[1].split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
        }
      }
    }
  }
  return [];
};

const cardImageIndexMap = {};

window.toggleBrioniFilterPanel = function() {
  const panel = document.getElementById('brioniFilterPanel');
  if (!panel) return;
  const isOpen = panel.style.display !== 'none';
  panel.style.display = isOpen ? 'none' : 'block';
};

window.setShopGridMode = function(mode) {
  const grid = document.getElementById('shopProductGrid');
  const multiBtn = document.getElementById('gridModeMultiBtn');
  const singleBtn = document.getElementById('gridModeSingleBtn');
  if (!grid) return;

  if (mode === 'single') {
    grid.classList.add('single-col');
    if (singleBtn) singleBtn.classList.add('active');
    if (multiBtn) multiBtn.classList.remove('active');
  } else {
    grid.classList.remove('single-col');
    if (multiBtn) multiBtn.classList.add('active');
    if (singleBtn) singleBtn.classList.remove('active');
  }
};

window.cardSetImage = function(productId, idx, total) {
  if (!total || total <= 1) return;
  const safeIdx = ((idx % total) + total) % total;
  cardImageIndexMap[productId] = safeIdx;

  const mediaEl = document.getElementById('cardMedia_' + productId);
  if (mediaEl) {
    mediaEl.querySelectorAll('img').forEach((img, i) => {
      img.style.opacity = (i === safeIdx) ? '1' : '0';
    });
  }
  const dotsEl = document.getElementById('cardDots_' + productId);
  if (dotsEl) {
    dotsEl.querySelectorAll('.brioni-dot').forEach((dot, i) => {
      dot.classList.toggle('active', i === safeIdx);
    });
  }
};

window.cardNextImage = function(productId, total) {
  const curr = cardImageIndexMap[productId] || 0;
  window.cardSetImage(productId, curr + 1, total);
};

window.cardPrevImage = function(productId, total) {
  const curr = cardImageIndexMap[productId] || 0;
  window.cardSetImage(productId, curr - 1, total);
};

const cardColorIndexMap = {};

function getEffectivePrice(price, discountPrice) {
  const p = Number(price) || 0;
  const d = Number(discountPrice) || 0;
  return (d > 0 && d < p) ? d : p;
}

function formatPriceHTML(price, discountPrice, showBadge = false) {
  const p = Number(price) || 0;
  const d = Number(discountPrice) || 0;
  if (d > 0 && d < p) {
    const pct = Math.round(((p - d) / p) * 100);
    return `<del class="price-strike">৳${p.toLocaleString()}</del><span class="price-sale">৳${d.toLocaleString()}</span>${showBadge ? `<span class="discount-pill">-${pct}%</span>` : ''}`;
  }
  return `<span>৳${p.toLocaleString()}</span>`;
}

function getSizeStock(item, activeColor, sz) {
  const map = (activeColor && activeColor.stock_by_size) || (item && item.stock_by_size) || null;
  if (map && map[sz] !== undefined && map[sz] !== null && map[sz] !== '') {
    return Number(map[sz]);
  }
  return null;
}

function isSizeOutOfStock(item, activeColor, sz) {
  const stock = getSizeStock(item, activeColor, sz);
  if (stock !== null && stock <= 0) return true;
  const itemUnavail = window.getUnavailableSizes(item);
  if (itemUnavail.includes(sz)) return true;
  if (activeColor && Array.isArray(activeColor.unavailable_sizes) && activeColor.unavailable_sizes.includes(sz)) {
    return true;
  }
  return false;
}

window.cardSelectColor = function(productId, colorIdx) {
  const p = liveShopProducts.find(item => item.id === productId);
  if (!p || !Array.isArray(p.colors) || !p.colors[colorIdx]) return;
  cardColorIndexMap[productId] = colorIdx;
  cardImageIndexMap[productId] = 0;

  const col = p.colors[colorIdx];
  const imgs = (Array.isArray(col.images) && col.images.length > 0) ? col.images : (p.images || [p.img || 'logo.JPEG']);

  const mediaEl = document.getElementById('cardMedia_' + productId);
  if (mediaEl) {
    mediaEl.querySelectorAll('img').forEach(el => el.remove());
    const imgMarkup = imgs.map((src, idx) => `
      <img src="${src}" alt="${p.name || 'Product'}" loading="lazy" decoding="async" width="400" height="500" style="opacity: ${idx === 0 ? '1' : '0'};" onerror="this.onerror=null; this.src='https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg';">
    `).join('');
    mediaEl.insertAdjacentHTML('afterbegin', imgMarkup);

    const prevBtn = mediaEl.querySelector('.brioni-card-prev');
    const nextBtn = mediaEl.querySelector('.brioni-card-next');
    if (prevBtn) prevBtn.setAttribute('onclick', `event.stopPropagation(); cardPrevImage('${productId}', ${imgs.length})`);
    if (nextBtn) nextBtn.setAttribute('onclick', `event.stopPropagation(); cardNextImage('${productId}', ${imgs.length})`);

    const tagEl = mediaEl.querySelector('.brioni-card-tag');
    if (tagEl) {
      const sizesList = (Array.isArray(col.sizes) && col.sizes.length > 0)
        ? col.sizes
        : (Array.isArray(p.sizes) && p.sizes.length > 0 ? p.sizes : ['S', 'M', 'L', 'XL']);
      const isAllOut = sizesList.every(s => isSizeOutOfStock(p, col, s));
      const effPrice = col.price || p.price;
      const effDiscount = col.discount_price !== undefined ? col.discount_price : p.discount_price;
      tagEl.textContent = isAllOut ? 'STOCK OUT' : ((Number(effDiscount) > 0 && Number(effDiscount) < Number(effPrice)) ? 'ARCHIVE OFFER' : 'NEW ARRIVAL');
      tagEl.classList.toggle('sold-out', isAllOut);
    }
  }

  const priceEl = document.getElementById('cardPrice_' + productId);
  if (priceEl) {
    priceEl.innerHTML = formatPriceHTML(col.price || p.price, col.discount_price !== undefined ? col.discount_price : p.discount_price);
  }

  const dotsEl = document.getElementById('cardDots_' + productId);
  if (dotsEl) {
    dotsEl.querySelectorAll('.brioni-dot').forEach((dot, i) => {
      dot.classList.toggle('active', i === colorIdx);
    });
  }
};

function displayProducts(items) {
  const productGrid = document.getElementById('productGrid') || document.getElementById('shopProductGrid');
  if (!productGrid) return;

  if (items.length === 0) {
    productGrid.innerHTML = '<div style="grid-column: 1/-1; text-align:center; padding: 48px 20px; color: var(--ink-soft); font-family:var(--mono);">No pieces match this selection in the archive.</div>';
    return;
  }

  productGrid.innerHTML = items.map(p => {
    const hasColors = Array.isArray(p.colors) && p.colors.length > 0;
    const activeColorIdx = cardColorIndexMap[p.id] || 0;
    const activeColor = hasColors ? (p.colors[activeColorIdx] || p.colors[0]) : null;

    const imgArray = (activeColor && Array.isArray(activeColor.images) && activeColor.images.length > 0)
      ? activeColor.images
      : (typeof window.parseProductImages === 'function' ? window.parseProductImages(p) : (p.images || [p.img || 'https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg']));

    const totalImgs = imgArray.length;
    cardImageIndexMap[p.id] = 0;

    let imgHTML = '';
    if (totalImgs > 0) {
      imgHTML = imgArray.map((src, idx) => `
        <img src="${src}" alt="${p.name || 'Product'}" loading="lazy" decoding="async" width="400" height="500" style="opacity: ${idx === 0 ? '1' : '0'};" onerror="this.onerror=null; this.src='https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg';">
      `).join('');
    } else {
      imgHTML = `<img src="https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg" alt="Pleated Archive" loading="lazy" decoding="async" width="400" height="500" style="opacity: 1;">`;
    }

    const sizesList = (activeColor && Array.isArray(activeColor.sizes) && activeColor.sizes.length > 0)
      ? activeColor.sizes
      : (Array.isArray(p.sizes) && p.sizes.length > 0 ? p.sizes : ['S', 'M', 'L', 'XL']);
    const isAllOut = sizesList.every(s => isSizeOutOfStock(p, activeColor, s));
    const isSaved = window.getWishlist().includes(p.id);

    const effPrice = activeColor && activeColor.price ? activeColor.price : p.price;
    const effDiscount = activeColor && activeColor.discount_price !== undefined ? activeColor.discount_price : p.discount_price;

    const arrowsHTML = totalImgs > 1 ? `
      <button type="button" class="brioni-card-arrow brioni-card-prev" onclick="event.stopPropagation(); cardPrevImage('${p.id}', ${totalImgs})" aria-label="Previous image">‹</button>
      <button type="button" class="brioni-card-arrow brioni-card-next" onclick="event.stopPropagation(); cardNextImage('${p.id}', ${totalImgs})" aria-label="Next image">›</button>
    ` : '';

    let dotsHTML = '';
    if (hasColors) {
      dotsHTML = `
        <div class="brioni-card-dots" id="cardDots_${p.id}">
          ${p.colors.map((c, ci) => `
            <button type="button" class="brioni-dot ${ci === activeColorIdx ? 'active' : ''}" style="background:${c.hex || '#4A352E'};" title="${c.name || 'Color'}" onclick="event.stopPropagation(); cardSelectColor('${p.id}', ${ci})" aria-label="Color ${c.name || ci + 1}"></button>
          `).join('')}
        </div>
      `;
    } else if (totalImgs > 1) {
      dotsHTML = `
        <div class="brioni-card-dots" id="cardDots_${p.id}">
          ${imgArray.map((_, i) => `
            <button type="button" class="brioni-dot ${i === 0 ? 'active' : ''}" onclick="event.stopPropagation(); cardSetImage('${p.id}', ${i}, ${totalImgs})" aria-label="Image ${i + 1}"></button>
          `).join('')}
        </div>
      `;
    } else {
      dotsHTML = `
        <div class="brioni-card-dots">
          <span class="brioni-dot active"></span>
        </div>
      `;
    }

    const badgeText = isAllOut ? 'STOCK OUT' : ((Number(effDiscount) > 0 && Number(effDiscount) < Number(effPrice)) ? 'ARCHIVE OFFER' : 'NEW ARRIVAL');

    return `
      <article class="brioni-card" onclick="openProductModal('${p.id}')">
        <div class="brioni-card-media" id="cardMedia_${p.id}">
          ${imgHTML}
          ${arrowsHTML}
          <button type="button" class="wishlist-heart-btn ${isSaved ? 'saved' : ''}" onclick="event.stopPropagation(); toggleWishlist('${p.id}', this)" title="Save to Private Wardrobe" aria-label="Save to Private Wardrobe">${isSaved ? '♥' : '♡'}</button>
          <span class="brioni-card-tag ${isAllOut ? 'sold-out' : ''}">${badgeText}</span>
        </div>
        <div class="brioni-card-info">
          <h3 class="brioni-card-title">${(window.escapeHTML ? window.escapeHTML(p.name || 'Untitled') : (p.name || 'Untitled'))}</h3>
          <div class="brioni-card-price" id="cardPrice_${p.id}">${formatPriceHTML(effPrice, effDiscount)}</div>
          ${dotsHTML}
        </div>
      </article>
    `;
  }).join('');

  startCardSlideshows();
}

function startCardSlideshows() {
  if (window.__pleatedCardSlideshowTimer) {
    clearInterval(window.__pleatedCardSlideshowTimer);
  }
  window.__pleatedCardSlideshowTimer = setInterval(() => {
    document.querySelectorAll('.brioni-card-media[id^="cardMedia_"]').forEach(mediaEl => {
      if (mediaEl.matches(':hover')) return;
      const imgs = mediaEl.querySelectorAll('img');
      if (imgs.length > 1) {
        const productId = mediaEl.id.replace('cardMedia_', '');
        window.cardNextImage(productId, imgs.length);
      }
    });
  }, 3800);
}

// 2. MODAL IMAGE VIEWER & SWIPER ENGINE (Classic Clean UI)
function updateModalImageDisplay() {
  const modalImg = document.getElementById('pdModalImg');
  const dotsContainer = document.getElementById('pdModalDots');
  const thumbsContainer = document.getElementById('pdModalThumbs');
  const prevBtn = document.getElementById('pdModalPrevBtn');
  const nextBtn = document.getElementById('pdModalNextBtn');

  if (!modalImg || activeModalImages.length === 0) return;

  const currentSrc = activeModalImages[activeModalIndex] || activeModalImages[0];
  modalImg.src = currentSrc;

  // Toggle prev/next buttons visibility based on image count
  const hasMultiple = activeModalImages.length > 1;
  if (prevBtn) prevBtn.style.display = hasMultiple ? 'flex' : 'none';
  if (nextBtn) nextBtn.style.display = hasMultiple ? 'flex' : 'none';

  // Render navigation dots
  if (dotsContainer) {
    if (hasMultiple) {
      dotsContainer.style.display = 'flex';
      dotsContainer.innerHTML = activeModalImages.map((_, i) => `
        <span class="swiper-dot ${i === activeModalIndex ? 'active' : ''}" 
              onclick="event.stopPropagation(); setModalImageIndex(${i})" 
              aria-label="View image ${i + 1}"></span>
      `).join('');
    } else {
      dotsContainer.style.display = 'none';
    }
  }

  // Render thumbnail strip
  if (thumbsContainer) {
    if (hasMultiple) {
      thumbsContainer.style.display = 'flex';
      thumbsContainer.innerHTML = activeModalImages.map((src, i) => `
        <img src="${src}" class="swiper-thumb ${i === activeModalIndex ? 'active' : ''}" 
             onclick="event.stopPropagation(); setModalImageIndex(${i})" 
             alt="Thumbnail ${i + 1}"
             onerror="this.onerror=null; this.src='https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg';">
      `).join('');
    } else {
      thumbsContainer.style.display = 'none';
    }
  }

  // Update Lightbox image if active
  const lbImg = document.getElementById('lightboxImg');
  if (lbImg) lbImg.src = currentSrc;
  const lbPrev = document.getElementById('lbPrevBtn');
  const lbNext = document.getElementById('lbNextBtn');
  if (lbPrev) lbPrev.style.display = hasMultiple ? 'flex' : 'none';
  if (lbNext) lbNext.style.display = hasMultiple ? 'flex' : 'none';
}

window.modalNextImage = function() {
  if (activeModalImages.length <= 1) return;
  activeModalIndex = (activeModalIndex + 1) % activeModalImages.length;
  updateModalImageDisplay();
};

window.modalPrevImage = function() {
  if (activeModalImages.length <= 1) return;
  activeModalIndex = (activeModalIndex - 1 + activeModalImages.length) % activeModalImages.length;
  updateModalImageDisplay();
};

window.setModalImageIndex = function(index) {
  activeModalIndex = index;
  updateModalImageDisplay();
};

// Fullscreen Modal Injection & Engine
window.openProductModal = function(id) {
  const item = liveShopProducts.find(p => p.id === id);
  if (!item) return;

  const unavailableSizes = window.getUnavailableSizes(item);
  const allSizes = ['S', 'M', 'L', 'XL'];
  const availableSizes = allSizes.filter(s => !unavailableSizes.includes(s));
  const isSoldOut = availableSizes.length === 0;

  if (availableSizes.includes("M")) {
    selectedGarmentSize = "M";
  } else if (availableSizes.length > 0) {
    selectedGarmentSize = availableSizes[0];
  } else {
    selectedGarmentSize = null;
  }

  if (!document.getElementById('productDetailOverlay')) {
    const modalHTML = `
      <div id="productDetailOverlay" class="product-modal-backdrop">
        <div class="product-modal-dialog">
          <button onclick="closeProductModal()" class="product-modal-close" aria-label="Close modal">✕</button>
          
          <!-- Image Swiper Area (Classic Clean UI) -->
          <div class="product-modal-visual-pane">
            <div id="pdModalSwiper" class="product-modal-swiper" onclick="openFullscreenLightbox()" title="Click to view fullscreen">
              <img id="pdModalImg" src="" alt="Garment Visual" onerror="this.onerror=null; this.src='https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg';">
              <button type="button" id="pdModalPrevBtn" onclick="event.stopPropagation(); modalPrevImage()" class="swiper-nav swiper-nav-prev" aria-label="Previous image">‹</button>
              <button type="button" id="pdModalNextBtn" onclick="event.stopPropagation(); modalNextImage()" class="swiper-nav swiper-nav-next" aria-label="Next image">›</button>
              <div class="tap-fullscreen-hint" onclick="event.stopPropagation(); openFullscreenLightbox()">Tap for Fullscreen ⤢</div>
            </div>
            <!-- Pagination Dots -->
            <div id="pdModalDots" class="swiper-dots-container"></div>
            <!-- Thumbnails Strip -->
            <div id="pdModalThumbs" class="swiper-thumbs-container"></div>
          </div>
          
          <!-- Garment Info & Sizing Pane -->
          <div class="product-modal-info-pane">
            <div id="pdModalCat" class="product-modal-cat"></div>
            <h2 id="pdModalName" class="product-modal-title"></h2>
            <div class="product-modal-pricing-row">
              <span id="pdModalPrice" class="product-modal-price"></span>
              <span id="pdModalCode" class="product-modal-code"></span>
            </div>

            <!-- ECOMMERCE 3: COLOR SWATCH SELECTOR -->
            <div class="color-swatch-section" id="pdModalColorSection" style="display:none;">
              <div class="color-swatch-label">Color: <strong id="pdModalColorName" style="color:var(--espresso);"></strong></div>
              <div class="color-swatch-row" id="pdModalColorsRow"></div>
            </div>

            <!-- Size Selector Pills -->
            <div class="size-picker-section" id="pdModalSizeSection">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; gap:8px; flex-wrap:wrap;">
                <div class="size-picker-label" style="margin-bottom:0;">Select Tailored Size:</div>
                <div style="display:flex; align-items:center; gap:10px;">
                  <span id="pdModalSizeNote" style="font-size:10px; color:var(--rust); font-family:var(--mono); font-weight:600;"></span>
                  <button type="button" onclick="openSizeGuideModal()" class="size-guide-trigger">Size Guide</button>
                </div>
              </div>
              <div class="size-pills-row" id="pdModalSizesRow">
                <!-- Dynamically injected sizes with cross options -->
              </div>
            </div>
            
            <!-- Description with Expandable Plus Button -->
            <div class="product-modal-desc-wrap">
              <div class="desc-header-row">
                <span class="desc-heading">Garment Story &amp; Specs</span>
                <button type="button" id="pdDescToggleBtn" onclick="toggleModalDescription()" class="desc-toggle-btn" aria-label="Expand story">+</button>
              </div>
              <p id="pdModalDesc" class="product-modal-desc collapsed"></p>
            </div>

            <!-- Fabric Care & Authenticity Provenance -->
            <details class="atelier-accordion">
              <summary><span>Fabric Care &amp; Provenance</span><span>+</span></summary>
              <div class="atelier-accordion-body">
                <strong>Atelier Standard:</strong> Heavyweight combed knit &amp; archival construction.<br>
                <strong>Care:</strong> Wash cold, gently &amp; inside-out. Lay flat to dry in shade. Do not wring or tumble dry to preserve ribbed collar &amp; cuff tension.
              </div>
            </details>

            <!-- Exchange & Delivery Policy -->
            <details class="atelier-accordion" style="margin-bottom:18px;">
              <summary><span>Delivery &amp; Exchange Policy</span><span>+</span></summary>
              <div class="atelier-accordion-body">
                <strong>Dhaka Dispatch:</strong> 24–48 hours (৳80) · <strong>Nationwide:</strong> 3–5 business days (৳120).<br>
                <strong>Exchanges:</strong> Accepted at delivery in presence of courier for size or defect adjustments, subject to archive availability.
              </div>
            </details>
            
            <button id="pdModalAddBtn" class="btn-stamp modal-cta-btn">Add to Cart</button>
            <a href="https://www.instagram.com/pleated.bangladesh?dmpr=MTBtOTFudngwZ2VzaQ==" target="_blank" rel="noopener" style="display:block; text-align:center; margin-top:10px; font-family:var(--mono); font-size:10.5px; letter-spacing:0.14em; text-transform:uppercase; color:var(--stone); text-decoration:underline;">
              Atelier Concierge Inquiry →
            </a>
          </div>
        </div>
      </div>

      <!-- Lightbox for Tap-to-Zoom Fullscreen -->
      <div id="fullscreenLightbox" class="fullscreen-lightbox" onclick="closeFullscreenLightbox(event)">
        <button type="button" class="lightbox-close" onclick="closeFullscreenLightbox(event)" aria-label="Close fullscreen">✕</button>
        <button type="button" id="lbPrevBtn" class="lightbox-nav lightbox-prev" onclick="event.stopPropagation(); modalPrevImage()" aria-label="Previous image">‹</button>
        <img id="lightboxImg" src="" alt="Fullscreen asset" onclick="event.stopPropagation()">
        <button type="button" id="lbNextBtn" class="lightbox-nav lightbox-next" onclick="event.stopPropagation(); modalNextImage()" aria-label="Next image">›</button>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHTML);

    const swiperEl = document.getElementById('pdModalSwiper');
    if (swiperEl) {
      swiperEl.addEventListener('touchstart', (e) => {
        modalTouchStartX = e.changedTouches[0].screenX;
      }, { passive: true });

      swiperEl.addEventListener('touchend', (e) => {
        modalTouchEndX = e.changedTouches[0].screenX;
        const diff = modalTouchEndX - modalTouchStartX;
        if (diff < -40) {
          window.modalNextImage(); // Swiped left -> next
        } else if (diff > 40) {
          window.modalPrevImage(); // Swiped right -> prev
        }
      }, { passive: true });
    }

    const lbEl = document.getElementById('fullscreenLightbox');
    if (lbEl) {
      let lbTouchStartX = 0;
      let lbTouchEndX = 0;
      lbEl.addEventListener('touchstart', (e) => {
        lbTouchStartX = e.changedTouches[0].screenX;
      }, { passive: true });

      lbEl.addEventListener('touchend', (e) => {
        lbTouchEndX = e.changedTouches[0].screenX;
        const diff = lbTouchEndX - lbTouchStartX;
        if (diff < -40) {
          window.modalNextImage(); // Swiped left -> next
        } else if (diff > 40) {
          window.modalPrevImage(); // Swiped right -> prev
        }
      }, { passive: true });
    }

    document.addEventListener('keydown', (e) => {
      const lb = document.getElementById('fullscreenLightbox');
      if (lb && lb.classList.contains('active')) {
        if (e.key === 'Escape') {
          closeFullscreenLightbox();
        } else if (e.key === 'ArrowRight') {
          modalNextImage();
        } else if (e.key === 'ArrowLeft') {
          modalPrevImage();
        }
      }
    });
  }

  // Parse images for Click Stack
  activeModalImages = typeof window.parseProductImages === 'function' ? window.parseProductImages(item) : (item.images || [item.img || 'https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg']);
  if (!activeModalImages || activeModalImages.length === 0) activeModalImages = ['https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg'];
  activeModalIndex = 0;

  activeModalProduct = item;
  activeModalColorIndex = cardColorIndexMap[item.id] || 0;

  document.getElementById('pdModalCat').textContent = `${item.category || 'Archival Series'}`;
  document.getElementById('pdModalName').textContent = item.name || 'Untitled';
  document.getElementById('pdModalCode').textContent = `CODE: ${item.code || 'N/A'}`;
  
  const descEl = document.getElementById('pdModalDesc');
  descEl.textContent = item.description || 'Size & fit. -\n• Regular fit\n• Long sleeves\n• Ribbed hem and cuffs\n• 380 GSM\n\nDetails & Care. -\nKnitted texture crafted from 80% Acrylic and 20% Nylon.\n\nDelivery and Returns. -\nReturns on exchanges are accepted only at the time of delivery in the presence of the delivery personnel and only for defective products or size related issues.';
  descEl.classList.add('collapsed');
  document.getElementById('pdDescToggleBtn').textContent = '+';

  renderModalVariantState();

  const overlay = document.getElementById('productDetailOverlay');
  overlay.style.display = 'flex';
  document.body.style.overflow = 'hidden';
  setTimeout(() => { overlay.classList.add('active'); }, 10);
};

window.selectModalColor = function(colorIdx) {
  activeModalColorIndex = colorIdx;
  renderModalVariantState();
};

function renderModalVariantState() {
  const item = activeModalProduct;
  if (!item) return;

  const hasColors = Array.isArray(item.colors) && item.colors.length > 0;
  const activeColor = hasColors ? (item.colors[activeModalColorIndex] || item.colors[0]) : null;

  // Render Color Swatch Circles (Ecommerce 3)
  const colorSection = document.getElementById('pdModalColorSection');
  const colorNameEl = document.getElementById('pdModalColorName');
  const colorsRow = document.getElementById('pdModalColorsRow');
  if (colorSection && colorsRow) {
    if (hasColors) {
      colorSection.style.display = 'block';
      if (colorNameEl) colorNameEl.textContent = activeColor.name || 'Standard';
      colorsRow.innerHTML = item.colors.map((c, idx) => `
        <button type="button"
          class="color-swatch-circle ${idx === activeModalColorIndex ? 'active' : ''}"
          style="background:${c.hex || '#4A352E'};"
          title="${c.name || 'Color'}"
          aria-label="Select color ${c.name || idx + 1}"
          onclick="selectModalColor(${idx})"></button>
      `).join('');
    } else {
      colorSection.style.display = 'none';
    }
  }

  // Update Gallery Images
  activeModalImages = (activeColor && Array.isArray(activeColor.images) && activeColor.images.length > 0)
    ? activeColor.images
    : (typeof window.parseProductImages === 'function' ? window.parseProductImages(item) : (item.images || [item.img || 'https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg']));
  if (!activeModalImages || activeModalImages.length === 0) {
    activeModalImages = ['https://occlbnyyhnrslteklqgm.supabase.co/storage/v1/object/public/pleated-assets/logo.jpg'];
  }
  activeModalIndex = 0;
  updateModalImageDisplay();

  // Update Price & Discount
  const basePrice = activeColor && activeColor.price ? activeColor.price : item.price;
  const discPrice = activeColor && activeColor.discount_price !== undefined ? activeColor.discount_price : item.discount_price;
  const effectivePrice = getEffectivePrice(basePrice, discPrice);
  const priceEl = document.getElementById('pdModalPrice');
  if (priceEl) priceEl.innerHTML = formatPriceHTML(basePrice, discPrice, true);

  // Update Sizes & Availability (respecting stock_by_size & unavailable_sizes)
  const allSizes = (activeColor && Array.isArray(activeColor.sizes) && activeColor.sizes.length > 0)
    ? activeColor.sizes
    : (Array.isArray(item.sizes) && item.sizes.length > 0 ? item.sizes : ['S', 'M', 'L', 'XL']);
  const availableSizes = allSizes.filter(s => !isSizeOutOfStock(item, activeColor, s));
  const unavailableSizes = allSizes.filter(s => isSizeOutOfStock(item, activeColor, s));
  const isSoldOut = availableSizes.length === 0;

  if (!availableSizes.includes(selectedGarmentSize)) {
    selectedGarmentSize = availableSizes.includes('M') ? 'M' : (availableSizes[0] || null);
  }

  const sizesRow = document.getElementById('pdModalSizesRow');
  const sizeNote = document.getElementById('pdModalSizeNote');
  if (sizesRow) {
    sizesRow.innerHTML = allSizes.map(sz => {
      const isOut = isSizeOutOfStock(item, activeColor, sz);
      if (isOut) {
        return `
          <button type="button" class="size-pill unavailable crossed-out" disabled title="Size ${sz} is out of stock" aria-label="Size ${sz} out of stock">
            <span class="size-strike">${sz}</span>
            <span class="size-out-badge">✕</span>
          </button>
        `;
      } else {
        const isActive = (sz === selectedGarmentSize);
        return `
          <button type="button" class="size-pill ${isActive ? 'active' : ''}" onclick="selectModalSize(this, '${sz}')">${sz}</button>
        `;
      }
    }).join('');
  }

  if (sizeNote) {
    const selStock = selectedGarmentSize ? getSizeStock(item, activeColor, selectedGarmentSize) : null;
    if (isSoldOut) {
      sizeNote.textContent = `Stock Out`;
    } else if (selStock !== null && selStock > 0 && selStock <= 10) {
      sizeNote.textContent = `Only ${selStock} left in ${selectedGarmentSize}`;
    } else if (unavailableSizes.length > 0) {
      sizeNote.textContent = `${unavailableSizes.join(', ')} out of stock`;
    } else {
      sizeNote.textContent = '';
    }
  }

  const addBtn = document.getElementById('pdModalAddBtn');
  if (addBtn) {
    const itemTitle = activeColor ? `${item.name} — ${activeColor.name}` : item.name;
    if (!isSoldOut && selectedGarmentSize) {
      addBtn.disabled = false;
      addBtn.style.opacity = '1';
      addBtn.style.cursor = 'pointer';
      addBtn.textContent = `Add to Cart — Size ${selectedGarmentSize} (৳${effectivePrice.toLocaleString()})`;
      addBtn.onclick = () => {
        closeProductModal();
        window.addToSlipWithSize(itemTitle, effectivePrice, item.code, selectedGarmentSize);
      };
    } else {
      addBtn.disabled = true;
      addBtn.style.opacity = '0.5';
      addBtn.style.cursor = 'not-allowed';
      addBtn.textContent = 'Stock Out';
      addBtn.onclick = null;
    }
  }
}

window.closeProductModal = function() {
  const overlay = document.getElementById('productDetailOverlay');
  if (overlay) {
    overlay.classList.remove('active');
    document.body.style.overflow = '';
    setTimeout(() => { overlay.style.display = 'none'; }, 280);
  }
};

window.selectModalSize = function(buttonEl, size) {
  if (buttonEl.classList.contains('unavailable') || buttonEl.disabled) return;
  selectedGarmentSize = size;
  document.querySelectorAll('#pdModalSizesRow .size-pill').forEach(btn => btn.classList.remove('active'));
  buttonEl.classList.add('active');
  const addBtn = document.getElementById('pdModalAddBtn');
  if (addBtn && activeModalProduct) {
    const hasColors = Array.isArray(activeModalProduct.colors) && activeModalProduct.colors.length > 0;
    const activeColor = hasColors ? (activeModalProduct.colors[activeModalColorIndex] || activeModalProduct.colors[0]) : null;
    const effPrice = getEffectivePrice(
      activeColor && activeColor.price ? activeColor.price : activeModalProduct.price,
      activeColor && activeColor.discount_price !== undefined ? activeColor.discount_price : activeModalProduct.discount_price
    );
    addBtn.textContent = `Add to Cart — Size ${selectedGarmentSize} (৳${effPrice.toLocaleString()})`;
    const sizeNote = document.getElementById('pdModalSizeNote');
    if (sizeNote) {
      const selStock = getSizeStock(activeModalProduct, activeColor, size);
      if (selStock !== null && selStock > 0 && selStock <= 10) {
        sizeNote.textContent = `Only ${selStock} left in ${size}`;
      } else {
        sizeNote.textContent = '';
      }
    }
  }
};

window.toggleModalDescription = function() {
  const descEl = document.getElementById('pdModalDesc');
  const toggleBtn = document.getElementById('pdDescToggleBtn');
  if (!descEl || !toggleBtn) return;
  
  const isCollapsed = descEl.classList.contains('collapsed');
  if (isCollapsed) {
    descEl.classList.remove('collapsed');
    toggleBtn.textContent = '−';
  } else {
    descEl.classList.add('collapsed');
    toggleBtn.textContent = '+';
  }
};

window.setModalImageIndex = function(index) {
  activeModalIndex = index;
  updateModalImageDisplay();
};

window.openFullscreenLightbox = function() {
  const lb = document.getElementById('fullscreenLightbox');
  const img = document.getElementById('lightboxImg');
  if (!lb || !img) return;

  const currentSrc = (activeModalImages && activeModalImages[activeModalIndex]) 
    ? activeModalImages[activeModalIndex] 
    : (document.getElementById('pdModalImg')?.src || '');

  if (currentSrc) {
    img.src = currentSrc;
    lb.style.display = 'flex';
    requestAnimationFrame(() => {
      lb.classList.add('active');
    });

    const hasMultiple = activeModalImages && activeModalImages.length > 1;
    const lbPrev = document.getElementById('lbPrevBtn');
    const lbNext = document.getElementById('lbNextBtn');
    if (lbPrev) lbPrev.style.display = hasMultiple ? 'flex' : 'none';
    if (lbNext) lbNext.style.display = hasMultiple ? 'flex' : 'none';

    document.body.style.overflow = 'hidden';
  }
};

window.closeFullscreenLightbox = function(e) {
  if (e && e.target && (e.target.id === 'lightboxImg' || e.target.classList.contains('lightbox-nav'))) {
    return;
  }
  const lb = document.getElementById('fullscreenLightbox');
  if (lb) {
    lb.classList.remove('active');
    setTimeout(() => {
      lb.style.display = 'none';
    }, 280);
    if (!document.getElementById('productDetailOverlay')?.classList.contains('active')) {
      document.body.style.overflow = '';
    }
  }
};

// 4. SIZE GUIDE & MEASUREMENT CHART MODAL
window.openSizeGuideModal = function() {
  if (!document.getElementById('sizeGuideOverlay')) {
    const html = `
      <div id="sizeGuideOverlay" class="product-modal-backdrop" style="z-index: 6500;" onclick="closeSizeGuideModal(event)">
        <div style="background:var(--ivory); border:1px solid var(--camel); width:100%; max-width:540px; padding:28px; position:relative; box-shadow:0 24px 60px rgba(0,0,0,0.35);" onclick="event.stopPropagation()">
          <button type="button" class="product-modal-close" onclick="closeSizeGuideModal(event)" aria-label="Close size guide">✕</button>
          <div class="eyebrow" style="margin-bottom:6px;">Tailoring Measurements</div>
          <h3 style="font-family:var(--display); font-size:28px; font-weight:600; margin:0 0 8px; color:var(--espresso);">Garment Size Guide</h3>
          <p style="font-size:12.5px; color:var(--stone); margin:0 0 14px; line-height:1.6;">
            Measured flat in inches (with ±0.5" natural knit tolerance). Relaxed heritage drape.
          </p>
          <table class="size-guide-table">
            <thead>
              <tr>
                <th>Size</th>
                <th>Chest (in)</th>
                <th>Length (in)</th>
                <th>Shoulder (in)</th>
              </tr>
            </thead>
            <tbody>
              <tr><td><strong>S</strong></td><td>40"</td><td>26.5"</td><td>17.5"</td></tr>
              <tr><td><strong>M</strong></td><td>42"</td><td>27.5"</td><td>18.5"</td></tr>
              <tr><td><strong>L</strong></td><td>44"</td><td>28.5"</td><td>19.5"</td></tr>
              <tr><td><strong>XL</strong></td><td>46"</td><td>29.5"</td><td>20.5"</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
  }
  const el = document.getElementById('sizeGuideOverlay');
  el.style.display = 'flex';
  setTimeout(() => el.classList.add('active'), 10);
};

window.closeSizeGuideModal = function(e) {
  if (e && e.target && e.target.closest && !e.target.closest('.product-modal-close') && e.target.id !== 'sizeGuideOverlay') return;
  const el = document.getElementById('sizeGuideOverlay');
  if (el) {
    el.classList.remove('active');
    setTimeout(() => { el.style.display = 'none'; }, 250);
  }
};

// 5. PRIVATE WARDROBE / SAVED WISHLIST MODAL
window.openWardrobeModal = function() {
  if (!document.getElementById('wardrobeOverlay')) {
    const html = `
      <div id="wardrobeOverlay" class="product-modal-backdrop" style="z-index: 6000;" onclick="closeWardrobeModal(event)">
        <div style="background:var(--ivory); border:1px solid var(--camel); width:100%; max-width:620px; max-height:86dvh; overflow-y:auto; padding:28px; position:relative; box-shadow:0 24px 60px rgba(0,0,0,0.35);" onclick="event.stopPropagation()">
          <button type="button" class="product-modal-close" onclick="closeWardrobeModal(event)" aria-label="Close wardrobe">✕</button>
          <div class="eyebrow" style="margin-bottom:6px;">Private Wardrobe</div>
          <h3 style="font-family:var(--display); font-size:28px; font-weight:600; margin:0 0 16px; color:var(--espresso);">Saved Pieces</h3>
          <div id="wardrobeListBody"></div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
  }

  const savedIds = window.getWishlist();
  const savedItems = liveShopProducts.filter(p => savedIds.includes(p.id));
  const body = document.getElementById('wardrobeListBody');
  if (body) {
    if (savedItems.length === 0) {
      body.innerHTML = `<p style="font-family:var(--mono); font-size:12.5px; color:var(--stone); padding:24px 0; text-align:center;">Your Private Wardrobe is empty. Tap ♡ on any piece to save it here.</p>`;
    } else {
      body.innerHTML = savedItems.map(p => {
        const imgs = typeof window.parseProductImages === 'function' ? window.parseProductImages(p) : [p.img || 'archive-snapshot.svg'];
        return `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:14px; padding:12px 0; border-bottom:1px solid var(--line);">
            <div style="display:flex; align-items:center; gap:12px; cursor:pointer;" onclick="closeWardrobeModal(); openProductModal('${p.id}')">
              <img src="${imgs[0] || 'archive-snapshot.svg'}" alt="${p.name}" style="width:56px; height:70px; object-fit:cover; border:1px solid var(--line);">
              <div>
                <div style="font-family:var(--display); font-size:18px; font-weight:600; color:var(--espresso);">${p.name}</div>
                <div style="font-family:var(--mono); font-size:12px; color:var(--walnut);">৳${Number(p.price || 0).toLocaleString()} · ${p.code}</div>
              </div>
            </div>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn-stamp" style="padding:8px 14px; font-size:10px;" onclick="closeWardrobeModal(); openProductModal('${p.id}')">Select Size</button>
              <button type="button" class="filter-btn" style="border:1px solid var(--line-strong); padding:8px 10px;" onclick="toggleWishlist('${p.id}'); openWardrobeModal();">✕</button>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  const el = document.getElementById('wardrobeOverlay');
  el.style.display = 'flex';
  setTimeout(() => el.classList.add('active'), 10);
};

window.closeWardrobeModal = function(e) {
  if (e && e.target && e.target.closest && !e.target.closest('.product-modal-close') && e.target.id !== 'wardrobeOverlay') return;
  const el = document.getElementById('wardrobeOverlay');
  if (el) {
    el.classList.remove('active');
    setTimeout(() => { el.style.display = 'none'; }, 250);
  }
};
