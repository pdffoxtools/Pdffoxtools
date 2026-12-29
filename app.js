/* PDFFoxTools — Router, State, Favorites, Dark Mode, i18n & UI Shell */
(function () {
  "use strict";

  const LS_FAVS = "pdffox_favorites_v1";
  const LS_THEME = "pdffox_theme_v1";
  const LS_LANG = "pdffox_lang_v1";
  const LS_LAST_USED = "pdffox_last_used_v1";
  const LS_USE_COUNTS = "pdffox_use_counts_v1";
  const LS_VIEW_MODE = "pdffox_view_mode_v1";

  const state = {
    lang: localStorage.getItem(LS_LANG) || "en",
    theme: localStorage.getItem(LS_THEME) || "light",
    favorites: loadFavorites(),
    lastUsed: loadJson(LS_LAST_USED, []),
    useCounts: loadJson(LS_USE_COUNTS, {}),
    viewMode: localStorage.getItem(LS_VIEW_MODE) || "grid",
    searchQuery: "",
    allSearchQuery: "",
    activeCategory: "frequently-used"
  };

  function loadJson(key, fallback) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      if (saved && typeof saved === "object") return saved;
    } catch (_) {}
    return fallback;
  }

  function recordToolVisit(toolId) {
    if (!toolId) return;
    const prev = Array.isArray(state.lastUsed) ? state.lastUsed : [];
    state.lastUsed = [toolId, ...prev.filter((id) => id !== toolId)].slice(0, 12);
    const counts = (state.useCounts && typeof state.useCounts === "object") ? { ...state.useCounts } : {};
    counts[toolId] = (Number(counts[toolId]) || 0) + 1;
    state.useCounts = counts;
    try {
      localStorage.setItem(LS_LAST_USED, JSON.stringify(state.lastUsed));
      localStorage.setItem(LS_USE_COUNTS, JSON.stringify(state.useCounts));
    } catch (_) {}
  }

  function loadFavorites() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_FAVS) || "null");
      if (Array.isArray(saved)) return saved;
    } catch (_) {}
    return [...window.PDFFOX_DEFAULT_FAVORITES];
  }

  function saveFavorites() {
    try {
      localStorage.setItem(LS_FAVS, JSON.stringify(state.favorites));
    } catch (_) {}
  }

  function activeDict() {
    return window.PDFFOX_I18N[state.lang] || window.PDFFOX_I18N.en;
  }

  function t(key) {
    const dict = activeDict();
    return dict[key] !== undefined ? dict[key] : (window.PDFFOX_I18N.en[key] || key);
  }

  function catLabel(catId) {
    const dict = activeDict();
    return (dict.categories && dict.categories[catId]) || (window.PDFFOX_I18N.en.categories && window.PDFFOX_I18N.en.categories[catId]) || catId;
  }

  function goHome() {
    state.searchQuery = "";
    if (location.hash === "#/" || location.hash === "") {
      renderRoute();
    } else {
      location.hash = "#/";
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  window.pdffoxGoHome = goHome;

  function openInfoModal(key) {
    const modal = document.getElementById("infoModal");
    const titleEl = document.getElementById("infoModalTitle");
    const bodyEl = document.getElementById("infoModalBody");
    if (!modal || !titleEl || !bodyEl) return;
    const dict = activeDict();
    const enModals = window.PDFFOX_I18N.en.modals || {};
    const entry = (dict.modals && dict.modals[key]) || enModals[key];
    if (!entry) return;
    titleEl.textContent = entry.title;
    bodyEl.innerHTML = entry.html;
    modal.hidden = false;
  }

  function closeInfoModal() {
    const modal = document.getElementById("infoModal");
    if (modal) modal.hidden = true;
  }

  function populateLanguageSelect() {
    const langSelect = document.getElementById("langSelect");
    if (!langSelect || !Array.isArray(window.PDFFOX_LANGUAGES)) return;
    langSelect.innerHTML = window.PDFFOX_LANGUAGES
      .map((l) => `<option value="${escapeHtml(l.code)}">${escapeHtml(l.label)}</option>`)
      .join("");
    langSelect.value = state.lang;
  }

  function bindBrandButtons(root) {
    (root || document).querySelectorAll("[data-go-home]").forEach((el) => {
      if (el.dataset.homeBound) return;
      el.dataset.homeBound = "1";
      el.addEventListener("click", (e) => {
        e.preventDefault();
        goHome();
      });
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  window.showToast = function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
  };

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const moon = document.getElementById("themeIconMoon");
    const sun = document.getElementById("themeIconSun");
    if (moon && sun) {
      moon.style.display = state.theme === "dark" ? "none" : "block";
      sun.style.display = state.theme === "dark" ? "block" : "none";
    }
  }

  window.pdffoxT = t;
  window.pdffoxOpenModal = openInfoModal;

  function toolAnimClass(id) {
    if (["merge-pdf", "alternate-mix-pdfs", "create-booklet"].includes(id)) return "anim-squeeze";
    if (["split-pdf", "split-every-page", "remove-pdf-pages", "crop-pdf", "extract-pdf-pages"].includes(id)) return "anim-snip";
    if (["rotate-pdf-pages", "reverse-pdf-order", "rearrange-pdf-pages", "organize-pdf", "rotate-flip-image"].includes(id)) return "anim-spin";
    if (["compress-pdf", "compress-image-kb", "web-optimize-pdf"].includes(id)) return "anim-squish";
    if (["edit-pdf", "sign-pdf", "create-invoice", "create-pdf", "txt-to-pdf", "markdown-to-pdf", "edit-pdf-metadata"].includes(id)) return "anim-write";
    if (["add-watermark", "qr-code-pdf", "protect-pdf", "redact-pdf", "unlock-pdf", "flatten-pdf"].includes(id)) return "anim-stamp";
    if (["passport-photo-maker", "exam-signature-resizer", "pdf-snapshot", "scan-to-pdf", "pdf-to-jpg", "pdf-to-png"].includes(id)) return "anim-flash";
    return "anim-hop";
  }

  function applyDirection() {
    const dict = activeDict();
    document.documentElement.lang = state.lang;
    document.documentElement.setAttribute("dir", dict.rtl ? "rtl" : "ltr");
  }

  function getSuggestMatches(query) {
    const q = (query || "").trim().toLowerCase();
    if (!q) return [];
    const prefix = [];
    const contains = [];
    window.PDFFOX_TOOLS.forEach((tool) => {
      const name = toolDisplayName(tool).toLowerCase();
      const enName = tool.name.toLowerCase();
      if (name.startsWith(q) || enName.startsWith(q)) prefix.push(tool);
      else if (name.includes(q) || enName.includes(q) || tool.id.includes(q) || tool.category.includes(q)) contains.push(tool);
    });
    prefix.sort((a, b) => a.name.localeCompare(b.name));
    contains.sort((a, b) => a.name.localeCompare(b.name));
    return prefix.concat(contains).slice(0, 8);
  }

  function attachAutocomplete(inputEl, dropdownEl) {
    if (!inputEl || !dropdownEl) return;
    let activeIdx = -1;
    let items = [];

    function hide() {
      dropdownEl.hidden = true;
      dropdownEl.innerHTML = "";
      activeIdx = -1;
    }

    function openTool(id) {
      hide();
      inputEl.blur();
      location.hash = "#/" + id;
    }

    function render(q) {
      if (!q.trim()) { hide(); return; }
      items = getSuggestMatches(q);
      activeIdx = -1;
      if (!items.length) {
        dropdownEl.innerHTML = `<div class="suggest-empty">${escapeHtml(t("noResults"))}</div>`;
        dropdownEl.hidden = false;
        return;
      }
      dropdownEl.innerHTML = items.map((tool, i) => `
        <button type="button" class="suggest-item" data-sidx="${i}" data-tip-name="${escapeHtml(toolDisplayName(tool))}" data-tip-cat="${escapeHtml(catLabel(tool.category))}">
          <img src="${escapeHtml(tool.icon)}" alt="${escapeHtml(toolDisplayName(tool))}" />
          <span class="suggest-name">${escapeHtml(toolDisplayName(tool))}</span>
          <span class="suggest-cat">${escapeHtml(catLabel(tool.category))}</span>
        </button>
      `).join("");
      dropdownEl.hidden = false;
      dropdownEl.querySelectorAll(".suggest-item").forEach((btn) => {
        btn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          const tool = items[Number(btn.dataset.sidx)];
          if (tool) openTool(tool.id);
        });
      });
    }

    inputEl.addEventListener("input", () => render(inputEl.value));
    inputEl.addEventListener("focus", () => { if (inputEl.value.trim()) render(inputEl.value); });
    inputEl.addEventListener("blur", () => setTimeout(hide, 150));
    inputEl.addEventListener("keydown", (e) => {
      if (dropdownEl.hidden || !items.length) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        activeIdx = (activeIdx + 1) % items.length;
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        activeIdx = (activeIdx - 1 + items.length) % items.length;
      } else if (e.key === "Enter" && activeIdx >= 0) {
        e.preventDefault();
        openTool(items[activeIdx].id);
        return;
      } else if (e.key === "Escape") {
        hide();
        return;
      } else {
        return;
      }
      dropdownEl.querySelectorAll(".suggest-item").forEach((b, i) => b.classList.toggle("active", i === activeIdx));
    });
  }

  function renderTipBar() {
    const popular = [
      { id: "merge-pdf", label: "Merge PDF" },
      { id: "split-pdf", label: "Split PDF" },
      { id: "compress-pdf", label: "Compress PDF" },
      { id: "edit-pdf", label: "Edit PDF" },
      { id: "sign-pdf", label: "Sign PDF" },
      { id: "pdf-to-jpg", label: "PDF to JPG" },
      { id: "images-to-pdf", label: "Images to PDF" },
      { id: "passport-photo-maker", label: "Passport Photo Maker" },
      { id: "compress-image-kb", label: "Compress Image KB" },
      { id: "exam-signature-resizer", label: "Exam Signature Resizer" }
    ];
    return `
      <section class="quick-links-bar" aria-label="Popular tools">
        <h3>Popular PDF &amp; Image Tools</h3>
        <p>Jump straight to our most-used browser-based tools — 100% free and processed locally on your device.</p>
        <div class="quick-links-grid">
          ${popular.map((p) => `<a class="quick-link-chip" href="tools/${escapeHtml(p.id)}.html">${escapeHtml(p.label)}</a>`).join("")}
        </div>
      </section>
      <div class="ad-slot-box" data-ad-slot="homeBottom" aria-label="Advertisement" hidden></div>
    `;
  }

  function bindTipBar(root) {
    root.querySelectorAll("[data-tip-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.tipTool;
        if (id) location.hash = "#/" + id;
      });
    });
  }

  function setPageMeta(title, desc, canonicalUrl) {
    if (title) document.title = title;
    if (desc) {
      let meta = document.querySelector('meta[name="description"]');
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute("name", "description");
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", desc);
    }
    if (canonicalUrl) {
      let link = document.querySelector('link[rel="canonical"]');
      if (!link) {
        link = document.createElement("link");
        link.setAttribute("rel", "canonical");
        document.head.appendChild(link);
      }
      link.setAttribute("href", canonicalUrl);
    }
  }

  const TOOL_ALIASES = {
    "annotate-pdf": "edit-pdf",
    "assemble-pdf": "organize-pdf",
    "web-optimize-pdf": "compress-pdf",
    "create-invoice-simple": "create-invoice",
    "write-pdf": "create-pdf",
    "extract-pdf-images": "pdf-to-images-zip"
  };

  function getRelatedTools(tool, count) {
    const sameCat = window.PDFFOX_TOOLS.filter((x) => x.category === tool.category && x.id !== tool.id);
    const others = window.PDFFOX_TOOLS.filter((x) => x.category !== tool.category && x.id !== tool.id);
    return sameCat.concat(others).slice(0, count || 6);
  }

  function renderFavoritesBlock() {
    const favTools = state.favorites
      .map((id) => window.PDFFOX_TOOLS.find((x) => x.id === id))
      .filter(Boolean);
    if (!favTools.length) return "";
    return `
      <section class="section-block">
        <div class="section-heading-left">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14l-5-4.87 6.91-1.01L12 2z"/></svg>
          <span>${escapeHtml(t("favorites"))}</span>
        </div>
        <div class="tools-grid">
          ${favTools.map(renderToolCard).join("")}
        </div>
      </section>
    `;
  }

  function fmtSizeShort(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
  }

  /* Universal Green-Bordered Result Panel (Matches Screenshot 2 across ALL 61 tools!) */
  let currentResult = null;
  window.pdffoxShowResult = function showResultPanel(blob, filename, mime) {
    const mount = document.getElementById("resultPanelMount");
    if (!mount) {
      triggerBlobDownload(blob, filename);
      return;
    }
    if (currentResult && currentResult.url) URL.revokeObjectURL(currentResult.url);
    const safeMime = mime || blob.type || "application/octet-stream";
    const url = URL.createObjectURL(blob);
    currentResult = { blob, filename, mime: safeMime, url };

    const continueTools = [
      { id: "compress-pdf", label: "Compress PDF" },
      { id: "merge-pdf", label: "Merge PDF" },
      { id: "edit-pdf", label: "Edit PDF" },
      { id: "sign-pdf", label: "Sign PDF" },
      { id: "add-watermark", label: "Add watermark" },
      { id: "pdf-to-jpg", label: "PDF to JPG" },
      { id: "passport-photo-maker", label: "Passport Photo" }
    ];

    mount.innerHTML = `
      <div class="result-panel" id="resultPanel">
        <div class="result-panel-top">
          <div class="result-panel-title">${escapeHtml(t("resultReady"))}</div>
          <div class="result-file-pill">
            <button type="button" class="result-file-icon-btn" id="resPreviewBtn" title="Preview file">👁</button>
            <input type="text" id="resFilenameInput" value="${escapeHtml(filename)}" aria-label="Output filename" />
            <span style="color:var(--text-muted);font-size:0.82rem" title="Edit name">✏️</span>
          </div>
          <div class="result-file-size">${fmtSizeShort(blob.size)}</div>

          <div class="result-primary-row">
            <button type="button" class="btn-result-sub" id="resRestartBtn">
              <span style="font-size:1rem">↺</span>
              <span>${escapeHtml(t("restart"))}</span>
            </button>
            <button type="button" class="btn-download-blue" id="resDownloadBtn">
              <span>⬇</span>
              <span>${escapeHtml(t("download"))}</span>
            </button>
            <button type="button" class="btn-result-sub" id="resContinueBtn">
              <span style="font-size:1rem">→</span>
              <span>${escapeHtml(t("continueBtn"))}</span>
            </button>
          </div>

          <div class="continue-menu" id="resContinueMenu" hidden>
            ${continueTools.map((ct) => `<button type="button" class="cat-pill" data-next-tool="${escapeHtml(ct.id)}">${escapeHtml(ct.label)}</button>`).join("")}
          </div>
        </div>

        <div class="result-share-bar">
          <button type="button" class="share-bar-btn" id="resGdriveBtn">
            <svg viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2"><polygon points="12 2 2 19 8 19 18 2 12 2"/><polygon points="22 19 16 19 11 10 14 5 22 19"/></svg>
            <span>${escapeHtml(t("gdrive"))}</span>
          </button>
          <button type="button" class="share-bar-btn" id="resDropboxBtn">
            <svg viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2"><polygon points="12 2 6 6 12 10 18 6 12 2"/><polygon points="6 10 12 14 6 18 0 14 6 10"/><polygon points="18 10 24 14 18 18 12 14 18 10"/></svg>
            <span>${escapeHtml(t("dropbox"))}</span>
          </button>
          <button type="button" class="share-bar-btn" id="resShareBtn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
            <span>${escapeHtml(t("share"))}</span>
          </button>
          <button type="button" class="share-bar-btn" id="resPrintBtn">
            <svg viewBox="0 0 24 24" fill="none" stroke="#0284c7" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            <span>${escapeHtml(t("print"))}</span>
          </button>
          <button type="button" class="share-bar-btn" id="resEraseBtn">
            <svg viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
            <span>${escapeHtml(t("erase"))}</span>
          </button>
          <button type="button" class="share-bar-btn" id="resReportBtn">
            <svg viewBox="0 0 24 24" fill="none" stroke="#ca8a04" stroke-width="2"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>
            <span>${escapeHtml(t("reportProblem"))}</span>
          </button>
        </div>
      </div>
    `;

    const nameInput = mount.querySelector("#resFilenameInput");
    const getName = () => (nameInput.value || filename).trim() || filename;

    mount.querySelector("#resDownloadBtn").addEventListener("click", () => {
      triggerBlobDownload(currentResult.blob, getName());
      window.showToast("Downloaded " + getName());
    });
    mount.querySelector("#resPreviewBtn").addEventListener("click", () => {
      window.open(currentResult.url, "_blank");
    });
    mount.querySelector("#resRestartBtn").addEventListener("click", () => {
      renderRoute();
    });
    mount.querySelector("#resContinueBtn").addEventListener("click", () => {
      const menu = mount.querySelector("#resContinueMenu");
      menu.hidden = !menu.hidden;
    });
    mount.querySelectorAll("[data-next-tool]").forEach((b) => {
      b.addEventListener("click", () => { location.hash = "#/" + b.dataset.nextTool; });
    });
    mount.querySelector("#resGdriveBtn").addEventListener("click", () => {
      triggerBlobDownload(currentResult.blob, getName());
      window.open("https://drive.google.com/drive/my-drive", "_blank");
      window.showToast("File saved locally — upload it in Google Drive.");
    });
    mount.querySelector("#resDropboxBtn").addEventListener("click", () => {
      triggerBlobDownload(currentResult.blob, getName());
      window.open("https://www.dropbox.com/home", "_blank");
      window.showToast("File saved locally — upload it in Dropbox.");
    });
    mount.querySelector("#resShareBtn").addEventListener("click", async () => {
      try {
        const f = new File([currentResult.blob], getName(), { type: currentResult.mime });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          await navigator.share({ files: [f], title: getName() });
          return;
        }
      } catch (_) {}
      navigator.clipboard?.writeText(location.href);
      window.showToast("Link copied — download file to share directly.");
    });
    mount.querySelector("#resPrintBtn").addEventListener("click", () => {
      const w = window.open(currentResult.url, "_blank");
      if (w) setTimeout(() => { try { w.print(); } catch (_) {} }, 500);
      else window.showToast("Allow popups to print this file.");
    });
    mount.querySelector("#resEraseBtn").addEventListener("click", () => {
      if (currentResult && currentResult.url) URL.revokeObjectURL(currentResult.url);
      currentResult = null;
      mount.innerHTML = "";
      window.showToast("File cleared from browser memory.");
    });
    mount.querySelector("#resReportBtn").addEventListener("click", () => {
      openInfoModal("contact");
    });

    mount.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  function applyStaticI18n() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      el.setAttribute("placeholder", t(el.dataset.i18nPlaceholder));
    });
    const langSelect = document.getElementById("langSelect");
    if (langSelect) langSelect.value = state.lang;
  }

  function starSvg(active) {
    return active
      ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14l-5-4.87 6.91-1.01L12 2z"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14l-5-4.87 6.91-1.01L12 2z"/></svg>';
  }

  function toolDisplayName(tool) {
    if (typeof window.pdffoxToolName === "function") return window.pdffoxToolName(tool, state.lang);
    return tool.name;
  }

  function toolDisplayDesc(tool) {
    if (typeof window.pdffoxToolDesc === "function") return window.pdffoxToolDesc(tool, state.lang);
    return tool.desc;
  }

  function renderToolCard(tool) {
    const isFav = state.favorites.includes(tool.id);
    const label = escapeHtml(toolDisplayName(tool));
    return `
      <div class="tool-card" data-tool-id="${escapeHtml(tool.id)}" data-tip-name="${label}" data-tip-cat="${escapeHtml(catLabel(tool.category))}" role="link" tabindex="0">
        <button type="button" class="fav-btn ${isFav ? "active" : ""}" data-fav-id="${escapeHtml(tool.id)}" aria-label="Toggle favorite ${label}" title="${isFav ? "Remove favorite" : "Add to favorites"}">
          ${starSvg(isFav)}
        </button>
        <div class="tool-card-icon">
          <img class="${toolAnimClass(tool.id)}" src="${escapeHtml(tool.icon)}" alt="${label}" width="54" height="54" loading="lazy" decoding="async" />
        </div>
        <div class="tool-card-title">${label}</div>
      </div>
    `;
  }

  function bindCardEvents(root) {
    root.querySelectorAll(".tool-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest(".fav-btn")) return;
        const id = card.dataset.toolId;
        if (id) location.hash = "#/" + id;
      });
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          const id = card.dataset.toolId;
          if (id) location.hash = "#/" + id;
        }
      });
    });

    root.querySelectorAll(".fav-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.dataset.favId;
        if (!id) return;
        const idx = state.favorites.indexOf(id);
        if (idx >= 0) {
          state.favorites.splice(idx, 1);
          window.showToast(t("removedFav"));
        } else {
          state.favorites.push(id);
          window.showToast(t("addedFav"));
        }
        saveFavorites();
        renderRoute();
      });
    });
  }

  function getFilteredTools(query) {
    const q = (query || "").trim().toLowerCase();
    if (!q) return window.PDFFOX_TOOLS;
    return window.PDFFOX_TOOLS.filter((tool) => {
      return (
        toolDisplayName(tool).toLowerCase().includes(q) ||
        tool.name.toLowerCase().includes(q) ||
        tool.desc.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q) ||
        tool.id.toLowerCase().includes(q)
      );
    });
  }

  function renderHome(app) {
    setPageMeta(
      "PDFFoxTools — Free Online PDF, Editor & Passport Photo Tools",
      "Free and easy to use PDF, Editor, Image & Passport Photo tools running 100% locally in your browser. Merge, split, edit, compress, sign PDFs and make passport photos privately with zero uploads.",
      "https://pdffoxtools.com/"
    );
    const navAll = document.getElementById("navAllTools");
    if (navAll) navAll.classList.remove("active");

    const q = state.searchQuery;
    const filtered = getFilteredTools(q);
    const showFavs = !q.trim();

    app.innerHTML = `
      <section class="hero">
        <h1><button type="button" class="brand-btn-hero" data-go-home title="PDFFoxTools Home">${escapeHtml(t("heroTitle"))}</button></h1>
        <p class="hero-subtitle">${escapeHtml(t("heroSubtitle"))}</p>
        <div class="privacy-highlight-bar" role="note">
          <span class="phb-icon" aria-hidden="true">🔒</span>
          <span><strong>100% Local Privacy:</strong> Your files never leave your device — every PDF and image tool runs directly inside your browser with zero server uploads.</span>
        </div>
        <div class="search-box">
          <input type="text" id="toolSearchInput" placeholder="${escapeHtml(t("searchPlaceholder"))}" value="${escapeHtml(q)}" autocomplete="off" />
          <button type="button" id="searchClearBtn" class="search-clear ${q ? "visible" : ""}" aria-label="Clear search">&times;</button>
          <div class="search-suggest-dropdown" id="heroSearchSuggest" hidden></div>
        </div>
      </section>

      ${showFavs ? renderFavoritesBlock() : ""}

      <section class="section-block" id="mainToolsSection">
        ${filtered.length
          ? `<div class="tools-grid">${filtered.map(renderToolCard).join("")}</div>`
          : `<div class="empty-state">${escapeHtml(t("noResults"))}</div>`
        }
      </section>

      ${renderTipBar()}
    `;

    bindCardEvents(app);
    bindBrandButtons(app);
    bindTipBar(app);
    if (window.PDFFOX_ADS) window.PDFFOX_ADS.init(app);

    const searchInput = document.getElementById("toolSearchInput");
    const heroSuggest = document.getElementById("heroSearchSuggest");
    const clearBtn = document.getElementById("searchClearBtn");
    attachAutocomplete(searchInput, heroSuggest);
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        state.searchQuery = searchInput.value;
        const gridSec = document.getElementById("mainToolsSection");
        const list = getFilteredTools(state.searchQuery);
        if (clearBtn) clearBtn.classList.toggle("visible", !!state.searchQuery);
        if (gridSec) {
          gridSec.innerHTML = list.length
            ? `<div class="tools-grid">${list.map(renderToolCard).join("")}</div>`
            : `<div class="empty-state">${escapeHtml(t("noResults"))}</div>`;
          bindCardEvents(gridSec);
        }
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        state.searchQuery = "";
        renderHome(app);
        const refreshed = document.getElementById("toolSearchInput");
        if (refreshed) refreshed.focus();
      });
    }
  }

  function renderAllTools(app) {
    setPageMeta(
      "All Free PDF, Image & Passport Photo Tools — PDFFoxTools",
      "Browse all free browser-based PDF, document, image, invoice, and passport photo tools on PDFFoxTools. 100% private local processing.",
      "https://pdffoxtools.com/all-tools.html"
    );
    const navAll = document.getElementById("navAllTools");
    if (navAll) navAll.classList.add("active");

    const findByIds = (ids) => ids.map((id) => window.PDFFOX_TOOLS.find((x) => x.id === id)).filter(Boolean);
    const defaultFrequent = [
      "merge-pdf", "split-pdf", "compress-pdf", "edit-pdf", "sign-pdf",
      "create-pdf", "images-to-pdf", "pdf-to-jpg", "passport-photo-maker"
    ];
    const lastUsedTools = findByIds(
      (Array.isArray(state.lastUsed) && state.lastUsed.length)
        ? state.lastUsed
        : ["split-pdf", "pdf-to-jpg", "rearrange-pdf-pages", "compress-pdf"]
    ).slice(0, 7);

    const countedIds = Object.entries(state.useCounts || {})
      .sort((a, b) => (b[1] || 0) - (a[1] || 0))
      .map(([id]) => id);
    const freqIds = Array.from(new Set([...countedIds, ...defaultFrequent])).slice(0, 9);
    const freqTools = findByIds(freqIds);

    const createIds = ["create-pdf", "photo-collage", "create-card", "notebook-paper-pdf", "qr-code-pdf", "txt-to-pdf", "markdown-to-pdf", "html-to-pdf", "csv-to-pdf", "json-to-pdf"];
    const invoiceIds = ["create-invoice", "create-e-invoice", "xml-to-pdf", "validate-e-invoice"];
    const viewCheckIds = ["pdf-info", "compare-pdfs", "view-pdf", "search-pdf"];

    const sections = [
      { id: "last-used", label: "Last used", items: lastUsedTools },
      { id: "frequently-used", label: "Frequently used", items: freqTools },
      { id: "create", label: "Create", items: findByIds(createIds) },
      { id: "invoices", label: "Invoices", items: findByIds(invoiceIds) },
      { id: "edit-annotate", label: catLabel("edit-annotate"), items: window.PDFFOX_TOOLS.filter((x) => x.category === "edit-annotate") },
      { id: "organize", label: catLabel("organize"), items: window.PDFFOX_TOOLS.filter((x) => x.category === "organize") },
      { id: "optimize-compress", label: "Optimize & repair", items: window.PDFFOX_TOOLS.filter((x) => x.category === "optimize-compress") },
      { id: "security", label: "Security & privacy", items: window.PDFFOX_TOOLS.filter((x) => x.category === "security") },
      { id: "view-check", label: "View & check", items: findByIds(viewCheckIds) },
      { id: "convert-to-pdf", label: catLabel("convert-to-pdf"), items: window.PDFFOX_TOOLS.filter((x) => x.category === "convert-to-pdf") },
      { id: "convert-from-pdf", label: catLabel("convert-from-pdf"), items: window.PDFFOX_TOOLS.filter((x) => x.category === "convert-from-pdf") },
      { id: "images", label: "Convert images", items: window.PDFFOX_TOOLS.filter((x) => x.category === "images") },
      { id: "passport-studio", label: catLabel("passport-studio"), items: window.PDFFOX_TOOLS.filter((x) => x.category === "passport-studio") }
    ].filter((s) => s.items.length > 0);

    const viewCls = state.viewMode === "list" ? "tools-grid view-list" : state.viewMode === "compact" ? "tools-grid view-compact" : "tools-grid";

    app.innerHTML = `
      <a href="#/" class="back-link">${escapeHtml(t("backToHome"))}</a>
      <h1 class="page-title-center">${escapeHtml(t("allTools"))}</h1>
      <p class="all-tools-subtitle">All PDFFoxTools at a glance, sorted by category &mdash; find the right one using search, quick pills, or your favorites.</p>

      <div class="search-box all-tools-search">
        <input type="text" id="allToolsSearch" placeholder="${escapeHtml(t("searchPlaceholder"))}" value="${escapeHtml(state.allSearchQuery || "")}" autocomplete="off" />
        <button type="button" id="allSearchClear" class="search-clear ${state.allSearchQuery ? "visible" : ""}" aria-label="Clear search">&times;</button>
      </div>

      <div class="category-pills" id="categoryPills">
        ${sections.map((s) => `
          <button type="button" class="cat-pill ${state.activeCategory === s.id ? "active" : ""}" data-cat="${escapeHtml(s.id)}">
            ${escapeHtml(s.label)}
          </button>
        `).join("")}
      </div>

      <div class="view-switcher" role="group" aria-label="Layout view">
        <button type="button" class="view-sw-btn ${state.viewMode === "grid" ? "active" : ""}" data-view="grid" title="Grid view" aria-label="Grid view">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>
        </button>
        <button type="button" class="view-sw-btn ${state.viewMode === "compact" ? "active" : ""}" data-view="compact" title="Compact grid" aria-label="Compact grid">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="4" height="4"/><rect x="10" y="3" width="4" height="4"/><rect x="17" y="3" width="4" height="4"/><rect x="3" y="10" width="4" height="4"/><rect x="10" y="10" width="4" height="4"/><rect x="17" y="10" width="4" height="4"/><rect x="3" y="17" width="4" height="4"/><rect x="10" y="17" width="4" height="4"/><rect x="17" y="17" width="4" height="4"/></svg>
        </button>
        <button type="button" class="view-sw-btn ${state.viewMode === "list" ? "active" : ""}" data-view="list" title="List view" aria-label="List view">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>
        </button>
      </div>

      ${renderFavoritesBlock()}

      <div id="allCategoriesContainer">
        ${sections.map((s) => `
          <section class="section-block" id="cat-${escapeHtml(s.id)}">
            <h2 class="section-heading-center">${escapeHtml(s.label)}</h2>
            <div class="${viewCls}">
              ${s.items.map(renderToolCard).join("")}
            </div>
          </section>
        `).join("")}
      </div>
      ${renderTipBar()}
    `;

    bindCardEvents(app);
    bindBrandButtons(app);
    bindTipBar(app);
    if (window.PDFFOX_ADS) window.PDFFOX_ADS.init(app);

    const applySearchFilter = (raw) => {
      const q = (raw || "").trim().toLowerCase();
      state.allSearchQuery = raw;
      const clr = document.getElementById("allSearchClear");
      if (clr) clr.classList.toggle("visible", !!raw);
      const container = document.getElementById("allCategoriesContainer");
      if (!container) return;
      if (!q) {
        container.innerHTML = sections.map((s) => `
          <section class="section-block" id="cat-${escapeHtml(s.id)}">
            <h2 class="section-heading-center">${escapeHtml(s.label)}</h2>
            <div class="${state.viewMode === "list" ? "tools-grid view-list" : state.viewMode === "compact" ? "tools-grid view-compact" : "tools-grid"}">
              ${s.items.map(renderToolCard).join("")}
            </div>
          </section>
        `).join("");
      } else {
        const matched = getFilteredTools(q);
        container.innerHTML = matched.length
          ? `<section class="section-block"><h2 class="section-heading-center">Search Results (${matched.length})</h2><div class="${state.viewMode === "list" ? "tools-grid view-list" : state.viewMode === "compact" ? "tools-grid view-compact" : "tools-grid"}">${matched.map(renderToolCard).join("")}</div></section>`
          : `<div class="empty-state">${escapeHtml(t("noResults"))}</div>`;
      }
      bindCardEvents(container);
    };

    const sInput = document.getElementById("allToolsSearch");
    const sClear = document.getElementById("allSearchClear");
    if (sInput) sInput.addEventListener("input", () => applySearchFilter(sInput.value));
    if (sClear) sClear.addEventListener("click", () => { if (sInput) sInput.value = ""; applySearchFilter(""); sInput?.focus(); });
    if (state.allSearchQuery) applySearchFilter(state.allSearchQuery);

    app.querySelectorAll(".view-sw-btn").forEach((vb) => {
      vb.addEventListener("click", () => {
        state.viewMode = vb.dataset.view;
        try { localStorage.setItem(LS_VIEW_MODE, state.viewMode); } catch (_) {}
        app.querySelectorAll(".view-sw-btn").forEach((b) => b.classList.toggle("active", b === vb));
        const nextCls = state.viewMode === "list" ? "tools-grid view-list" : state.viewMode === "compact" ? "tools-grid view-compact" : "tools-grid";
        app.querySelectorAll("#allCategoriesContainer .tools-grid").forEach((g) => { g.className = nextCls; });
      });
    });

    app.querySelectorAll(".cat-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        const cid = pill.dataset.cat;
        state.activeCategory = cid;
        app.querySelectorAll(".cat-pill").forEach((p) => p.classList.toggle("active", p.dataset.cat === cid));
        if (state.allSearchQuery) {
          if (sInput) sInput.value = "";
          applySearchFilter("");
        }
        const target = document.getElementById("cat-" + cid);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  function renderToolPage(app, tool) {
    recordToolVisit(tool.id);
    const dispName = toolDisplayName(tool);
    setPageMeta(
      `${tool.name} Online Free — 100% Private | PDFFoxTools`,
      `${tool.desc} Runs locally in your browser with zero file uploads on PDFFoxTools.`,
      `https://pdffoxtools.com/tools/${tool.id}.html`
    );
    const navAll = document.getElementById("navAllTools");
    if (navAll) navAll.classList.remove("active");

    const wideTools = ["edit-pdf", "crop-pdf", "resize-pdf-pages", "edit-pdf-metadata", "insert-blank-page", "pdf-forms", "flatten-pdf", "split-pdf", "split-every-page", "duplicate-pdf-pages", "reverse-pdf-order", "create-booklet", "alternate-mix-pdfs", "grayscale-pdf", "invert-pdf-colors", "repair-pdf", "translate-pdf", "pdf-to-word", "pdf-to-excel", "pdf-to-ppt", "pdf-ocr", "word-to-pdf", "excel-to-pdf", "exam-signature-resizer", "create-invoice", "create-e-invoice", "compare-pdfs", "rearrange-pdf-pages", "organize-pdf", "remove-pdf-pages", "extract-pdf-pages", "passport-photo-maker", "photo-collage"];
    const wideClass = wideTools.includes(tool.id) ? "tool-page-wide" : "";

    const alwaysOpenTools = new Set(["alternate-mix-pdfs"]);
    const directOpenLabels = {
      "exam-signature-resizer": "✍️ Or draw signature directly →",
      "txt-to-pdf": "📝 Or type / paste text directly →",
      "markdown-to-pdf": "📝 Or write Markdown directly →",
      "html-to-pdf": "📝 Or paste HTML code directly →",
      "csv-to-pdf": "📊 Or paste CSV rows directly →",
      "json-to-pdf": "📝 Or paste JSON directly →",
      "xml-to-pdf": "📝 Or paste XML directly →",
      "validate-e-invoice": "📝 Or paste e-invoice XML directly →",
      "rtf-to-pdf": "📝 Or paste text directly →",
      "eml-to-pdf": "📝 Or paste email text directly →",
      "qr-code-pdf": "🔳 Or generate QR directly →",
      "translate-pdf": "🌐 Or paste text to translate →"
    };
    const isCleanUploadStart = !tool.noDropzonePrompt && !alwaysOpenTools.has(tool.id);
    const acceptLabel = (() => {
      if (!tool.accept) return "";
      const exts = Array.from(new Set(
        String(tool.accept)
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.startsWith("."))
          .map((s) => s.toUpperCase())
      ));
      if (exts.length) return exts.join(", ");
      if (String(tool.accept).includes("image/")) return "JPG, PNG, WebP";
      return "";
    })();
    const directLabel = directOpenLabels[tool.id] || "";

    const howQ = (state.lang === "hi" || state.lang === "mr")
      ? `${dispName} ${t("faqHowSuffix")}`
      : `${t("faqHowPrefix")} ${dispName} ${t("faqHowSuffix")}`;
    const related = getRelatedTools(tool, 6);

    app.innerHTML = `
      <div class="tool-page ${wideClass}">
        <a href="#/" class="back-link">${escapeHtml(t("backToHome"))}</a>

        <section class="tool-hero">
          <div class="tool-hero-icon tool-hero-icon-round">
            <img class="${toolAnimClass(tool.id)}" src="${escapeHtml(tool.icon)}" alt="${escapeHtml(dispName)}" width="72" height="72" decoding="async" />
          </div>
          <h1>${escapeHtml(dispName)}</h1>
          <p class="tool-hero-desc">${escapeHtml(toolDisplayDesc(tool))}</p>
          <div class="trust-row">
            <span>${escapeHtml(t("free"))}</span>
            <span>${escapeHtml(t("online"))}</span>
            <span>${escapeHtml(t("noLimits"))}</span>
            <span>${escapeHtml(t("secure"))}</span>
          </div>
        </section>

        <div class="tool-workspace-wrap ${isCleanUploadStart ? "is-idle" : "is-revealed"}" id="toolWorkspaceWrap">
          <section class="dropzone-shell dropzone-only-box fox-dropzone-theme" id="dropzoneShell">
            <div class="dz-top-row">
              <div class="protection-badge fox-privacy-pill">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                </svg>
                <span>On-Device Privacy Active</span>
              </div>
              <a href="#/all-tools" class="dz-top-link">All PDFFoxTools &rarr;</a>
            </div>

            ${!tool.noDropzonePrompt ? `
              <div class="dz-center-body">
                <div class="choose-files-wrap">
                  <button type="button" class="btn-choose fox-btn-choose" id="chooseFilesBtn">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                    </svg>
                    <span>${escapeHtml(tool.multiple ? t("chooseFiles") : t("chooseFile"))}</span>
                  </button>
                  <input type="file" id="toolFileInput" class="file-input-hidden" ${tool.accept ? `accept="${escapeHtml(tool.accept)}"` : ""} ${tool.multiple ? "multiple" : ""} />
                </div>
                <div class="drop-hint">or drag &amp; drop ${tool.multiple ? "your files" : "a file"} here</div>
                <div class="drop-terms-line">Processed 100% locally in your browser • <a href="terms.html">Terms</a> • <a href="guides/index.html">Guides</a></div>
                ${isCleanUploadStart ? `
                  <div class="drop-meta-row">
                    ${acceptLabel ? `<span class="drop-format-chip">Supports: ${escapeHtml(acceptLabel)}${tool.multiple ? " • Multiple files" : ""}</span>` : ""}
                    ${directLabel ? `<button type="button" class="drop-direct-btn" id="openStudioDirectBtn">${escapeHtml(directLabel)}</button>` : ""}
                  </div>
                ` : ""}
                <div class="selected-files-list" id="selectedFilesList"></div>
              </div>
            ` : `
              <div class="dz-no-upload-note">Ready below — create directly inside your browser with zero uploads.</div>
            `}

            <div class="dz-bottom-row">
              <span class="dz-rating-mini"><span class="rating-stars">🦊</span> Local Browser Engine • Zero Uploads</span>
              <a href="privacy-policy.html" class="dz-privacy-mini">How Privacy Works &rarr;</a>
            </div>
          </section>

          <div class="studio-card studio-clean-panel" id="studioMount">
            <div class="studio-header">
              <div class="studio-header-left">
                <div class="studio-fox">
                  <img class="${toolAnimClass(tool.id)}" src="${escapeHtml(tool.icon)}" alt="${escapeHtml(tool.name)}" />
                </div>
                <div>
                  <div class="studio-title">${escapeHtml(dispName)} — ${escapeHtml(t("studioSuffix"))}</div>
                  <div class="studio-subtitle">${escapeHtml(tool.studioSubtitle || toolDisplayDesc(tool))}</div>
                </div>
              </div>
              <button type="button" class="studio-brand-pill" data-go-home title="Back to PDFFoxTools Home">PDFFoxTools</button>
            </div>
            <div id="studioBody"></div>
          </div>
          <div id="resultPanelMount"></div>
        </div>

        <section class="fox-accordion-list" aria-label="${escapeHtml(t("infoTitle"))}">
          ${(() => {
            const g = (window.PDFFOX_GUIDES && typeof window.PDFFOX_GUIDES.getGuide === "function")
              ? window.PDFFOX_GUIDES.getGuide(tool)
              : null;
            const infoBody = g ? `
              <div class="guide-section">
                <h2 class="guide-h2">About ${escapeHtml(tool.name)} &amp; Complete User Guide</h2>
                <p class="guide-p">${escapeHtml(g.intro)}</p>
                <p class="guide-p">${escapeHtml(tool.name)} runs directly inside your modern web browser using client-side libraries with <strong>zero server uploads, zero login, and zero watermarks</strong>. Whether you are a student preparing exam documents, a business owner issuing bills, or an office professional organizing PDF packets, your files stay strictly on your own device from start to finish.</p>
              </div>
              <div class="guide-section">
                <h3 class="guide-h3">Step-by-Step Manual: How to Use ${escapeHtml(tool.name)}</h3>
                <ol class="guide-steps-list">
                  ${g.steps.map((st, idx) => `<li><span class="guide-step-num">${idx + 1}</span><span>${escapeHtml(st)}</span></li>`).join("")}
                </ol>
              </div>
              <div class="guide-two-col">
                <div class="guide-card">
                  <h3 class="guide-h3">Key Features</h3>
                  <ul class="guide-ul">
                    ${g.features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}
                  </ul>
                </div>
                <div class="guide-card">
                  <h3 class="guide-h3">Popular Use Cases</h3>
                  <ul class="guide-ul">
                    ${g.useCases.map((u) => `<li>${escapeHtml(u)}</li>`).join("")}
                  </ul>
                </div>
              </div>
              <div class="guide-section">
                <h3 class="guide-h3">Best Practices &amp; Practical Tips</h3>
                <ul class="guide-ul">
                  ${g.tips.map((tp) => `<li>${escapeHtml(tp)}</li>`).join("")}
                </ul>
              </div>
              <div class="guide-note-box">
                <a href="tools/${escapeHtml(tool.id)}.html" style="color:var(--primary);font-weight:700">Open full printable ${escapeHtml(tool.name)} user guide &amp; FAQ &rarr;</a>
              </div>
            ` : `
              <div class="faq-q">${escapeHtml(howQ)}</div>
              <div class="faq-a">${escapeHtml(toolDisplayDesc(tool))}</div>
              <ol class="manual-steps">
                <li>${escapeHtml(t("manualStep1"))}</li>
                <li>${escapeHtml(t("manualStep2"))}</li>
                <li>${escapeHtml(t("manualStep3"))}</li>
              </ol>
              <p class="faq-a">${escapeHtml(t("manualTip"))}</p>
            `;
            const qaBody = g ? `
              <div class="guide-section">
                <h3 class="guide-h3">Frequently Asked Questions (FAQ)</h3>
                <div class="guide-faq-list">
                  ${g.faqs.map((fq) => `
                    <details class="guide-faq-item">
                      <summary>${escapeHtml(fq.q)}</summary>
                      <p>${escapeHtml(fq.a)}</p>
                    </details>`).join("")}
                </div>
              </div>
              <div class="guide-section">
                <h3 class="guide-h3">Common Issues &amp; Troubleshooting</h3>
                <div class="guide-faq-list">
                  ${g.troubleshoot.map((tr) => `
                    <details class="guide-faq-item">
                      <summary>${escapeHtml(tr.q)}</summary>
                      <p>${escapeHtml(tr.a)}</p>
                    </details>`).join("")}
                </div>
              </div>
            ` : `<div class="faq-q">${escapeHtml(howQ)}</div><div class="faq-a">${escapeHtml(toolDisplayDesc(tool))}</div>`;
            const shareUrl = encodeURIComponent(`https://pdffoxtools.com/tools/${tool.id}.html`);
            const shareText = encodeURIComponent(`Check out free private ${tool.name} on PDFFoxTools — zero uploads!`);
            return `
              <details class="fox-acc-item">
                <summary class="fox-acc-summary">
                  <span class="fox-acc-left"><span class="fox-acc-ico fox-ico-orange" aria-hidden="true">📖</span><span class="fox-acc-label">How It Works &amp; User Guide</span></span>
                  <span class="fox-acc-chev" aria-hidden="true">⌄</span>
                </summary>
                <div class="fox-acc-body">${infoBody}</div>
              </details>
              <details class="fox-acc-item">
                <summary class="fox-acc-summary">
                  <span class="fox-acc-left"><span class="fox-acc-ico fox-ico-teal" aria-hidden="true">❓</span><span class="fox-acc-label">FAQs &amp; Troubleshooting</span></span>
                  <span class="fox-acc-chev" aria-hidden="true">⌄</span>
                </summary>
                <div class="fox-acc-body">${qaBody}</div>
              </details>
              <details class="fox-acc-item">
                <summary class="fox-acc-summary">
                  <span class="fox-acc-left"><span class="fox-acc-ico fox-ico-emerald" aria-hidden="true">🛡️</span><span class="fox-acc-label">Privacy &amp; Local Security</span></span>
                  <span class="fox-acc-chev" aria-hidden="true">⌄</span>
                </summary>
                <div class="fox-acc-body">
                  <div class="faq-q">${escapeHtml(t("faqSafeQ"))}</div>
                  <div class="faq-a">${escapeHtml(t("faqSafeA"))}</div>
                  <div class="privacy-grid">
                    <div class="privacy-box"><h3>${escapeHtml(t("secCard1Title"))}</h3><p>${escapeHtml(t("secCard1Body"))}</p></div>
                    <div class="privacy-box"><h3>${escapeHtml(t("secCard2Title"))}</h3><p>${escapeHtml(t("secCard2Body"))}</p></div>
                    <div class="privacy-box"><h3>${escapeHtml(t("secCard3Title"))}</h3><p>${escapeHtml(t("secCard3Body"))}</p></div>
                  </div>
                </div>
              </details>
              <details class="fox-acc-item">
                <summary class="fox-acc-summary">
                  <span class="fox-acc-left"><span class="fox-acc-ico fox-ico-indigo" aria-hidden="true">📤</span><span class="fox-acc-label">Share This Free Tool</span></span>
                  <span class="fox-acc-chev" aria-hidden="true">⌄</span>
                </summary>
                <div class="fox-acc-body fox-acc-share-body">
                  <p class="guide-p" style="text-align:center">Helpful for someone else? Share this private browser tool directly.</p>
                  <div class="fox-share-row">
                    <button type="button" class="quick-link-chip" id="copyToolShareLink">🔗 Copy Link</button>
                    <a class="quick-link-chip" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${shareText}%20${shareUrl}">💬 WhatsApp</a>
                    <a class="quick-link-chip" target="_blank" rel="noopener noreferrer" href="https://t.me/share/url?url=${shareUrl}&text=${shareText}">✈️ Telegram</a>
                    <a class="quick-link-chip" target="_blank" rel="noopener noreferrer" href="https://twitter.com/intent/tweet?text=${shareText}&url=${shareUrl}">𝕏 Post</a>
                  </div>
                </div>
              </details>
              <details class="fox-acc-item fox-acc-more">
                <summary class="fox-acc-summary">
                  <span class="fox-acc-left"><span class="fox-acc-ico fox-ico-fox" aria-hidden="true">✨</span><span class="fox-acc-label">Related Fox Tools</span></span>
                  <span class="fox-acc-chev" aria-hidden="true">⌄</span>
                </summary>
                <div class="fox-acc-body">
                  <div class="quick-links-grid">
                    ${related.map((rt) => `<a class="quick-link-chip" href="#/${escapeHtml(rt.id)}">${escapeHtml(toolDisplayName(rt))}</a>`).join("")}
                    <a class="quick-link-chip" href="guides/index.html">📘 Guides &amp; Tips</a>
                    <a class="quick-link-chip" href="#/all-tools">${escapeHtml(t("allTools"))} &rarr;</a>
                  </div>
                </div>
              </details>
            `;
          })()}
        </section>

        <div class="ad-slot-box" data-ad-slot="toolBelowInfo" aria-label="Advertisement" hidden></div>
      </div>
    `;

    bindBrandButtons(app);
    if (window.PDFFOX_ADS) window.PDFFOX_ADS.init(app);

    app.querySelectorAll("[data-info-tab]").forEach((tabBtn) => {
      tabBtn.addEventListener("click", () => {
        const key = tabBtn.dataset.infoTab;
        app.querySelectorAll("[data-info-tab]").forEach((b) => {
          const active = b.dataset.infoTab === key;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", active ? "true" : "false");
        });
        app.querySelectorAll("[data-info-pane]").forEach((pane) => {
          pane.hidden = pane.dataset.infoPane !== key;
        });
      });
    });

    const copyShareBtn = document.getElementById("copyToolShareLink");
    if (copyShareBtn) {
      copyShareBtn.addEventListener("click", () => {
        const u = `https://pdffoxtools.com/tools/${tool.id}.html`;
        navigator.clipboard?.writeText(u);
        if (window.showToast) window.showToast("Tool link copied!");
      });
    }

    // Initialize interactive tool studio
    const wsWrap = document.getElementById("toolWorkspaceWrap");
    const dzShell = document.getElementById("dropzoneShell");
    const fInput = document.getElementById("toolFileInput");
    const fList = document.getElementById("selectedFilesList");
    const resMount = document.getElementById("resultPanelMount");
    const directBtn = document.getElementById("openStudioDirectBtn");

    if (window.PDFFOX_STUDIOS && typeof window.PDFFOX_STUDIOS.mount === "function") {
      window.PDFFOX_STUDIOS.mount(tool, {
        dropzone: dzShell,
        chooseBtn: document.getElementById("chooseFilesBtn"),
        fileInput: fInput,
        fileList: fList,
        body: document.getElementById("studioBody")
      });
    }

    // Progressive clean UI: keep ONLY the clean Choose file box until a file is chosen/dropped (or user opens editor directly)
    // Studio renders cleanly BELOW the dashed box (never cluttered inside it)
    if (isCleanUploadStart && wsWrap && dzShell) {
      let openedManually = false;
      const syncReveal = () => {
        const hasChips = !!(fList && fList.querySelector(".file-chip"));
        const hasResult = !!(resMount && resMount.children.length > 0);
        const shouldShow = openedManually || hasChips || hasResult;
        wsWrap.classList.toggle("is-idle", !shouldShow);
        wsWrap.classList.toggle("is-revealed", shouldShow);
      };
      if (fList) {
        new MutationObserver(syncReveal).observe(fList, { childList: true, subtree: true });
      }
      if (fInput) {
        fInput.addEventListener("change", () => {
          if (fInput.files && fInput.files.length > 0) {
            wsWrap.classList.remove("is-idle");
            wsWrap.classList.add("is-revealed");
          }
          setTimeout(syncReveal, 50);
        });
      }
      dzShell.addEventListener("drop", () => {
        setTimeout(syncReveal, 60);
      });
      if (directBtn) {
        directBtn.addEventListener("click", () => {
          openedManually = true;
          syncReveal();
        });
      }
      syncReveal();
    }
  }

  function renderRoute() {
    const app = document.getElementById("app");
    if (!app) return;

    const rawHash = (location.hash || "#/").replace(/^#\/?/, "").split("?")[0].trim();
    const resolvedHash = TOOL_ALIASES[rawHash] || rawHash;

    if (!resolvedHash) {
      renderHome(app);
      return;
    }

    if (resolvedHash === "all-tools") {
      renderAllTools(app);
      window.scrollTo(0, 0);
      return;
    }

    const tool = window.PDFFOX_TOOLS.find((x) => x.id === resolvedHash);
    if (tool) {
      renderToolPage(app, tool);
      window.scrollTo(0, 0);
      return;
    }

    renderHome(app);
  }

  function init() {
    populateLanguageSelect();
    applyTheme();
    applyDirection();
    applyStaticI18n();
    bindBrandButtons(document);
    attachAutocomplete(document.getElementById("headerSearchInput"), document.getElementById("headerSearchSuggest"));

    // Global Cursor-Follow Tool Name Tooltip Popup (Desktop Mouse Only — Auto-dismisses cleanly)
    const tipEl = document.getElementById("foxTooltip");
    if (tipEl) {
      let currentTarget = null;
      function hideTip() {
        currentTarget = null;
        tipEl.hidden = true;
      }
      function positionTip(x, y) {
        const pad = 16;
        const w = tipEl.offsetWidth || 160;
        const h = tipEl.offsetHeight || 40;
        let left = x + pad;
        let top = y + pad;
        if (left + w + 8 > window.innerWidth) left = Math.max(8, x - w - pad);
        if (top + h + 8 > window.innerHeight) top = Math.max(8, y - h - pad);
        tipEl.style.left = left + "px";
        tipEl.style.top = top + "px";
      }
      document.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "mouse") { hideTip(); return; }
        const card = e.target.closest("[data-tip-name]");
        if (!card) {
          if (currentTarget) hideTip();
          return;
        }
        if (card !== currentTarget) {
          currentTarget = card;
          const nm = card.dataset.tipName || "";
          const ct = card.dataset.tipCat || "";
          tipEl.innerHTML = `<span>${escapeHtml(nm)}</span>${ct ? `<span class="fox-tooltip-cat">${escapeHtml(ct)}</span>` : ""}`;
          tipEl.hidden = false;
        }
        positionTip(e.clientX, e.clientY);
      }, { passive: true });
      document.addEventListener("pointerout", (e) => {
        if (!e.relatedTarget) hideTip();
      }, { passive: true });
      ["pointerdown", "pointercancel", "click", "scroll", "keydown", "blur", "visibilitychange"].forEach((ev) => {
        window.addEventListener(ev, hideTip, { passive: true });
      });
      window.addEventListener("hashchange", hideTip);
    }

    // Footer info modals
    document.querySelectorAll("[data-modal]").forEach((btn) => {
      btn.addEventListener("click", () => openInfoModal(btn.dataset.modal));
    });
    const modal = document.getElementById("infoModal");
    const closeBtn = document.getElementById("infoModalClose");
    if (closeBtn) closeBtn.addEventListener("click", closeInfoModal);
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeInfoModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeInfoModal();
    });

    // Configure pdf.js worker
    if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    }

    const themeBtn = document.getElementById("themeToggle");
    if (themeBtn) {
      themeBtn.addEventListener("click", () => {
        state.theme = state.theme === "dark" ? "light" : "dark";
        localStorage.setItem(LS_THEME, state.theme);
        applyTheme();
      });
    }

    const langSelect = document.getElementById("langSelect");
    if (langSelect) {
      langSelect.addEventListener("change", () => {
        state.lang = langSelect.value;
        localStorage.setItem(LS_LANG, state.lang);
        applyDirection();
        applyStaticI18n();
        renderRoute();
      });
    }

    window.addEventListener("hashchange", renderRoute);
    renderRoute();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
