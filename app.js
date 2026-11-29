(() => {
  "use strict";

  const PAGE_SIZE = 18;
  const SLIDE_INTERVAL = 8000;
  const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
  const MAX_VISIBLE_BADGES = 3;

  const MUTATIONS = [
    "Ember",
    "Transcendent",
    "Inferno",
    "Gigantic",
    "Iridescent",
    "Everchanted",
  ];

  const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

  const grid = document.querySelector(".pet-grid");
  const catalog = document.querySelector(".catalog");
  const workspace = document.querySelector(".workspace");
  const slideControls = document.querySelector(".slide-controls");

  if (!grid || !catalog || !workspace) {
    console.error("Required catalog elements were not found.");
    return;
  }

  const makeId = () => crypto.randomUUID();

  const createDefaultRateConfig = () => ({
    idrPerThousand: 50000,
    autoRound: true,
    tokenRoundStep: 1,
    idrRoundStep: 500,
  });

  const createDefaultServices = () => [
    {
      id: makeId(),
      name: "Joko Mutasi Ember",
      note: "Garansi mutasi sesuai request",
      tokenPrice: 150,
      idrPrice: 7500,
      priceBase: "token",
    },
    {
      id: makeId(),
      name: "Joko Age 1 - 500",
      note: "Leveling cepat & aman",
      tokenPrice: 200,
      idrPrice: 10000,
      priceBase: "token",
    },
    {
      id: makeId(),
      name: "Joko KG hingga 3.5 kg",
      note: "Naik berat maksimal 3.5 kg",
      tokenPrice: 250,
      idrPrice: 12500,
      priceBase: "token",
    },
  ];

  const createDefaultBoard = () => ({
    title: "INFO & CARA ORDER",
    content: [
      "- Add Roblox: @sonjoritan12",
      "- Join server / trade langsung saat live",
      "- Jasa Joko amanah & proses cepat",
      "- Tanya stok atau nego langsung di komentar!",
    ].join("\n"),
  });

  let db;
  let state = {
    version: 5,
    rateConfig: createDefaultRateConfig(),
    pets: [],
    requests: [],
    photos: [],
    services: createDefaultServices(),
    board: createDefaultBoard(),
  };

  let currentView = "sell";
  let activeAdminTab = "pets";
  let stockSearchQuery = "";
  let page = 0;
  let selectedPhotoId = "";
  let petPriceBase = "token";
  let jokoPriceBase = "token";
  let busy = false;
  let ready = false;
  let slideTimer = null;
  let slideAnimation = null;
  let toastTimer = null;

  const $ = (id) => document.getElementById(id);

  const escapeHTML = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (character) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[character],
    );

  const numberFormat = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
  });

  const idrFormat = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  });

  // -------------------------
  // CONVERSION & ROUNDING HELPERS
  // -------------------------

  function applyRounding(rawValue, step, enabled) {
    if (!Number.isFinite(rawValue) || rawValue <= 0) return 0;
    if (!enabled || !Number.isFinite(step) || step <= 1) {
      return Math.round(rawValue);
    }
    const rounded = Math.round(rawValue / step) * step;
    return rounded === 0 ? step : rounded;
  }

  function convertTokenToIdr(tokens, config = state.rateConfig) {
    const rate = Number(config?.idrPerThousand) || 0;
    if (!Number.isFinite(tokens) || tokens <= 0 || rate <= 0) return 0;
    const rawIdr = (tokens / 1000) * rate;
    return applyRounding(
      rawIdr,
      Number(config?.idrRoundStep) || 1,
      Boolean(config?.autoRound),
    );
  }

  function convertIdrToToken(idr, config = state.rateConfig) {
    const rate = Number(config?.idrPerThousand) || 0;
    if (!Number.isFinite(idr) || idr <= 0 || rate <= 0) return 0;
    const rawTokens = (idr / rate) * 1000;
    return applyRounding(
      rawTokens,
      Number(config?.tokenRoundStep) || 1,
      Boolean(config?.autoRound),
    );
  }

  function recalculateItemPrices(item, config) {
    const hasToken =
      item.tokenPrice !== null &&
      item.tokenPrice !== undefined &&
      Number.isFinite(Number(item.tokenPrice));
    const hasIdr =
      item.idrPrice !== null &&
      item.idrPrice !== undefined &&
      Number.isFinite(Number(item.idrPrice));

    const base = item.priceBase || (hasToken ? "token" : "idr");

    if (base === "idr" && hasIdr) {
      return {
        ...item,
        priceBase: "idr",
        tokenPrice: convertIdrToToken(Number(item.idrPrice), config),
      };
    }

    if (hasToken) {
      return {
        ...item,
        priceBase: "token",
        idrPrice: convertTokenToIdr(Number(item.tokenPrice), config),
      };
    }

    return item;
  }

  function formatTokenAmount(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return "0";
    if (num >= 1_000_000) {
      return `${Number((num / 1_000_000).toFixed(2))}M`;
    }
    return numberFormat.format(num);
  }

  function formatIdrAmount(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return "Rp 0";
    if (num >= 10_000_000) {
      return `Rp ${Number((num / 1_000_000).toFixed(2))} Jt`;
    }
    return `Rp ${idrFormat.format(num)}`;
  }

  function formatSellWeight(pet) {
    const min = Number(pet.minWeight ?? pet.weight ?? 0);
    const max =
      pet.maxWeight !== null &&
      pet.maxWeight !== undefined &&
      pet.maxWeight !== ""
        ? Number(pet.maxWeight)
        : null;

    if (max !== null && Number.isFinite(max) && max > min) {
      return `${numberFormat.format(min)} - ${numberFormat.format(max)}`;
    }
    return numberFormat.format(min);
  }

  const getItems = () => (currentView === "sell" ? state.pets : state.requests);

  const getPageCount = () =>
    Math.max(1, Math.ceil(getItems().length / PAGE_SIZE));

  const mutationClass = (mutation) => {
    const lower = String(mutation ?? "").toLowerCase();
    if (MUTATIONS.includes(mutation)) return lower;
    if (lower === "normal") return "normal";
    return "any";
  };

  // -------------------------
  // ADMIN STYLES
  // -------------------------

  const style = document.createElement("style");

  style.textContent = `
    .admin-tools {
      width: min(100%, 1440px);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }

    .view-nav,
    .tool-actions,
    .admin-actions,
    .admin-tabs {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .admin-btn,
    .view-button,
    .quantity-button,
    .tab-button,
    .order-button {
      border: 1px solid #30435f;
      border-radius: 8px;
      padding: 10px 14px;
      background: #142238;
      color: #e5efff;
      font: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
    }

    .admin-btn:hover,
    .view-button:hover,
    .quantity-button:hover,
    .tab-button:hover,
    .order-button:hover {
      background: #1b304d;
    }

    .view-button[aria-pressed="true"],
    .tab-button[aria-selected="true"],
    .admin-btn.primary {
      background: #3d91ed;
      color: #06111f;
      border-color: #3d91ed;
      font-weight: 800;
    }

    .admin-btn.accent-gold {
      background: #2b2412;
      border-color: #8f6e24;
      color: #ffd97d;
    }

    .admin-btn.accent-gold:hover {
      background: #3b3117;
    }

    .admin-btn.danger {
      background: #29171e;
      border-color: #69323f;
      color: #ffb1bd;
    }

    .admin-btn.link-external {
      background: #13283d;
      border-color: #3a6496;
      color: #9ed0ff;
      font-size: 12px;
      padding: 8px 12px;
    }

    .admin-btn.link-external:hover {
      background: #1a3754;
      color: #ffffff;
    }

    button:disabled {
      opacity: .45;
      cursor: not-allowed;
    }

    .admin-panel {
      width: min(100%, 1440px);
      padding: 24px;
      background: #0d1420;
      border: 1px solid #253247;
      border-radius: 16px;
    }

    .admin-header-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 16px;
      padding-bottom: 16px;
      border-bottom: 1px solid #253247;
    }

    .admin-heading {
      margin: 0 0 6px;
      font-size: 22px;
    }

    .admin-note {
      margin: 0;
      color: #8191a8;
      font-size: 13px;
      line-height: 1.6;
    }

    /* Rate & Rounding Converter Bar */
    .rate-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 20px;
      padding: 14px 16px;
      border: 1px solid #2e4363;
      border-radius: 12px;
      background: linear-gradient(180deg, #111c2e 0%, #0b1320 100%);
    }

    .rate-bar-group {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: 14px;
    }

    .rate-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      color: #b7c8e0;
      font-size: 12px;
      font-weight: 700;
    }

    .rate-field input,
    .rate-field select {
      padding: 9px 11px;
      border: 1px solid #354a6b;
      border-radius: 8px;
      background: #070c14;
      color: #ffffff;
      font: inherit;
      font-size: 13px;
      font-weight: 700;
    }

    .rate-field input {
      width: 155px;
    }

    .rate-field input:focus,
    .rate-field select:focus {
      outline: 2px solid #59a7ff;
      outline-offset: 2px;
    }

    .rate-unit-hint {
      padding: 9px 11px;
      border-radius: 8px;
      background: #132238;
      border: 1px solid #273b59;
      color: #ffd166;
      font-size: 12px;
      font-weight: 800;
      white-space: nowrap;
    }

    .rate-round-toggle {
      padding-bottom: 8px;
    }

    .admin-tabs {
      margin-bottom: 20px;
    }

    .admin-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 28px;
    }

    .admin-fields {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
    }

    .admin-field {
      display: flex;
      flex-direction: column;
      gap: 7px;
      color: #adbed5;
      font-size: 12px;
      font-weight: 700;
    }

    .admin-field.full {
      grid-column: 1 / -1;
    }

    .admin-field input,
    .admin-field select,
    .admin-field textarea {
      width: 100%;
      min-width: 0;
      padding: 11px;
      border: 1px solid #30405a;
      border-radius: 8px;
      background: #080e18;
      color: #f2f6fc;
      font: inherit;
      font-size: 14px;
    }

    .admin-field textarea {
      min-height: 160px;
      resize: vertical;
      line-height: 1.55;
    }

    .admin-field input:focus,
    .admin-field select:focus,
    .admin-field textarea:focus {
      outline: 2px solid #59a7ff;
      outline-offset: 2px;
    }

    .inline-check-wrap {
      margin-top: 2px;
    }

    .admin-actions {
      margin-top: 16px;
    }

    .admin-section-title {
      margin: 0 0 12px;
      font-size: 15px;
    }

    .mutation-picker {
      margin: 16px 0 0;
      padding: 14px;
      border: 1px solid #30405a;
      border-radius: 10px;
    }

    .mutation-picker legend {
      padding: 0 6px;
      color: #adbed5;
      font-size: 12px;
      font-weight: 700;
    }

    .mutation-hint {
      margin: 0 0 10px;
      color: #8191a8;
      font-size: 12px;
    }

    .mutation-options {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-top: 10px;
    }

    .admin-check {
      display: flex;
      align-items: center;
      gap: 8px;
      color: #ccd9ec;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }

    .admin-check input {
      accent-color: #59a7ff;
    }

    .traderie-box {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-top: 12px;
      padding: 10px 12px;
      border: 1px dashed #355078;
      border-radius: 10px;
      background: #0b1320;
      color: #9eb3cd;
      font-size: 12px;
    }

    .photo-gallery {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
      gap: 9px;
      max-height: 250px;
      overflow: auto;
      margin: 14px 0;
      padding: 3px;
    }

    .gallery-item {
      aspect-ratio: 1;
      overflow: hidden;
      padding: 7px;
      border: 2px solid #26364c;
      border-radius: 10px;
      background: #080e18;
      cursor: pointer;
    }

    .gallery-item[aria-pressed="true"] {
      border-color: #59a7ff;
      background: #13243b;
    }

    .gallery-item img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }

    .photo-selection {
      color: #9eb3cd;
      font-size: 12px;
      overflow-wrap: anywhere;
    }

    .admin-stock {
      margin-top: 26px;
      padding-top: 20px;
      border-top: 1px solid #253247;
    }

    .stock-header-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
    }

    .stock-search {
      width: min(100%, 280px);
      padding: 9px 12px;
      border: 1px solid #30405a;
      border-radius: 8px;
      background: #080e18;
      color: #f2f6fc;
      font: inherit;
      font-size: 13px;
    }

    .stock-search:focus {
      outline: 2px solid #59a7ff;
      outline-offset: 2px;
    }

    .stock-list {
      display: grid;
      gap: 9px;
      max-height: 440px;
      overflow: auto;
    }

    .stock-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 12px;
      background: #101a29;
      border-radius: 10px;
    }

    .stock-row-info {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .stock-row-name {
      font-size: 14px;
      font-weight: 800;
      overflow-wrap: anywhere;
    }

    .stock-row-meta {
      color: #94a6c2;
      font-size: 12px;
      line-height: 1.5;
    }

    .stock-row-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 7px;
    }

    .quantity-control {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .quantity-button,
    .order-button {
      width: 32px;
      height: 32px;
      padding: 0;
      font-size: 15px;
    }

    .quantity-value {
      min-width: 24px;
      text-align: center;
      font-size: 13px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
    }

    .admin-message {
      min-height: 20px;
      margin: 14px 0 0;
      color: #9fcaff;
      font-size: 13px;
      font-weight: 600;
      line-height: 1.5;
    }

    .admin-message[data-error="true"] {
      color: #ff9fab;
    }

    @media (max-width: 800px) {
      .admin-layout {
        grid-template-columns: 1fr;
      }

      .admin-panel {
        padding: 18px;
      }
    }

    @media (max-width: 480px) {
      .admin-fields,
      .mutation-options {
        grid-template-columns: 1fr;
      }

      .stock-row {
        flex-direction: column;
        align-items: flex-start;
      }

      .admin-tools {
        justify-content: center;
      }
    }
  `;

  document.head.append(style);

  // -------------------------
  // PANEL MARKUP
  // -------------------------

  const tools = document.createElement("div");
  tools.className = "admin-tools";

  tools.innerHTML = `
    <nav class="view-nav" aria-label="Catalog mode">
      <button type="button" class="view-button"
        data-view="sell" aria-pressed="true">
        Jual Pet
      </button>

      <button type="button" class="view-button"
        data-view="buy" aria-pressed="false">
        Beli Pet
      </button>
    </nav>

    <div class="tool-actions">
      <button type="button" class="admin-btn" id="toggle-admin"
        aria-expanded="false" aria-controls="admin-panel">
        Manage stock &amp; Joko
      </button>

      <button type="button" class="admin-btn" id="capture-button">
        Screenshot mode
      </button>
    </div>
  `;

  const panel = document.createElement("section");
  panel.className = "admin-panel";
  panel.id = "admin-panel";
  panel.hidden = true;

  panel.innerHTML = `
    <div class="admin-header-bar">
      <div>
        <h1 class="admin-heading" id="manager-title">Catalog, Joko &amp; Board Manager</h1>
        <p class="admin-note">
          Data tersimpan di browser ini. Isi salah satu harga (Token atau Rupiah), kolom pasangannya terisi otomatis sesuai kurs di bawah.
        </p>
      </div>

      <div class="admin-actions" style="margin-top:0">
        <button type="button" class="admin-btn" id="export-backup">
          Export Backup (.json)
        </button>
        <button type="button" class="admin-btn" id="import-backup">
          Import Backup
        </button>
        <input type="file" id="import-file" accept="application/json,.json" hidden>
      </div>
    </div>

    <!-- KURS TOKEN <-> RUPIAH & PEMBULATAN -->
    <form class="rate-bar" id="rate-form">
      <div class="rate-bar-group">
        <label class="rate-field">
          Kurs: 1.000 Token = Berapa Rupiah (Rp)?
          <input id="rate-idr-per-1k" type="number" min="1" max="999999999" step="1" required value="50000">
        </label>

        <div class="rate-unit-hint" id="rate-unit-hint">
          1 Token = Rp 50
        </div>

        <div class="rate-round-toggle">
          <label class="admin-check">
            <input type="checkbox" id="rate-auto-round" checked>
            Bulatkan otomatis
          </label>
        </div>

        <label class="rate-field">
          Pembulatan Token
          <select id="rate-token-step">
            <option value="1">Bilangan bulat (1)</option>
            <option value="5">Kelipatan 5</option>
            <option value="10">Kelipatan 10</option>
            <option value="50">Kelipatan 50</option>
            <option value="100">Kelipatan 100</option>
          </select>
        </label>

        <label class="rate-field">
          Pembulatan Rupiah
          <select id="rate-idr-step">
            <option value="1">Bilangan bulat (Rp 1)</option>
            <option value="100">Kelipatan Rp 100</option>
            <option value="500" selected>Kelipatan Rp 500</option>
            <option value="1000">Kelipatan Rp 1.000</option>
          </select>
        </label>
      </div>

      <button type="submit" class="admin-btn accent-gold" id="save-rate-btn">
        Simpan Kurs &amp; Update Massal
      </button>
    </form>

    <div class="admin-tabs" role="tablist" aria-label="Manager sections">
      <button type="button" class="tab-button" role="tab" data-tab="pets" aria-selected="true">
        1. Kelola Pet (Jual / Beli)
      </button>
      <button type="button" class="tab-button" role="tab" data-tab="joko" aria-selected="false">
        2. Price List Jasa Joko
      </button>
      <button type="button" class="tab-button" role="tab" data-tab="board" aria-selected="false">
        3. Free Board (Pengumuman)
      </button>
    </div>

    <!-- TAB 1: KELOLA PET -->
    <div id="tab-panel-pets">
      <div class="admin-layout">
        <form id="pet-form">
          <h2 class="admin-section-title" id="form-title">Add pet</h2>
          <input type="hidden" id="pet-id">

          <div class="admin-fields">
            <label class="admin-field full">
              Pet name
              <input id="pet-name" type="text"
                maxlength="60" required placeholder="Raccoon">
            </label>

            <div class="admin-field">
              <label for="pet-weight" id="weight-label">Min Weight (kg)</label>
              <input id="pet-weight" type="number"
                min="0.01" max="999999" step="0.01" required placeholder="1.2">
              <div class="inline-check-wrap" id="any-weight-wrap" hidden>
                <label class="admin-check">
                  <input type="checkbox" id="any-weight">
                  Any kg
                </label>
              </div>
            </div>

            <label class="admin-field" id="max-weight-field">
              Max Weight (kg) · opsional
              <input id="pet-max-weight" type="number"
                min="0.01" max="999999" step="0.01" placeholder="3.5 (kosongkan jika 1 angka)">
            </label>

            <label class="admin-field" id="stock-field">
              Stock
              <input id="pet-stock" type="number"
                min="0" max="999999" step="1" value="1" required>
            </label>

            <label class="admin-field">
              <span id="price-label">Price (Tokens) · auto-konversi</span>
              <input id="pet-price" type="number"
                min="0" max="999999999" step="1" placeholder="500">
            </label>

            <label class="admin-field">
              <span id="idr-label">Price (Rupiah / Rp) · auto-konversi</span>
              <input id="pet-idr" type="number"
                min="0" max="999999999" step="1" placeholder="25000">
            </label>
          </div>

          <!-- Multi-mutation untuk Jual Pet -->
          <fieldset class="mutation-picker" id="sell-mutation-field">
            <legend>Mutations (bisa pilih lebih dari satu)</legend>
            <p class="mutation-hint">
              Centang semua mutasi yang tersedia pada stok pet ini. Jika tidak ada yang dicentang, akan tampil sebagai <strong>Normal</strong>.
            </p>

            <div class="mutation-options" style="margin-top:0">
              ${MUTATIONS.map(
                (mutation) => `
                  <label class="admin-check">
                    <input type="checkbox"
                      name="sell-mutation" value="${mutation}">
                    ${mutation}
                  </label>
                `,
              ).join("")}
            </div>
          </fieldset>

          <!-- Multi-mutation untuk Beli Pet -->
          <fieldset class="mutation-picker" id="buy-mutation-field" hidden>
            <legend>Accepted mutations</legend>

            <label class="admin-check">
              <input type="checkbox" id="any-mutation" checked>
              Any mutation
            </label>

            <div class="mutation-options">
              ${MUTATIONS.map(
                (mutation) => `
                  <label class="admin-check">
                    <input type="checkbox"
                      name="wanted-mutation" value="${mutation}">
                    ${mutation}
                  </label>
                `,
              ).join("")}
            </div>
          </fieldset>

          <div class="admin-actions">
            <button class="admin-btn primary" type="submit" id="save-pet">
              Save pet
            </button>

            <button class="admin-btn" type="button" id="reset-form">
              Clear / Cancel
            </button>
          </div>
        </form>

        <section>
          <h2 class="admin-section-title">Photo library</h2>

          <label class="admin-field">
            Upload pet photo
            <input id="photo-upload" type="file"
              accept="image/png,image/jpeg,image/webp">
          </label>

          <div class="traderie-box">
            <span>Foto pet yang diinginkan tidak ada di perangkat?</span>
            <a class="admin-btn link-external"
              href="https://traderie.com"
              target="_blank"
              rel="noopener noreferrer">
              Cari &amp; Download di Traderie.com &#8599;
            </a>
          </div>

          <p class="admin-note" style="margin:10px 0">
            PNG, JPG atau WebP. Maksimal 5 MB per foto.
            Pilih foto sebelum menyimpan pet. Library dipakai bersama oleh halaman jual dan beli.
          </p>

          <div class="photo-gallery" id="photo-gallery"></div>

          <div class="photo-selection" id="photo-selection">
            No photo selected.
          </div>

          <div class="admin-actions">
            <button class="admin-btn" type="button" id="clear-photo">
              Clear selection
            </button>

            <button class="admin-btn danger" type="button" id="delete-photo">
              Delete selected photo
            </button>
          </div>
        </section>
      </div>

      <section class="admin-stock">
        <div class="stock-header-bar">
          <h2 class="admin-section-title" id="stock-title" style="margin:0">Your stock</h2>
          <input type="search" class="stock-search" id="stock-search" placeholder="Cari nama pet...">
        </div>
        <div class="stock-list" id="stock-list"></div>
      </section>
    </div>

    <!-- TAB 2: PRICE LIST JASA JOKO (CRUD) -->
    <div id="tab-panel-joko" hidden>
      <div class="admin-layout">
        <form id="joko-form">
          <h2 class="admin-section-title" id="joko-form-title">Tambah Jasa Joko</h2>
          <input type="hidden" id="joko-id">

          <div class="admin-fields">
            <label class="admin-field full">
              Nama Jasa Joko
              <input id="joko-name" type="text" maxlength="60" required
                placeholder="Contoh: Joko Mutasi Inferno">
            </label>

            <label class="admin-field full">
              Keterangan singkat (opsional)
              <input id="joko-note" type="text" maxlength="80"
                placeholder="Contoh: Proses cepat & amanah">
            </label>

            <label class="admin-field">
              Harga Token (auto-konversi)
              <input id="joko-token" type="number" min="0" max="999999999" step="1"
                placeholder="150">
            </label>

            <label class="admin-field">
              Harga Rupiah / Rp (auto-konversi)
              <input id="joko-idr" type="number" min="0" max="999999999" step="1"
                placeholder="7500">
            </label>
          </div>

          <div class="admin-actions">
            <button class="admin-btn primary" type="submit" id="save-joko">
              Simpan Jasa Joko
            </button>
            <button class="admin-btn" type="button" id="reset-joko">
              Clear / Cancel
            </button>
          </div>
        </form>

        <section>
          <h2 class="admin-section-title" id="joko-count-title">Daftar Jasa Joko</h2>
          <p class="admin-note" style="margin-bottom:12px">
            Daftar ini tampil otomatis di bagian kiri bawah saat <strong>Screenshot mode</strong> aktif.
          </p>
          <div class="stock-list" id="joko-admin-list"></div>
        </section>
      </div>
    </div>

    <!-- TAB 3: FREE BOARD -->
    <div id="tab-panel-board" hidden>
      <form id="board-form" style="max-width:760px">
        <h2 class="admin-section-title">Pengaturan Free Board (Kanan Bawah Screenshot Mode)</h2>

        <div class="admin-fields">
          <label class="admin-field full">
            Judul Board (Custom)
            <input id="board-title-input" type="text" maxlength="50" required
              placeholder="INFO & CARA ORDER">
          </label>

          <label class="admin-field full">
            Isi Pengumuman / Penjelasan (gunakan tanda "-" di awal baris untuk membuat poin)
            <textarea id="board-content-input" maxlength="800"
              placeholder="- Add Roblox: @sonjoritan12&#10;- Join server untuk transaksi"></textarea>
          </label>
        </div>

        <div class="admin-actions">
          <button class="admin-btn primary" type="submit">
            Simpan Free Board
          </button>
        </div>
      </form>
    </div>

    <p class="admin-message" id="admin-message"
      role="status" aria-live="polite"></p>
  `;

  workspace.insertBefore(tools, catalog);
  workspace.append(panel);

  const rateForm = $("rate-form");
  const form = $("pet-form");
  const jokoForm = $("joko-form");
  const boardForm = $("board-form");

  function notify(text, error = false) {
    $("admin-message").textContent = text;
    $("admin-message").dataset.error = String(error);
  }

  // -------------------------
  // DATABASE + MIGRATION
  // -------------------------

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("pet-stock-catalog", 1);

      request.onupgradeneeded = () => {
        request.result.createObjectStore("app");
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);

      request.onblocked = () => {
        notify("Tutup tab katalog lain lalu reload.", true);
      };
    });
  }

  function readState() {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("app", "readonly");
      const request = transaction.objectStore("app").get("state");

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function writeState(next) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("app", "readwrite");

      transaction.objectStore("app").put(next, "state");

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () =>
        reject(transaction.error || new Error("Storage transaction aborted."));
    });
  }

  function migrateState(saved) {
    const source = saved || {};
    const pets = Array.isArray(source.pets) ? source.pets : [];
    const requests = Array.isArray(source.requests) ? source.requests : [];

    const rateConfig =
      source.rateConfig && typeof source.rateConfig === "object"
        ? {
            idrPerThousand:
              Number(source.rateConfig.idrPerThousand) > 0
                ? Number(source.rateConfig.idrPerThousand)
                : 50000,
            autoRound: source.rateConfig.autoRound !== false,
            tokenRoundStep: Number(source.rateConfig.tokenRoundStep) || 1,
            idrRoundStep: Number(source.rateConfig.idrRoundStep) || 500,
          }
        : createDefaultRateConfig();

    const services = Array.isArray(source.services)
      ? source.services.map((srv) => {
          const tokenPrice =
            srv.tokenPrice !== null &&
            srv.tokenPrice !== undefined &&
            srv.tokenPrice !== ""
              ? Number(srv.tokenPrice)
              : null;
          const idrPrice =
            srv.idrPrice !== null &&
            srv.idrPrice !== undefined &&
            srv.idrPrice !== ""
              ? Number(srv.idrPrice)
              : null;
          const priceBase =
            srv.priceBase === "idr" ||
            (tokenPrice === null && idrPrice !== null)
              ? "idr"
              : "token";

          return {
            id: srv.id || makeId(),
            name: String(srv.name || "").trim(),
            note: String(srv.note || "").trim(),
            tokenPrice,
            idrPrice,
            priceBase,
          };
        })
      : createDefaultServices();

    const board =
      source.board && typeof source.board === "object"
        ? {
            title: String(source.board.title || "INFO & CARA ORDER"),
            content: String(source.board.content ?? ""),
          }
        : createDefaultBoard();

    return {
      version: 5,
      rateConfig,

      pets: pets.map((pet) => {
        const {
          age,
          sold,
          stock,
          mutation,
          mutations,
          weight,
          minWeight,
          maxWeight,
          price,
          tokenPrice,
          idrPrice,
          priceBase,
          ...remaining
        } = pet;

        const normalizedMutations = Array.isArray(mutations)
          ? mutations.filter((item) => MUTATIONS.includes(item))
          : typeof mutation === "string" && MUTATIONS.includes(mutation)
            ? [mutation]
            : [];

        const normalizedMinWeight = Number(minWeight ?? weight ?? 1) || 1;
        const normalizedMaxWeight =
          maxWeight !== null &&
          maxWeight !== undefined &&
          maxWeight !== "" &&
          Number(maxWeight) > normalizedMinWeight
            ? Number(maxWeight)
            : null;

        const resolvedToken =
          tokenPrice !== undefined
            ? tokenPrice
            : price !== undefined
              ? Number(price)
              : null;

        const resolvedIdr = idrPrice !== undefined ? idrPrice : null;
        const resolvedBase =
          priceBase === "idr" ||
          (resolvedToken === null && resolvedIdr !== null)
            ? "idr"
            : "token";

        return {
          ...remaining,
          minWeight: normalizedMinWeight,
          maxWeight: normalizedMaxWeight,
          tokenPrice: resolvedToken,
          idrPrice: resolvedIdr,
          priceBase: resolvedBase,
          mutations: normalizedMutations,
          stock: Number.isInteger(stock)
            ? Math.max(0, Math.min(999999, stock))
            : sold
              ? 0
              : 1,
        };
      }),

      requests: requests.map((req) => {
        const resolvedToken =
          req.tokenPrice !== undefined
            ? req.tokenPrice
            : req.price !== undefined
              ? Number(req.price)
              : null;
        const resolvedIdr = req.idrPrice !== undefined ? req.idrPrice : null;
        const resolvedBase =
          req.priceBase === "idr" ||
          (resolvedToken === null && resolvedIdr !== null)
            ? "idr"
            : "token";

        return {
          ...req,
          anyWeight: Boolean(req.anyWeight),
          weight: req.anyWeight ? null : Number(req.weight) || 1,
          tokenPrice: resolvedToken,
          idrPrice: resolvedIdr,
          priceBase: resolvedBase,
          anyMutation: Boolean(req.anyMutation),
          mutations: Array.isArray(req.mutations)
            ? req.mutations.filter((item) => MUTATIONS.includes(item))
            : [],
        };
      }),

      photos: Array.isArray(source.photos) ? source.photos : [],
      services,
      board,
    };
  }

  async function commit(next) {
    await writeState(next);
    state = next;
    renderAll();
    restartAutoSlide();
  }

  function getDraftRateConfig() {
    const rawRate = Number($("rate-idr-per-1k").value);
    return {
      idrPerThousand:
        Number.isFinite(rawRate) && rawRate > 0
          ? rawRate
          : state.rateConfig.idrPerThousand,
      autoRound: $("rate-auto-round").checked,
      tokenRoundStep: Number($("rate-token-step").value) || 1,
      idrRoundStep: Number($("rate-idr-step").value) || 1,
    };
  }

  function updateRatePreview() {
    const cfg = getDraftRateConfig();
    const perSingleToken = cfg.idrPerThousand / 1000;
    const formattedSingle = new Intl.NumberFormat("id-ID", {
      maximumFractionDigits: 2,
    }).format(perSingleToken);

    $("rate-unit-hint").textContent = `1 Token = Rp ${formattedSingle}`;
    $("rate-token-step").disabled = busy || !ready || !cfg.autoRound;
    $("rate-idr-step").disabled = busy || !ready || !cfg.autoRound;
  }

  function syncRateFormInputs() {
    const cfg = state.rateConfig || createDefaultRateConfig();
    $("rate-idr-per-1k").value = cfg.idrPerThousand;
    $("rate-auto-round").checked = Boolean(cfg.autoRound);
    $("rate-token-step").value = String(cfg.tokenRoundStep || 1);
    $("rate-idr-step").value = String(cfg.idrRoundStep || 500);
    updateRatePreview();
  }

  function syncFormControls() {
    const buying = currentView === "buy";
    const anyWeight = buying && $("any-weight").checked;

    $("pet-weight").disabled = busy || !ready || anyWeight;
    $("pet-weight").required = !anyWeight;

    $("any-weight").disabled = busy || !ready || !buying;
    $("pet-max-weight").disabled = busy || !ready || buying;

    $("pet-stock").disabled = busy || !ready || buying;
    $("pet-stock").required = !buying;

    panel.querySelectorAll('[name="sell-mutation"]').forEach((input) => {
      input.disabled = busy || !ready || buying;
    });

    $("any-mutation").disabled = busy || !ready || !buying;

    panel.querySelectorAll('[name="wanted-mutation"]').forEach((input) => {
      input.disabled = busy || !ready || !buying || $("any-mutation").checked;
    });

    updateRatePreview();
  }

  function setBusy(value) {
    busy = value;

    panel
      .querySelectorAll("button, input, select, textarea")
      .forEach((control) => {
        control.disabled = value || !ready;
      });

    tools.querySelectorAll("[data-view]").forEach((button) => {
      button.disabled = value || !ready;
    });

    syncFormControls();
  }

  async function runAction(action) {
    if (busy || !ready) return;

    setBusy(true);

    try {
      await action();
    } catch (error) {
      console.error(error);
      notify(
        "Perubahan gagal disimpan. Penyimpanan browser mungkin penuh atau tidak tersedia.",
        true,
      );
    } finally {
      setBusy(false);
    }
  }

  // -------------------------
  // LIVE AUTO-FILL PRICE EVENTS
  // -------------------------

  function handleDualPriceInput(sourceField, targetField, direction) {
    const raw = sourceField.value.trim();
    if (raw === "") {
      targetField.value = "";
      return;
    }

    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return;

    const cfg = getDraftRateConfig();
    if (direction === "token-to-idr") {
      targetField.value = String(convertTokenToIdr(num, cfg));
    } else {
      targetField.value = String(convertIdrToToken(num, cfg));
    }
  }

  $("pet-price").addEventListener("input", () => {
    petPriceBase = "token";
    handleDualPriceInput($("pet-price"), $("pet-idr"), "token-to-idr");
  });

  $("pet-idr").addEventListener("input", () => {
    petPriceBase = "idr";
    handleDualPriceInput($("pet-idr"), $("pet-price"), "idr-to-token");
  });

  $("joko-token").addEventListener("input", () => {
    jokoPriceBase = "token";
    handleDualPriceInput($("joko-token"), $("joko-idr"), "token-to-idr");
  });

  $("joko-idr").addEventListener("input", () => {
    jokoPriceBase = "idr";
    handleDualPriceInput($("joko-idr"), $("joko-token"), "idr-to-token");
  });

  // -------------------------
  // RATE & BULK UPDATE SUBMIT
  // -------------------------

  $("rate-idr-per-1k").addEventListener("input", updateRatePreview);
  $("rate-auto-round").addEventListener("change", updateRatePreview);
  $("rate-token-step").addEventListener("change", updateRatePreview);
  $("rate-idr-step").addEventListener("change", updateRatePreview);

  rateForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || !ready || !rateForm.reportValidity()) return;

    const idrPerThousand = Number($("rate-idr-per-1k").value);
    if (!Number.isFinite(idrPerThousand) || idrPerThousand <= 0) {
      notify("Masukkan nominal Rupiah per 1.000 Token dengan benar.", true);
      return;
    }

    const nextConfig = {
      idrPerThousand: Math.round(idrPerThousand),
      autoRound: $("rate-auto-round").checked,
      tokenRoundStep: Number($("rate-token-step").value) || 1,
      idrRoundStep: Number($("rate-idr-step").value) || 1,
    };

    runAction(async () => {
      const next = structuredClone(state);
      next.rateConfig = nextConfig;

      next.pets = next.pets.map((pet) =>
        recalculateItemPrices(pet, nextConfig),
      );
      next.requests = next.requests.map((req) =>
        recalculateItemPrices(req, nextConfig),
      );
      next.services = next.services.map((srv) =>
        recalculateItemPrices(srv, nextConfig),
      );

      await commit(next);

      // Refresh juga angka yang sedang diketik di form jika belum disimpan
      if ($("pet-price").value !== "" || $("pet-idr").value !== "") {
        if (petPriceBase === "idr" && $("pet-idr").value !== "") {
          handleDualPriceInput($("pet-idr"), $("pet-price"), "idr-to-token");
        } else if ($("pet-price").value !== "") {
          handleDualPriceInput($("pet-price"), $("pet-idr"), "token-to-idr");
        }
      }

      if ($("joko-token").value !== "" || $("joko-idr").value !== "") {
        if (jokoPriceBase === "idr" && $("joko-idr").value !== "") {
          handleDualPriceInput($("joko-idr"), $("joko-token"), "idr-to-token");
        } else if ($("joko-token").value !== "") {
          handleDualPriceInput($("joko-token"), $("joko-idr"), "token-to-idr");
        }
      }

      const totalUpdated =
        next.pets.length + next.requests.length + next.services.length;
      notify(
        `Kurs disimpan (1.000 Token = ${formatIdrAmount(nextConfig.idrPerThousand)}) & ${totalUpdated} item diperbarui massal.`,
      );
    });
  });

  // -------------------------
  // CARD & BOARD RENDERING
  // -------------------------

  function renderVisual(item) {
    const photo = state.photos.find((entry) => entry.id === item.photoId);

    if (photo) {
      return `
        <img class="pet-image"
          src="${escapeHTML(photo.dataUrl)}"
          alt="${escapeHTML(item.name)}">
      `;
    }

    return `
      <div class="photo-placeholder">
        <svg aria-hidden="true">
          <use href="#icon-photo"></use>
        </svg>
        <span>Pet photo</span>
      </div>
    `;
  }

  function renderBadge(mutation) {
    return `
      <span class="mutation mutation--${mutationClass(mutation)}">
        ${escapeHTML(mutation)}
      </span>
    `;
  }

  function renderMutationList(mutations) {
    if (mutations.length <= MAX_VISIBLE_BADGES) {
      return mutations.map(renderBadge).join("");
    }

    const visible = mutations.slice(0, MAX_VISIBLE_BADGES);
    const hiddenCount = mutations.length - MAX_VISIBLE_BADGES;

    return `
      ${visible.map(renderBadge).join("")}
      <span class="mutation mutation--more" title="${escapeHTML(mutations.join(", "))}">
        +${hiddenCount}
      </span>
    `;
  }

  function renderPriceStack(item) {
    const hasToken =
      item.tokenPrice !== null &&
      item.tokenPrice !== undefined &&
      Number.isFinite(Number(item.tokenPrice));
    const hasIdr =
      item.idrPrice !== null &&
      item.idrPrice !== undefined &&
      Number.isFinite(Number(item.idrPrice));

    const tokenText = hasToken ? formatTokenAmount(item.tokenPrice) : "";
    const idrText = hasIdr ? formatIdrAmount(item.idrPrice) : "";
    const compactToken = tokenText.length >= 6;

    return `
      <div class="price-stack">
        ${
          hasToken
            ? `
          <div class="price${compactToken ? " is-compact" : ""}" aria-label="${Number(item.tokenPrice)} tokens">
            <svg class="token-icon" aria-hidden="true">
              <use href="#icon-token"></use>
            </svg>
            ${tokenText}
          </div>
        `
            : ""
        }
        ${
          hasIdr
            ? `
          <div class="price-idr${!hasToken ? " is-only" : ""}">
            ${escapeHTML(idrText)}
          </div>
        `
            : ""
        }
      </div>
    `;
  }

  function renderSellCard(pet, position) {
    const badges =
      Array.isArray(pet.mutations) && pet.mutations.length > 0
        ? pet.mutations
        : ["Normal"];

    return `
      <article class="pet-card${pet.stock === 0 ? " is-sold" : ""}">
        <div class="pet-visual">
          <span class="stock-id">${position}</span>

          ${renderVisual(pet)}

          <div class="sold-label"><span>SOLD</span></div>
        </div>

        <div class="pet-info">
          <h2 class="pet-name">${escapeHTML(pet.name)}</h2>

          <div class="mutation-list">
            ${renderMutationList(badges)}
          </div>

          <div class="pet-bottom">
            <dl class="pet-stats">
              <div class="stat">
                <dt>Weight</dt>
                <dd>
                  ${formatSellWeight(pet)}
                  <span class="unit">kg</span>
                </dd>
              </div>

              <div class="stat">
                <dt>Stock</dt>
                <dd>${pet.stock}</dd>
              </div>
            </dl>

            ${renderPriceStack(pet)}
          </div>
        </div>
      </article>
    `;
  }

  function renderBuyCard(pet, position) {
    const mutations = pet.anyMutation ? ["Any mutation"] : pet.mutations;
    const weightText = pet.anyWeight
      ? "Any kg"
      : `${numberFormat.format(pet.weight)} kg`;

    return `
      <article class="pet-card buy-card">
        <div class="pet-visual">
          <span class="stock-id">${position}</span>
          <span class="trade-you">YOU</span>

          ${renderVisual(pet)}
        </div>

        <div class="pet-info">
          <h2 class="pet-name">${escapeHTML(pet.name)}</h2>

          <div class="mutation-list">
            ${renderMutationList(mutations)}
          </div>

          <div class="buy-weight">
            Weight:
            <span>${weightText}</span>
          </div>

          <div class="buy-offer">
            <span class="trade-me">ME</span>
            ${renderPriceStack(pet)}
          </div>
        </div>
      </article>
    `;
  }

  function renderCaptureBoards() {
    const jokoListEl = $("capture-joko-list");
    const boardTitleEl = $("capture-board-title");
    const boardBodyEl = $("capture-board-body");

    if (jokoListEl) {
      const services = state.services || [];
      jokoListEl.classList.toggle("is-dense", services.length > 4);

      if (!services.length) {
        jokoListEl.innerHTML = `<div class="board-empty">Belum ada daftar jasa Joko.</div>`;
      } else {
        jokoListEl.innerHTML = services
          .map(
            (srv) => `
            <div class="joko-item">
              <div class="joko-info">
                <div class="joko-name">${escapeHTML(srv.name)}</div>
                ${srv.note ? `<div class="joko-note">${escapeHTML(srv.note)}</div>` : ""}
              </div>
              <div class="joko-prices">
                ${renderPriceStack(srv)}
              </div>
            </div>
          `,
          )
          .join("");
      }
    }

    if (boardTitleEl) {
      boardTitleEl.textContent = state.board?.title || "INFO & CARA ORDER";
    }

    if (boardBodyEl) {
      const rawLines = String(state.board?.content ?? "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      if (!rawLines.length) {
        boardBodyEl.innerHTML = `<div class="board-empty">Belum ada pengumuman di board.</div>`;
      } else {
        boardBodyEl.innerHTML = rawLines
          .map((line) => {
            if (/^[-•*]\s+/.test(line)) {
              const clean = line.replace(/^[-•*]\s+/, "");
              return `<div class="board-bullet"><span>${escapeHTML(clean)}</span></div>`;
            }
            return `<p class="board-line">${escapeHTML(line)}</p>`;
          })
          .join("");
      }
    }
  }

  function renderCaptureMarquee() {
    const viewport = $("marquee-viewport");
    if (!viewport) return;

    const items = getItems();

    if (!items.length) {
      viewport.innerHTML = `
        <div class="marquee-empty">
          ${
            currentView === "sell"
              ? "Belum ada pet yang dijual."
              : "Belum ada daftar pet yang dicari."
          }
        </div>
      `;
      return;
    }

    const baseCards = items.map((item, index) => {
      const position = String(index + 1).padStart(2, "0");
      return currentView === "sell"
        ? renderSellCard(item, position)
        : renderBuyCard(item, position);
    });

    const repeatedCards = [];
    while (repeatedCards.length < 8) {
      repeatedCards.push(...baseCards);
    }

    const groupHTML = repeatedCards.join("");
    const durationSeconds = Math.max(
      18,
      Math.round(repeatedCards.length * 3.8),
    );

    viewport.innerHTML = `
      <div class="marquee-track" style="--marquee-duration: ${durationSeconds}s">
        <div class="marquee-group">${groupHTML}</div>
        <div class="marquee-group" aria-hidden="true">${groupHTML}</div>
      </div>
    `;
  }

  let autoEnabled = true;

  function renderSlideControls() {
    if (!slideControls) return;

    const totalPages = getPageCount();

    slideControls.innerHTML = `
      <button class="slide-button" type="button"
        data-page="previous" aria-label="Previous slide"
        ${totalPages <= 1 ? "disabled" : ""}>
        &#8592;
      </button>

      <div class="slide-counter">
        <span>${String(page + 1).padStart(2, "0")}</span>
        / ${String(totalPages).padStart(2, "0")}
      </div>

      <button class="slide-button" type="button"
        data-page="next" aria-label="Next slide"
        ${totalPages <= 1 ? "disabled" : ""}>
        &#8594;
      </button>

      <button class="auto-button" type="button"
        data-auto aria-pressed="${autoEnabled}">
        Auto: ${autoEnabled ? "ON · 8s" : "OFF"}
      </button>
    `;
  }

  function renderCatalog(animate = false) {
    const items = getItems();
    const totalPages = getPageCount();

    page = Math.max(0, Math.min(page, totalPages - 1));

    if (slideAnimation) {
      slideAnimation.cancel();
      slideAnimation = null;
    }

    if (!items.length) {
      grid.innerHTML = `
        <div class="catalog-empty">
          <strong>
            ${currentView === "sell" ? "No pets in stock" : "No wanted pets"}
          </strong>

          <span>
            ${
              currentView === "sell"
                ? "Tambahkan pet melalui Manage stock & Joko."
                : "Tambahkan pet yang dicari melalui Manage wanted pets."
            }
          </span>
        </div>
      `;
    } else {
      const visible = items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

      grid.innerHTML = visible
        .map((item, index) => {
          const position = String(page * PAGE_SIZE + index + 1).padStart(
            2,
            "0",
          );

          return currentView === "sell"
            ? renderSellCard(item, position)
            : renderBuyCard(item, position);
        })
        .join("");
    }

    renderSlideControls();
    renderCaptureMarquee();
    renderCaptureBoards();

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (animate && !reducedMotion && typeof grid.animate === "function") {
      slideAnimation = grid.animate(
        [
          { opacity: 0, transform: "translateY(6px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        {
          duration: 450,
          easing: "ease-out",
        },
      );
    }
  }

  function renderGallery() {
    $("photo-gallery").innerHTML = state.photos
      .map(
        (photo) => `
          <button type="button" class="gallery-item"
            data-photo-id="${escapeHTML(photo.id)}"
            aria-label="Select ${escapeHTML(photo.name)}"
            aria-pressed="${photo.id === selectedPhotoId}"
            ${busy || !ready ? "disabled" : ""}>
            <img src="${escapeHTML(photo.dataUrl)}"
              alt="${escapeHTML(photo.name)}">
          </button>
        `,
      )
      .join("");

    const selected = state.photos.find((photo) => photo.id === selectedPhotoId);

    $("photo-selection").textContent = selected
      ? `Selected: ${selected.name}`
      : "No photo selected.";
  }

  function formatAdminPriceSummary(item) {
    const parts = [];
    if (
      item.tokenPrice !== null &&
      item.tokenPrice !== undefined &&
      Number.isFinite(Number(item.tokenPrice))
    ) {
      parts.push(`${numberFormat.format(item.tokenPrice)} tokens`);
    }
    if (
      item.idrPrice !== null &&
      item.idrPrice !== undefined &&
      Number.isFinite(Number(item.idrPrice))
    ) {
      parts.push(formatIdrAmount(item.idrPrice));
    }
    return parts.join(" / ") || "0";
  }

  function renderStock() {
    const buying = currentView === "buy";
    const allItems = getItems();
    const query = stockSearchQuery.trim().toLowerCase();
    const isFiltering = query.length > 0;

    const filteredItems = isFiltering
      ? allItems.filter((pet) => pet.name.toLowerCase().includes(query))
      : allItems;

    $("stock-title").textContent =
      `${buying ? "Wanted pets" : "Your stock"} (${filteredItems.length}${isFiltering ? ` / ${allItems.length}` : ""})`;

    if (!allItems.length) {
      $("stock-list").innerHTML = `<p class="admin-note">Belum ada pet.</p>`;
      return;
    }

    if (!filteredItems.length) {
      $("stock-list").innerHTML =
        `<p class="admin-note">Tidak ditemukan pet dengan kata kunci "${escapeHTML(stockSearchQuery)}".</p>`;
      return;
    }

    $("stock-list").innerHTML = filteredItems
      .map((pet, index) => {
        const mutationText = buying
          ? pet.anyMutation
            ? "Any mutation"
            : pet.mutations.join(" / ")
          : pet.mutations && pet.mutations.length
            ? pet.mutations.join(" / ")
            : "Normal";

        const weightDisplay =
          buying && pet.anyWeight
            ? "Any kg"
            : buying
              ? `${numberFormat.format(pet.weight)} kg`
              : `${formatSellWeight(pet)} kg`;

        return `
          <div class="stock-row">
            <div class="stock-row-info">
              <span class="stock-row-name">
                ${escapeHTML(pet.name)}
                ${!buying && pet.stock === 0 ? " · SOLD" : ""}
              </span>

              <span class="stock-row-meta">
                ${weightDisplay}
                · ${escapeHTML(mutationText)}
                · ${escapeHTML(formatAdminPriceSummary(pet))}
                ${!buying ? ` · Stock ${pet.stock}` : ""}
              </span>
            </div>

            <div class="stock-row-actions">
              ${
                !isFiltering
                  ? `
                <button type="button" class="order-button"
                  data-move-pet="${escapeHTML(pet.id)}"
                  data-dir="-1"
                  title="Geser ke atas"
                  aria-label="Geser ${escapeHTML(pet.name)} ke atas"
                  ${busy || !ready || index === 0 ? "disabled" : ""}>
                  &#8593;
                </button>
                <button type="button" class="order-button"
                  data-move-pet="${escapeHTML(pet.id)}"
                  data-dir="1"
                  title="Geser ke bawah"
                  aria-label="Geser ${escapeHTML(pet.name)} ke bawah"
                  ${busy || !ready || index === filteredItems.length - 1 ? "disabled" : ""}>
                  &#8595;
                </button>
              `
                  : ""
              }

              ${
                !buying
                  ? `
                <div class="quantity-control">
                  <button type="button" class="quantity-button"
                    data-quantity="${escapeHTML(pet.id)}"
                    data-delta="-1"
                    aria-label="Kurangi stok ${escapeHTML(pet.name)}"
                    ${busy || !ready || pet.stock === 0 ? "disabled" : ""}>
                    −
                  </button>

                  <span class="quantity-value">${pet.stock}</span>

                  <button type="button" class="quantity-button"
                    data-quantity="${escapeHTML(pet.id)}"
                    data-delta="1"
                    aria-label="Tambah stok ${escapeHTML(pet.name)}"
                    ${busy || !ready || pet.stock >= 999999 ? "disabled" : ""}>
                    +
                  </button>
                </div>
              `
                  : ""
              }

              <button type="button" class="admin-btn"
                data-edit="${escapeHTML(pet.id)}"
                ${busy || !ready ? "disabled" : ""}>
                Edit
              </button>

              <button type="button" class="admin-btn danger"
                data-delete="${escapeHTML(pet.id)}"
                ${busy || !ready ? "disabled" : ""}>
                Delete
              </button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderJokoAdminList() {
    const services = state.services || [];
    $("joko-count-title").textContent = `Daftar Jasa Joko (${services.length})`;

    if (!services.length) {
      $("joko-admin-list").innerHTML =
        `<p class="admin-note">Belum ada jasa Joko.</p>`;
      return;
    }

    $("joko-admin-list").innerHTML = services
      .map(
        (srv, index) => `
        <div class="stock-row">
          <div class="stock-row-info">
            <span class="stock-row-name">${escapeHTML(srv.name)}</span>
            <span class="stock-row-meta">
              ${srv.note ? `${escapeHTML(srv.note)} · ` : ""}${escapeHTML(formatAdminPriceSummary(srv))}
            </span>
          </div>

          <div class="stock-row-actions">
            <button type="button" class="order-button"
              data-move-joko="${escapeHTML(srv.id)}"
              data-dir="-1"
              title="Geser ke atas"
              ${busy || !ready || index === 0 ? "disabled" : ""}>
              &#8593;
            </button>
            <button type="button" class="order-button"
              data-move-joko="${escapeHTML(srv.id)}"
              data-dir="1"
              title="Geser ke bawah"
              ${busy || !ready || index === services.length - 1 ? "disabled" : ""}>
              &#8595;
            </button>
            <button type="button" class="admin-btn"
              data-edit-joko="${escapeHTML(srv.id)}"
              ${busy || !ready ? "disabled" : ""}>
              Edit
            </button>
            <button type="button" class="admin-btn danger"
              data-delete-joko="${escapeHTML(srv.id)}"
              ${busy || !ready ? "disabled" : ""}>
              Delete
            </button>
          </div>
        </div>
      `,
      )
      .join("");
  }

  function syncBoardFormInputs() {
    $("board-title-input").value = state.board?.title || "";
    $("board-content-input").value = state.board?.content || "";
  }

  function renderAll() {
    syncRateFormInputs();
    renderCatalog();
    renderGallery();
    renderStock();
    renderJokoAdminList();
    syncBoardFormInputs();
  }

  // -------------------------
  // ADMIN TABS
  // -------------------------

  function switchAdminTab(tabName) {
    activeAdminTab = tabName;

    panel.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.setAttribute("aria-selected", String(btn.dataset.tab === tabName));
    });

    $("tab-panel-pets").hidden = tabName !== "pets";
    $("tab-panel-joko").hidden = tabName !== "joko";
    $("tab-panel-board").hidden = tabName !== "board";
  }

  panel.addEventListener("click", (event) => {
    const tabBtn = event.target.closest("[data-tab]");
    if (tabBtn) {
      switchAdminTab(tabBtn.dataset.tab);
    }
  });

  // -------------------------
  // VIEW + PET FORM
  // -------------------------

  function resetForm() {
    form.reset();

    $("pet-id").value = "";
    $("pet-stock").value = "1";
    $("any-weight").checked = false;
    $("any-mutation").checked = true;

    selectedPhotoId = "";
    petPriceBase = "token";

    const buying = currentView === "buy";

    $("form-title").textContent = buying ? "Add wanted pet" : "Add pet";
    $("save-pet").textContent = buying ? "Save wanted pet" : "Save pet";

    syncFormControls();
    renderGallery();
  }

  function updateViewUI() {
    const buying = currentView === "buy";

    tools.querySelectorAll("[data-view]").forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.view === currentView),
      );
    });

    $("toggle-admin").textContent = buying
      ? "Manage wanted, Joko & Board"
      : "Manage stock, Joko & Board";

    $("weight-label").textContent = buying ? "Weight (kg)" : "Min Weight (kg)";

    $("price-label").textContent = buying
      ? "Offer Tokens · auto-konversi"
      : "Price (Tokens) · auto-konversi";

    $("idr-label").textContent = buying
      ? "Offer Rupiah (Rp) · auto-konversi"
      : "Price (Rupiah / Rp) · auto-konversi";

    $("any-weight-wrap").hidden = !buying;
    $("max-weight-field").hidden = buying;
    $("stock-field").hidden = buying;
    $("sell-mutation-field").hidden = buying;
    $("buy-mutation-field").hidden = !buying;

    const titleText = buying ? "Buying Pet Catalog" : "Selling Pet Catalog";

    const label = document.querySelector(".workspace-label");
    if (label) {
      label.innerHTML = `
        <span class="workspace-dot"></span>
        ${titleText}
      `;
    }

    const captureTitle = $("capture-header-title");
    if (captureTitle) {
      captureTitle.textContent = titleText;
    }

    catalog.setAttribute(
      "aria-label",
      buying ? "Wanted pet catalog" : "Pet stock catalog",
    );

    document.title = `${titleText} · @sonjoritan12`;
  }

  function switchView(view) {
    if (busy || !ready || view === currentView) return;

    currentView = view;
    page = 0;

    updateViewUI();
    resetForm();
    renderAll();
    restartAutoSlide();

    notify(
      view === "sell" ? "Halaman jual pet." : "Halaman pet yang ingin dibeli.",
    );
  }

  tools.addEventListener("click", (event) => {
    const button = event.target.closest("[data-view]");
    if (button) switchView(button.dataset.view);
  });

  $("any-weight").addEventListener("change", syncFormControls);
  $("any-mutation").addEventListener("change", syncFormControls);

  $("stock-search").addEventListener("input", (event) => {
    stockSearchQuery = event.target.value;
    renderStock();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    if (busy || !ready || !form.reportValidity()) return;

    const buying = currentView === "buy";
    const key = buying ? "requests" : "pets";

    const id = $("pet-id").value;
    const name = $("pet-name").value.trim();
    const anyWeight = buying && $("any-weight").checked;
    const minWeight = anyWeight ? null : Number($("pet-weight").value);

    const rawMaxWeight = $("pet-max-weight").value.trim();
    const maxWeight =
      !buying && rawMaxWeight !== "" ? Number(rawMaxWeight) : null;

    const rawToken = $("pet-price").value.trim();
    const rawIdr = $("pet-idr").value.trim();
    const cfg = state.rateConfig;

    let tokenPrice = rawToken !== "" ? Number(rawToken) : null;
    let idrPrice = rawIdr !== "" ? Number(rawIdr) : null;

    if (tokenPrice !== null && idrPrice === null) {
      idrPrice = convertTokenToIdr(tokenPrice, cfg);
    } else if (idrPrice !== null && tokenPrice === null) {
      tokenPrice = convertIdrToToken(idrPrice, cfg);
    }

    const stock = Number($("pet-stock").value);

    const sellMutations = [
      ...panel.querySelectorAll('[name="sell-mutation"]:checked'),
    ].map((input) => input.value);

    const anyMutation = $("any-mutation").checked;
    const wantedMutations = [
      ...panel.querySelectorAll('[name="wanted-mutation"]:checked'),
    ].map((input) => input.value);

    if (
      !name ||
      name.length > 60 ||
      (!anyWeight &&
        (!Number.isFinite(minWeight) || minWeight <= 0 || minWeight > 999999))
    ) {
      notify("Isi nama dan berat pet dengan benar.", true);
      return;
    }

    if (
      maxWeight !== null &&
      (!Number.isFinite(maxWeight) ||
        maxWeight < minWeight ||
        maxWeight > 999999)
    ) {
      notify("Max Weight harus lebih besar atau sama dengan Min Weight.", true);
      return;
    }

    if (tokenPrice === null && idrPrice === null) {
      notify("Isi minimal salah satu harga (Token atau Rupiah).", true);
      return;
    }

    if (
      (tokenPrice !== null &&
        (!Number.isInteger(tokenPrice) ||
          tokenPrice < 0 ||
          tokenPrice > 999999999)) ||
      (idrPrice !== null &&
        (!Number.isInteger(idrPrice) || idrPrice < 0 || idrPrice > 999999999))
    ) {
      notify("Nominal harga Token atau Rupiah tidak valid.", true);
      return;
    }

    if (!buying && (!Number.isInteger(stock) || stock < 0 || stock > 999999)) {
      notify("Jumlah stok tidak valid.", true);
      return;
    }

    if (buying && !anyMutation && !wantedMutations.length) {
      notify("Pilih minimal satu mutasi atau Any mutation.", true);
      return;
    }

    if (!state.photos.some((photo) => photo.id === selectedPhotoId)) {
      notify("Upload atau pilih foto pet terlebih dahulu.", true);
      return;
    }

    const item = {
      id: id || makeId(),
      name,
      tokenPrice,
      idrPrice,
      priceBase: petPriceBase,
      photoId: selectedPhotoId,

      ...(buying
        ? {
            anyWeight,
            weight: minWeight,
            anyMutation,
            mutations: anyMutation ? [] : wantedMutations,
          }
        : {
            minWeight,
            maxWeight:
              maxWeight !== null && maxWeight > minWeight ? maxWeight : null,
            stock,
            mutations: sellMutations,
          }),
    };

    runAction(async () => {
      const next = structuredClone(state);

      if (id) {
        const index = next[key].findIndex((pet) => pet.id === id);

        if (index === -1) {
          notify("Pet ini sudah tidak ada.", true);
          return;
        }

        next[key][index] = item;
      } else {
        next[key].push(item);
        page = Math.floor((next[key].length - 1) / PAGE_SIZE);
      }

      await commit(next);
      resetForm();

      notify(id ? "Pet diperbarui." : "Pet ditambahkan.");
    });
  });

  $("reset-form").addEventListener("click", () => {
    resetForm();
    notify("Form dibersihkan.");
  });

  $("stock-list").addEventListener("click", (event) => {
    if (busy || !ready) return;

    const moveButton = event.target.closest("[data-move-pet]");
    const editButton = event.target.closest("[data-edit]");
    const deleteButton = event.target.closest("[data-delete]");
    const quantityButton = event.target.closest("[data-quantity]");

    const key = currentView === "sell" ? "pets" : "requests";

    if (moveButton) {
      if (moveButton.disabled) return;
      const id = moveButton.dataset.movePet;
      const dir = Number(moveButton.dataset.dir);

      runAction(async () => {
        const next = structuredClone(state);
        const list = next[key];
        const idx = list.findIndex((item) => item.id === id);
        const targetIdx = idx + dir;

        if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return;

        [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
        await commit(next);
        notify("Urutan pet diperbarui.");
      });
      return;
    }

    if (quantityButton && currentView === "sell") {
      if (quantityButton.disabled) return;

      const id = quantityButton.dataset.quantity;
      const delta = Number(quantityButton.dataset.delta);

      runAction(async () => {
        const next = structuredClone(state);
        const pet = next.pets.find((item) => item.id === id);

        if (!pet) return;

        pet.stock = Math.max(0, Math.min(999999, pet.stock + delta));

        await commit(next);

        if ($("pet-id").value === id) {
          $("pet-stock").value = pet.stock;
        }

        notify(
          `${pet.name}: stok ${pet.stock}${pet.stock === 0 ? " · SOLD" : ""}`,
        );
      });

      return;
    }

    if (editButton) {
      const pet = state[key].find(
        (item) => item.id === editButton.dataset.edit,
      );

      if (!pet) return;

      $("pet-id").value = pet.id;
      $("pet-name").value = pet.name;
      $("pet-price").value =
        pet.tokenPrice !== null && pet.tokenPrice !== undefined
          ? pet.tokenPrice
          : "";
      $("pet-idr").value =
        pet.idrPrice !== null && pet.idrPrice !== undefined ? pet.idrPrice : "";
      petPriceBase = pet.priceBase || "token";

      if (currentView === "sell") {
        $("pet-weight").value = pet.minWeight ?? pet.weight ?? "";
        $("pet-max-weight").value =
          pet.maxWeight !== null && pet.maxWeight !== undefined
            ? pet.maxWeight
            : "";
        $("pet-stock").value = pet.stock;

        const activeMutations = Array.isArray(pet.mutations)
          ? pet.mutations
          : [];
        panel.querySelectorAll('[name="sell-mutation"]').forEach((input) => {
          input.checked = activeMutations.includes(input.value);
        });
      } else {
        $("any-weight").checked = Boolean(pet.anyWeight);
        $("pet-weight").value = pet.anyWeight ? "" : pet.weight;
        $("any-mutation").checked = pet.anyMutation;

        panel.querySelectorAll('[name="wanted-mutation"]').forEach((input) => {
          input.checked = pet.mutations.includes(input.value);
        });
      }

      selectedPhotoId = pet.photoId;

      $("form-title").textContent =
        currentView === "sell" ? "Edit pet" : "Edit wanted pet";

      $("save-pet").textContent = "Update pet";

      syncFormControls();
      renderGallery();
      $("pet-name").focus();

      notify(`Editing ${pet.name}.`);
      return;
    }

    if (deleteButton) {
      const pet = state[key].find(
        (item) => item.id === deleteButton.dataset.delete,
      );

      if (!pet || !window.confirm(`Hapus "${pet.name}"?`)) return;

      runAction(async () => {
        const next = structuredClone(state);

        next[key] = next[key].filter((item) => item.id !== pet.id);

        await commit(next);

        if ($("pet-id").value === pet.id) resetForm();

        notify("Pet dihapus. Foto tetap ada di library.");
      });
    }
  });

  // -------------------------
  // JOKO SERVICES CRUD
  // -------------------------

  function resetJokoForm() {
    jokoForm.reset();
    $("joko-id").value = "";
    jokoPriceBase = "token";
    $("joko-form-title").textContent = "Tambah Jasa Joko";
    $("save-joko").textContent = "Simpan Jasa Joko";
  }

  jokoForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || !ready || !jokoForm.reportValidity()) return;

    const id = $("joko-id").value;
    const name = $("joko-name").value.trim();
    const note = $("joko-note").value.trim();
    const rawToken = $("joko-token").value.trim();
    const rawIdr = $("joko-idr").value.trim();
    const cfg = state.rateConfig;

    let tokenPrice = rawToken !== "" ? Number(rawToken) : null;
    let idrPrice = rawIdr !== "" ? Number(rawIdr) : null;

    if (tokenPrice !== null && idrPrice === null) {
      idrPrice = convertTokenToIdr(tokenPrice, cfg);
    } else if (idrPrice !== null && tokenPrice === null) {
      tokenPrice = convertIdrToToken(idrPrice, cfg);
    }

    if (!name || name.length > 60) {
      notify("Nama jasa Joko wajib diisi.", true);
      return;
    }

    if (tokenPrice === null && idrPrice === null) {
      notify(
        "Isi minimal salah satu harga Jasa Joko (Token atau Rupiah).",
        true,
      );
      return;
    }

    if (
      (tokenPrice !== null &&
        (!Number.isInteger(tokenPrice) ||
          tokenPrice < 0 ||
          tokenPrice > 999999999)) ||
      (idrPrice !== null &&
        (!Number.isInteger(idrPrice) || idrPrice < 0 || idrPrice > 999999999))
    ) {
      notify("Nominal harga Jasa Joko tidak valid.", true);
      return;
    }

    const serviceItem = {
      id: id || makeId(),
      name,
      note,
      tokenPrice,
      idrPrice,
      priceBase: jokoPriceBase,
    };

    runAction(async () => {
      const next = structuredClone(state);
      next.services = Array.isArray(next.services) ? next.services : [];

      if (id) {
        const idx = next.services.findIndex((item) => item.id === id);
        if (idx === -1) {
          notify("Item jasa ini sudah tidak ada.", true);
          return;
        }
        next.services[idx] = serviceItem;
      } else {
        next.services.push(serviceItem);
      }

      await commit(next);
      resetJokoForm();
      notify(id ? "Jasa Joko diperbarui." : "Jasa Joko ditambahkan.");
    });
  });

  $("reset-joko").addEventListener("click", () => {
    resetJokoForm();
    notify("Form Jasa Joko dibersihkan.");
  });

  $("joko-admin-list").addEventListener("click", (event) => {
    if (busy || !ready) return;

    const moveBtn = event.target.closest("[data-move-joko]");
    const editBtn = event.target.closest("[data-edit-joko]");
    const deleteBtn = event.target.closest("[data-delete-joko]");

    if (moveBtn) {
      if (moveBtn.disabled) return;
      const id = moveBtn.dataset.moveJoko;
      const dir = Number(moveBtn.dataset.dir);

      runAction(async () => {
        const next = structuredClone(state);
        const list = next.services;
        const idx = list.findIndex((item) => item.id === id);
        const targetIdx = idx + dir;

        if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return;

        [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
        await commit(next);
        notify("Urutan Jasa Joko diperbarui.");
      });
      return;
    }

    if (editBtn) {
      const srv = state.services.find(
        (item) => item.id === editBtn.dataset.editJoko,
      );
      if (!srv) return;

      $("joko-id").value = srv.id;
      $("joko-name").value = srv.name;
      $("joko-note").value = srv.note || "";
      $("joko-token").value =
        srv.tokenPrice !== null && srv.tokenPrice !== undefined
          ? srv.tokenPrice
          : "";
      $("joko-idr").value =
        srv.idrPrice !== null && srv.idrPrice !== undefined ? srv.idrPrice : "";
      jokoPriceBase = srv.priceBase || "token";

      $("joko-form-title").textContent = "Edit Jasa Joko";
      $("save-joko").textContent = "Update Jasa Joko";
      $("joko-name").focus();
      notify(`Editing ${srv.name}.`);
      return;
    }

    if (deleteBtn) {
      const srv = state.services.find(
        (item) => item.id === deleteBtn.dataset.deleteJoko,
      );
      if (!srv || !window.confirm(`Hapus jasa "${srv.name}"?`)) return;

      runAction(async () => {
        const next = structuredClone(state);
        next.services = next.services.filter((item) => item.id !== srv.id);
        await commit(next);
        if ($("joko-id").value === srv.id) resetJokoForm();
        notify("Jasa Joko dihapus.");
      });
    }
  });

  // -------------------------
  // FREE BOARD FORM
  // -------------------------

  boardForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || !ready || !boardForm.reportValidity()) return;

    const title = $("board-title-input").value.trim();
    const content = $("board-content-input").value;

    if (!title) {
      notify("Judul board wajib diisi.", true);
      return;
    }

    runAction(async () => {
      const next = structuredClone(state);
      next.board = { title, content };
      await commit(next);
      notify("Free Board berhasil disimpan.");
    });
  });

  // -------------------------
  // PHOTO LIBRARY
  // -------------------------

  function fileToDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);

      reader.readAsDataURL(file);
    });
  }

  function validateImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const image = new Image();

      image.onload = () => {
        if (image.naturalWidth && image.naturalHeight) {
          resolve();
        } else {
          reject(new Error("Invalid image."));
        }
      };

      image.onerror = () => reject(new Error("Invalid image."));
      image.src = dataUrl;
    });
  }

  $("photo-upload").addEventListener("change", (event) => {
    const file = event.target.files[0];

    if (!file || busy || !ready) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      notify("Gunakan PNG, JPG atau WebP.", true);
      event.target.value = "";
      return;
    }

    if (file.size > MAX_PHOTO_SIZE) {
      notify("Ukuran foto maksimal 5 MB.", true);
      event.target.value = "";
      return;
    }

    runAction(async () => {
      try {
        const dataUrl = await fileToDataURL(file);

        try {
          await validateImage(dataUrl);
        } catch {
          notify("File tidak dapat dibaca sebagai gambar.", true);
          return;
        }

        const existing = state.photos.find(
          (photo) => photo.dataUrl === dataUrl,
        );

        if (existing) {
          selectedPhotoId = existing.id;
          renderGallery();
          notify("Foto sudah ada di library dan telah dipilih.");
          return;
        }

        const photo = {
          id: makeId(),
          name: file.name,
          dataUrl,
        };

        const next = structuredClone(state);
        next.photos.push(photo);

        await commit(next);

        selectedPhotoId = photo.id;
        renderGallery();

        notify("Foto diupload dan dipilih. Simpan pet untuk memakainya.");
      } finally {
        $("photo-upload").value = "";
      }
    });
  });

  $("photo-gallery").addEventListener("click", (event) => {
    const button = event.target.closest("[data-photo-id]");

    if (!button || busy || !ready) return;

    selectedPhotoId = button.dataset.photoId;
    renderGallery();
  });

  $("clear-photo").addEventListener("click", () => {
    selectedPhotoId = "";
    renderGallery();
  });

  $("delete-photo").addEventListener("click", () => {
    if (busy || !ready) return;

    const photo = state.photos.find((item) => item.id === selectedPhotoId);

    if (!photo) {
      notify("Pilih foto terlebih dahulu.", true);
      return;
    }

    const inUse = [...state.pets, ...state.requests].some(
      (pet) => pet.photoId === photo.id,
    );

    if (inUse) {
      notify(
        "Foto dipakai di halaman jual atau beli. Ganti foto pet tersebut terlebih dahulu.",
        true,
      );
      return;
    }

    if (!window.confirm(`Hapus foto "${photo.name}"?`)) return;

    runAction(async () => {
      const next = structuredClone(state);

      next.photos = next.photos.filter((item) => item.id !== photo.id);

      await commit(next);

      selectedPhotoId = "";
      renderGallery();

      notify("Foto dihapus.");
    });
  });

  // -------------------------
  // EXPORT / IMPORT BACKUP
  // -------------------------

  $("export-backup").addEventListener("click", () => {
    if (busy || !ready) return;

    const payload = {
      ...state,
      exportedAt: new Date().toISOString(),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const dateTag = new Date().toISOString().slice(0, 10);

    link.href = url;
    link.download = `pet-catalog-backup-${dateTag}.json`;
    link.click();

    URL.revokeObjectURL(url);
    notify("File backup berhasil diunduh.");
  });

  $("import-backup").addEventListener("click", () => {
    if (busy || !ready) return;
    $("import-file").click();
  });

  $("import-file").addEventListener("change", (event) => {
    const file = event.target.files[0];
    if (!file || busy || !ready) return;

    runAction(async () => {
      try {
        const rawText = await file.text();
        const parsed = JSON.parse(rawText);

        if (
          !parsed ||
          typeof parsed !== "object" ||
          (!Array.isArray(parsed.pets) && !Array.isArray(parsed.requests))
        ) {
          notify("Format file backup JSON tidak valid.", true);
          return;
        }

        if (
          !window.confirm(
            "Timpa seluruh data stok, daftar beli, kurs, jasa Joko, board, dan foto saat ini dengan file backup?",
          )
        ) {
          return;
        }

        const restored = migrateState(parsed);
        page = 0;

        await commit(restored);
        resetForm();
        resetJokoForm();

        notify("Backup berhasil dipulihkan.");
      } catch (error) {
        console.error(error);
        notify("Gagal membaca file backup JSON.", true);
      } finally {
        $("import-file").value = "";
      }
    });
  });

  // -------------------------
  // SLIDES + AUTO PLAY
  // -------------------------

  function restartAutoSlide() {
    window.clearInterval(slideTimer);
    slideTimer = null;

    if (
      !ready ||
      !autoEnabled ||
      document.hidden ||
      !panel.hidden ||
      document.body.classList.contains("capture-mode") ||
      getPageCount() <= 1
    ) {
      return;
    }

    slideTimer = window.setInterval(() => {
      changeSlide(1, false);
    }, SLIDE_INTERVAL);
  }

  function changeSlide(direction, resetTimer = true) {
    if (!ready || getPageCount() <= 1) return;

    const totalPages = getPageCount();

    page = (page + direction + totalPages) % totalPages;

    renderCatalog(true);

    if (resetTimer) restartAutoSlide();
  }

  slideControls?.addEventListener("click", (event) => {
    const autoButton = event.target.closest("[data-auto]");

    if (autoButton) {
      autoEnabled = !autoEnabled;
      renderSlideControls();
      restartAutoSlide();
      return;
    }

    const button = event.target.closest("[data-page]");

    if (!button || button.disabled) return;

    changeSlide(button.dataset.page === "next" ? 1 : -1);
  });

  document.addEventListener("visibilitychange", restartAutoSlide);

  // -------------------------
  // PANEL + CAPTURE
  // -------------------------

  $("toggle-admin").addEventListener("click", () => {
    panel.hidden = !panel.hidden;

    $("toggle-admin").setAttribute("aria-expanded", String(!panel.hidden));

    restartAutoSlide();
  });

  function showCaptureToast() {
    const toast = $("capture-toast");
    if (!toast) return;

    window.clearTimeout(toastTimer);
    toast.hidden = false;
    toast.classList.remove("is-fading");

    toastTimer = window.setTimeout(() => {
      toast.classList.add("is-fading");
      window.setTimeout(() => {
        toast.hidden = true;
      }, 450);
    }, 2500);
  }

  function leaveCapture() {
    const toast = $("capture-toast");
    window.clearTimeout(toastTimer);
    if (toast) toast.hidden = true;

    document.body.classList.remove("capture-mode");
    $("capture-button").focus();
    restartAutoSlide();
  }

  $("capture-button").addEventListener("click", () => {
    panel.hidden = true;

    $("toggle-admin").setAttribute("aria-expanded", "false");

    document.body.classList.add("capture-mode");
    renderCaptureMarquee();
    renderCaptureBoards();
    showCaptureToast();

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    window.scrollTo({ top: 0, behavior: "instant" });
    restartAutoSlide();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (document.body.classList.contains("capture-mode")) {
        leaveCapture();
      }
      return;
    }

    if (
      event.target instanceof Element &&
      event.target.closest("input, select, textarea, button, [contenteditable]")
    ) {
      return;
    }

    if (
      !document.body.classList.contains("capture-mode") &&
      (event.key === "ArrowRight" || event.key === "ArrowLeft")
    ) {
      event.preventDefault();
      changeSlide(event.key === "ArrowRight" ? 1 : -1);
    }
  });

  let touchStart = null;
  let lastTap = 0;

  catalog.addEventListener(
    "touchstart",
    (event) => {
      touchStart =
        event.touches.length === 1
          ? {
              x: event.touches[0].clientX,
              y: event.touches[0].clientY,
            }
          : null;
    },
    { passive: true },
  );

  catalog.addEventListener(
    "touchend",
    (event) => {
      if (!touchStart || !event.changedTouches.length) return;

      const touch = event.changedTouches[0];
      const dx = touch.clientX - touchStart.x;
      const dy = touch.clientY - touchStart.y;

      touchStart = null;

      if (
        !document.body.classList.contains("capture-mode") &&
        Math.abs(dx) > 50 &&
        Math.abs(dx) > Math.abs(dy)
      ) {
        lastTap = 0;
        changeSlide(dx < 0 ? 1 : -1);
        return;
      }

      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
        const now = Date.now();

        if (
          now - lastTap < 350 &&
          document.body.classList.contains("capture-mode")
        ) {
          leaveCapture();
          lastTap = 0;
        } else {
          lastTap = now;
        }
      }
    },
    { passive: true },
  );

  catalog.addEventListener("touchcancel", () => {
    touchStart = null;
    lastTap = 0;
  });

  catalog.addEventListener("dblclick", () => {
    if (document.body.classList.contains("capture-mode")) {
      leaveCapture();
    }
  });

  // -------------------------
  // INITIALIZATION
  // -------------------------

  async function initialize() {
    setBusy(true);
    updateViewUI();
    switchAdminTab("pets");

    try {
      db = await openDatabase();

      const saved = await readState();
      const migrated = migrateState(saved);

      await writeState(migrated);
      state = migrated;

      ready = true;
      setBusy(false);

      resetForm();
      resetJokoForm();
      renderAll();
      restartAutoSlide();

      notify(
        "Siap. Perubahan tersimpan di browser ini. Atur kurs Token <-> Rupiah di panel atas untuk auto-konversi & update massal.",
      );
    } catch (error) {
      console.error(error);

      ready = false;
      setBusy(false);

      panel.hidden = false;

      $("toggle-admin").setAttribute("aria-expanded", "true");

      grid.innerHTML = `
        <div class="catalog-empty">
          <strong>Storage unavailable</strong>
          <span>Penyimpanan browser tidak dapat dibuka.</span>
        </div>
      `;

      notify(
        "Penyimpanan browser tidak dapat dibuka. Gunakan browser dengan storage aktif, lalu reload.",
        true,
      );
    }
  }

  initialize();
})();
