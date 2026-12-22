/**
 * RestroGo v2 — Customer Menu & Ordering JS
 * Handles: theme application, menu rendering, cart, checkout
 */

document.addEventListener("DOMContentLoaded", () => {

  /* ── INIT TENANT ── */
  const cfg = TenantEngine.init();

  // Demo ribbon
  if (cfg._isDemo) {
    const ribbon = document.createElement("div");
    ribbon.className = "demo-ribbon";
    ribbon.innerHTML = `
      <span>🎭 Demo Mode — <strong>${cfg.businessName}</strong></span>
      <a href="index.html#demos">← Back to all demos</a>
    `;
    document.body.prepend(ribbon);
    document.body.classList.add("has-demo-ribbon");
  }

  // Page title
  document.title = `${cfg.businessName || "Restaurant"} — Order Online`;

  /* ── POPULATE HEADER ── */
  function updateMenuHeader(c) {
    if (c.businessName) {
      document.title = `${c.businessName} — Order Online`;
      const nameNav = document.getElementById("businessNameNav");
      const heroName = document.getElementById("heroBusinessName");
      if (nameNav) nameNav.textContent = c.businessName;
      if (heroName) heroName.textContent = c.businessName;
    }
    const logoIcon = document.getElementById("logoIcon");
    if (logoIcon) {
      if (c.logoUrl) {
        logoIcon.innerHTML = `<img src="${c.logoUrl}" alt="Logo" style="width:28px;height:28px;border-radius:6px;object-fit:cover;vertical-align:middle"/>`;
      } else if (c.logo) {
        logoIcon.textContent = c.logo;
      }
    }
    if (c.tagline) {
      const heroTag = document.getElementById("heroTagline");
      if (heroTag) heroTag.textContent = c.tagline;
    }
    if (c.hours) {
      const heroHours = document.getElementById("heroHours");
      if (heroHours) heroHours.textContent = `⏰ ${c.hours}`;
    }
    if (c.address) {
      const heroAddr = document.getElementById("heroAddress");
      if (heroAddr) heroAddr.textContent = `📍 ${c.address}`;
    }
    if (c.heroImage) {
      const heroImg = document.getElementById("heroImg");
      if (heroImg) {
        heroImg.src = c.heroImage;
        heroImg.alt = c.businessName || "Restaurant hero";
      }
    }
  }

  function renderPromoBanners(c) {
    const bannerWrap = document.getElementById("promoBanners");
    if (!bannerWrap) return;
    const list = c.banners || [];
    bannerWrap.innerHTML = "";
    if (!list.length) {
      bannerWrap.style.display = "none";
      return;
    }
    bannerWrap.style.display = "";
    list.forEach(b => {
      bannerWrap.innerHTML += `
        <div class="promo-banner" style="background:${b.bg || "var(--primary)"}">
          <div class="promo-banner-text">
            <h3>${sanitize(b.title)}</h3>
            <p>${sanitize(b.subtitle)}</p>
          </div>
          <div class="promo-banner-cta">${sanitize(b.cta || "Order")}</div>
        </div>`;
    });
  }

  updateMenuHeader(cfg);
  renderPromoBanners(cfg);

  // For real tenants, listen for live profile & branding updates
  if (!cfg._isDemo && cfg.tenantId && window.isFirebaseReady && window.isFirebaseReady()) {
    try {
      const db = firebase.database();

      // Check if site is active
      db.ref(`tenants/${cfg.tenantId}/siteStatus`).get().then(snap => {
        const site = snap.val();
        if (site && site.websiteEnabled === false) {
          document.getElementById("heroBusinessName").textContent = "Restaurant Offline";
          document.getElementById("menuSkeleton").style.display = "none";
          document.getElementById("menuBody").innerHTML = `
            <div class="empty-state" style="padding:80px 24px">
              <div class="empty-icon">🔒</div>
              <h3>Restaurant Currently Offline</h3>
              <p>This restaurant's online ordering is temporarily unavailable.</p>
            </div>`;
          return;
        }
      }).catch(() => {});

      // Listen to profile and config SEPARATELY (not root tenants node)
      db.ref(`tenants/${cfg.tenantId}/profile`).on("value", (snap) => {
        const profile = snap.val();
        if (!profile) return;
        const merged = TenantEngine.updateConfig({
          ...TenantEngine.getConfig(),
          businessName: profile.businessName,
          tagline:      profile.tagline,
          address:      profile.address,
          hours:        profile.hours,
          heroImage:    profile.heroImage || TenantEngine.getConfig()?.heroImage,
          logoUrl:      profile.logoUrl   || TenantEngine.getConfig()?.logoUrl,
          logo:         profile.logo      || TenantEngine.getConfig()?.logo,
          tenantId:     cfg.tenantId,
          _isDemo:      false,
          _loading:     false
        });
        _menuCfg = merged;
        updateMenuHeader(merged);
        renderPromoBanners(merged);
        if (MenuState.menu.length) {
          buildCategoryTabs(merged);
          renderMenu(merged, document.getElementById("menuSearch")?.value.trim() || "", MenuState.activeCategory);
        }
      });

      db.ref(`tenants/${cfg.tenantId}/config`).on("value", (snap) => {
        const config = snap.val();
        if (!config) return;
        const merged = TenantEngine.updateConfig({
          ...TenantEngine.getConfig(),
          primaryColor:   config.primaryColor,
          bgColor:        config.bgColor,
          cardColor:      config.cardColor,
          textColor:      config.textColor,
          secondaryColor: config.secondaryColor,
          accentColor:    config.accentColor,
          mutedColor:     config.mutedColor,
          fontHeading:    config.fontHeading,
          fontBody:       config.fontBody,
          heroImage:      config.heroImage || TenantEngine.getConfig()?.heroImage,
          logoUrl:        config.logoUrl   || TenantEngine.getConfig()?.logoUrl,
          logo:           config.logo      || TenantEngine.getConfig()?.logo,
          categories:     config.categories,
          currencySymbol: config.currencySymbol || "₹",
          banners:        config.banners,
          tenantId:       cfg.tenantId,
          _isDemo:        false,
          _loading:       false
        });
        _menuCfg = merged;
        TenantEngine.applyTheme(merged);
        TenantEngine.loadFonts(merged);
        updateMenuHeader(merged);
        renderPromoBanners(merged);
        if (MenuState.menu.length) {
          buildCategoryTabs(merged);
          renderMenu(merged, document.getElementById("menuSearch")?.value.trim() || "", MenuState.activeCategory);
        }
      });

    } catch (e) {
      console.warn("Tenant metadata listener notice:", e);
    }
  }

  // Table badge
  const tableNum = getParam("table");
  if (tableNum) {
    document.getElementById("tableBadge").style.display = "flex";
    document.getElementById("tableNumberNav").textContent = tableNum;
  }

  /* ── LOAD MENU (demo uses inline data; real tenants hit Firebase) ── */
  loadMenu(cfg);

  /* ── SEARCH ── */
  const searchInput = document.getElementById("menuSearch");
  const searchClear = document.getElementById("searchClear");

  searchInput.addEventListener("input", debounce(() => {
    const query = searchInput.value.trim();
    searchClear.classList.toggle("visible", query.length > 0);
    renderMenu(TenantEngine.getConfig() || cfg, query, MenuState.activeCategory);
  }, 220));

  searchClear.addEventListener("click", () => {
    searchInput.value = "";
    searchClear.classList.remove("visible");
    renderMenu(TenantEngine.getConfig() || cfg, "", MenuState.activeCategory);
  });

  /* ── FADE OBSERVER ── */
  initFadeObserver();

  /* ── CALL WAITER BUTTON ── */
  setupCallWaiter(cfg);
});

function setupCallWaiter(cfg) {
  const tableNum = getParam("table");
  const wrap = document.getElementById("callWaiterWrap");
  if (!wrap) return;

  // Load waiter numbers from Firebase or demo
  async function loadWaiterNumbers() {
    if (cfg._isDemo) {
      // Demo mode — show button with demo number
      showWaiterButton([{ name: "Waiter", phone: "919999999999" }], tableNum);
      return;
    }
    if (!window.isFirebaseReady || !window.isFirebaseReady()) return;
    try {
      const db = firebase.database();
      const snap = await db.ref(`tenants/${cfg.tenantId}/waiters`).get();
      const data = snap.val();
      if (!data) return;
      const waiterList = Object.values(data).filter(w => w.phone && w.phone.length >= 10);
      if (waiterList.length > 0) {
        showWaiterButton(waiterList, tableNum);
      }
    } catch(e) {
      console.warn("Waiter load error:", e);
    }
  }

  function showWaiterButton(waiterList, table) {
    wrap.style.display = "block";
    const btn = document.getElementById("callWaiterBtn");
    if (!btn) return;

    btn.onclick = () => {
      // If multiple waiters — show picker
      if (waiterList.length > 1) {
        showWaiterPicker(waiterList, table);
      } else {
        sendWhatsApp(waiterList[0], table);
      }
    };
  }

  function sendWhatsApp(waiter, table) {
    const tableTxt = table ? `Table ${table}` : "Meri table";
    const msg = encodeURIComponent(`🔔 ${tableTxt} pe service chahiye! Kripya jaldi aayein. 🙏`);
    const phone = waiter.phone.replace(/[^0-9]/g, "");
    window.open(`https://wa.me/${phone}?text=${msg}`, "_blank");
    Toast.success(`${waiter.name || "Waiter"} ko message bheja! ✅`);
  }

  function showWaiterPicker(waiterList, table) {
    // Simple picker modal
    const existing = document.getElementById("waiterPickerModal");
    if (existing) existing.remove();

    const modal = document.createElement("div");
    modal.id = "waiterPickerModal";
    modal.style.cssText = `
      position:fixed;inset:0;background:rgba(0,0,0,0.75);
      z-index:3000;display:flex;align-items:center;justify-content:center;padding:20px
    `;
    modal.innerHTML = `
      <div style="background:var(--card);border-radius:20px;padding:28px;max-width:320px;width:100%;border:1px solid var(--border)">
        <h3 style="font-size:18px;font-weight:800;margin-bottom:6px">🔔 Waiter Bulao</h3>
        <p style="font-size:13px;color:var(--muted);margin-bottom:20px">Kaunse waiter ko bulana hai?</p>
        <div style="display:flex;flex-direction:column;gap:10px">
          ${waiterList.map((w, i) => `
            <button onclick="document.getElementById('waiterPickerModal').remove();sendWaiterMsg(${i})"
              style="padding:14px;border-radius:12px;background:var(--primary);color:#fff;border:none;font-size:15px;font-weight:700;cursor:pointer">
              📱 ${sanitize(w.name || `Waiter ${i+1}`)}
            </button>`).join("")}
        </div>
        <button onclick="document.getElementById('waiterPickerModal').remove()"
          style="margin-top:14px;width:100%;padding:12px;border-radius:12px;background:rgba(255,255,255,0.07);border:1px solid var(--border);color:var(--muted);cursor:pointer;font-size:14px">
          Cancel
        </button>
      </div>`;
    document.body.appendChild(modal);

    // Store waiter list globally for onclick
    window._rg_waiterList  = waiterList;
    window._rg_waiterTable = table;
  }

  loadWaiterNumbers();
}

// ── ADDON MODAL ──
window.showAddonModal = function(itemId) {
  const item = MenuState.menu.find(i => i.id === itemId);
  if (!item) return;
  const cfg = TenantEngine.getConfig();
  const sym = cfg?.currencySymbol || "₹";
  const addons = item.addons || [];

  const existing = document.getElementById("addonModal");
  if (existing) existing.remove();

  const modal = document.createElement("div");
  modal.id = "addonModal";
  modal.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.75);z-index:3000;display:flex;align-items:flex-end;justify-content:center;padding:20px";
  modal.innerHTML = `
    <div style="background:var(--card);border-radius:20px 20px 0 0;padding:24px;width:100%;max-width:480px;border:1px solid var(--border);max-height:80vh;overflow-y:auto">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <h3 style="font-size:17px;font-weight:800;margin:0">${sanitize(item.name)}</h3>
        <button onclick="document.getElementById('addonModal').remove()" style="background:rgba(255,255,255,0.08);border:1px solid var(--border);color:var(--muted);width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:16px">✕</button>
      </div>
      <div style="font-size:14px;font-weight:800;color:var(--primary);margin-bottom:16px">${sym}${Number(item.price).toLocaleString("en-IN")}</div>

      ${addons.length ? `
        <div style="margin-bottom:16px">
          <div style="font-size:13px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:10px">Extra Options (Optional)</div>
          ${addons.map((a, i) => `
            <label style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:rgba(255,255,255,0.04);border:1px solid var(--border);border-radius:10px;margin-bottom:8px;cursor:pointer">
              <div style="display:flex;align-items:center;gap:10px">
                <input type="checkbox" id="addon-${i}" style="width:18px;height:18px;cursor:pointer;accent-color:var(--primary)"/>
                <span style="font-size:14px;font-weight:600">${sanitize(a.name)}</span>
              </div>
              <span style="font-size:14px;font-weight:700;color:var(--primary)">+${sym}${Number(a.price||0).toLocaleString("en-IN")}</span>
            </label>`).join("")}
        </div>` : ""}

      <button onclick="confirmAddToCart('${itemId}')"
        style="width:100%;padding:14px;border-radius:50px;background:var(--primary);color:#fff;border:none;font-size:15px;font-weight:800;cursor:pointer;margin-top:4px">
        Add to Cart →
      </button>
    </div>`;
  document.body.appendChild(modal);
};

window.confirmAddToCart = function(itemId) {
  const item = MenuState.menu.find(i => i.id === itemId);
  if (!item) return;
  const addons = item.addons || [];
  const selectedAddons = addons.filter((a, i) => document.getElementById(`addon-${i}`)?.checked);
  document.getElementById("addonModal")?.remove();
  CartManager.addItemById(itemId, selectedAddons);
};

// Global function called from picker modal
window.sendWaiterMsg = function(i) {
  const waiter = window._rg_waiterList?.[i];
  const table  = window._rg_waiterTable;
  if (!waiter) return;
  const tableTxt = table ? `Table ${table}` : "Meri table";
  const msg = encodeURIComponent(`🔔 ${tableTxt} pe service chahiye! Kripya jaldi aayein. 🙏`);
  const phone = waiter.phone.replace(/[^0-9]/g, "");
  window.open(`https://wa.me/${phone}?text=${msg}`, "_blank");
  Toast.success(`${waiter.name || "Waiter"} ko message bheja! ✅`);
};

/* ─────────────────────────────────────────
   MENU STATE
───────────────────────────────────────── */
const MenuState = {
  activeCategory: "all",
  menu: []
};

/* ─────────────────────────────────────────
   LOAD & RENDER MENU
───────────────────────────────────────── */
function loadMenu(cfg) {
  // For demo configs, use inline data
  if (cfg._isDemo) {
    MenuState.menu = cfg.menu || [];
    buildCategoryTabs(cfg);
    renderMenu(cfg, "", "all");
    document.getElementById("menuSkeleton").style.display = "none";
    return;
  }

  // Real tenant: check Firebase connectivity first
  if (!window.isFirebaseReady || !window.isFirebaseReady()) {
    document.getElementById("menuSkeleton").innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📡</div>
        <h3>Connection unavailable</h3>
        <p>Could not connect to the restaurant menu. Please check your internet connection and refresh.</p>
      </div>`;
    return;
  }

  // Real tenant: load from Firebase
  const db = firebase.database();
  const menuRef = db.ref(`tenants/${cfg.tenantId}/menu`);

  document.getElementById("menuSkeleton").innerHTML = `
    <div class="skeleton" style="height:80px;border-radius:12px;margin-bottom:12px"></div>
    <div class="skeleton" style="height:80px;border-radius:12px;margin-bottom:12px"></div>
    <div class="skeleton" style="height:80px;border-radius:12px"></div>`;

  menuRef.on("value", (snap) => {
    const data = snap.val() || {};
    const activeCfg = TenantEngine.getConfig() || cfg;
    // Normalize Firebase object to array
    MenuState.menu = Object.entries(data).map(([id, item]) => ({ id, ...item }));

    // Derive categories from actual menu items if activeCfg.categories is empty
    if (!activeCfg.categories || activeCfg.categories.length === 0) {
      const catSet = {};
      MenuState.menu.forEach(item => {
        if (item.cat && !catSet[item.cat]) {
          catSet[item.cat] = { id: item.cat, name: item.cat.charAt(0).toUpperCase() + item.cat.slice(1), icon: "🍽️" };
        }
      });
      activeCfg.categories = Object.values(catSet);
    }

    buildCategoryTabs(activeCfg);
    renderMenu(activeCfg, (document.getElementById("menuSearch") || {}).value?.trim() || "", MenuState.activeCategory);
    const skEl = document.getElementById("menuSkeleton");
    if (skEl) skEl.style.display = "none";
  }, (err) => {
    console.error("Menu load error:", err);
    const skEl = document.getElementById("menuSkeleton");
    if (skEl) skEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚠️</div>
        <h3>Could not load menu</h3>
        <p>Please refresh the page or contact the restaurant.</p>
      </div>`;
  });
}

function buildCategoryTabs(cfg) {
  const tabsWrap = document.getElementById("categoryTabs");
  if (!tabsWrap) return;
  tabsWrap.innerHTML = "";

  // "All" tab
  tabsWrap.innerHTML += `
    <button class="cat-tab active" data-cat="all" onclick="setCategory(event, 'all')">
      <span class="cat-tab-icon">🍽️</span> All
    </button>`;

  (cfg.categories || []).forEach(cat => {
    tabsWrap.innerHTML += `
      <button class="cat-tab" data-cat="${cat.id}"
        onclick="setCategory(event, '${cat.id}')">
        <span class="cat-tab-icon">${cat.icon || "🍽️"}</span> ${sanitize(cat.name)}
      </button>`;
  });
}

// Store cfg reference globally so tabs can call renderMenu
let _menuCfg = null;

function setCategory(event, catId, cfg) {
  if (cfg) _menuCfg = cfg;
  if (!_menuCfg) _menuCfg = TenantEngine.getConfig();
  MenuState.activeCategory = catId;

  document.querySelectorAll(".cat-tab").forEach(t => {
    t.classList.toggle("active", t.dataset.cat === catId);
  });

  // Scroll to category section or filter
  const query = document.getElementById("menuSearch")?.value.trim() || "";
  renderMenu(_menuCfg, query, catId);

  // Scroll the tab into view
  if (event && event.target) {
    const btn = event.target.closest(".cat-tab");
    if (btn) btn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }
}

function renderMenu(cfg, searchQuery = "", categoryFilter = "all") {
  if (cfg) _menuCfg = cfg;
  const menu    = MenuState.menu;
  const body    = document.getElementById("menuBody");
  const q       = searchQuery.toLowerCase();

  // Filter items
  const filtered = menu.filter(item => {
    const inCat  = categoryFilter === "all" || item.cat === categoryFilter;
    const inSearch = !q || item.name.toLowerCase().includes(q)
                       || (item.desc || "").toLowerCase().includes(q);
    return inCat && inSearch;
  });

  if (filtered.length === 0) {
    body.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🔍</div>
        <h3>No items found</h3>
        <p>${q ? `No results for "${sanitize(q)}"` : "No items in this category."}</p>
      </div>`;
    return;
  }

  // Group by category
  const groups = {};
  if (categoryFilter === "all") {
    (cfg.categories || []).forEach(cat => { groups[cat.id] = []; });
  }
  filtered.forEach(item => {
    if (!groups[item.cat]) groups[item.cat] = [];
    groups[item.cat].push(item);
  });

  const catMap = {};
  (cfg.categories || []).forEach(c => { catMap[c.id] = c; });

  let html = "";
  Object.entries(groups).forEach(([catId, items]) => {
    if (!items.length) return;
    const cat = catMap[catId] || { name: catId, icon: "🍽️" };
    html += `
      <section class="menu-category-section fade-in" id="cat-${catId}">
        <h2 class="menu-cat-title">${cat.icon} ${sanitize(cat.name)}</h2>
        <div class="food-cards-grid">
          ${items.map(item => renderFoodCard(item, cfg)).join("")}
        </div>
      </section>`;
  });

  body.innerHTML = html;
  initFadeObserver();
  initLazyImages();
}

function renderFoodCard(item, cfg) {
  const inCart    = CartManager.getItemQty(item.id);
  const currencySymbol = cfg.currencySymbol || "₹";
  const isUnavail = item.available === false;

  return `
    <article class="food-card${isUnavail ? " unavailable" : ""}" data-id="${item.id}">
      ${isUnavail ? `<div class="unavailable-badge">Unavailable</div>` : ""}
      <div class="food-card-img-wrap">
        <img class="food-card-img skeleton"
          data-src="${item.img || ""}"
          src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
          alt="${sanitize(item.name)}"
          loading="lazy"
        />
      </div>
      <div class="food-card-body">
        <div>
          <div class="food-card-header">
            <div class="food-card-badges">
              ${item.veg
                ? `<span class="badge badge-veg">● Veg</span>`
                : `<span class="badge badge-nonveg">● Non-Veg</span>`}
              ${item.popular ? `<span class="badge badge-popular">⭐ Popular</span>` : ""}
            </div>
          </div>
          <div class="food-card-name">${sanitize(item.name)}</div>
          <div class="food-card-desc">${sanitize(item.desc || "")}</div>
        </div>
        <div class="food-card-footer">
          <div>
            <span class="food-card-price">${currencySymbol}${Number(item.price).toLocaleString("en-IN")}</span>
            ${item.unit ? `<span class="food-card-unit"> / ${sanitize(item.unit)}</span>` : ""}
          </div>
          ${inCart > 0
            ? `<div class="food-qty-control">
                <button class="qty-btn" onclick="CartManager.changeQty('${item.id}', -1)" aria-label="Decrease quantity">−</button>
                <span class="qty-display" id="qty-${item.id}">${inCart}</span>
                <button class="qty-btn" onclick="CartManager.changeQty('${item.id}', 1)" aria-label="Increase quantity">+</button>
              </div>`
            : `<button class="add-to-cart-btn" onclick="${item.addons && item.addons.length ? `showAddonModal('${item.id}')` : `CartManager.addItemById('${item.id}')`}" ${isUnavail ? "disabled" : ""}>${isUnavail ? "Unavailable" : "Add +"}</button>`
          }
        </div>
      </div>
    </article>`;
}

/* ─────────────────────────────────────────
   CART MANAGER
───────────────────────────────────────── */
const CartManager = (() => {
  const CART_KEY   = () => `rg_cart_${TenantEngine.getConfig()?.tenantId || "demo"}`;
  let items        = [];
  let discount     = 0;
  let couponCode   = "";
  let orderType    = "dine-in";
  let isOpen       = false;

  function load() {
    items = Store.get(CART_KEY(), []);
  }

  function save() {
    Store.set(CART_KEY(), items);
  }

  function updateCount() {
    const total = items.reduce((s, i) => s + i.qty, 0);
    const el = document.getElementById("cartCount");
    if (el) {
      el.textContent = total;
      el.classList.toggle("hidden", total === 0);
    }
    const btn = document.getElementById("placeOrderBtn");
    if (btn) btn.disabled = items.length === 0;
  }

  function addItemById(id, selectedAddons = []) {
    load();
    const item = MenuState.menu.find(i => i.id === id);
    if (!item || item.available === false) return;

    const addonTotal = selectedAddons.reduce((s, a) => s + (Number(a.price)||0), 0);
    const addonNames = selectedAddons.map(a => a.name).join(", ");
    const cartKey    = selectedAddons.length ? `${item.id}__${selectedAddons.map(a=>a.name).join("_")}` : item.id;

    const existing = items.find(i => i.cartKey === cartKey);
    if (existing) {
      existing.qty++;
    } else {
      items.push({
        id:       item.id,
        cartKey,
        name:     selectedAddons.length ? `${item.name} (${addonNames})` : item.name,
        price:    item.price + addonTotal,
        img:      item.img,
        qty:      1,
        addons:   selectedAddons
      });
    }
    save();
    updateCount();
    renderCartItems();
    if (_menuCfg) renderMenu(_menuCfg, document.getElementById("menuSearch")?.value.trim() || "", MenuState.activeCategory);
    Toast.success(`${item.name} added to cart${selectedAddons.length ? " with extras" : ""}`);
  }

  function addItem(itemJSON) {
    load();
    let item;
    try { item = JSON.parse(itemJSON); } catch { return; }

    const existing = items.find(i => i.id === item.id);
    if (existing) {
      existing.qty++;
    } else {
      items.push({ id: item.id, name: item.name, price: item.price, img: item.img, qty: 1 });
    }
    save();
    updateCount();
    renderCartItems();
    // Re-render card to show qty control
    const searchEl = document.getElementById("menuSearch");
    if (_menuCfg) renderMenu(_menuCfg, searchEl ? searchEl.value.trim() : "", MenuState.activeCategory);
    Toast.success(`${item.name} added to cart`);
  }

  function changeQty(id, delta) {
    load();
    const idx = items.findIndex(i => i.id === id);
    if (idx === -1) return;
    items[idx].qty += delta;
    if (items[idx].qty <= 0) items.splice(idx, 1);
    save();
    updateCount();
    renderCartItems();
    // Update qty display in menu without full re-render
    const qtyEl = document.getElementById(`qty-${id}`);
    if (qtyEl) {
      const newQty = getItemQty(id);
      if (newQty > 0) {
        qtyEl.textContent = newQty;
      } else {
        const searchEl = document.getElementById("menuSearch");
        if (_menuCfg) renderMenu(_menuCfg, searchEl ? searchEl.value.trim() : "", MenuState.activeCategory);
      }
    }
  }

  function getItemQty(id) {
    load();
    return items.find(i => i.id === id)?.qty || 0;
  }

  function renderCartItems() {
    const list = document.getElementById("cartItemsList");
    if (!list) return;
    const cfg = TenantEngine.getConfig();
    const sym = cfg?.currencySymbol || "₹";

    if (items.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🛒</div>
          <h3>Cart is empty</h3>
          <p>Add items from the menu to get started.</p>
        </div>`;
      renderTotals(sym);
      return;
    }

    list.innerHTML = items.map(item => `
      <div class="cart-item">
        <img class="cart-item-img" src="${item.img || ''}" alt="${sanitize(item.name)}" onerror="this.src=''"/>
        <div class="cart-item-info">
          <div class="cart-item-name">${sanitize(item.name)}</div>
          <div class="cart-item-price">${sym}${(item.price * item.qty).toLocaleString("en-IN")}</div>
        </div>
        <div class="cart-item-qty">
          <button class="cart-qty-btn" onclick="CartManager.changeQty('${item.id}', -1)">−</button>
          <span class="cart-qty-num">${item.qty}</span>
          <button class="cart-qty-btn" onclick="CartManager.changeQty('${item.id}', 1)">+</button>
        </div>
      </div>`).join("");

    renderTotals(sym);
  }

  function renderTotals(sym) {
    const totalsEl = document.getElementById("cartTotals");
    if (!totalsEl) return;
    const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
    const grand    = Math.max(0, subtotal - discount);

    totalsEl.innerHTML = `
      <div class="cart-total-row"><span>Subtotal</span><span>${sym}${subtotal.toLocaleString("en-IN")}</span></div>
      ${discount > 0 ? `<div class="cart-total-row discount"><span>Coupon (${couponCode})</span><span>−${sym}${discount}</span></div>` : ""}
      <div class="cart-total-row grand"><span>Total</span><span>${sym}${grand.toLocaleString("en-IN")}</span></div>`;
  }

  function setOrderType(type) {
    orderType = type;
    document.querySelectorAll(".order-type-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.type === type);
    });
  }

  function applyCoupon() {
    const code = document.getElementById("couponInput")?.value.trim().toUpperCase();
    if (!code) return;
    // Demo coupons
    const COUPONS = { "WELCOME10": 10, "RESTROGODEMO": 50, "SAVE100": 100 };
    if (COUPONS[code] !== undefined) {
      couponCode = code;
      const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
      discount = Math.min(COUPONS[code], subtotal);
      Toast.success(`Coupon applied! Saved ₹${discount}`);
      renderCartItems();
    } else {
      Toast.error("Invalid coupon code");
    }
  }

  async function placeOrder() {
    load();
    if (items.length === 0) return;

    const cfg    = TenantEngine.getConfig();
    const tableNum = getParam("table") || (orderType === "dine-in" ? "—" : "Takeaway");
    const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
    const total    = Math.max(0, subtotal - discount);
    const orderId  = generateOrderId();

    const order = {
      orderId,
      tableNumber:  tableNum,
      orderType,
      items:        items.map(i => ({ id: i.id, name: i.name, price: i.price, qty: i.qty })),
      subtotal,
      discount,
      total,
      coupon:       couponCode || null,
      instructions: document.getElementById("specialInstructions")?.value.trim() || null,
      status:       "new",
      createdAt:    Date.now(),
      tenantId:     cfg.tenantId
    };

    const btn = document.getElementById("placeOrderBtn");
    btn.textContent = "Placing order...";
    btn.disabled = true;

    try {
      // For demo mode: save locally and show success
      if (cfg._isDemo) {
        await new Promise(r => setTimeout(r, 800));
        onOrderSuccess(orderId);
        return;
      }

      // Real Firebase write
      if (!window.isFirebaseReady || !window.isFirebaseReady()) {
        throw new Error("Firebase is not connected");
      }
      const db = firebase.database();
      const orderRef = db.ref(`tenants/${cfg.tenantId}/orders/${orderId}`);
      await orderRef.set(order);
      onOrderSuccess(orderId);

    } catch (err) {
      console.error("Order error:", err);
      Toast.error("Could not place order. Please try again.");
      btn.textContent = "Place Order →";
      btn.disabled = false;
    }
  }

  function onOrderSuccess(orderId) {
    document.getElementById("successOrderId").textContent = orderId;
    document.getElementById("orderSuccessOverlay").classList.add("show");
    closeCart();
    // Clear cart
    items     = [];
    discount  = 0;
    couponCode = "";
    save();
    updateCount();
    renderCartItems();
    if (_menuCfg) renderMenu(_menuCfg, "", "all");
  }

  function dismissSuccess() {
    document.getElementById("orderSuccessOverlay").classList.remove("show");
    const btn = document.getElementById("placeOrderBtn");
    if (btn) { btn.textContent = "Place Order →"; btn.disabled = true; }
  }

  function openCart() {
    load();
    isOpen = true;
    document.getElementById("cartDrawer").classList.add("open");
    document.getElementById("cartBackdrop").classList.add("open");
    document.body.style.overflow = "hidden";
    renderCartItems();
  }

  function closeCart() {
    isOpen = false;
    document.getElementById("cartDrawer").classList.remove("open");
    document.getElementById("cartBackdrop").classList.remove("open");
    document.body.style.overflow = "";
  }

  // Init
  load();
  updateCount();

  return { addItem, addItemById, changeQty, getItemQty, openCart, closeCart, setOrderType, applyCoupon, placeOrder, dismissSuccess };
})();

// Make globally accessible from onclick attributes
window.CartManager = CartManager;
window.setCategory = setCategory;
