/* PDFFoxTools — Static Pages Language Switcher & Dark Mode (Shares localStorage with SPA) */
(function () {
  "use strict";

  const LS_LANG = "pdffox_lang_v1";
  const LS_THEME = "pdffox_theme_v1";

  let lang = localStorage.getItem(LS_LANG) || "en";
  let theme = localStorage.getItem(LS_THEME) || "light";

  function dict(code) {
    const all = window.PDFFOX_I18N || {};
    return all[code] || all.en || {};
  }

  function t(key) {
    const d = dict(lang);
    const en = (window.PDFFOX_I18N && window.PDFFOX_I18N.en) || {};
    return d[key] !== undefined ? d[key] : (en[key] !== undefined ? en[key] : key);
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", theme);
    const moon = document.getElementById("themeIconMoon");
    const sun = document.getElementById("themeIconSun");
    if (moon && sun) {
      moon.style.display = theme === "dark" ? "none" : "block";
      sun.style.display = theme === "dark" ? "block" : "none";
    }
  }

  function applyLanguage() {
    const d = dict(lang);
    document.documentElement.lang = lang;
    document.documentElement.setAttribute("dir", d.rtl ? "rtl" : "ltr");

    const langSelect = document.getElementById("langSelect");
    if (langSelect) langSelect.value = lang;

    // 1. Standard UI labels
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.dataset.i18n;
      const val = t(k);
      if (val && val !== k) el.textContent = val;
    });

    // 2. Category labels (pills & section headings)
    const cats = d.categories || {};
    const enCats = (window.PDFFOX_I18N && window.PDFFOX_I18N.en && window.PDFFOX_I18N.en.categories) || {};
    document.querySelectorAll("[data-i18n-cat]").forEach((el) => {
      const cid = el.dataset.i18nCat;
      const label = cats[cid] || enCats[cid];
      if (label) el.textContent = label;
    });

    // 3. Tool names & descriptions across All Tools cards and individual tool pages
    const tools = window.PDFFOX_TOOLS || [];
    document.querySelectorAll("[data-i18n-tool]").forEach((el) => {
      const tid = el.dataset.i18nTool;
      const tool = tools.find((x) => x.id === tid);
      if (!tool) return;
      if (typeof window.pdffoxToolName === "function") {
        el.textContent = window.pdffoxToolName(tool, lang);
      } else {
        el.textContent = tool.name;
      }
    });

    document.querySelectorAll("[data-i18n-tool-desc]").forEach((el) => {
      const tid = el.dataset.i18nToolDesc;
      const tool = tools.find((x) => x.id === tid);
      if (!tool) return;
      if (typeof window.pdffoxToolDesc === "function") {
        el.textContent = window.pdffoxToolDesc(tool, lang);
      } else {
        el.textContent = tool.desc;
      }
    });
  }

  function attachHoverTooltip() {
    let tipEl = document.getElementById("foxTooltip");
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.id = "foxTooltip";
      tipEl.className = "fox-tooltip";
      tipEl.setAttribute("role", "tooltip");
      tipEl.hidden = true;
      document.body.appendChild(tipEl);
    }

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
      const card = e.target.closest(".tool-card");
      if (!card) {
        if (currentTarget) hideTip();
        return;
      }
      if (card !== currentTarget) {
        currentTarget = card;
        const titleEl = card.querySelector(".tool-card-title");
        const nm = titleEl ? titleEl.textContent.trim() : "";
        const sec = card.closest("section[id^='cat-']");
        const catHead = sec ? sec.querySelector(".section-heading-center") : null;
        const ct = catHead ? catHead.textContent.trim() : "";
        if (!nm) { hideTip(); return; }
        tipEl.textContent = "";
        const s1 = document.createElement("span");
        s1.textContent = nm;
        tipEl.appendChild(s1);
        if (ct) {
          const s2 = document.createElement("span");
          s2.className = "fox-tooltip-cat";
          s2.textContent = ct;
          tipEl.appendChild(s2);
        }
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
  }

  function init() {
    const langSelect = document.getElementById("langSelect");
    if (langSelect && Array.isArray(window.PDFFOX_LANGUAGES)) {
      langSelect.innerHTML = window.PDFFOX_LANGUAGES
        .map((l) => `<option value="${l.code}">${l.label}</option>`)
        .join("");
      langSelect.value = lang;
      langSelect.addEventListener("change", () => {
        lang = langSelect.value;
        localStorage.setItem(LS_LANG, lang);
        applyLanguage();
      });
    }

    const themeBtn = document.getElementById("themeToggle");
    if (themeBtn) {
      themeBtn.addEventListener("click", () => {
        theme = theme === "dark" ? "light" : "dark";
        localStorage.setItem(LS_THEME, theme);
        applyTheme();
      });
    }

    applyTheme();
    applyLanguage();
    attachHoverTooltip();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
