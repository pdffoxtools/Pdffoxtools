/* PDFFoxTools — Safe Google AdSense Configuration
 *
 * HOW TO ENABLE ADSENSE AFTER APPROVAL:
 * 1. Set `enabled: true`.
 * 2. Replace `client` with your real Publisher ID: "ca-pub-XXXXXXXXXXXXXXXX".
 * 3. Replace each slot ID below with your real Ad Unit slot IDs from AdSense.
 * 4. Update `ads.txt` in the site root with your publisher line.
 *
 * AUTO ADS SAFETY CONFIG (inside your Google AdSense Dashboard):
 * - Turn OFF "Vignette ads" (or limit frequency) so popups don't block downloads.
 * - Exclude the header/tool workspace (`.dropzone-shell`, `.studio-card`, `#resultPanelMount`)
 *   using AdSense "Excluded areas" preview tool so ads NEVER sit near tool action buttons.
 * - Keep "Anchor ads" at the bottom only (never top sticky over the nav bar).
 * - Reserve fixed min-height via CSS (.ad-slot-box) to prevent CLS (layout shifts).
 */
window.PDFFOX_ADS_CONFIG = {
  enabled: false,
  client: "ca-pub-0000000000000000", // Replace after AdSense approval
  autoAdsScriptInject: false,        // Set true only after replacing client ID
  slots: {
    homeBottom: "",      // Horizontal banner placed below tool grid & quick links
    toolBelowInfo: "",   // Placed safely below the User Manual, FAQs & Privacy Note
    contentBottom: ""    // Placed safely above the footer on info pages
  }
};

(function () {
  "use strict";

  function loadAdSenseScript(cfg) {
    if (!cfg || !cfg.enabled || !cfg.client || cfg.client.includes("0000000000000000")) return;
    if (document.getElementById("pdffox-adsense-js")) return;
    const s = document.createElement("script");
    s.id = "pdffox-adsense-js";
    s.async = true;
    s.crossOrigin = "anonymous";
    s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(cfg.client);
    document.head.appendChild(s);
  }

  function renderSlot(el, slotKey) {
    const cfg = window.PDFFOX_ADS_CONFIG;
    if (!el || !cfg) return;
    const slotId = cfg.slots && cfg.slots[slotKey];
    if (!cfg.enabled || !slotId || !cfg.client || cfg.client.includes("0000000000000000")) {
      // Collapse cleanly when AdSense is not yet enabled so visitors see zero empty boxes.
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.innerHTML =
      '<div class="ad-slot-label">Advertisement</div>' +
      '<ins class="adsbygoogle"' +
      ' style="display:block"' +
      ' data-ad-client="' + cfg.client + '"' +
      ' data-ad-slot="' + slotId + '"' +
      ' data-ad-format="auto"' +
      ' data-full-width-responsive="true"></ins>';
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch (_) {}
  }

  window.PDFFOX_ADS = {
    init(root) {
      const cfg = window.PDFFOX_ADS_CONFIG;
      if (!cfg) return;
      if (cfg.enabled && cfg.autoAdsScriptInject) {
        loadAdSenseScript(cfg);
      }
      const scope = root || document;
      const slots = scope.querySelectorAll("[data-ad-slot]");
      if (cfg.enabled && slots.length) {
        loadAdSenseScript(cfg);
      }
      slots.forEach((el) => renderSlot(el, el.getAttribute("data-ad-slot")));
    }
  };
})();
