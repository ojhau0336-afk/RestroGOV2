/**
 * RestroGo v2 — Owner Dashboard JS
 * Features: Overview analytics, Orders, Menu CRUD,
 *           Branding control (logo/colors/banner), Tables & QR, Settings
 */

document.addEventListener("DOMContentLoaded", () => { OwnerApp.init(); });

const OwnerApp = (() => {

  let cfg;
  let allOrders = [];
  let menuItems = [];
  let tables    = [];
  let dataListenersAttached = false;

  /* ─── STATUS BANNER HELPER ─── */
  function showStatusBanner(htmlMessage) {
    const el = document.getElementById("ownerStatusBanner");
    if (!el) return;
    el.innerHTML = htmlMessage;
    el.style.display = "flex";
  }

  function hideStatusBanner() {
    const el = document.getElementById("ownerStatusBanner");
    if (el) el.style.display = "none";
  }

  /* ─── BRANDING HEADER HELPER ─── */
  function updateOwnerBranding(c) {
    const name = c.businessName || "Owner Panel";
    const icon = c.logo || "🍽️";
    const sbIcon = document.getElementById("sbLogoIcon");
    const sbName = document.getElementById("sbRestaurantName");
    if (sbIcon) {
      if (c.logoUrl) {
        sbIcon.innerHTML = `<img src="${c.logoUrl}" alt="Logo" style="width:28px;height:28px;border-radius:6px;object-fit:cover;vertical-align:middle"/>`;
      } else {
        sbIcon.textContent = icon;
      }
    }
    if (sbName) sbName.textContent = name;
    document.title = `Owner Panel — ${name}`;
  }

  /* ─── INIT ─── */
  function init() {
    cfg = TenantEngine.init();
    updateOwnerBranding(cfg);

    document.getElementById("topbarTitle").textContent = "Overview";

    // Greeting
    const hour = new Date().getHours();
    const greet = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
    const greetEl = document.getElementById("greetingTime");
    if (greetEl) greetEl.textContent = greet;

    const greetNameEl = document.getElementById("greetingName");
    if (greetNameEl && cfg.businessName) {
      greetNameEl.textContent = cfg.businessName;
    }

    // Auth action label
    const authLabel = document.getElementById("sbAuthActionLabel");
    if (authLabel) authLabel.textContent = cfg._isDemo ? "Exit Demo" : "Sign Out";

    // Currency setting init
    const currEl = document.getElementById("settingCurrency");
    if (currEl && cfg.currencySymbol) currEl.value = cfg.currencySymbol;

    // Preview & Kitchen links
    const demoKey = Object.keys(TenantEngine.DEMO_CONFIGS).find(k => TenantEngine.DEMO_CONFIGS[k].tenantId === cfg.tenantId) || "restaurant";
    const previewUrl = cfg._isDemo ? `menu.html?demo=${demoKey}` : `menu.html?restaurant=${cfg.tenantId}`;
    const kitchenUrl = cfg._isDemo ? `kitchen.html?demo=${demoKey}` : `kitchen.html?restaurant=${cfg.tenantId}`;
    document.getElementById("sbPreviewLink")?.setAttribute("href", previewUrl);
    document.getElementById("topbarPreviewBtn")?.setAttribute("href", previewUrl);
    document.getElementById("openPreviewLink")?.setAttribute("href", previewUrl);
    document.getElementById("sbKitchenLink")?.setAttribute("href", kitchenUrl);

    // Sidebar navigation
    document.querySelectorAll(".sb-link[data-tab]").forEach(link => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        switchTab(link.dataset.tab);
      });
    });

    // Mobile sidebar — with overlay
    const sidebar = document.getElementById("ownerSidebar");
    const overlay = document.createElement("div");
    overlay.className = "sidebar-overlay";
    overlay.id = "sidebarOverlay";
    overlay.addEventListener("click", closeSidebar);
    document.body.appendChild(overlay);

    document.getElementById("sidebarToggle")?.addEventListener("click", () => {
      const isOpen = sidebar.classList.contains("open");
      if (isOpen) { closeSidebar(); } else { openSidebar(); }
    });
    document.getElementById("sbCloseBtn")?.addEventListener("click", closeSidebar);

    function openSidebar() {
      sidebar.classList.add("open");
      overlay.classList.add("show");
      document.body.style.overflow = "hidden";
    }
    function closeSidebar() {
      sidebar.classList.remove("open");
      overlay.classList.remove("show");
      document.body.style.overflow = "";
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeSidebar();
        closeItemModal();
      }
    });

    initDateFilter();

    if (cfg._isDemo) {
      loadOrders();
      loadMenu();
      loadTables();
      loadBrandingFields();
      renderLivePreview();
      loadWaiters();
      return;
    }

    // Real tenant: verify Firebase connectivity & owner authentication
    if (!window.isFirebaseReady || !window.isFirebaseReady()) {
      showStatusBanner(`
        <span>⚠️ <strong>Firebase not connected.</strong> Check your internet connection or switch to <a href="owner.html?demo=restaurant" style="color:#fff;text-decoration:underline;">Demo Mode</a>.</span>
      `);
      loadTables();
      return;
    }

    firebase.auth().onAuthStateChanged(async (user) => {
      if (!user) {
        showStatusBanner(`
          <span>🔒 <strong>Sign in required.</strong> Log in as the restaurant owner to view orders and save changes.</span>
          <a href="login.html" class="btn btn-primary btn-sm">Sign In →</a>
        `);
        loadTables();
        return;
      }

      try {
        const db = firebase.database();
        const roleSnap = await db.ref(`userAccess/${user.uid}/${cfg.tenantId}`).get();
        if (!roleSnap.val()) {
          showStatusBanner(`
            <span>⛔ <strong>Access denied.</strong> Your signed-in account (${sanitize(user.email || "")}) does not own this restaurant.</span>
            <a href="login.html" class="btn btn-primary btn-sm">Switch Account</a>
          `);
          return;
        }
      } catch (err) {
        console.warn("Owner access check error:", err);
      }

      hideStatusBanner();
      if (greetNameEl) {
        greetNameEl.textContent = user.displayName || user.email?.split("@")[0] || cfg.businessName || "Partner";
      }

      if (!dataListenersAttached) {
        dataListenersAttached = true;
        attachTenantListener();
        loadOrders();
        loadMenu();
        loadTables();
        loadSubscriptionStatus();
        checkSubscriptionAccess();
        loadWaiters();
      }
    });
  }

  async function checkSubscriptionAccess() {
    if (cfg._isDemo) return; // demo always allowed
    if (!window.isFirebaseReady || !window.isFirebaseReady()) return;
    try {
      const db = firebase.database();
      const [subSnap, siteSnap] = await Promise.all([
        db.ref(`subscriptions/${cfg.tenantId}`).get(),
        db.ref(`tenants/${cfg.tenantId}/siteStatus`).get()
      ]);
      const sub  = subSnap.val();
      const site = siteSnap.val();
      const now  = Date.now();

      // Active paid subscription — allow
      if (sub && sub.status === "ACTIVE" && sub.websiteEnabled && Number(sub.expiryDate) > now) {
        return;
      }

      // Pending payment — show banner with pay link
      if (!sub || site?.subscriptionStatus === "PENDING_PAYMENT") {
        showStatusBanner(`
          <span>💳 <strong>Payment pending.</strong> Your restaurant is not yet active. Complete payment to go live.</span>
          <a href="pay.html?restaurant=${cfg.tenantId}" class="btn btn-primary btn-sm">Pay ₹1,499 →</a>
        `);
        return;
      }

      // Expired — show banner with renew link
      if (sub && (sub.status === "EXPIRED" || !sub.websiteEnabled || Number(sub.expiryDate) <= now)) {
        const expiredAt = sub.expiryDate ? new Date(Number(sub.expiryDate)).toLocaleDateString("en-IN") : "";
        showStatusBanner(`
          <span>⚠️ <strong>Subscription expired${expiredAt ? ` on ${expiredAt}` : ""}.</strong> Your ordering page is offline. Renew now to restore access.</span>
          <a href="pay.html?restaurant=${cfg.tenantId}&reason=expired" class="btn btn-primary btn-sm">Renew ₹1,499 →</a>
        `);
        return;
      }
    } catch(e) {
      console.warn("Subscription check error:", e);
    }
  }

  function attachTenantListener() {
    const db = firebase.database();
    db.ref(`tenants/${cfg.tenantId}`).on("value", (snap) => {
      const val = snap.val() || {};
      const profile = val.profile || {};
      const config  = val.config || {};
      cfg = TenantEngine.updateConfig({ ...cfg, ...profile, ...config, _isDemo: false });
      const currEl = document.getElementById("settingCurrency");
      if (currEl && cfg.currencySymbol) currEl.value = cfg.currencySymbol;
      updateOwnerBranding(cfg);
      populateCategorySelect();
      loadBrandingFields();
      renderLivePreview();
    });
  }

  function handleAuthAction() {
    if (cfg?._isDemo) {
      window.location.href = "index.html";
      return;
    }
    if (window.isFirebaseReady && window.isFirebaseReady()) {
      firebase.auth().signOut().finally(() => {
        window.location.href = "login.html";
      });
    } else {
      window.location.href = "login.html";
    }
  }

  /* ─── TAB SWITCHING ─── */
  function switchTab(tabName) {
    document.querySelectorAll(".owner-tab").forEach(t => t.classList.remove("active"));
    document.querySelectorAll(".sb-link[data-tab]").forEach(l => l.classList.remove("active"));

    const tabEl  = document.getElementById(`tab-${tabName}`);
    const linkEl = document.querySelector(`.sb-link[data-tab="${tabName}"]`);
    if (tabEl)  tabEl.classList.add("active");
    if (linkEl) linkEl.classList.add("active");

    const labels = { overview:"Overview", orders:"Orders", menu:"Menu", branding:"Branding", tables:"Tables & QR", settings:"Settings" };
    const topEl  = document.getElementById("topbarTitle");
    if (topEl) topEl.textContent = labels[tabName] || tabName;

    // Close mobile sidebar
    const sidebar = document.getElementById("ownerSidebar");
    const overlay = document.getElementById("sidebarOverlay");
    sidebar?.classList.remove("open");
    overlay?.classList.remove("show");
    document.body.style.overflow = "";

    if (tabName === "tables") {
      renderTables();
    }
    if (tabName === "orders") {
      renderAllOrders();
    }
    if (tabName === "overview") {
      renderOverviewStats();
      renderRecentOrders();
      renderBestSellers();
    }
  }

  /* ─── LOAD ORDERS ─── */
  function loadOrders() {
    if (cfg._isDemo) {
      allOrders = generateDemoOrders();
      renderOverviewStats();
      renderRecentOrders();
      renderAllOrders();
      renderBestSellers();
      return;
    }

    // Real Firebase — real-time listener
    const db  = firebase.database();
    const ref = db.ref(`tenants/${cfg.tenantId}/orders`).orderByChild("createdAt").limitToLast(200);

    // Remove old listener first
    ref.off("value");

    // Request browser notification permission
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }

    let prevOrders = {};
    let isFirstLoad = true;

    ref.on("value", (snap) => {
      const data = snap.val() || {};

      if (!isFirstLoad) {
        Object.entries(data).forEach(([id, order]) => {
          const prev = prevOrders[id];
          const sym  = cfg.currencySymbol || "₹";
          const table = order.tableNumber || "—";

          // New order aaya
          if (!prev && order.status === "new") {
            // Toast
            Toast.success(`🆕 Naya Order! ${table} — ${sym}${order.total || 0}`);
            // Sound
            playOwnerAlert("new");
            // Browser notification
            showBrowserNotif("🆕 Naya Order!", `${table} — ${sym}${order.total || 0}`);
          }

          // Status change
          if (prev && prev.status !== order.status) {
            const labels = {
              preparing: { msg: `🔥 Preparing — ${table}`,         sound: "preparing" },
              ready:     { msg: `✅ Ready to Serve — ${table}`,    sound: "ready"     },
              completed: { msg: `🏁 Completed — ${table}`,         sound: "done"      }
            };
            const info = labels[order.status];
            if (info) {
              Toast.info(info.msg);
              playOwnerAlert(info.sound);
              showBrowserNotif("RestroGo Kitchen Update", info.msg);
            }
          }
        });
      }

      isFirstLoad = false;
      prevOrders  = { ...data };
      allOrders   = Object.values(data).sort((a,b) => b.createdAt - a.createdAt);
      renderOverviewStats();
      renderRecentOrders();
      renderAllOrders();
      renderBestSellers();
    }, (err) => {
      console.error("Orders listener error:", err);
    });
  }

  // ── OWNER SOUND ALERTS ──
  function playOwnerAlert(type) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const sounds = {
        new:       { freq1: 523, freq2: 659, freq3: 784 }, // Do-Mi-Sol (happy)
        preparing: { freq1: 440, freq2: 554, freq3: 0   }, // Aa-Do
        ready:     { freq1: 659, freq2: 784, freq3: 1046 }, // Mi-Sol-Do (high)
        done:      { freq1: 392, freq2: 330, freq3: 0   }  // Sol-Mi (descend)
      };
      const s = sounds[type] || sounds.new;
      let time = ctx.currentTime;

      [s.freq1, s.freq2, s.freq3].filter(Boolean).forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = freq;
        osc.type = "sine";
        const start = time + i * 0.18;
        gain.gain.setValueAtTime(0.5, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
        osc.start(start);
        osc.stop(start + 0.25);
      });
    } catch(e) {}
  }

  // ── BROWSER NOTIFICATION ──
  function showBrowserNotif(title, body) {
    if (!("Notification" in window)) return;
    if (Notification.permission === "granted") {
      try {
        new Notification(title, {
          body,
          icon: "https://ojhau0336-afk.github.io/RestroGOV2/assets/icons/icon-192.png",
          badge: "https://ojhau0336-afk.github.io/RestroGOV2/assets/icons/icon-192.png",
          tag: "restrogo-order",
          renotify: true
        });
      } catch(e) {}
    } else if (Notification.permission === "default") {
      Notification.requestPermission().then(perm => {
        if (perm === "granted") showBrowserNotif(title, body);
      });
    }
  }

  function generateDemoOrders() {
    const sym  = cfg.currencySymbol || "₹";
    const statuses = ["completed","completed","completed","preparing","ready","new"];
    return Array.from({ length: 18 }, (_, i) => ({
      orderId:     `RG-DEMO-${(i+1).toString().padStart(3,"0")}`,
      tableNumber: `Table ${(i % 8) + 1}`,
      orderType:   i % 5 === 0 ? "takeaway" : "dine-in",
      items:       [
        { name: cfg.menu?.[i % cfg.menu.length]?.name || "Item", qty: Math.ceil(Math.random() * 3) }
      ],
      total:       Math.floor(400 + Math.random() * 2200),
      status:      statuses[i % statuses.length],
      createdAt:   Date.now() - i * 900000
    }));
  }

  function renderOverviewStats() {
    const today     = new Date().setHours(0,0,0,0);
    const todayOrds = allOrders.filter(o => o.createdAt >= today);
    const revenue   = todayOrds.reduce((s,o) => s + (o.total||0), 0);
    const active    = allOrders.filter(o => ["new","preparing","ready"].includes(o.status)).length;
    const avg       = todayOrds.length ? Math.round(revenue / todayOrds.length) : 0;
    const sym       = cfg.currencySymbol || "₹";

    document.getElementById("statRevenue").textContent  = `${sym}${revenue.toLocaleString("en-IN")}`;
    document.getElementById("statOrders").textContent   = todayOrds.length;
    document.getElementById("statActive").textContent   = active;
    document.getElementById("statAvgOrder").textContent = `${sym}${avg.toLocaleString("en-IN")}`;
  }

  function renderRecentOrders(orders = allOrders.slice(0, 10)) {
    const sym  = cfg.currencySymbol || "₹";
    const body = document.getElementById("recentOrdersBody");
    if (!body) return;
    if (!orders.length) {
      body.innerHTML = `<tr><td colspan="6" class="text-center text-muted" style="padding:32px">No orders yet. Share your QR code!</td></tr>`;
      return;
    }
    body.innerHTML = orders.map(o => `
      <tr>
        <td><code class="order-id-code">${sanitize(o.orderId)}</code></td>
        <td>${sanitize(String(o.tableNumber || "—"))}</td>
        <td>${(o.items||[]).map(i => `${i.qty}× ${sanitize(i.name)}`).join(", ")}</td>
        <td style="font-weight:700">${sym}${Number(o.total||0).toLocaleString("en-IN")}</td>
        <td><span class="status-pill ${o.status}">${o.status}</span></td>
        <td style="color:var(--muted);font-size:12px">${formatTime(o.createdAt)}</td>
      </tr>`).join("");
  }

  function renderAllOrders() {
    // Actually render to the all-orders table
    const sym  = cfg.currencySymbol || "₹";
    const body = document.getElementById("allOrdersBody");
    if (!body) return;
    const orders = getFilteredOrders();
    if (!orders.length) {
      body.innerHTML = `<tr><td colspan="7" class="text-center text-muted" style="padding:32px">No orders match the filter.</td></tr>`;
      return;
    }
    body.innerHTML = orders.map(o => `
      <tr>
        <td><code class="order-id-code">${sanitize(o.orderId)}</code></td>
        <td>${sanitize(String(o.tableNumber || "—"))}</td>
        <td>${o.orderType === "takeaway" ? "🥡 Takeaway" : "🍽️ Dine-in"}</td>
        <td style="max-width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${(o.items||[]).map(i => `${i.qty}× ${sanitize(i.name)}`).join(", ")}</td>
        <td style="font-weight:700">${sym}${Number(o.total||0).toLocaleString("en-IN")}</td>
        <td><span class="status-pill ${o.status}">${o.status}</span></td>
        <td style="color:var(--muted);font-size:12px">${formatDate(o.createdAt)} ${formatTime(o.createdAt)}</td>
      </tr>`).join("");
  }

  function getFilteredOrders() {
    const statusFilter = document.getElementById("orderStatusFilter")?.value || "all";
    const dateFilter   = document.getElementById("orderDateFilter")?.value || "";
    return allOrders.filter(o => {
      const matchStatus = statusFilter === "all" || o.status === statusFilter;
      const matchDate   = !dateFilter || formatLocalISODate(o.createdAt) === dateFilter;
      return matchStatus && matchDate;
    });
  }

  function filterOrders() { renderAllOrders(); }

  function resetFilters() {
    const statusEl = document.getElementById("orderStatusFilter");
    const dateEl   = document.getElementById("orderDateFilter");
    if (statusEl) statusEl.value = "all";
    if (dateEl)   dateEl.value = "";
    renderAllOrders();
  }

  function renderBestSellers() {
    const grid   = document.getElementById("bestSellersGrid");
    if (!grid) return;
    const counts = {};
    allOrders.forEach(o => {
      (o.items||[]).forEach(item => {
        counts[item.name] = (counts[item.name]||0) + (item.qty||1);
      });
    });
    const sorted = Object.entries(counts).sort((a,b) => b[1]-a[1]).slice(0,5);
    if (!sorted.length) {
      grid.innerHTML = `<div class="text-muted">No sales data yet.</div>`;
      return;
    }
    grid.innerHTML = sorted.map(([name,count],i) => `
      <div class="bs-card">
        <div class="bs-rank">#${i+1}</div>
        <div>
          <div class="bs-name">${sanitize(name)}</div>
          <div class="bs-orders">${count} sold</div>
        </div>
      </div>`).join("");
  }

  function initDateFilter() {
    const today = formatLocalISODate(Date.now());
    const el = document.getElementById("orderDateFilter");
    if (el) el.value = today;
  }

  function exportOrders() {
    const orders = getFilteredOrders();
    if (!orders.length) { Toast.warning("No orders to export"); return; }
    const rows = [
      ["Order ID","Table","Type","Items","Total","Status","Date","Time"],
      ...orders.map(o => [
        o.orderId,
        o.tableNumber || "—",
        o.orderType || "dine-in",
        (o.items||[]).map(i => `${i.qty}x ${i.name}`).join("; "),
        o.total || 0,
        o.status,
        formatDate(o.createdAt),
        formatTime(o.createdAt)
      ])
    ];
    const csv  = rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type:"text/csv" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = `orders-${cfg.tenantId}-${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    Toast.success("CSV exported");
  }

  /* ─── MENU MANAGEMENT ─── */
  function loadMenu() {
    if (cfg._isDemo) {
      menuItems = cfg.menu || [];
      renderMenuMgmt();
      populateCategorySelect();
      return;
    }
    const db  = firebase.database();
    const ref = db.ref(`tenants/${cfg.tenantId}/menu`);
    ref.on("value", (snap) => {
      const data = snap.val() || {};
      menuItems  = Object.entries(data).map(([id,item]) => ({ id, ...item }));
      renderMenuMgmt();
      populateCategorySelect();
    });
  }

  function renderMenuMgmt() {
    const grid = document.getElementById("menuMgmtGrid");
    if (!grid) return;
    const sym = cfg.currencySymbol || "₹";
    if (!menuItems.length) {
      grid.innerHTML = `<div class="empty-state"><div class="empty-icon">🍽️</div><h3>No items yet</h3><p>Add your first menu item.</p></div>`;
      return;
    }
    grid.innerHTML = menuItems.map(item => `
      <div class="menu-item-mgmt-card ${item.available === false ? "is-hidden" : ""}">
        <div class="mim-img-wrap">
          ${item.img
            ? `<img class="mim-img" src="${item.img}" alt="${sanitize(item.name)}" onerror="this.parentElement.innerHTML='<div class=\\'mim-img-placeholder\\'>${item.veg !== false ? "🟢" : "🔴"}</div>'"/>`
            : `<div class="mim-img-placeholder">${item.veg !== false ? "🟢" : "🔴"}</div>`}
        </div>
        <div class="mim-body">
          <div class="mim-name">${sanitize(item.name)}</div>
          <div class="mim-price">${sym}${Number(item.price).toLocaleString("en-IN")}</div>
          <div class="mim-meta">
            ${item.veg !== false ? `<span class="badge badge-veg">Veg</span>` : `<span class="badge badge-nonveg">Non-Veg</span>`}
            ${item.popular ? `<span class="badge badge-popular">Popular</span>` : ""}
            ${item.available === false ? `<span class="badge badge-hidden">Hidden</span>` : ""}
          </div>
          <div class="mim-actions">
            <button class="mim-edit-btn" onclick="OwnerApp.openEditItemModal('${item.id}')">✏️ Edit</button>
            <button class="mim-del-btn"  onclick="OwnerApp.deleteItem('${item.id}')">🗑️ Delete</button>
          </div>
        </div>
      </div>`).join("");
  }

  function populateCategorySelect() {
    const sel = document.getElementById("itemCategory");
    if (!sel) return;
    const baseCats = (cfg.categories && cfg.categories.length)
      ? cfg.categories
      : TenantEngine.getDefaultCategories(cfg.businessType);
    const seen = new Set(baseCats.map(c => c.id));
    const merged = [...baseCats];
    (menuItems || []).forEach(item => {
      if (item.cat && !seen.has(item.cat)) {
        seen.add(item.cat);
        merged.push({
          id: item.cat,
          name: item.cat.charAt(0).toUpperCase() + item.cat.slice(1),
          icon: "🍽️"
        });
      }
    });
    sel.innerHTML = merged.map(c =>
      `<option value="${sanitize(c.id)}">${c.icon || "🍽️"} ${sanitize(c.name)}</option>`
    ).join("");
  }

  function openAddItemModal() {
    document.getElementById("itemModalTitle").textContent = "Add Menu Item";
    document.getElementById("editItemId").value = "";
    ["itemName","itemPrice","itemDesc","itemImg"].forEach(id => {
      const el = document.getElementById(id); if (el) el.value = "";
    });
    document.getElementById("itemVeg").value = "true";
    document.getElementById("itemPopular").value = "false";
    document.getElementById("itemAvailable").value = "true";
    openModal("itemModal");
  }

  function openEditItemModal(itemId) {
    const item = menuItems.find(i => i.id === itemId);
    if (!item) return;
    document.getElementById("itemModalTitle").textContent  = "Edit Menu Item";
    document.getElementById("editItemId").value            = itemId;
    document.getElementById("itemName").value              = item.name || "";
    document.getElementById("itemPrice").value             = item.price || "";
    document.getElementById("itemDesc").value              = item.desc || "";
    document.getElementById("itemImg").value               = item.img || "";
    document.getElementById("itemCategory").value          = item.cat || "";
    document.getElementById("itemVeg").value               = String(item.veg !== false);
    document.getElementById("itemPopular").value           = String(!!item.popular);
    document.getElementById("itemAvailable").value         = String(item.available !== false);
    openModal("itemModal");
  }

  function closeItemModal() { closeModal("itemModal"); }

  async function saveItem() {
    const name    = document.getElementById("itemName")?.value.trim();
    const price   = parseFloat(document.getElementById("itemPrice")?.value);
    const desc    = document.getElementById("itemDesc")?.value.trim();
    const img     = document.getElementById("itemImg")?.value.trim();
    const cat     = document.getElementById("itemCategory")?.value;
    const veg     = document.getElementById("itemVeg")?.value === "true";
    const popular = document.getElementById("itemPopular")?.value === "true";
    const avail   = document.getElementById("itemAvailable")?.value === "true";
    const editId  = document.getElementById("editItemId")?.value;

    if (!name || isNaN(price) || price < 0) {
      Toast.error("Name and valid price are required");
      return;
    }

    const item = { name, price, desc, img, cat, veg, popular, available: avail };

    if (cfg._isDemo) {
      if (editId) {
        const idx = menuItems.findIndex(i => i.id === editId);
        if (idx > -1) menuItems[idx] = { id: editId, ...item };
      } else {
        menuItems.push({ id: `demo-${Date.now()}`, ...item });
      }
      renderMenuMgmt();
      closeItemModal();
      Toast.success(editId ? "Item updated (demo)" : "Item added (demo)");
      return;
    }

    try {
      const db  = firebase.database();
      const id  = editId || db.ref(`tenants/${cfg.tenantId}/menu`).push().key;
      await db.ref(`tenants/${cfg.tenantId}/menu/${id}`).set(item);
      closeItemModal();
      Toast.success(editId ? "Item updated" : "Item added");
    } catch (err) {
      console.error(err);
      Toast.error("Failed to save item");
    }
  }

  async function deleteItem(itemId) {
    if (!confirm("Delete this menu item? This cannot be undone.")) return;
    if (cfg._isDemo) {
      menuItems = menuItems.filter(i => i.id !== itemId);
      renderMenuMgmt();
      Toast.success("Item deleted (demo)");
      return;
    }
    try {
      const db = firebase.database();
      await db.ref(`tenants/${cfg.tenantId}/menu/${itemId}`).remove();
      Toast.success("Item deleted");
    } catch (err) {
      Toast.error("Could not delete item");
    }
  }

  /* ─── BRANDING ─── */
  function loadBrandingFields() {
    const cp = document.getElementById("colorPrimary");
    const cb = document.getElementById("colorBg");
    const cc = document.getElementById("colorCard");
    const ct = document.getElementById("colorText");
    if (!cp) return; // branding tab elements not in DOM yet

    cp.value = cfg.primaryColor  || "#e05c1a";
    cb.value = cfg.bgColor       || "#111111";
    cc.value = cfg.cardColor     || "#1e1e1e";
    ct.value = cfg.textColor     || "#f8f8f8";
    document.getElementById("colorPrimaryHex").value = cfg.primaryColor  || "#e05c1a";
    document.getElementById("colorBgHex").value      = cfg.bgColor       || "#111111";
    document.getElementById("colorCardHex").value    = cfg.cardColor     || "#1e1e1e";
    document.getElementById("colorTextHex").value    = cfg.textColor     || "#f8f8f8";

    const bnInput = document.getElementById("brandingBusinessName");
    const btInput = document.getElementById("brandingTagline");
    const baInput = document.getElementById("brandingAddress");
    const bpInput = document.getElementById("brandingPhone");
    const bhInput = document.getElementById("brandingHours");
    if (bnInput) bnInput.value = cfg.businessName || "";
    if (btInput) btInput.value = cfg.tagline      || "";
    if (baInput) baInput.value = cfg.address      || "";
    if (bpInput) bpInput.value = cfg.phone        || "";
    if (bhInput) bhInput.value = cfg.hours        || "";

    if (cfg.heroImage) {
      const bannerImg = document.getElementById("bannerPreviewImg");
      const bannerPh  = document.getElementById("bannerPlaceholder");
      if (bannerImg) { bannerImg.src = cfg.heroImage; bannerImg.style.display = "block"; }
      if (bannerPh)  bannerPh.style.display = "none";
    }

    // Logo preview
    const logoPreview = document.getElementById("logoPreview");
    if (logoPreview) {
      if (cfg.logoUrl) {
        logoPreview.innerHTML = `<img src="${cfg.logoUrl}" alt="Logo"/>`;
      } else {
        logoPreview.innerHTML = `<span id="logoPreviewIcon" style="font-size:48px">${sanitize(cfg.logo || "🍽️")}</span>`;
      }
    }
    const emojiInput = document.getElementById("logoEmojiInput");
    if (emojiInput) emojiInput.value = cfg.logo || "";
  }

  async function handleLogoUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 256, 0.85);
      const preview = document.getElementById("logoPreview");
      if (preview) preview.innerHTML = `<img src="${dataUrl}" alt="Logo"/>`;
      cfg._pendingLogo = dataUrl;
      cfg._pendingLogoFile = file;
      const emojiInput = document.getElementById("logoEmojiInput");
      if (emojiInput) emojiInput.value = "";
      renderLivePreview();
    } catch (err) {
      console.error(err);
      Toast.error("Could not process logo image");
    }
  }

  async function uploadBrandingAsset(file, dataUrl, pathSuffix) {
    if (typeof firebase !== "undefined" && firebase.storage) {
      try {
        const ref = firebase.storage().ref(`tenants/${cfg.tenantId}/branding/${pathSuffix}`);
        if (file) {
          await ref.put(file);
        } else {
          await ref.putString(dataUrl, "data_url");
        }
        return await ref.getDownloadURL();
      } catch (storageErr) {
        console.warn("Firebase Storage upload unavailable, falling back to compressed DataURL:", storageErr);
      }
    }
    return dataUrl;
  }

  async function saveLogo() {
    const emoji   = document.getElementById("logoEmojiInput")?.value.trim();
    const pending = cfg._pendingLogo;

    if (pending) {
      cfg.logoUrl = pending;
      if (cfg._isDemo) {
        updateOwnerBranding(cfg);
        renderLivePreview();
        Toast.success("Logo saved (demo)");
        return;
      }
      if (!window.isFirebaseReady || !window.isFirebaseReady()) {
        Toast.error("Firebase is not connected");
        return;
      }
      Toast.info("Uploading logo...");
      const url = await uploadBrandingAsset(cfg._pendingLogoFile, pending, `logo-${Date.now()}`);
      cfg.logoUrl = url;
      cfg._pendingLogo = null;
      cfg._pendingLogoFile = null;
      await saveBrandingFieldToFirebase("logoUpdate", { logoUrl: url, logo: cfg.logo || "🍽️" });
      updateOwnerBranding(cfg);
      renderLivePreview();
    } else if (emoji) {
      cfg.logo = emoji;
      cfg.logoUrl = "";
      const preview = document.getElementById("logoPreview");
      if (preview) preview.innerHTML = `<span id="logoPreviewIcon" style="font-size:48px">${sanitize(emoji)}</span>`;
      updateOwnerBranding(cfg);
      renderLivePreview();
      if (cfg._isDemo) {
        Toast.success("Logo emoji saved (demo)");
        return;
      }
      await saveBrandingFieldToFirebase("logoUpdate", { logo: emoji, logoUrl: "" });
    } else {
      Toast.warning("Upload an image or enter an emoji first");
    }
  }

  async function handleBannerUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 1200, 0.8);
      showBannerPreview(dataUrl);
      cfg._pendingBanner = dataUrl;
      cfg._pendingBannerFile = file;
      cfg._pendingBannerUrl = null;
    } catch (err) {
      console.error(err);
      Toast.error("Could not process banner image");
    }
  }

  function applyBannerUrl() {
    const url = document.getElementById("bannerUrlInput")?.value.trim();
    if (!url) return;
    showBannerPreview(url);
    cfg._pendingBannerUrl = url;
    cfg._pendingBanner = null;
    cfg._pendingBannerFile = null;
  }

  function showBannerPreview(src) {
    const img = document.getElementById("bannerPreviewImg");
    const ph  = document.getElementById("bannerPlaceholder");
    if (img) {
      img.src = src;
      img.style.display = "block";
    }
    if (ph) ph.style.display = "none";
    renderLivePreview();
  }

  async function saveBanner() {
    const src = cfg._pendingBanner || cfg._pendingBannerUrl;
    if (!src) { Toast.warning("No banner to save"); return; }
    cfg.heroImage = src;
    if (cfg._isDemo) { Toast.success("Banner saved (demo)"); renderLivePreview(); return; }
    if (!window.isFirebaseReady || !window.isFirebaseReady()) {
      Toast.error("Firebase is not connected");
      return;
    }
    let finalUrl = src;
    if (cfg._pendingBanner) {
      Toast.info("Uploading banner...");
      finalUrl = await uploadBrandingAsset(cfg._pendingBannerFile, cfg._pendingBanner, `banner-${Date.now()}`);
    }
    cfg.heroImage = finalUrl;
    cfg._pendingBanner = null;
    cfg._pendingBannerFile = null;
    cfg._pendingBannerUrl = null;
    await saveBrandingFieldToFirebase("heroImage", finalUrl);
    renderLivePreview();
  }

  function previewColor() {
    const primary = document.getElementById("colorPrimary").value;
    const bg      = document.getElementById("colorBg").value;
    const card    = document.getElementById("colorCard").value;
    const text    = document.getElementById("colorText").value;

    document.getElementById("colorPrimaryHex").value = primary;
    document.getElementById("colorBgHex").value      = bg;
    document.getElementById("colorCardHex").value    = card;
    document.getElementById("colorTextHex").value    = text;

    renderLivePreview({ primary, bg, card, text });
  }

  function syncColorFromHex(field) {
    const hexMap = {
      primary: { inputId:"colorPrimaryHex", pickerId:"colorPrimary" },
      bg:      { inputId:"colorBgHex",      pickerId:"colorBg" },
      card:    { inputId:"colorCardHex",    pickerId:"colorCard" },
      text:    { inputId:"colorTextHex",    pickerId:"colorText" }
    };
    const m   = hexMap[field];
    const hex = document.getElementById(m.inputId)?.value.trim();
    if (/^#[0-9a-f]{6}$/i.test(hex)) {
      document.getElementById(m.pickerId).value = hex;
      previewColor();
    }
  }

  function saveColors() {
    const primary = document.getElementById("colorPrimary").value;
    const bg      = document.getElementById("colorBg").value;
    const card    = document.getElementById("colorCard").value;
    const text    = document.getElementById("colorText").value;

    cfg.primaryColor = primary;
    cfg.bgColor      = bg;
    cfg.cardColor    = card;
    cfg.textColor    = text;

    TenantEngine.applyTheme(cfg);

    if (cfg._isDemo) {
      Toast.success("Colors saved (demo — reflected in preview)");
      return;
    }
    saveBrandingFieldToFirebase("colors", { primaryColor:primary, bgColor:bg, cardColor:card, textColor:text });
  }

  function applyPreset(demoKey) {
    const presetCfg = TenantEngine.DEMO_CONFIGS[demoKey];
    if (!presetCfg) return;
    document.getElementById("colorPrimary").value    = presetCfg.primaryColor;
    document.getElementById("colorBg").value         = presetCfg.bgColor;
    document.getElementById("colorCard").value       = presetCfg.cardColor;
    document.getElementById("colorText").value       = presetCfg.textColor;
    document.getElementById("colorPrimaryHex").value = presetCfg.primaryColor;
    document.getElementById("colorBgHex").value      = presetCfg.bgColor;
    document.getElementById("colorCardHex").value    = presetCfg.cardColor;
    document.getElementById("colorTextHex").value    = presetCfg.textColor;
    previewColor();
    Toast.info(`Preset applied: ${presetCfg.businessName}`);
  }

  function saveBusinessInfo() {
    const name    = document.getElementById("brandingBusinessName")?.value.trim();
    const tagline = document.getElementById("brandingTagline")?.value.trim();
    const address = document.getElementById("brandingAddress")?.value.trim();
    const phone   = document.getElementById("brandingPhone")?.value.trim();
    const hours   = document.getElementById("brandingHours")?.value.trim();

    if (!name) { Toast.error("Business name is required"); return; }

    cfg.businessName = name;
    cfg.tagline      = tagline;
    cfg.address      = address;
    cfg.phone        = phone;
    cfg.hours        = hours;

    document.getElementById("sbRestaurantName").textContent = name;
    renderLivePreview();

    if (cfg._isDemo) {
      Toast.success("Business info saved (demo)");
      return;
    }
    saveBrandingFieldToFirebase("profile", { businessName:name, tagline, address, phone, hours });  }

  async function saveBrandingFieldToFirebase(field, value) {
    if (!window.isFirebaseReady || !window.isFirebaseReady()) {
      Toast.error("Firebase is not connected");
      return;
    }
    try {
      const db = firebase.database();
      if (field === "profile") {
        // Profile data goes under tenants/{id}/profile
        await db.ref(`tenants/${cfg.tenantId}/profile`).update(value);
      } else if (field === "colors") {
        // Colors go under tenants/{id}/config
        await db.ref(`tenants/${cfg.tenantId}/config`).update(value);
      } else if (typeof value === "object") {
        await db.ref(`tenants/${cfg.tenantId}/config`).update(value);
      } else {
        await db.ref(`tenants/${cfg.tenantId}/config/${field}`).set(value);
      }
      Toast.success("Saved successfully");
    } catch (err) {
      console.error(err);
      Toast.error("Failed to save. Please try again.");
    }
  }

  /* ─── LIVE PREVIEW ─── */
  function renderLivePreview(colorOverride = null) {
    const frame  = document.getElementById("livePreviewFrame");
    if (!frame) return;

    const primary = colorOverride?.primary || cfg.primaryColor || "#e05c1a";
    const bg      = colorOverride?.bg      || cfg.bgColor      || "#111111";
    const card    = colorOverride?.card    || cfg.cardColor    || "#1e1e1e";
    const text    = colorOverride?.text    || cfg.textColor    || "#f8f8f8";
    const logo    = cfg.logo || "🍽️";
    const logoHtml = cfg._pendingLogo || cfg.logoUrl
      ? `<img src="${cfg._pendingLogo || cfg.logoUrl}" alt="Logo" style="width:18px;height:18px;border-radius:4px;object-fit:cover;vertical-align:middle;margin-right:4px"/>`
      : `${logo} `;
    const nameEl  = document.getElementById("brandingBusinessName");
    const tagEl   = document.getElementById("brandingTagline");
    const name    = (nameEl ? nameEl.value : null) || cfg.businessName || "Restaurant";
    const tagline = (tagEl  ? tagEl.value  : null) || cfg.tagline || "";
    const banner  = cfg._pendingBanner || cfg._pendingBannerUrl || cfg.heroImage || "";
    const sym     = cfg.currencySymbol || "₹";
    // Use menuItems if available, fall back to cfg.menu, then empty array
    const previewItems = (menuItems && menuItems.length ? menuItems : (cfg.menu || [])).slice(0,3);

    frame.innerHTML = `
      <div style="background:${bg};color:${text};font-family:var(--font-body);min-height:520px">
        <!-- Nav -->
        <div style="background:rgba(0,0,0,0.8);padding:10px 14px;display:flex;align-items:center;justify-content:space-between">
          <div style="font-weight:800;font-size:14px;display:flex;align-items:center">${logoHtml}${sanitize(name || "Restaurant")}</div>
          <div style="background:${primary};color:#fff;padding:5px 10px;border-radius:20px;font-size:11px;font-weight:700">🛒 Cart</div>
        </div>
        <!-- Banner -->
        <div style="height:120px;overflow:hidden;position:relative">
          ${banner
            ? `<img src="${banner}" 
            
            style="width:100%;height:100%;object-fit:cover" alt="Banner"/>`
            : `<div style="width:100%;height:100%;background:linear-gradient(135deg,${primary}33,${primary}11);display:flex;align-items:center;justify-content:center;font-size:40px">${logo}</div>`}
          <div style="position:absolute;bottom:0;left:0;right:0;padding:10px 14px;background:linear-gradient(to top,rgba(0,0,0,0.7),transparent)">
            <div style="font-weight:800;font-size:16px;color:#fff">${sanitize(name)}</div>
            <div style="font-size:11px;color:rgba(255,255,255,0.7)">${sanitize(tagline || "")}</div>
          </div>
        </div>
        <!-- Search -->
        <div style="padding:10px 14px">
          <div style="background:${card};border:1px solid rgba(255,255,255,0.1);border-radius:24px;padding:8px 14px;font-size:12px;color:rgba(255,255,255,0.4)">🔍 Search items...</div>
        </div>
        <!-- Items -->
        <div style="padding:0 14px">
          ${previewItems.map(item => `
            <div style="background:${card};border:1px solid rgba(255,255,255,0.07);border-radius:10px;display:flex;gap:0;margin-bottom:8px;overflow:hidden">
              <div style="width:64px;height:64px;flex-shrink:0;background:rgba(255,255,255,0.06)">
                ${item.img ? `<img src="${item.img}" style="width:64px;height:64px;object-fit:cover" alt=""/>` : `<div style="width:64px;height:64px;display:flex;align-items:center;justify-content:center;font-size:24px">🍽️</div>`}
              </div>
              <div style="flex:1;padding:8px 10px;display:flex;justify-content:space-between;align-items:center">
                <div>
                  <div style="font-size:13px;font-weight:700">${sanitize(item.name)}</div>
                  <div style="font-size:12px;color:${primary};font-weight:800">${sym}${Number(item.price).toLocaleString("en-IN")}</div>
                </div>
                <div style="background:${primary};color:#fff;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700">+</div>
              </div>
            </div>`).join("")}
        </div>
      </div>`;
  }

  /* ─── TABLES & QR ─── */
  function getQrBaseStorageKey() {
    return `rg_qr_base_${cfg?.tenantId || "demo"}`;
  }

  function normalizeMenuBaseUrl(rawUrl) {
    const clean = (rawUrl || "").trim();
    if (!clean) {
      if (window.location.protocol === "file:") {
        return new URL("menu.html", window.location.href).href;
      }
      return new URL("menu.html", window.location.href).href;
    }
    try {
      if (/menu\.html$/i.test(clean)) return clean;
      if (/owner\.html$/i.test(clean)) return clean.replace(/owner\.html$/i, "menu.html");
      const withSlash = clean.endsWith("/") ? clean : `${clean}/`;
      return new URL("menu.html", withSlash).href;
    } catch {
      return new URL("menu.html", window.location.href).href;
    }
  }

  function getMenuBaseUrl() {
    const saved = Store.get(getQrBaseStorageKey(), "");
    const input = document.getElementById("qrBaseUrlInput");
    const autoUrl = normalizeMenuBaseUrl("");
    const activeUrl = saved ? normalizeMenuBaseUrl(saved) : autoUrl;
    if (input && !input.value) {
      input.value = saved || autoUrl;
    }
    updateQrEnvNotice(activeUrl);
    return activeUrl;
  }

  function updateQrEnvNotice(activeUrl) {
    const notice = document.getElementById("qrEnvNotice");
    if (!notice) return;
    const isLocalFile = activeUrl.startsWith("file://");
    const isLocalHost = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(activeUrl);
    if (isLocalFile || isLocalHost) {
      notice.style.display = "block";
      notice.innerHTML = isLocalFile
        ? `⚠️ <strong>Local File Mode:</strong> You opened this page via <code>file://</code>. Phone cameras cannot open <code>file://</code> QR links. Deploy the site or run a local HTTP server and paste your live/LAN URL (e.g. <code>http://192.168.1.5:5500/menu.html</code>) below.`
        : `ℹ️ <strong>Localhost Mode:</strong> QR links currently use <code>localhost</code>. To scan from a phone on the same Wi-Fi, replace <code>localhost</code> with your PC's IP (e.g. <code>http://192.168.x.x:PORT/menu.html</code>) or your live domain below.`;
    } else {
      notice.style.display = "none";
    }
  }

  function applyQrBaseUrl() {
    const input = document.getElementById("qrBaseUrlInput");
    const val = input?.value.trim() || "";
    if (!val) {
      resetQrBaseUrl();
      return;
    }
    if (!/^https?:\/\//i.test(val)) {
      Toast.error("Enter a valid http:// or https:// URL");
      return;
    }
    const normalized = normalizeMenuBaseUrl(val);
    Store.set(getQrBaseStorageKey(), normalized);
    if (input) input.value = normalized;
    renderTables();
    Toast.success("QR links updated!");
  }

  function resetQrBaseUrl() {
    Store.remove(getQrBaseStorageKey());
    const input = document.getElementById("qrBaseUrlInput");
    if (input) input.value = normalizeMenuBaseUrl("");
    renderTables();
    Toast.info("QR links reset to current site URL");
  }

  function buildTableOrderUrl(tableNumber) {
    const demoKey = Object.keys(TenantEngine.DEMO_CONFIGS).find(
      k => TenantEngine.DEMO_CONFIGS[k].tenantId === cfg.tenantId
    );
    const baseUrl = getMenuBaseUrl();
    return cfg._isDemo
      ? `${baseUrl}?demo=${encodeURIComponent(demoKey || "restaurant")}&table=${encodeURIComponent(tableNumber)}`
      : `${baseUrl}?restaurant=${encodeURIComponent(cfg.tenantId)}&table=${encodeURIComponent(tableNumber)}`;
  }

  function loadTables() {
    if (cfg._isDemo) {
      tables = [1,2,3,4,5,6,7,8].map(n => ({ id:`table-${n}`, number: n, label:`Table ${n}` }));
      renderTables();
      return;
    }
    if (!window.isFirebaseReady || !window.isFirebaseReady()) {
      tables = [1,2,3,4].map(n => ({ id:`t${n}`, number:n, label:`Table ${n}` }));
      renderTables();
      return;
    }
    const db  = firebase.database();
    const ref = db.ref(`tenants/${cfg.tenantId}/tables`);
    ref.on("value", (snap) => {
      const data = snap.val() || {};
      tables = Object.entries(data)
        .map(([id, t]) => ({ id, ...t }))
        .sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
      if (!tables.length) {
        const defaults = {};
        [1,2,3,4].forEach(n => {
          defaults[`t${n}`] = { id:`t${n}`, number:n, label:`Table ${n}` };
        });
        tables = Object.values(defaults);
        // Save default tables once if owner is signed in
        if (firebase.auth().currentUser) {
          ref.set(defaults).catch(() => {});
        }
      }
      renderTables();
    });
  }

  function renderTables() {
    const grid = document.getElementById("tablesGrid");
    if (!grid) return;

    grid.innerHTML = tables.map(t => {
      const label = t.label || `Table ${t.number}`;
      const url   = buildTableOrderUrl(t.number);
      return `
        <div class="table-qr-card" data-table-id="${sanitize(t.id)}">
          <h3>${sanitize(label)}</h3>
          <div class="qr-code-wrap" id="qr-${sanitize(t.id)}"></div>
          <div class="table-qr-url">${sanitize(url)}</div>
          <div class="table-qr-actions">
            <button type="button" class="tqa-btn" data-action="download" data-id="${sanitize(t.id)}" data-label="${sanitize(label)}">⬇️ Download</button>
            <button type="button" class="tqa-btn" data-action="copy" data-url="${sanitize(url)}">🔗 Copy Link</button>
            <a class="tqa-btn" href="${sanitize(url)}" target="_blank" rel="noopener">↗️ Test</a>
            <button type="button" class="tqa-btn del" data-action="delete" data-id="${sanitize(t.id)}">🗑️</button>
          </div>
        </div>`;
    }).join("");

    // Bind safe click handlers (prevents quote/XSS issues)
    grid.querySelectorAll("button[data-action]").forEach(btn => {
      btn.addEventListener("click", () => {
        const action = btn.dataset.action;
        if (action === "download") downloadQR(btn.dataset.id, btn.dataset.label);
        if (action === "copy") copyToClipboard(btn.dataset.url).then(() => Toast.success("Link copied!"));
        if (action === "delete") deleteTable(btn.dataset.id);
      });
    });

    // Generate QR codes after DOM is ready
    setTimeout(() => {
      tables.forEach(t => {
        generateQR(`qr-${t.id}`, buildTableOrderUrl(t.number), 140);
      });
    }, 60);
  }

  function addTable() {
    const maxNum = tables.reduce((max, t) => Math.max(max, Number(t.number) || 0), 0);
    const num = maxNum + 1;
    const newTable = { id: `t${Date.now()}`, number: num, label: `Table ${num}` };
    if (cfg._isDemo) {
      tables.push(newTable);
      renderTables();
      Toast.success(`Table ${num} added`);
      return;
    }
    if (!window.isFirebaseReady || !window.isFirebaseReady()) {
      Toast.error("Firebase is not connected");
      return;
    }
    const db = firebase.database();
    db.ref(`tenants/${cfg.tenantId}/tables/${newTable.id}`).set(newTable)
      .then(() => Toast.success(`Table ${num} added`))
      .catch(() => Toast.error("Failed to add table"));
  }

  function deleteTable(tableId) {
    if (!confirm("Remove this table and its QR code?")) return;
    if (cfg._isDemo) {
      tables = tables.filter(t => t.id !== tableId);
      renderTables();
      Toast.success("Table removed");
      return;
    }
    if (!window.isFirebaseReady || !window.isFirebaseReady()) {
      Toast.error("Firebase is not connected");
      return;
    }
    const db = firebase.database();
    db.ref(`tenants/${cfg.tenantId}/tables/${tableId}`).remove()
      .then(() => Toast.success("Table removed"))
      .catch(() => Toast.error("Failed to remove table"));
  }

  async function downloadQR(tableId, label) {
    const wrap = document.getElementById(`qr-${tableId}`);
    if (!wrap) return;
    const filename = `qr-${(label || tableId).replace(/\s+/g,"-").toLowerCase()}.png`;
    const canvas = wrap.querySelector("canvas");
    const img    = wrap.querySelector("img");

    if (canvas) {
      const a    = document.createElement("a");
      a.href     = canvas.toDataURL("image/png");
      a.download = filename;
      a.click();
      Toast.success("QR code downloaded");
      return;
    }

    if (img && img.src) {
      if (img.src.startsWith("data:")) {
        const a = document.createElement("a");
        a.href = img.src;
        a.download = filename;
        a.click();
        Toast.success("QR code downloaded");
        return;
      }
      try {
        const res = await fetch(img.src, { mode: "cors" });
        if (!res.ok) throw new Error("fetch failed");
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
        Toast.success("QR code downloaded");
      } catch {
        // Cross-origin fallback: open in new tab with instructions
        window.open(img.src, "_blank");
        Toast.info("QR opened in new tab — right-click the image and choose 'Save Image As' to download.");
      }
      return;
    }

    Toast.error("QR code not ready yet");
  }

  /* ─── SUBSCRIPTION / TRIAL STATUS ─── */
  async function loadSubscriptionStatus() {
    const badge = document.getElementById("subscriptionStatus");
    if (!badge || cfg._isDemo || !window.isFirebaseReady || !window.isFirebaseReady()) return;

    try {
      const db = firebase.database();
      const [subSnap, trialSnap] = await Promise.all([
        db.ref(`subscriptions/${cfg.tenantId}`).get(),
        db.ref(`trials/${cfg.tenantId}`).get()
      ]);

      const sub = subSnap.val();
      const trial = trialSnap.val();

      if (sub && sub.status === "ACTIVE") {
        badge.className = "subscription-badge active";
        badge.textContent = `✅ ${sub.plan || "Paid"} Plan Active`;
        return;
      }

      if (trial && trial.expiresAt) {
        const msLeft = trial.expiresAt - Date.now();
        const daysLeft = Math.max(0, Math.ceil(msLeft / 86400000));
        if (msLeft > 0) {
          badge.className = "subscription-badge active";
          badge.textContent = `✅ Trial Active — ${daysLeft} day${daysLeft === 1 ? "" : "s"} remaining`;
        } else {
          badge.className = "subscription-badge expired";
          badge.textContent = `⚠️ Trial Expired — Contact admin to upgrade`;
        }
      }
    } catch (err) {
      console.warn("Subscription status load notice:", err);
    }
  }

  /* ─── SETTINGS ─── */
  async function saveSettings() {
    const sym = document.getElementById("settingCurrency")?.value.trim() || "₹";
    cfg.currencySymbol = sym;
    renderOverviewStats();
    renderRecentOrders();
    renderAllOrders();
    renderMenuMgmt();
    renderLivePreview();
    if (cfg._isDemo) {
      Toast.success("Preferences saved (demo)");
      return;
    }
    try {
      const db = firebase.database();
      await db.ref(`tenants/${cfg.tenantId}/config/currencySymbol`).set(sym);
      Toast.success("Preferences saved");
    } catch (e) {
      console.error(e);
      Toast.error("Failed to save preferences");
    }
  }

  /* ─── WAITER WHATSAPP ─── */
  let waiters = [];

  function loadWaiters() {
    if (cfg._isDemo) {
      waiters = Store.get(`rg_waiters_${cfg.tenantId}`, [
        { name: "Waiter 1", phone: "" }
      ]);
      renderWaiterList();
      return;
    }
    if (!window.isFirebaseReady || !window.isFirebaseReady()) return;
    const db = firebase.database();
    db.ref(`tenants/${cfg.tenantId}/waiters`).on("value", (snap) => {
      const data = snap.val();
      waiters = data ? Object.values(data) : [{ name: "Waiter 1", phone: "" }];
      renderWaiterList();
    });
  }

  function renderWaiterList() {
    const container = document.getElementById("waiterList");
    if (!container) return;
    if (!waiters.length) {
      container.innerHTML = `<div style="color:var(--muted);font-size:13px">Koi waiter nahi hai. Add karo!</div>`;
      return;
    }
    container.innerHTML = waiters.map((w, i) => `
      <div style="display:flex;gap:10px;align-items:center;margin-bottom:10px">
        <input type="text" value="${sanitize(w.name || '')}" placeholder="Waiter ka naam" class="form-input"
          style="flex:1" onchange="OwnerApp.updateWaiter(${i},'name',this.value)"/>
        <input type="tel" value="${sanitize(w.phone || '')}" placeholder="WhatsApp number (91XXXXXXXXXX)" class="form-input"
          style="flex:2" onchange="OwnerApp.updateWaiter(${i},'phone',this.value)"/>
        <button onclick="OwnerApp.removeWaiter(${i})"
          style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.3);color:#ef4444;border-radius:8px;padding:8px 12px;cursor:pointer;font-size:13px">🗑️</button>
      </div>`).join("");
  }

  function addWaiter() {
    waiters.push({ name: `Waiter ${waiters.length + 1}`, phone: "" });
    renderWaiterList();
  }

  function removeWaiter(i) {
    waiters.splice(i, 1);
    renderWaiterList();
  }

  function updateWaiter(i, field, value) {
    if (waiters[i]) waiters[i][field] = value;
  }

  async function saveWaiters() {
    // Read current values from inputs
    const nameInputs  = document.querySelectorAll("#waiterList input[type='text']");
    const phoneInputs = document.querySelectorAll("#waiterList input[type='tel']");
    nameInputs.forEach((inp, i) => { if (waiters[i]) waiters[i].name  = inp.value.trim(); });
    phoneInputs.forEach((inp, i) => { if (waiters[i]) waiters[i].phone = inp.value.trim().replace(/\s+/g, ""); });

    if (cfg._isDemo) {
      Store.set(`rg_waiters_${cfg.tenantId}`, waiters);
      Toast.success("Waiters saved (demo) ✅");
      return;
    }
    if (!window.isFirebaseReady || !window.isFirebaseReady()) {
      Toast.error("Firebase not connected");
      return;
    }
    try {
      const db = firebase.database();
      const obj = {};
      waiters.forEach((w, i) => { obj[`w${i}`] = w; });
      await db.ref(`tenants/${cfg.tenantId}/waiters`).set(obj);
      Toast.success("Waiters saved! ✅");
    } catch(e) {
      Toast.error("Save failed");
    }
  }   Toast.error("Failed to save preferences");
    }
  }

  /* ─── MODAL HELPERS ─── */
  function openModal(id) {
    document.getElementById(id)?.classList.add("open");
    document.getElementById(`${id}Backdrop`)?.classList.add("open");
    document.body.style.overflow = "hidden";
  }
  function closeModal(id) {
    document.getElementById(id)?.classList.remove("open");
    document.getElementById(`${id}Backdrop`)?.classList.remove("open");
    document.body.style.overflow = "";
  }

  return {
    init, switchTab,
    // Orders
    filterOrders, resetFilters, exportOrders,
    // Menu
    openAddItemModal, openEditItemModal, closeItemModal, saveItem, deleteItem,
    // Branding
    handleLogoUpload, saveLogo, handleBannerUpload, applyBannerUrl, saveBanner,
    previewColor, syncColorFromHex, saveColors, applyPreset, saveBusinessInfo,
    // Tables & QR
    addTable, deleteTable, downloadQR, applyQrBaseUrl, resetQrBaseUrl,
    // Settings & Auth
    saveSettings, handleAuthAction,
    // Waiters
    addWaiter, removeWaiter, updateWaiter, saveWaiters
  };
})();

window.OwnerApp = OwnerApp;
