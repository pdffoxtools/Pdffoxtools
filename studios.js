/* PDFFoxTools — Browser-Side Interactive Studios (100% Local Processing) */
(function () {
  "use strict";

  const PAGE_SIZES = {
    A4: [595.28, 841.89],
    Letter: [612, 792],
    Legal: [612, 1008],
    A5: [419.53, 595.28],
    "4x6": [288, 432]
  };

  /* ---- Helpers ---- */
  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  function baseName(filename) {
    return String(filename || "document").replace(/\.[^.]+$/, "");
  }

  function hexToRgb01(hex) {
    const clean = (hex || "#000000").replace("#", "");
    const n = parseInt(clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean, 16);
    return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
  }

  function downloadBlob(blob, filename) {
    if (typeof window.pdffoxShowResult === "function") {
      window.pdffoxShowResult(blob, filename, blob.type || "application/octet-stream");
      return;
    }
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

  function downloadBytes(bytes, filename, mime = "application/pdf") {
    downloadBlob(new Blob([bytes], { type: mime }), filename);
  }

  async function readBytes(file) {
    return new Uint8Array(await file.arrayBuffer());
  }

  async function loadImage(fileOrUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not load image."));
      if (typeof fileOrUrl === "string") {
        img.src = fileOrUrl;
      } else {
        const url = URL.createObjectURL(fileOrUrl);
        img.onload = () => {
          URL.revokeObjectURL(url);
          resolve(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Could not load image."));
        };
        img.src = url;
      }
    });
  }

  function ensurePdfLib() {
    if (!window.PDFLib) throw new Error("PDF engine is still loading. Check your internet connection and retry.");
    return window.PDFLib;
  }

  function ensurePdfJs() {
    if (!window.pdfjsLib) throw new Error("PDF viewer engine is still loading. Check your internet connection and retry.");
    if (window.pdfjsLib.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    }
    return window.pdfjsLib;
  }

  async function openPdfJs(bytes, password) {
    const lib = ensurePdfJs();
    const opts = { data: bytes.slice(0) };
    if (password) opts.password = password;
    return await lib.getDocument(opts).promise;
  }

  async function renderPdfPage(pdfJsDoc, pageNum, scale, canvas) {
    const page = await pdfJsDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    return { page, viewport };
  }

  function parsePageRanges(str, max) {
    const out = [];
    const seen = new Set();
    const parts = String(str || "").split(",").map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        let a = Math.max(1, parseInt(m[1], 10));
        let b = Math.min(max, parseInt(m[2], 10));
        if (a > b) [a, b] = [b, a];
        for (let i = a; i <= b; i++) {
          if (!seen.has(i)) { seen.add(i); out.push(i - 1); }
        }
      } else if (/^\d+$/.test(part)) {
        const p = parseInt(part, 10);
        if (p >= 1 && p <= max && !seen.has(p)) { seen.add(p); out.push(p - 1); }
      }
    }
    return out;
  }

  function wrapLines(text, maxChars) {
    const result = [];
    String(text || "").replace(/\r/g, "").split("\n").forEach((para) => {
      if (!para.trim()) { result.push(""); return; }
      const words = para.split(/\s+/);
      let line = "";
      for (const w of words) {
        if ((line + " " + w).trim().length <= maxChars) {
          line = (line + " " + w).trim();
        } else {
          if (line) result.push(line);
          if (w.length > maxChars) {
            for (let i = 0; i < w.length; i += maxChars) result.push(w.slice(i, i + maxChars));
            line = "";
          } else {
            line = w;
          }
        }
      }
      if (line) result.push(line);
    });
    return result;
  }

  function setStatus(el, msg, kind = "") {
    if (!el) return;
    el.className = "studio-status" + (kind ? " " + kind : "");
    el.textContent = msg;
  }

  function livePreviewMarkup(id, emptyText) {
    return `
      <div class="live-preview-box" id="${id}Box">
        <div class="live-preview-label">Live Preview</div>
        <div class="live-preview-placeholder" id="${id}Placeholder">${esc(emptyText)}</div>
        <canvas id="${id}Canvas" style="display:none"></canvas>
      </div>
    `;
  }

  async function updatePdfLivePreview(id, ctx, file) {
    const ph = ctx.body.querySelector(`#${id}Placeholder`);
    const cv = ctx.body.querySelector(`#${id}Canvas`);
    if (!ph || !cv) return;
    if (!file) {
      cv.style.display = "none";
      ph.style.display = "block";
      return;
    }
    try {
      const bytes = await readBytes(file);
      const doc = await openPdfJs(bytes);
      await renderPdfPage(doc, 1, 0.75, cv);
      ph.style.display = "none";
      cv.style.display = "inline-block";
    } catch (_) {
      cv.style.display = "none";
      ph.style.display = "block";
    }
  }

  function wireFilePicker(tool, ctx, onFilesChanged) {
    let files = [];

    function renderList() {
      if (!ctx.fileList) return;
      if (!files.length) {
        ctx.fileList.innerHTML = "";
        return;
      }
      ctx.fileList.innerHTML = files.map((f, idx) => `
        <div class="file-chip">
          <div class="file-chip-meta">
            <span>📄</span>
            <span class="file-chip-name" title="${esc(f.name)}">${esc(f.name)}</span>
            <span class="file-chip-size">${fmtSize(f.size)}</span>
          </div>
          <div class="file-chip-actions">
            ${tool.multiple && idx > 0 ? `<button type="button" class="icon-mini-btn" data-act="up" data-idx="${idx}" title="Move up">↑</button>` : ""}
            ${tool.multiple && idx < files.length - 1 ? `<button type="button" class="icon-mini-btn" data-act="down" data-idx="${idx}" title="Move down">↓</button>` : ""}
            <button type="button" class="icon-mini-btn danger" data-act="rm" data-idx="${idx}" title="Remove">×</button>
          </div>
        </div>
      `).join("");

      ctx.fileList.querySelectorAll("button").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.idx);
          const act = btn.dataset.act;
          if (act === "rm") files.splice(idx, 1);
          if (act === "up" && idx > 0) [files[idx - 1], files[idx]] = [files[idx], files[idx - 1]];
          if (act === "down" && idx < files.length - 1) [files[idx + 1], files[idx]] = [files[idx], files[idx + 1]];
          renderList();
          onFilesChanged(files);
        });
      });
    }

    function acceptNew(fileListObj) {
      const incoming = Array.from(fileListObj || []);
      if (!incoming.length) return;
      if (tool.multiple) {
        files = files.concat(incoming);
      } else {
        files = [incoming[0]];
      }
      renderList();
      onFilesChanged(files);
    }

    if (ctx.chooseBtn && ctx.fileInput) {
      ctx.chooseBtn.addEventListener("click", () => ctx.fileInput.click());
      ctx.fileInput.addEventListener("change", () => {
        acceptNew(ctx.fileInput.files);
        ctx.fileInput.value = "";
      });
    }

    if (ctx.dropzone) {
      ctx.dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        ctx.dropzone.classList.add("drag-over");
      });
      ctx.dropzone.addEventListener("dragleave", (e) => {
        if (!ctx.dropzone.contains(e.relatedTarget)) ctx.dropzone.classList.remove("drag-over");
      });
      ctx.dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        ctx.dropzone.classList.remove("drag-over");
        if (e.dataTransfer && e.dataTransfer.files) acceptNew(e.dataTransfer.files);
      });
    }

    return { getFiles: () => files };
  }

  /* =====================================================================
     1. EDIT PDF — FOX STUDIO (Matches User Screenshots 3 & 4)
     ===================================================================== */
  function mountEditPdf(tool, ctx) {
    ctx.body.innerHTML = `
      <div class="studio-toolbar" id="edToolbar">
        <button type="button" class="tool-btn active" data-mode="pen">✏️ Freehand Pen</button>
        <button type="button" class="tool-btn" data-mode="highlighter">🖍️ Highlighter</button>
        <button type="button" class="tool-btn" data-mode="text">🔤 Add Text</button>
        <button type="button" class="tool-btn" data-mode="rect">▭ Rectangle</button>
        <button type="button" class="tool-btn" data-mode="whiteout">🩹 Whiteout</button>
        <button type="button" class="tool-btn" data-mode="select">🖱 Select / Move</button>
        <button type="button" class="tool-btn" id="edDeleteBtn">🗑 Delete</button>
        <button type="button" class="tool-btn" id="edUndoBtn">↩ Undo</button>
        <button type="button" class="tool-btn" id="edClearBtn">🧹 Clear</button>
      </div>

      <div class="studio-controls-row">
        <div class="studio-controls-left">
          <label class="ctrl-label">Color <input type="color" id="edColor" class="ctrl-color" value="#e11d48" /></label>
          <label class="ctrl-label">Size <input type="range" id="edSize" min="1" max="24" value="4" /> <span id="edSizeVal">4</span></label>
          <label class="ctrl-label">Text px <input type="number" id="edTextPx" class="ctrl-num" min="8" max="96" value="20" /></label>
          <input type="text" id="edStampText" class="ctrl-input" placeholder="Type text to stamp..." style="min-width:165px" />
        </div>
        <div class="studio-controls-right">
          <button type="button" class="tool-btn" id="edPrevBtn">◀ Prev</button>
          <span class="ctrl-label" id="edPageLabel">Page 1 / 1</span>
          <button type="button" class="tool-btn" id="edNextBtn">Next ▶</button>
        </div>
      </div>

      <div class="canvas-stage" id="edStage">
        <div class="canvas-empty-msg" id="edEmpty">
          <div>Choose a PDF above to draw freehand, add text, highlight, or whiteout.</div>
        </div>
        <div class="editor-canvas-stack" id="edStack" style="display:none">
          <canvas id="edPdfCanvas"></canvas>
          <canvas id="edOverlayCanvas" class="overlay-canvas"></canvas>
        </div>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="edStatus"></div>
        <button type="button" class="btn-primary-green" id="edExportBtn">⚙️ Apply &amp; Create Edited PDF</button>
      </div>
    `;

    const pdfCanvas = ctx.body.querySelector("#edPdfCanvas");
    const ovCanvas = ctx.body.querySelector("#edOverlayCanvas");
    const ovCtx = ovCanvas.getContext("2d");
    const emptyEl = ctx.body.querySelector("#edEmpty");
    const stackEl = ctx.body.querySelector("#edStack");
    const pageLbl = ctx.body.querySelector("#edPageLabel");
    const statusEl = ctx.body.querySelector("#edStatus");
    const colorEl = ctx.body.querySelector("#edColor");
    const sizeEl = ctx.body.querySelector("#edSize");
    const sizeValEl = ctx.body.querySelector("#edSizeVal");
    const textPxEl = ctx.body.querySelector("#edTextPx");
    const stampTextEl = ctx.body.querySelector("#edStampText");

    let mode = "pen";
    let pdfFile = null;
    let pdfBytes = null;
    let pdfJsDoc = null;
    let pageNum = 1;
    let totalPages = 1;
    let pageAnns = {}; // pageNum -> array of annotation objects
    let selectedIdx = -1;
    let activeItem = null;
    let dragging = false;
    let dragOffset = { x: 0, y: 0 };

    sizeEl.addEventListener("input", () => (sizeValEl.textContent = sizeEl.value));

    ctx.body.querySelectorAll("#edToolbar [data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        mode = btn.dataset.mode;
        ctx.body.querySelectorAll("#edToolbar [data-mode]").forEach((b) => b.classList.toggle("active", b === btn));
        if (mode !== "select") selectedIdx = -1;
        ovCanvas.style.cursor = mode === "select" ? "move" : mode === "text" ? "text" : "crosshair";
        redrawOverlay();
      });
    });

    function getList() {
      if (!pageAnns[pageNum]) pageAnns[pageNum] = [];
      return pageAnns[pageNum];
    }

    function getItemBounds(item) {
      if (item.type === "rect" || item.type === "whiteout") {
        const x = Math.min(item.x, item.x + item.w);
        const y = Math.min(item.y, item.y + item.h);
        return { x, y, w: Math.abs(item.w), h: Math.abs(item.h) };
      }
      if (item.type === "text") {
        ovCtx.font = `700 ${item.fontSize}px Arial, sans-serif`;
        const w = Math.max(24, ovCtx.measureText(item.text).width);
        return { x: item.x, y: item.y - item.fontSize, w, h: item.fontSize * 1.25 };
      }
      if (item.type === "pen" || item.type === "highlighter") {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const p of item.points) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
        return { x: minX - 6, y: minY - 6, w: maxX - minX + 12, h: maxY - minY + 12 };
      }
      return { x: 0, y: 0, w: 0, h: 0 };
    }

    function drawItemOn(c, item, isSel) {
      c.save();
      if (item.type === "pen" || item.type === "highlighter") {
        c.beginPath();
        c.strokeStyle = item.color;
        c.lineCap = "round";
        c.lineJoin = "round";
        c.lineWidth = item.type === "highlighter" ? Math.max(12, item.size * 3.5) : item.size;
        c.globalAlpha = item.type === "highlighter" ? 0.34 : 1;
        item.points.forEach((p, i) => (i === 0 ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y)));
        c.stroke();
      } else if (item.type === "rect") {
        c.strokeStyle = item.color;
        c.lineWidth = Math.max(1.5, item.size);
        c.strokeRect(item.x, item.y, item.w, item.h);
      } else if (item.type === "whiteout") {
        c.fillStyle = "#ffffff";
        c.fillRect(item.x, item.y, item.w, item.h);
      } else if (item.type === "text") {
        c.fillStyle = item.color;
        c.font = `700 ${item.fontSize}px Arial, sans-serif`;
        c.fillText(item.text, item.x, item.y);
      }
      if (isSel) {
        c.globalAlpha = 1;
        const b = getItemBounds(item);
        c.strokeStyle = "#2563eb";
        c.lineWidth = 1.5;
        c.setLineDash([5, 4]);
        c.strokeRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6);
      }
      c.restore();
    }

    function redrawOverlay() {
      ovCtx.clearRect(0, 0, ovCanvas.width, ovCanvas.height);
      const list = getList();
      list.forEach((item, i) => drawItemOn(ovCtx, item, i === selectedIdx));
      if (activeItem) drawItemOn(ovCtx, activeItem, false);
    }

    function pointerPos(e) {
      const rect = ovCanvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (ovCanvas.width / rect.width),
        y: (e.clientY - rect.top) * (ovCanvas.height / rect.height)
      };
    }

    ovCanvas.addEventListener("pointerdown", (e) => {
      if (!pdfJsDoc) return;
      ovCanvas.setPointerCapture(e.pointerId);
      const p = pointerPos(e);
      const list = getList();

      if (mode === "text") {
        const text = (stampTextEl.value || "").trim() || "Sample Text";
        const item = { type: "text", x: p.x, y: p.y, text, color: colorEl.value, fontSize: Math.max(8, Number(textPxEl.value) || 20) };
        list.push(item);
        selectedIdx = list.length - 1;
        redrawOverlay();
        setStatus(statusEl, "Text added. Use Select/Move to reposition.", "success");
        return;
      }

      if (mode === "select") {
        selectedIdx = -1;
        for (let i = list.length - 1; i >= 0; i--) {
          const b = getItemBounds(list[i]);
          if (p.x >= b.x - 6 && p.x <= b.x + b.w + 6 && p.y >= b.y - 6 && p.y <= b.y + b.h + 6) {
            selectedIdx = i;
            dragging = true;
            dragOffset = { x: p.x, y: p.y };
            break;
          }
        }
        redrawOverlay();
        return;
      }

      if (mode === "pen" || mode === "highlighter") {
        activeItem = { type: mode, color: colorEl.value, size: Number(sizeEl.value) || 4, points: [p] };
      } else if (mode === "rect" || mode === "whiteout") {
        activeItem = { type: mode, color: colorEl.value, size: Number(sizeEl.value) || 3, x: p.x, y: p.y, w: 0, h: 0 };
      }
      redrawOverlay();
    });

    ovCanvas.addEventListener("pointermove", (e) => {
      if (!pdfJsDoc) return;
      const p = pointerPos(e);

      if (mode === "select" && dragging && selectedIdx >= 0) {
        const dx = p.x - dragOffset.x;
        const dy = p.y - dragOffset.y;
        dragOffset = p;
        const item = getList()[selectedIdx];
        if (item.type === "pen" || item.type === "highlighter") {
          item.points.forEach((pt) => { pt.x += dx; pt.y += dy; });
        } else {
          item.x += dx;
          item.y += dy;
        }
        redrawOverlay();
        return;
      }

      if (!activeItem) return;
      if (activeItem.type === "pen" || activeItem.type === "highlighter") {
        activeItem.points.push(p);
      } else if (activeItem.type === "rect" || activeItem.type === "whiteout") {
        activeItem.w = p.x - activeItem.x;
        activeItem.h = p.y - activeItem.y;
      }
      redrawOverlay();
    });

    ovCanvas.addEventListener("pointerup", () => {
      if (dragging) {
        dragging = false;
        return;
      }
      if (!activeItem) return;
      const list = getList();
      if (activeItem.type === "pen" || activeItem.type === "highlighter") {
        if (activeItem.points.length > 0) list.push(activeItem);
      } else if (Math.abs(activeItem.w) > 2 || Math.abs(activeItem.h) > 2) {
        list.push(activeItem);
      }
      activeItem = null;
      redrawOverlay();
    });

    ctx.body.querySelector("#edDeleteBtn").addEventListener("click", () => {
      const list = getList();
      if (selectedIdx >= 0 && selectedIdx < list.length) {
        list.splice(selectedIdx, 1);
        selectedIdx = -1;
        redrawOverlay();
      }
    });
    ctx.body.querySelector("#edUndoBtn").addEventListener("click", () => {
      const list = getList();
      if (list.length) { list.pop(); selectedIdx = -1; redrawOverlay(); }
    });
    ctx.body.querySelector("#edClearBtn").addEventListener("click", () => {
      pageAnns[pageNum] = [];
      selectedIdx = -1;
      redrawOverlay();
    });

    async function showPage(num) {
      if (!pdfJsDoc) return;
      pageNum = Math.max(1, Math.min(totalPages, num));
      await renderPdfPage(pdfJsDoc, pageNum, 1.35, pdfCanvas);
      ovCanvas.width = pdfCanvas.width;
      ovCanvas.height = pdfCanvas.height;
      pageLbl.textContent = `Page ${pageNum} / ${totalPages}`;
      selectedIdx = -1;
      redrawOverlay();
    }

    ctx.body.querySelector("#edPrevBtn").addEventListener("click", () => showPage(pageNum - 1));
    ctx.body.querySelector("#edNextBtn").addEventListener("click", () => showPage(pageNum + 1));

    ctx.body.querySelector("#edExportBtn").addEventListener("click", async () => {
      if (!pdfBytes) {
        setStatus(statusEl, "Please choose a PDF file first.", "error");
        return;
      }
      try {
        setStatus(statusEl, "Exporting edited PDF...");
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const pages = doc.getPages();

        for (let i = 0; i < pages.length; i++) {
          const pn = i + 1;
          const items = pageAnns[pn];
          if (!items || !items.length) continue;

          // Match viewport aspect ratio for crisp overlay
          const jsPage = await pdfJsDoc.getPage(pn);
          const vp = jsPage.getViewport({ scale: 1.35 });
          const tmp = document.createElement("canvas");
          tmp.width = Math.ceil(vp.width);
          tmp.height = Math.ceil(vp.height);
          const tc = tmp.getContext("2d");
          items.forEach((item) => drawItemOn(tc, item, false));

          const pngUrl = tmp.toDataURL("image/png");
          const pngImg = await doc.embedPng(pngUrl);
          const pg = pages[i];
          const { width, height } = pg.getSize();
          pg.drawImage(pngImg, { x: 0, y: 0, width, height });
        }

        const out = await doc.save();
        downloadBytes(out, `${baseName(pdfFile.name)}-edited.pdf`);
        setStatus(statusEl, `Saved edited PDF (${fmtSize(out.length)})!`, "success");
        window.showToast("Edited PDF ready — click Download below!");
      } catch (err) {
        setStatus(statusEl, err.message || "Failed to export PDF.", "error");
      }
    });

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) {
        pdfFile = null; pdfBytes = null; pdfJsDoc = null;
        emptyEl.style.display = "flex";
        stackEl.style.display = "none";
        pageLbl.textContent = "Page 1 / 1";
        return;
      }
      try {
        pdfFile = files[0];
        pdfBytes = await readBytes(pdfFile);
        pdfJsDoc = await openPdfJs(pdfBytes);
        totalPages = pdfJsDoc.numPages;
        pageAnns = {};
        emptyEl.style.display = "none";
        stackEl.style.display = "inline-block";
        await showPage(1);
        setStatus(statusEl, `Loaded ${totalPages} page(s). Start editing above!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not open PDF.", "error");
      }
    });
  }

  /* =====================================================================
     2. MERGE PDF & ALTERNATE MIX PDFs
     ===================================================================== */
  function mountMerge(tool, ctx) {
    const isMix = tool.id === "alternate-mix-pdfs";
    ctx.body.innerHTML = `
      <p class="studio-subtitle" style="margin-bottom:12px">
        ${isMix
          ? "Upload 2 PDFs (e.g., front scans and back scans). Pages will be interleaved A1, B1, A2, B2..."
          : "Upload 2 or more PDFs. Use ↑ / ↓ arrows above to reorder them before merging."}
      </p>
      ${livePreviewMarkup("mgPrev", "Upload 2 or more PDFs above to preview the first file here.")}
      <div class="studio-footer">
        <div class="studio-status" id="mgStatus">Waiting for PDF files...</div>
        <button type="button" class="btn-primary-green" id="mgRunBtn">
          ${isMix ? "🔀 Mix PDFs" : "📎 Merge PDFs"}
        </button>
      </div>
    `;
    const statusEl = ctx.body.querySelector("#mgStatus");
    const picker = wireFilePicker(tool, ctx, (files) => {
      setStatus(statusEl, files.length ? `${files.length} file(s) ready.` : "Waiting for PDF files...");
      updatePdfLivePreview("mgPrev", ctx, files[0] || null);
    });

    ctx.body.querySelector("#mgRunBtn").addEventListener("click", async () => {
      const files = picker.getFiles();
      if (files.length < 2) {
        setStatus(statusEl, "Please select at least 2 PDF files.", "error");
        return;
      }
      try {
        setStatus(statusEl, "Processing PDFs...");
        const { PDFDocument } = ensurePdfLib();
        const outDoc = await PDFDocument.create();

        if (isMix) {
          const dA = await PDFDocument.load(await readBytes(files[0]), { ignoreEncryption: true });
          const dB = await PDFDocument.load(await readBytes(files[1]), { ignoreEncryption: true });
          const maxLen = Math.max(dA.getPageCount(), dB.getPageCount());
          for (let i = 0; i < maxLen; i++) {
            if (i < dA.getPageCount()) {
              const [p] = await outDoc.copyPages(dA, [i]);
              outDoc.addPage(p);
            }
            if (i < dB.getPageCount()) {
              const [p] = await outDoc.copyPages(dB, [i]);
              outDoc.addPage(p);
            }
          }
        } else {
          for (const f of files) {
            const src = await PDFDocument.load(await readBytes(f), { ignoreEncryption: true });
            const copied = await outDoc.copyPages(src, src.getPageIndices());
            copied.forEach((p) => outDoc.addPage(p));
          }
        }

        const out = await outDoc.save();
        downloadBytes(out, isMix ? "mixed-pdffoxtools.pdf" : "merged-pdffoxtools.pdf");
        setStatus(statusEl, `Done! ${outDoc.getPageCount()} pages (${fmtSize(out.length)}).`, "success");
        window.showToast("PDF ready — click Download below!");
      } catch (err) {
        setStatus(statusEl, err.message || "Merge failed.", "error");
      }
    });
  }

  /* =====================================================================
     3. SPLIT PDF & SPLIT EVERY PAGE (Visual Thumbnails, Cut Lines, Rotate & 100% Lossless Vector!)
     ===================================================================== */
  function mountSplit(tool, ctx) {
    const isEvery = tool.id === "split-every-page";
    ctx.body.innerHTML = `
      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group">
          <label>Split Mode</label>
          <select id="spMode" class="ctrl-select">
            <option value="range" ${!isEvery ? "selected" : ""}>Extract Selected Pages / Range (1 PDF)</option>
            <option value="cuts">Split at Cut Points (Multiple PDFs ZIP)</option>
            <option value="fixed">Split Every N Pages (Multiple PDFs ZIP)</option>
            <option value="every" ${isEvery ? "selected" : ""}>Split Every Single Page (ZIP)</option>
          </select>
        </div>
        <div class="field-group" id="spRangeGroup" ${isEvery ? 'style="display:none"' : ""}>
          <label>Pages / Ranges (e.g. 1-3, 5, 7-9)</label>
          <input type="text" id="spRanges" class="ctrl-input" placeholder="1-2" />
        </div>
        <div class="field-group" id="spFixedGroup" style="display:none">
          <label>Pages per Split File (N)</label>
          <input type="number" id="spEveryN" class="ctrl-input" min="1" max="500" value="2" />
        </div>
        <div class="field-group" id="spPrefixGroup" ${!isEvery ? 'style="display:none"' : ""}>
          <label>Filename Prefix &amp; Numbering</label>
          <div style="display:flex;gap:6px;align-items:center">
            <input type="text" id="spPrefix" class="ctrl-input" placeholder="{name}-page" style="flex:1;min-width:0" />
            <label class="crop-check-row" style="white-space:nowrap"><input type="checkbox" id="spZeroPad" checked /><span>01, 02…</span></label>
          </div>
        </div>
      </div>

      <div class="studio-toolbar" id="spToolbar">
        <button type="button" class="tool-btn" id="spRotAllL" title="Rotate all pages 90° left">↺ Rotate All Left</button>
        <button type="button" class="tool-btn" id="spRotAllR" title="Rotate all pages 90° right">↻ Rotate All Right</button>
        <button type="button" class="tool-btn" id="spRevOrder" title="Reverse page order">⇄ Reverse Order</button>
        <button type="button" class="tool-btn" id="spResetRot" title="Reset rotation & cuts">Reset</button>
        <button type="button" class="tool-btn" id="spSelAll">✓ Select All</button>
        <button type="button" class="tool-btn" id="spSelNone">Clear Selection</button>
      </div>

      <div class="split-summary-box" id="spSummary">
        Upload a PDF above to visually preview every page, choose cut points, and rotate direction with <strong>100% lossless vector quality</strong>.
      </div>

      <div class="canvas-stage" id="spStage">
        <div class="canvas-empty-msg" id="spEmpty">Upload a PDF above to see all pages, cut lines &amp; direction controls.</div>
        <div class="split-thumb-grid" id="spGrid" style="display:none"></div>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="spStatus">Choose a PDF to get started.</div>
        <button type="button" class="btn-primary-green" id="spRunBtn">${isEvery ? "📦 Split All to ZIP" : "✂ Split PDF (Lossless)"}</button>
      </div>
    `;

    const modeEl = ctx.body.querySelector("#spMode");
    const rangeGroup = ctx.body.querySelector("#spRangeGroup");
    const fixedGroup = ctx.body.querySelector("#spFixedGroup");
    const prefixGroup = ctx.body.querySelector("#spPrefixGroup");
    const prefixInput = ctx.body.querySelector("#spPrefix");
    const zeroPadInput = ctx.body.querySelector("#spZeroPad");
    const rangesInput = ctx.body.querySelector("#spRanges");
    const everyNInput = ctx.body.querySelector("#spEveryN");
    const summaryEl = ctx.body.querySelector("#spSummary");
    const emptyEl = ctx.body.querySelector("#spEmpty");
    const gridEl = ctx.body.querySelector("#spGrid");
    const statusEl = ctx.body.querySelector("#spStatus");
    const runBtn = ctx.body.querySelector("#spRunBtn");

    let currentFile = null;
    let pdfBytes = null;
    let pages = []; // { origIdx, dataUrl, rot, selected }
    let cuts = new Set(); // positions `pos` where a split cut happens AFTER pages[pos]

    function syncRangeInputFromSelection() {
      const selNums = [];
      pages.forEach((p, idx) => { if (p.selected) selNums.push(idx + 1); });
      if (!selNums.length) { rangesInput.value = ""; return; }
      const parts = [];
      let start = selNums[0], prev = selNums[0];
      for (let i = 1; i < selNums.length; i++) {
        if (selNums[i] === prev + 1) { prev = selNums[i]; }
        else { parts.push(start === prev ? `${start}` : `${start}-${prev}`); start = prev = selNums[i]; }
      }
      parts.push(start === prev ? `${start}` : `${start}-${prev}`);
      rangesInput.value = parts.join(", ");
    }

    function applyRangeInputToSelection() {
      const idxs = parsePageRanges(rangesInput.value, pages.length);
      const set = new Set(idxs);
      pages.forEach((p, i) => { p.selected = set.has(i); });
    }

    function buildSplitGroups() {
      const mode = modeEl.value;
      if (!pages.length) return [];
      if (mode === "every") {
        const picked = pages.filter((p) => p.selected);
        return picked.map((p) => [p]);
      }
      if (mode === "fixed") {
        const n = Math.max(1, Number(everyNInput.value) || 2);
        const out = [];
        for (let i = 0; i < pages.length; i += n) out.push(pages.slice(i, i + n));
        return out;
      }
      if (mode === "cuts") {
        const out = [];
        let cur = [];
        for (let i = 0; i < pages.length; i++) {
          cur.push(pages[i]);
          if (cuts.has(i) && i < pages.length - 1) { out.push(cur); cur = []; }
        }
        if (cur.length) out.push(cur);
        return out;
      }
      // range mode
      const sel = pages.filter((p) => p.selected);
      return sel.length ? [sel] : [];
    }

    function formatGroupLabel(grp) {
      const nums = grp.map((p) => p.origIdx + 1);
      if (nums.length === 1) return `p${nums[0]}`;
      return `p${nums[0]}–${nums[nums.length - 1]} (${nums.length}pg)`;
    }

    function formatSinglePageName(origPageNum, totalCount) {
      const rawPref = (prefixInput?.value || "").trim() || `${baseName(currentFile?.name || "document")}-page`;
      const padLen = zeroPadInput?.checked ? Math.max(2, String(totalCount).length) : 1;
      const numStr = String(origPageNum).padStart(padLen, "0");
      return `${rawPref}-${numStr}.pdf`;
    }

    function updateModeUI() {
      const mode = modeEl.value;
      rangeGroup.style.display = mode === "range" ? "flex" : "none";
      fixedGroup.style.display = mode === "fixed" ? "flex" : "none";
      if (prefixGroup) prefixGroup.style.display = mode === "every" ? "flex" : "none";
      runBtn.textContent = mode === "range" ? "✂ Split Selected PDF (Lossless)" : "📦 Split & Export ZIP (Lossless)";
      renderGrid();
    }

    function updateSummary() {
      if (!pages.length) {
        summaryEl.innerHTML = "Upload a PDF above to visually preview every page, choose cut points, and rotate direction with <strong>100% lossless vector quality</strong>.";
        return;
      }
      const mode = modeEl.value;
      const groups = buildSplitGroups();
      if (!groups.length) {
        summaryEl.innerHTML = "<strong>No pages selected.</strong> Click page thumbnails below or enter a page range (e.g. <code>1-3, 5</code>).";
        return;
      }
      const badges = groups.slice(0, 8).map((g, i) => `<span class="split-part-pill">Part ${i + 1}: ${esc(formatGroupLabel(g))}</span>`).join(" ");
      const more = groups.length > 8 ? ` <span class="split-part-pill">+${groups.length - 8} more</span>` : "";
      const rotCount = pages.filter((p) => p.rot !== 0).length;
      const rotNote = rotCount ? ` • <strong>${rotCount} page(s) rotated</strong>` : "";
      const hint = mode === "cuts"
        ? "Click the <strong>✂ Cut</strong> button after any page to split there."
        : mode === "range"
        ? "Click any page card to select/deselect it for extraction."
        : mode === "every"
        ? `Click a page to include/skip, or click <strong>⬇</strong> to save a single page. Example: <code>${esc(formatSinglePageName(1, pages.length))}</code>`
        : "Original vector text &amp; print sharpness preserved (100% lossless).";
      summaryEl.innerHTML = `<div><strong>Output: ${groups.length} PDF file(s)</strong>${rotNote} — ${hint}</div><div class="split-parts-row">${badges}${more}</div>`;
    }

    function renderGrid() {
      if (!pages.length) {
        gridEl.style.display = "none";
        emptyEl.style.display = "flex";
        updateSummary();
        return;
      }
      emptyEl.style.display = "none";
      gridEl.style.display = "grid";
      const mode = modeEl.value;
      const fixedN = Math.max(1, Number(everyNInput.value) || 2);

      // Compute which color group each page belongs to so splits are unmistakably clear
      const groupIdxOf = new Array(pages.length).fill(0);
      if (mode === "every") {
        pages.forEach((_, i) => { groupIdxOf[i] = i; });
      } else if (mode === "fixed") {
        pages.forEach((_, i) => { groupIdxOf[i] = Math.floor(i / fixedN); });
      } else if (mode === "cuts") {
        let g = 0;
        pages.forEach((_, i) => { groupIdxOf[i] = g; if (cuts.has(i)) g++; });
      }

      gridEl.innerHTML = pages.map((p, idx) => {
        const isCutAfter = idx < pages.length - 1 && (
          mode === "every" ||
          (mode === "fixed" && (idx + 1) % fixedN === 0) ||
          (mode === "cuts" && cuts.has(idx))
        );
        const selCls = (mode === "range" || mode === "every") ? (p.selected ? "selected" : "split-dim") : `split-grp-${groupIdxOf[idx] % 4}`;
        const badgeText = mode === "range"
          ? (p.selected ? "✓ Extract" : "Skip")
          : mode === "every"
          ? (p.selected ? formatSinglePageName(p.origIdx + 1, pages.length).slice(-14) : "Skipped")
          : `Part ${groupIdxOf[idx] + 1}`;
        return `
          <div class="thumb-card split-card ${selCls}" data-pos="${idx}">
            <div class="split-card-badge">${esc(badgeText)}</div>
            <div class="split-thumb-wrap" data-pick="${idx}" title="Click to toggle page ${p.origIdx + 1}">
              <img src="${p.dataUrl}" alt="Page ${p.origIdx + 1}" style="transform:rotate(${p.rot}deg)" />
            </div>
            <div class="thumb-meta">Page ${p.origIdx + 1}${p.rot ? ` • ${p.rot}°` : ""}</div>
            <div class="thumb-actions">
              <button type="button" class="icon-mini-btn" data-act="rotL" data-pos="${idx}" title="Rotate Left 90°">↺</button>
              <button type="button" class="icon-mini-btn" data-act="rotR" data-pos="${idx}" title="Rotate Right 90°">↻</button>
              ${mode === "every" ? `<button type="button" class="icon-mini-btn" data-act="dlOne" data-pos="${idx}" title="Save just this page as PDF">⬇</button>` : ""}
              ${mode === "cuts" && idx < pages.length - 1 ? `<button type="button" class="icon-mini-btn ${isCutAfter ? "split-cut-active" : ""}" data-act="cut" data-pos="${idx}" title="Split right after this page">✂</button>` : ""}
            </div>
            ${isCutAfter ? `<div class="split-cut-indicator" aria-hidden="true">✂ SPLIT HERE</div>` : ""}
          </div>
        `;
      }).join("");

      if (mode === "range" || mode === "every") {
        gridEl.querySelectorAll("[data-pick]").forEach((el) => {
          el.style.cursor = "pointer";
          el.addEventListener("click", () => {
            const i = Number(el.dataset.pick);
            pages[i].selected = !pages[i].selected;
            if (mode === "range") syncRangeInputFromSelection();
            renderGrid();
          });
        });
      }

      gridEl.querySelectorAll("button[data-act]").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const i = Number(btn.dataset.pos);
          const act = btn.dataset.act;
          if (act === "rotL") pages[i].rot = (pages[i].rot + 270) % 360;
          if (act === "rotR") pages[i].rot = (pages[i].rot + 90) % 360;
          if (act === "cut") {
            if (cuts.has(i)) cuts.delete(i);
            else cuts.add(i);
          }
          if (act === "dlOne" && pdfBytes) {
            try {
              const { PDFDocument, degrees } = ensurePdfLib();
              const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
              const sub = await PDFDocument.create();
              const [p] = await sub.copyPages(src, [pages[i].origIdx]);
              if (pages[i].rot) p.setRotation(degrees(((p.getRotation().angle || 0) + pages[i].rot) % 360));
              sub.addPage(p);
              downloadBytes(await sub.save({ useObjectStreams: true }), formatSinglePageName(pages[i].origIdx + 1, pages.length));
              setStatus(statusEl, `Single page PDF ready: ${formatSinglePageName(pages[i].origIdx + 1, pages.length)}`, "success");
            } catch (err) { setStatus(statusEl, err.message, "error"); }
            return;
          }
          renderGrid();
        });
      });

      updateSummary();
    }

    modeEl.addEventListener("change", updateModeUI);
    rangesInput.addEventListener("input", () => {
      if (!pages.length) return;
      applyRangeInputToSelection();
      renderGrid();
    });
    everyNInput.addEventListener("input", () => renderGrid());
    if (prefixInput) prefixInput.addEventListener("input", () => renderGrid());
    if (zeroPadInput) zeroPadInput.addEventListener("change", () => renderGrid());

    ctx.body.querySelector("#spRotAllL").addEventListener("click", () => {
      pages.forEach((p) => { p.rot = (p.rot + 270) % 360; });
      renderGrid();
    });
    ctx.body.querySelector("#spRotAllR").addEventListener("click", () => {
      pages.forEach((p) => { p.rot = (p.rot + 90) % 360; });
      renderGrid();
    });
    ctx.body.querySelector("#spRevOrder").addEventListener("click", () => {
      pages.reverse();
      cuts.clear();
      if (modeEl.value === "range") syncRangeInputFromSelection();
      renderGrid();
    });
    ctx.body.querySelector("#spResetRot").addEventListener("click", () => {
      pages.forEach((p) => { p.rot = 0; });
      cuts.clear();
      renderGrid();
    });
    ctx.body.querySelector("#spSelAll").addEventListener("click", () => {
      pages.forEach((p) => { p.selected = true; });
      syncRangeInputFromSelection();
      renderGrid();
    });
    ctx.body.querySelector("#spSelNone").addEventListener("click", () => {
      pages.forEach((p) => { p.selected = false; });
      syncRangeInputFromSelection();
      renderGrid();
    });

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) {
        currentFile = null; pdfBytes = null; pages = []; cuts.clear();
        setStatus(statusEl, "Choose a PDF to get started.");
        renderGrid();
        return;
      }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        setStatus(statusEl, "Rendering page thumbnails...");
        const doc = await openPdfJs(pdfBytes);
        pages = [];
        cuts.clear();
        const defaultCount = Math.min(2, doc.numPages);
        for (let i = 1; i <= doc.numPages; i++) {
          const c = document.createElement("canvas");
          await renderPdfPage(doc, i, 0.38, c);
          pages.push({ origIdx: i - 1, dataUrl: c.toDataURL("image/jpeg", 0.8), rot: 0, selected: isEvery ? true : (i <= defaultCount) });
        }
        if (prefixInput && !prefixInput.value.trim()) prefixInput.value = `${baseName(currentFile.name)}-page`;
        // Default cut right after page 1 (or halfway) so users immediately see how cuts work
        if (doc.numPages >= 2) cuts.add(Math.floor(doc.numPages / 2) - 1);
        syncRangeInputFromSelection();
        updateModeUI();
        setStatus(statusEl, `Loaded ${pages.length} page(s). Adjust split points or rotate direction, then click Split!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not open PDF.", "error");
      }
    });

    runBtn.addEventListener("click", async () => {
      if (!currentFile || !pdfBytes) { setStatus(statusEl, "Please select a PDF first.", "error"); return; }
      const groups = buildSplitGroups();
      if (!groups.length) {
        setStatus(statusEl, `Select at least one valid page (1 to ${pages.length}).`, "error");
        return;
      }
      try {
        const { PDFDocument, degrees } = ensurePdfLib();
        const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });

        if (groups.length === 1) {
          setStatus(statusEl, "Creating lossless split PDF...");
          const sub = await PDFDocument.create();
          for (const item of groups[0]) {
            const [p] = await sub.copyPages(src, [item.origIdx]);
            if (item.rot) p.setRotation(degrees(((p.getRotation().angle || 0) + item.rot) % 360));
            sub.addPage(p);
          }
          const out = await sub.save({ useObjectStreams: true });
          downloadBytes(out, `${baseName(currentFile.name)}-split.pdf`);
          setStatus(statusEl, `Done! Extracted ${groups[0].length} page(s) losslessly (${fmtSize(out.length)})!`, "success");
          return;
        }

        if (!window.JSZip) throw new Error("ZIP library is still loading. Please retry in a second.");
        const zip = new window.JSZip();
        for (let gIdx = 0; gIdx < groups.length; gIdx++) {
          const grp = groups[gIdx];
          setStatus(statusEl, `Splitting part ${gIdx + 1} / ${groups.length}...`);
          const sub = await PDFDocument.create();
          for (const item of grp) {
            const [p] = await sub.copyPages(src, [item.origIdx]);
            if (item.rot) p.setRotation(degrees(((p.getRotation().angle || 0) + item.rot) % 360));
            sub.addPage(p);
          }
          const fname = grp.length === 1
            ? (modeEl.value === "every" ? formatSinglePageName(grp[0].origIdx + 1, pages.length) : `${baseName(currentFile.name)}-page-${grp[0].origIdx + 1}.pdf`)
            : `${baseName(currentFile.name)}-part-${gIdx + 1}-p${grp[0].origIdx + 1}-to-p${grp[grp.length - 1].origIdx + 1}.pdf`;
          zip.file(fname, await sub.save({ useObjectStreams: true }));
        }
        const blob = await zip.generateAsync({ type: "blob" });
        downloadBlob(blob, `${baseName(currentFile.name)}-split-${groups.length}-files.zip`);
        setStatus(statusEl, `Done! Exported ${groups.length} lossless PDFs in ZIP (${fmtSize(blob.size)})!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Split failed.", "error");
      }
    });
  }

  /* =====================================================================
     4. VISUAL PAGE ORGANIZER (Remove / Extract / Rearrange / Organize)
     ===================================================================== */
  function mountPageOrganizer(tool, ctx) {
    const mode = tool.id; // remove-pdf-pages | extract-pdf-pages | rearrange-pdf-pages | organize-pdf | assemble-pdf
    const isRemove = mode === "remove-pdf-pages";
    const isExtract = mode === "extract-pdf-pages";
    const isFullOrg = ["rearrange-pdf-pages", "organize-pdf", "assemble-pdf"].includes(mode);
    const btnLabels = {
      "remove-pdf-pages": "🗑️ Create Cleaned PDF",
      "extract-pdf-pages": "📤 Extract Selected Pages",
      "rearrange-pdf-pages": "🔀 Create Rearranged PDF",
      "organize-pdf": "⚙️ Create Organized PDF",
      "assemble-pdf": "⚙️ Create Assembled PDF"
    };

    ctx.body.innerHTML = `
      <div class="crop-toolbar">
        <div class="studio-toolbar" style="margin:0;gap:5px">
          ${isFullOrg ? `
            <button type="button" class="tool-btn" id="orgRevAll">⇄ Reverse</button>
            <button type="button" class="tool-btn" id="orgOddFirst">Odd First</button>
            <button type="button" class="tool-btn" id="orgEvenFirst">Even First</button>
            <button type="button" class="tool-btn" id="orgSortReset">↺ Reset Order</button>
            <button type="button" class="tool-btn" id="orgRotAllL">↺ Rot All L</button>
            <button type="button" class="tool-btn" id="orgRotAll">↻ Rot All R</button>
            <button type="button" class="tool-btn" id="orgAddBlank">+ Blank Page</button>
            <button type="button" class="tool-btn" id="orgAddPdfBtn">+ Add PDF</button>
            <input type="file" id="orgAddPdfInput" accept=".pdf,application/pdf" multiple class="file-input-hidden" />
          ` : `
            <button type="button" class="tool-btn" id="orgSelAll">✓ Select All</button>
            <button type="button" class="tool-btn" id="orgSelNone">Clear</button>
            <button type="button" class="tool-btn" id="orgSelOdd">Odd</button>
            <button type="button" class="tool-btn" id="orgSelEven">Even</button>
            <button type="button" class="tool-btn" id="orgInvert">⇄ Invert</button>
            <button type="button" class="tool-btn" id="orgPrevFinal">👁 Preview Final Output</button>
          `}
          <button type="button" class="tool-btn" id="orgUndo" disabled>↶ Undo</button>
        </div>
        <label class="org-zoom-row">Zoom <input type="range" id="orgZoom" min="110" max="230" step="10" value="138" /></label>
      </div>

      ${!isFullOrg ? `
        <div class="form-grid" style="margin-bottom:8px">
          <div class="field-group" style="margin:0">
            <label>${isRemove ? "Remove by Range (e.g. 1, 3-5)" : "Extract by Range (e.g. 1-3, 5)"}</label>
            <input type="text" id="orgRange" class="ctrl-input" placeholder="e.g. 1-3, 5" />
          </div>
          ${isExtract ? `
            <div class="field-group" style="margin:0">
              <label>Output Format</label>
              <select id="orgExtractFmt" class="ctrl-select">
                <option value="single" selected>Single Combined PDF</option>
                <option value="zip">Separate PDF per Page (ZIP)</option>
              </select>
            </div>
          ` : ""}
        </div>
      ` : ""}

      <div class="split-summary-box" id="orgSummary">
        ${isRemove
          ? "Click pages to mark them <strong>red (Remove)</strong>, click <strong>🔍</strong> to zoom inspect, or use <strong>Preview Final Output</strong> to see what remains."
          : isExtract
          ? "Click pages to mark them <strong>blue (Keep/Extract)</strong>, choose combined PDF or ZIP, and preview final order live."
          : "<strong>Drag &amp; drop cards</strong> (or use ◀ / ▶) to reorder pages, ↻ to rotate, + to duplicate, + Blank Page, or + Add PDF!"}
      </div>

      <div class="canvas-stage" id="orgStage">
        <div class="canvas-empty-msg" id="orgEmpty">Upload a PDF above to preview &amp; manage its pages live.</div>
        <div class="thumb-grid" id="orgGrid" style="display:none;grid-template-columns:repeat(auto-fill,minmax(138px,1fr))"></div>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="orgStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="orgExportBtn">${btnLabels[mode] || "⚙️ Create Updated PDF"}</button>
      </div>
    `;

    const grid = ctx.body.querySelector("#orgGrid");
    const empty = ctx.body.querySelector("#orgEmpty");
    const summaryEl = ctx.body.querySelector("#orgSummary");
    const statusEl = ctx.body.querySelector("#orgStatus");
    const undoBtn = ctx.body.querySelector("#orgUndo");
    const zoomInput = ctx.body.querySelector("#orgZoom");
    const rangeInput = ctx.body.querySelector("#orgRange");

    let sources = []; // array of Uint8Array PDFs (sources[0] = primary file, extra PDFs appended)
    let currentFile = null;
    let items = []; // { srcIdx, origIdx, label, dataUrl, fullUrl, rot, flagged, isBlank, w, h }
    let undoStack = [];
    let previewFinal = false;
    let dragPos = -1;

    function pushUndo() {
      undoStack.push(items.map((x) => ({ ...x })));
      if (undoStack.length > 20) undoStack.shift();
      undoBtn.disabled = undoStack.length === 0;
    }

    function openZoomModal(src, label) {
      const ov = document.createElement("div");
      ov.className = "org-zoom-modal";
      ov.innerHTML = `<img src="${src}" alt="${esc(label)}" /><button type="button">Close (${esc(label)})</button>`;
      ov.addEventListener("click", () => ov.remove());
      document.body.appendChild(ov);
    }

    function syncRangeFromFlags() {
      if (!rangeInput) return;
      const nums = [];
      items.forEach((it, idx) => { if (it.flagged) nums.push(idx + 1); });
      if (!nums.length) { rangeInput.value = ""; return; }
      const parts = [];
      let s = nums[0], p = nums[0];
      for (let i = 1; i < nums.length; i++) {
        if (nums[i] === p + 1) p = nums[i];
        else { parts.push(s === p ? `${s}` : `${s}-${p}`); s = p = nums[i]; }
      }
      parts.push(s === p ? `${s}` : `${s}-${p}`);
      rangeInput.value = parts.join(", ");
    }

    function updateSummary() {
      if (!items.length) return;
      if (isRemove) {
        const rem = items.filter((x) => x.flagged).length;
        const keep = items.length - rem;
        summaryEl.innerHTML = `<strong>Original:</strong> ${items.length} page(s) &nbsp;•&nbsp; <strong style="color:#dc2626">Removing:</strong> ${rem} &nbsp;•&nbsp; <strong style="color:var(--badge-green)">Keeping:</strong> ${keep} page(s)${previewFinal ? " <em>(Previewing Final Output)</em>" : ""}`;
      } else if (isExtract) {
        const sel = items.filter((x) => x.flagged);
        const ord = sel.slice(0, 12).map((x) => x.label).join(" → ");
        summaryEl.innerHTML = `<strong>Extracting:</strong> ${sel.length} of ${items.length} page(s)${sel.length ? ` — Order: <code>${esc(ord)}${sel.length > 12 ? " …" : ""}</code>` : ""}${previewFinal ? " <em>(Previewing Final Output)</em>" : ""}`;
      } else {
        const ord = items.slice(0, 14).map((x) => x.label).join(" → ");
        const rotCnt = items.filter((x) => x.rot !== 0).length;
        summaryEl.innerHTML = `<strong>Total: ${items.length} page(s)</strong>${rotCnt ? ` • ${rotCnt} rotated` : ""} — New Order: <code>${esc(ord)}${items.length > 14 ? " …" : ""}</code>`;
      }
    }

    function renderGrid() {
      grid.style.gridTemplateColumns = `repeat(auto-fill, minmax(${zoomInput.value || 138}px, 1fr))`;
      if (!items.length) {
        grid.style.display = "none";
        empty.style.display = "flex";
        updateSummary();
        return;
      }
      empty.style.display = "none";
      grid.style.display = "grid";

      const displayList = (!isFullOrg && previewFinal)
        ? items.map((it, idx) => ({ it, idx })).filter(({ it }) => isRemove ? !it.flagged : it.flagged)
        : items.map((it, idx) => ({ it, idx }));

      if (!displayList.length) {
        grid.innerHTML = `<div style="grid-column:1 / -1;text-align:center;padding:24px;color:var(--text-muted)">No pages left in final output. Click <strong>Preview Final Output</strong> again to adjust selection.</div>`;
        updateSummary();
        return;
      }

      let outCounter = 0;
      grid.innerHTML = displayList.map(({ it, idx }) => {
        const cls = isRemove && it.flagged ? "removed" : isExtract && it.flagged ? "selected" : "";
        const keptInOut = isRemove ? !it.flagged : isExtract ? it.flagged : true;
        if (keptInOut) outCounter++;
        const badge = isRemove
          ? (it.flagged ? "✕ Remove" : `Keep #${outCounter}`)
          : isExtract
          ? (it.flagged ? `✓ #${outCounter}` : "Skip")
          : `#${idx + 1}`;
        return `
          <div class="thumb-card split-card ${cls}" data-pos="${idx}" ${isFullOrg ? 'draggable="true"' : ""}>
            <div class="split-card-badge" style="${isRemove && it.flagged ? "background:rgba(220,38,38,0.14);color:#dc2626" : ""}">${badge}</div>
            <div class="split-thumb-wrap" data-pick="${idx}" style="cursor:pointer;${it.isBlank ? "background:#ffffff;border:2px dashed #0f8a48" : ""}">
              ${it.isBlank
                ? `<span style="font-size:0.7rem;font-weight:800;color:#0f8a48">BLANK PAGE</span>`
                : `<img src="${it.dataUrl}" alt="${esc(it.label)}" style="transform:rotate(${it.rot}deg)" />`}
            </div>
            <div class="thumb-meta">${esc(it.label)}${it.rot ? ` (${it.rot}°)` : ""}</div>
            <div class="thumb-actions">
              ${!it.isBlank ? `<button type="button" class="icon-mini-btn" data-act="zoom" data-pos="${idx}" title="Zoom inspect">🔍</button>` : ""}
              ${isFullOrg ? `
                <button type="button" class="icon-mini-btn" data-act="left" data-pos="${idx}" title="Move left">◀</button>
                <button type="button" class="icon-mini-btn" data-act="rot" data-pos="${idx}" title="Rotate 90°">↻</button>
                <button type="button" class="icon-mini-btn" data-act="dup" data-pos="${idx}" title="Duplicate">+</button>
                <button type="button" class="icon-mini-btn danger" data-act="del" data-pos="${idx}" title="Delete">×</button>
                <button type="button" class="icon-mini-btn" data-act="right" data-pos="${idx}" title="Move right">▶</button>
              ` : ""}
            </div>
          </div>
        `;
      }).join("");

      if (!isFullOrg) {
        grid.querySelectorAll("[data-pick]").forEach((el) => {
          el.addEventListener("click", () => {
            pushUndo();
            const p = Number(el.dataset.pick);
            items[p].flagged = !items[p].flagged;
            syncRangeFromFlags();
            renderGrid();
          });
        });
      } else {
        // Real Drag-and-Drop Reordering
        grid.querySelectorAll(".thumb-card[draggable='true']").forEach((card) => {
          card.addEventListener("dragstart", (e) => {
            dragPos = Number(card.dataset.pos);
            card.classList.add("dragging");
            try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(dragPos)); } catch (_) {}
          });
          card.addEventListener("dragend", () => {
            card.classList.remove("dragging");
            grid.querySelectorAll(".drag-target").forEach((el) => el.classList.remove("drag-target"));
          });
          card.addEventListener("dragover", (e) => {
            e.preventDefault();
            card.classList.add("drag-target");
          });
          card.addEventListener("dragleave", () => card.classList.remove("drag-target"));
          card.addEventListener("drop", (e) => {
            e.preventDefault();
            card.classList.remove("drag-target");
            const toPos = Number(card.dataset.pos);
            if (dragPos < 0 || dragPos === toPos) return;
            pushUndo();
            const [moved] = items.splice(dragPos, 1);
            items.splice(toPos, 0, moved);
            dragPos = -1;
            renderGrid();
          });
        });
      }

      grid.querySelectorAll("button[data-act]").forEach((b) => {
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          const p = Number(b.dataset.pos);
          const act = b.dataset.act;
          if (act === "zoom") { openZoomModal(items[p].dataUrl, items[p].label); return; }
          pushUndo();
          if (act === "left" && p > 0) [items[p - 1], items[p]] = [items[p], items[p - 1]];
          if (act === "right" && p < items.length - 1) [items[p + 1], items[p]] = [items[p], items[p + 1]];
          if (act === "rot") items[p].rot = (items[p].rot + 90) % 360;
          if (act === "dup") items.splice(p + 1, 0, { ...items[p] });
          if (act === "del") items.splice(p, 1);
          renderGrid();
        });
      });

      updateSummary();
    }

    zoomInput.addEventListener("input", () => {
      grid.style.gridTemplateColumns = `repeat(auto-fill, minmax(${zoomInput.value}px, 1fr))`;
    });
    undoBtn.addEventListener("click", () => {
      if (!undoStack.length) return;
      items = undoStack.pop();
      undoBtn.disabled = undoStack.length === 0;
      if (!isFullOrg) syncRangeFromFlags();
      renderGrid();
    });

    const bind = (id, fn) => { const node = ctx.body.querySelector("#" + id); if (node) node.addEventListener("click", fn); };
    bind("orgRevAll", () => { if (!items.length) return; pushUndo(); items.reverse(); renderGrid(); });
    bind("orgOddFirst", () => {
      if (!items.length) return; pushUndo();
      items = items.filter((_, i) => i % 2 === 0).concat(items.filter((_, i) => i % 2 === 1));
      renderGrid();
    });
    bind("orgEvenFirst", () => {
      if (!items.length) return; pushUndo();
      items = items.filter((_, i) => i % 2 === 1).concat(items.filter((_, i) => i % 2 === 0));
      renderGrid();
    });
    bind("orgSortReset", () => {
      if (!items.length) return; pushUndo();
      items.sort((a, b) => (a.srcIdx - b.srcIdx) || (a.origIdx - b.origIdx));
      items.forEach((it) => { it.rot = 0; });
      renderGrid();
    });
    bind("orgRotAllL", () => { if (!items.length) return; pushUndo(); items.forEach((it) => { it.rot = (it.rot + 270) % 360; }); renderGrid(); });
    bind("orgRotAll", () => { if (!items.length) return; pushUndo(); items.forEach((it) => { it.rot = (it.rot + 90) % 360; }); renderGrid(); });
    bind("orgAddBlank", () => {
      if (!sources.length) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      pushUndo();
      const ref = items[items.length - 1] || { w: 595.28, h: 841.89 };
      items.push({ srcIdx: -1, origIdx: 9999, label: "Blank", dataUrl: "", rot: 0, flagged: false, isBlank: true, w: ref.w || 595.28, h: ref.h || 841.89 });
      renderGrid();
      setStatus(statusEl, "Blank page added at the end — drag it anywhere!", "success");
    });

    const addPdfBtn = ctx.body.querySelector("#orgAddPdfBtn");
    const addPdfInp = ctx.body.querySelector("#orgAddPdfInput");
    if (addPdfBtn && addPdfInp) {
      addPdfBtn.addEventListener("click", () => addPdfInp.click());
      addPdfInp.addEventListener("change", async () => {
        const extraFiles = Array.from(addPdfInp.files || []);
        for (const ef of extraFiles) {
          try {
            const bytes = await readBytes(ef);
            const sIdx = sources.length;
            sources.push(bytes);
            const doc = await openPdfJs(bytes);
            pushUndo();
            for (let i = 1; i <= doc.numPages; i++) {
              const c = document.createElement("canvas");
              await renderPdfPage(doc, i, 0.5, c);
              const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
              items.push({ srcIdx: sIdx, origIdx: i - 1, label: `F${sIdx + 1}-P${i}`, dataUrl: c.toDataURL("image/jpeg", 0.8), rot: 0, flagged: false, isBlank: false, w: vp.width, h: vp.height });
            }
            if (!currentFile) currentFile = ef;
            renderGrid();
            setStatus(statusEl, `Added ${doc.numPages} page(s) from ${ef.name}!`, "success");
          } catch (err) { setStatus(statusEl, err.message, "error"); }
        }
        addPdfInp.value = "";
      });
    }

    bind("orgSelAll", () => { if (!items.length) return; pushUndo(); items.forEach((it) => { it.flagged = true; }); syncRangeFromFlags(); renderGrid(); });
    bind("orgSelNone", () => { if (!items.length) return; pushUndo(); items.forEach((it) => { it.flagged = false; }); syncRangeFromFlags(); renderGrid(); });
    bind("orgSelOdd", () => { if (!items.length) return; pushUndo(); items.forEach((it, i) => { it.flagged = (i % 2 === 0); }); syncRangeFromFlags(); renderGrid(); });
    bind("orgSelEven", () => { if (!items.length) return; pushUndo(); items.forEach((it, i) => { it.flagged = (i % 2 === 1); }); syncRangeFromFlags(); renderGrid(); });
    bind("orgInvert", () => { if (!items.length) return; pushUndo(); items.forEach((it) => { it.flagged = !it.flagged; }); syncRangeFromFlags(); renderGrid(); });
    bind("orgPrevFinal", () => {
      previewFinal = !previewFinal;
      const b = ctx.body.querySelector("#orgPrevFinal");
      if (b) { b.classList.toggle("active", previewFinal); b.textContent = previewFinal ? "👁 Showing Final Output" : "👁 Preview Final Output"; }
      renderGrid();
    });
    if (rangeInput) {
      rangeInput.addEventListener("input", () => {
        if (!items.length) return;
        const set = new Set(parsePageRanges(rangeInput.value, items.length));
        items.forEach((it, i) => { it.flagged = set.has(i); });
        renderGrid();
      });
    }

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount");
      if (rm) rm.innerHTML = "";
      if (!files.length) { sources = []; items = []; undoStack = []; undoBtn.disabled = true; renderGrid(); return; }
      try {
        currentFile = files[0];
        const bytes = await readBytes(currentFile);
        sources = [bytes];
        items = [];
        undoStack = [];
        undoBtn.disabled = true;
        previewFinal = false;
        setStatus(statusEl, "Rendering page thumbnails...");
        const doc = await openPdfJs(bytes);
        for (let i = 1; i <= doc.numPages; i++) {
          const c = document.createElement("canvas");
          await renderPdfPage(doc, i, 0.55, c);
          const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
          items.push({ srcIdx: 0, origIdx: i - 1, label: `P${i}`, dataUrl: c.toDataURL("image/jpeg", 0.8), rot: 0, flagged: false, isBlank: false, w: vp.width, h: vp.height });
        }
        if (rangeInput) rangeInput.value = "";
        renderGrid();
        setStatus(statusEl, `Loaded ${items.length} page(s).`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });

    ctx.body.querySelector("#orgExportBtn").addEventListener("click", async () => {
      if (!sources.length || !items.length) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      try {
        const finalList = isRemove
          ? items.filter((it) => !it.flagged)
          : isExtract
          ? items.filter((it) => it.flagged)
          : items;

        if (!finalList.length) {
          setStatus(statusEl, "No pages selected for output.", "error");
          return;
        }
        const { PDFDocument, degrees } = ensurePdfLib();
        const loadedDocs = [];
        for (const bytes of sources) {
          loadedDocs.push(await PDFDocument.load(bytes, { ignoreEncryption: true }));
        }

        if (isExtract && ctx.body.querySelector("#orgExtractFmt")?.value === "zip") {
          if (!window.JSZip) throw new Error("ZIP library is still loading. Retry in a second.");
          const zip = new window.JSZip();
          for (let k = 0; k < finalList.length; k++) {
            const it = finalList[k];
            const sub = await PDFDocument.create();
            if (it.isBlank) sub.addPage([it.w || 595.28, it.h || 841.89]);
            else {
              const [p] = await sub.copyPages(loadedDocs[it.srcIdx], [it.origIdx]);
              if (it.rot) p.setRotation(degrees(((p.getRotation().angle || 0) + it.rot) % 360));
              sub.addPage(p);
            }
            zip.file(`${baseName(currentFile.name)}-${it.label}.pdf`, await sub.save({ useObjectStreams: true }));
          }
          const blob = await zip.generateAsync({ type: "blob" });
          downloadBlob(blob, `${baseName(currentFile.name)}-extracted-${finalList.length}-pages.zip`);
          setStatus(statusEl, `Extracted ${finalList.length} separate PDF(s) in ZIP (${fmtSize(blob.size)})!`, "success");
          return;
        }

        const outDoc = await PDFDocument.create();
        for (const it of finalList) {
          if (it.isBlank) {
            outDoc.addPage([it.w || 595.28, it.h || 841.89]);
          } else {
            const [p] = await outDoc.copyPages(loadedDocs[it.srcIdx], [it.origIdx]);
            if (it.rot) {
              const cur = p.getRotation().angle || 0;
              p.setRotation(degrees((cur + it.rot) % 360));
            }
            outDoc.addPage(p);
          }
        }
        const out = await outDoc.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(currentFile.name)}-${mode}.pdf`);
        setStatus(statusEl, `Created ${finalList.length}-page PDF (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });
  }

  /* =====================================================================
     5. SIMPLE PDF OPS (Rotate / Duplicate / Reverse / Booklet / Blank / Resize / Crop / Metadata / Repair / Flatten)
     ===================================================================== */
  function mountSimplePdfOp(tool, ctx) {
    let optionsHtml = "";
    if (tool.id === "rotate-pdf-pages") {
      optionsHtml = `
        <div class="form-grid">
          <div class="field-group"><label>Rotation Angle</label><select id="opAngle" class="ctrl-select"><option value="90">90° Clockwise</option><option value="180">180° Flip</option><option value="270">270° (90° Counter)</option></select></div>
          <div class="field-group"><label>Pages (blank = all)</label><input id="opPages" class="ctrl-input" placeholder="e.g. 1-3, 5" /></div>
        </div>`;
    } else if (tool.id === "duplicate-pdf-pages") {
      optionsHtml = `<div class="form-grid"><div class="field-group"><label>Pages to duplicate (blank = all)</label><input id="opPages" class="ctrl-input" placeholder="e.g. 1, 3" /></div><div class="field-group"><label>Copies</label><input id="opCopies" type="number" min="1" max="10" value="1" class="ctrl-input" /></div></div>`;
    } else if (tool.id === "insert-blank-page") {
      optionsHtml = `<div class="form-grid"><div class="field-group"><label>Insert after page # (0 = start)</label><input id="opPos" type="number" min="0" value="1" class="ctrl-input" /></div><div class="field-group"><label>Count</label><input id="opCount" type="number" min="1" max="20" value="1" class="ctrl-input" /></div><div class="field-group"><label>Size</label><select id="opSize" class="ctrl-select"><option>A4</option><option>Letter</option><option>Legal</option><option>A5</option></select></div></div>`;
    } else if (tool.id === "resize-pdf-pages") {
      optionsHtml = `<div class="form-grid"><div class="field-group"><label>Target Size</label><select id="opSize" class="ctrl-select"><option>A4</option><option>Letter</option><option>Legal</option><option>A5</option></select></div></div>`;
    } else if (tool.id === "crop-pdf") {
      optionsHtml = `<div class="form-grid"><div class="field-group"><label>Top (pt)</label><input id="cTop" type="number" value="24" class="ctrl-input" /></div><div class="field-group"><label>Bottom (pt)</label><input id="cBot" type="number" value="24" class="ctrl-input" /></div><div class="field-group"><label>Left (pt)</label><input id="cLeft" type="number" value="24" class="ctrl-input" /></div><div class="field-group"><label>Right (pt)</label><input id="cRight" type="number" value="24" class="ctrl-input" /></div></div>`;
    } else if (tool.id === "edit-pdf-metadata") {
      optionsHtml = `<div class="form-grid"><div class="field-group"><label>Title</label><input id="mTitle" class="ctrl-input" /></div><div class="field-group"><label>Author</label><input id="mAuthor" class="ctrl-input" /></div><div class="field-group"><label>Subject</label><input id="mSubject" class="ctrl-input" /></div><div class="field-group"><label>Keywords</label><input id="mKeywords" class="ctrl-input" placeholder="pdf, invoice, report" /></div></div>`;
    }

    ctx.body.innerHTML = `
      ${optionsHtml}
      ${(tool.id === "crop-pdf" || tool.id === "rotate-pdf-pages") ? `
        <div class="live-preview-box" id="opPrevBox">
          <div class="live-preview-label">Live Preview ${tool.id === "crop-pdf" ? "(Red area will be trimmed off)" : "(Live Rotation)"}</div>
          <div class="live-preview-placeholder" id="opPrevPlaceholder">Upload a PDF above to preview page 1 live here.</div>
          <div class="editor-canvas-stack" id="opStack" style="display:none;max-width:100%">
            <canvas id="opPrevCanvas"></canvas>
            ${tool.id === "crop-pdf" ? `<canvas id="opCropOv" class="overlay-canvas" style="pointer-events:none"></canvas>` : ""}
          </div>
        </div>
      ` : livePreviewMarkup("opPrev", "Upload a PDF above to preview page 1 here.")}
      <div class="studio-footer">
        <div class="studio-status" id="opStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="opRunBtn">⚙️ Apply &amp; Create PDF</button>
      </div>
    `;

    const statusEl = ctx.body.querySelector("#opStatus");
    let currentFile = null;
    let pdfBytes = null;
    let opBasePt = null; // { width, height } of page 1 in PDF points

    function updateSimpleLiveOverlay() {
      const stack = ctx.body.querySelector("#opStack");
      const cv = ctx.body.querySelector("#opPrevCanvas");
      if (!stack || !cv || !opBasePt) return;
      if (tool.id === "rotate-pdf-pages") {
        const ang = Number(ctx.body.querySelector("#opAngle")?.value) || 90;
        cv.style.transition = "transform 0.25s ease";
        cv.style.transform = `rotate(${ang}deg)`;
      } else if (tool.id === "crop-pdf") {
        const ov = ctx.body.querySelector("#opCropOv");
        if (!ov) return;
        ov.width = cv.width; ov.height = cv.height;
        const oc = ov.getContext("2d");
        oc.clearRect(0, 0, ov.width, ov.height);
        const sx = ov.width / opBasePt.width;
        const sy = ov.height / opBasePt.height;
        const t = Math.max(0, Number(ctx.body.querySelector("#cTop")?.value) || 0) * sy;
        const b = Math.max(0, Number(ctx.body.querySelector("#cBot")?.value) || 0) * sy;
        const l = Math.max(0, Number(ctx.body.querySelector("#cLeft")?.value) || 0) * sx;
        const r = Math.max(0, Number(ctx.body.querySelector("#cRight")?.value) || 0) * sx;
        oc.fillStyle = "rgba(220, 38, 38, 0.28)";
        if (t > 0) oc.fillRect(0, 0, ov.width, t);
        if (b > 0) oc.fillRect(0, ov.height - b, ov.width, b);
        if (l > 0) oc.fillRect(0, t, l, Math.max(0, ov.height - t - b));
        if (r > 0) oc.fillRect(ov.width - r, t, r, Math.max(0, ov.height - t - b));
        oc.strokeStyle = "#dc2626";
        oc.lineWidth = 2;
        oc.setLineDash([6, 4]);
        oc.strokeRect(l, t, Math.max(10, ov.width - l - r), Math.max(10, ov.height - t - b));
      }
    }

    if (tool.id === "rotate-pdf-pages") {
      ctx.body.querySelector("#opAngle")?.addEventListener("change", updateSimpleLiveOverlay);
    } else if (tool.id === "crop-pdf") {
      ["cTop", "cBot", "cLeft", "cRight"].forEach((k) => ctx.body.querySelector("#" + k)?.addEventListener("input", updateSimpleLiveOverlay));
    }

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) {
        currentFile = null;
        pdfBytes = null;
        opBasePt = null;
        const stack = ctx.body.querySelector("#opStack");
        if (stack) stack.style.display = "none";
        const ph = ctx.body.querySelector("#opPrevPlaceholder");
        if (ph) ph.style.display = "block";
        else updatePdfLivePreview("opPrev", ctx, null);
        return;
      }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        if (tool.id === "crop-pdf" || tool.id === "rotate-pdf-pages") {
          const jsDoc = await openPdfJs(pdfBytes);
          const cv = ctx.body.querySelector("#opPrevCanvas");
          const ph = ctx.body.querySelector("#opPrevPlaceholder");
          const stack = ctx.body.querySelector("#opStack");
          await renderPdfPage(jsDoc, 1, 0.85, cv);
          const vp1 = (await jsDoc.getPage(1)).getViewport({ scale: 1 });
          opBasePt = { width: vp1.width, height: vp1.height };
          if (ph) ph.style.display = "none";
          if (stack) stack.style.display = "inline-block";
          updateSimpleLiveOverlay();
        } else {
          updatePdfLivePreview("opPrev", ctx, currentFile);
        }
        if (tool.id === "edit-pdf-metadata") {
          ctx.body.querySelector("#mTitle").value = doc.getTitle() || "";
          ctx.body.querySelector("#mAuthor").value = doc.getAuthor() || "";
          ctx.body.querySelector("#mSubject").value = doc.getSubject() || "";
          ctx.body.querySelector("#mKeywords").value = doc.getKeywords() || "";
        }
        setStatus(statusEl, `Loaded ${doc.getPageCount()} page(s) (${fmtSize(pdfBytes.length)}).`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });

    ctx.body.querySelector("#opRunBtn").addEventListener("click", async () => {
      if (!pdfBytes) { setStatus(statusEl, "Select a PDF file first.", "error"); return; }
      try {
        const { PDFDocument, degrees } = ensurePdfLib();
        const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        let out;

        if (tool.id === "rotate-pdf-pages") {
          const ang = Number(ctx.body.querySelector("#opAngle").value) || 90;
          const pStr = ctx.body.querySelector("#opPages").value.trim();
          const idxs = pStr ? parsePageRanges(pStr, src.getPageCount()) : src.getPageIndices();
          idxs.forEach((i) => {
            const pg = src.getPage(i);
            pg.setRotation(degrees(((pg.getRotation().angle || 0) + ang) % 360));
          });
          out = await src.save();
        } else if (tool.id === "reverse-pdf-order") {
          const dst = await PDFDocument.create();
          const idxs = src.getPageIndices().reverse();
          (await dst.copyPages(src, idxs)).forEach((p) => dst.addPage(p));
          out = await dst.save();
        } else if (tool.id === "duplicate-pdf-pages") {
          const dst = await PDFDocument.create();
          const pStr = ctx.body.querySelector("#opPages").value.trim();
          const targets = new Set(pStr ? parsePageRanges(pStr, src.getPageCount()) : src.getPageIndices());
          const copies = Math.max(1, Number(ctx.body.querySelector("#opCopies").value) || 1);
          for (let i = 0; i < src.getPageCount(); i++) {
            const [p] = await dst.copyPages(src, [i]);
            dst.addPage(p);
            if (targets.has(i)) {
              for (let c = 0; c < copies; c++) {
                const [dp] = await dst.copyPages(src, [i]);
                dst.addPage(dp);
              }
            }
          }
          out = await dst.save();
        } else if (tool.id === "insert-blank-page") {
          const pos = Math.max(0, Math.min(src.getPageCount(), Number(ctx.body.querySelector("#opPos").value) || 0));
          const cnt = Math.max(1, Number(ctx.body.querySelector("#opCount").value) || 1);
          const sz = PAGE_SIZES[ctx.body.querySelector("#opSize").value] || PAGE_SIZES.A4;
          for (let i = 0; i < cnt; i++) src.insertPage(pos + i, sz);
          out = await src.save();
        } else if (tool.id === "resize-pdf-pages") {
          const [tw, th] = PAGE_SIZES[ctx.body.querySelector("#opSize").value] || PAGE_SIZES.A4;
          const dst = await PDFDocument.create();
          const embedded = await dst.embedPdf(src, src.getPageIndices());
          embedded.forEach((ep) => {
            const pg = dst.addPage([tw, th]);
            const scale = Math.min(tw / ep.width, th / ep.height);
            const dw = ep.width * scale;
            const dh = ep.height * scale;
            pg.drawPage(ep, { x: (tw - dw) / 2, y: (th - dh) / 2, width: dw, height: dh });
          });
          out = await dst.save();
        } else if (tool.id === "crop-pdf") {
          const t = Number(ctx.body.querySelector("#cTop").value) || 0;
          const b = Number(ctx.body.querySelector("#cBot").value) || 0;
          const l = Number(ctx.body.querySelector("#cLeft").value) || 0;
          const r = Number(ctx.body.querySelector("#cRight").value) || 0;
          src.getPages().forEach((pg) => {
            const { width, height } = pg.getSize();
            const nw = Math.max(40, width - l - r);
            const nh = Math.max(40, height - t - b);
            pg.setCropBox(l, b, nw, nh);
            pg.setMediaBox(l, b, nw, nh);
          });
          out = await src.save();
        } else if (tool.id === "create-booklet") {
          const dst = await PDFDocument.create();
          const sw = 841.89, sh = 595.28; // Landscape A4
          const embedded = await dst.embedPdf(src, src.getPageIndices());
          for (let i = 0; i < embedded.length; i += 2) {
            const pg = dst.addPage([sw, sh]);
            const half = sw / 2 - 12;
            const e1 = embedded[i];
            const s1 = Math.min(half / e1.width, (sh - 24) / e1.height);
            pg.drawPage(e1, { x: 12 + (half - e1.width * s1) / 2, y: (sh - e1.height * s1) / 2, width: e1.width * s1, height: e1.height * s1 });
            if (embedded[i + 1]) {
              const e2 = embedded[i + 1];
              const s2 = Math.min(half / e2.width, (sh - 24) / e2.height);
              pg.drawPage(e2, { x: sw / 2 + (half - e2.width * s2) / 2, y: (sh - e2.height * s2) / 2, width: e2.width * s2, height: e2.height * s2 });
            }
          }
          out = await dst.save();
        } else if (tool.id === "edit-pdf-metadata") {
          src.setTitle(ctx.body.querySelector("#mTitle").value);
          src.setAuthor(ctx.body.querySelector("#mAuthor").value);
          src.setSubject(ctx.body.querySelector("#mSubject").value);
          const kw = ctx.body.querySelector("#mKeywords").value.split(",").map((s) => s.trim()).filter(Boolean);
          src.setKeywords(kw);
          out = await src.save();
        } else if (tool.id === "flatten-pdf") {
          try { src.getForm().flatten(); } catch (_) {}
          out = await src.save();
        } else {
          // repair-pdf: rebuild cleanly via copyPages; fallback to pdf.js raster rebuild if structure is damaged
          try {
            const dst = await PDFDocument.create();
            (await dst.copyPages(src, src.getPageIndices())).forEach((p) => dst.addPage(p));
            out = await dst.save();
          } catch (_) {
            setStatus(statusEl, "Structural repair failed; rebuilding pages visually...");
            const jsDoc = await openPdfJs(pdfBytes);
            const dst = await PDFDocument.create();
            for (let i = 1; i <= jsDoc.numPages; i++) {
              const c = document.createElement("canvas");
              await renderPdfPage(jsDoc, i, 2.08, c);
              const jpg = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
              const img = await dst.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
              const vp1 = (await jsDoc.getPage(i)).getViewport({ scale: 1 });
              const pg = dst.addPage([vp1.width, vp1.height]);
              pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
            }
            out = await dst.save();
          }
        }

        downloadBytes(out, `${baseName(currentFile.name)}-${tool.id}.pdf`);
        setStatus(statusEl, `Saved (${fmtSize(out.length)})!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });
  }

  /* =====================================================================
     5b. INTERACTIVE CROP PDF STUDIO (Drag/Resize Box + Auto-Trim + Live Result)
     ===================================================================== */
  function mountCropPdf(tool, ctx) {
    const PT_PER_MM = 72 / 25.4;
    const PT_PER_IN = 72;
    const MIN_KEEP_PT = 24;

    let currentFile = null;
    let pdfBytes = null;
    let jsDoc = null;
    let pageCount = 0;
    let curPage = 1;
    let viewMode = "edit"; // edit | result
    let unit = "mm";       // mm | pt | in | pct
    let lockUniform = false;
    let applyScope = "all"; // all | current | even | odd | range
    let cropMethod = "lossless"; // lossless | hard
    let rangeStr = "";
    let pageSizesPt = [];   // visual { width, height } per page (1-indexed -> i-1)
    let pageCropsPt = [];   // per-page { t, b, l, r } in visual PDF points
    let dragState = null;
    let curRenderScale = 1;

    ctx.body.innerHTML = `
      <div class="crop-toolbar">
        <div class="crop-mode-group">
          <button type="button" class="crop-mode-btn active" data-crop-view="edit">✏️ Edit Crop Box</button>
          <button type="button" class="crop-mode-btn" data-crop-view="result">👁 Live Cropped Preview</button>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <label class="ctrl-label" style="margin:0;display:inline-flex;align-items:center;gap:5px">
            Units:
            <select id="crUnit" class="ctrl-select" style="padding:4px 8px;min-width:74px">
              <option value="mm" selected>mm</option>
              <option value="pt">pt</option>
              <option value="in">inch</option>
              <option value="pct">%</option>
            </select>
          </label>
          <span class="ctrl-label" style="margin:0;color:var(--badge-green)">Drag corners or draw box!</span>
        </div>
      </div>

      <div class="crop-presets-row">
        <button type="button" class="crop-chip highlight" data-cr-preset="auto">✨ Auto-Trim White Margins</button>
        <button type="button" class="crop-chip" data-cr-preset="reset">↺ Reset Full Page</button>
        <button type="button" class="crop-chip" data-cr-preset="s5">5mm Margin</button>
        <button type="button" class="crop-chip" data-cr-preset="s12">12mm Margin</button>
        <button type="button" class="crop-chip" data-cr-preset="s20">20mm Margin</button>
        <button type="button" class="crop-chip" data-cr-preset="half-l">Left Half</button>
        <button type="button" class="crop-chip" data-cr-preset="half-r">Right Half</button>
        <button type="button" class="crop-chip" data-cr-preset="half-t">Top Half</button>
        <button type="button" class="crop-chip" data-cr-preset="half-b">Bottom Half</button>
        <button type="button" class="crop-chip" data-cr-preset="r-sq">1:1 Square</button>
        <button type="button" class="crop-chip" data-cr-preset="r-16-9">16:9</button>
        <button type="button" class="crop-chip" data-cr-preset="r-a4">A4 Ratio</button>
      </div>

      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span id="crStageHint">Drag edges/corners to adjust, drag inside to move, or drag outside to draw a new crop box.</span>
            <strong id="crLiveDims">—</strong>
          </div>
          <div class="crop-canvas-wrap" id="crCanvasWrap">
            <div class="live-preview-placeholder" id="crPlaceholder">Choose a PDF file above to start cropping visually with your mouse or touch.</div>
            <div class="crop-stack" id="crStack" style="display:none">
              <canvas id="crBaseCv" class="crop-base"></canvas>
              <canvas id="crOvCv" class="crop-ov"></canvas>
            </div>
            <canvas id="crResultCv" class="crop-result-cv" style="display:none"></canvas>
          </div>
          <div class="crop-nav-row" id="crNavRow" style="display:none">
            <button type="button" class="tool-btn" id="crPrevBtn">◀ Prev</button>
            <span class="ctrl-label" id="crPageLbl" style="margin:0;min-width:90px">Page 1 / 1</span>
            <button type="button" class="tool-btn" id="crNextBtn">Next ▶</button>
            <button type="button" class="tool-btn" id="crCopyAllBtn" title="Copy current page crop box to every page">Copy Crop to All Pages</button>
          </div>
        </div>

        <aside class="crop-side-panel">
          <div class="crop-size-pill" id="crSizeInfo">
            <strong>Original:</strong> —<br />
            <strong>After Crop:</strong> —
          </div>

          <div class="crop-margins-grid">
            <div class="crop-margin-item">
              <label for="crTop"><span>Top</span><span id="crTopUnit">mm</span></label>
              <input id="crTop" type="number" step="0.5" min="0" value="0" />
              <input id="crTopRng" type="range" min="0" max="100" step="0.5" value="0" />
            </div>
            <div class="crop-margin-item">
              <label for="crBot"><span>Bottom</span><span id="crBotUnit">mm</span></label>
              <input id="crBot" type="number" step="0.5" min="0" value="0" />
              <input id="crBotRng" type="range" min="0" max="100" step="0.5" value="0" />
            </div>
            <div class="crop-margin-item">
              <label for="crLeft"><span>Left</span><span id="crLeftUnit">mm</span></label>
              <input id="crLeft" type="number" step="0.5" min="0" value="0" />
              <input id="crLeftRng" type="range" min="0" max="100" step="0.5" value="0" />
            </div>
            <div class="crop-margin-item">
              <label for="crRight"><span>Right</span><span id="crRightUnit">mm</span></label>
              <input id="crRight" type="number" step="0.5" min="0" value="0" />
              <input id="crRightRng" type="range" min="0" max="100" step="0.5" value="0" />
            </div>
          </div>

          <label class="crop-check-row">
            <input type="checkbox" id="crLock" />
            <span>Lock all 4 margins equally</span>
          </label>

          <div class="field-group" style="margin:0">
            <label>Apply Crop To</label>
            <select id="crScope" class="ctrl-select">
              <option value="all" selected>All pages</option>
              <option value="current">Current page only</option>
              <option value="odd">Odd pages (1, 3, 5...)</option>
              <option value="even">Even pages (2, 4, 6...)</option>
              <option value="range">Custom page range</option>
            </select>
          </div>
          <div class="field-group" id="crRangeWrap" style="margin:0" hidden>
            <label>Pages (e.g. 1-3, 5)</label>
            <input id="crRange" class="ctrl-input" placeholder="e.g. 1-3, 5" />
          </div>

          <div class="field-group" style="margin:0">
            <label>Crop Method</label>
            <select id="crMethod" class="ctrl-select">
              <option value="lossless" selected>Lossless (CropBox + MediaBox)</option>
              <option value="hard">Hard Crop (Clip &amp; Remove Outside Area)</option>
            </select>
          </div>
        </aside>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="crStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="crApplyBtn">⚙️ Create Cropped PDF</button>
      </div>
    `;

    const baseCv = ctx.body.querySelector("#crBaseCv");
    const ovCv = ctx.body.querySelector("#crOvCv");
    const resCv = ctx.body.querySelector("#crResultCv");
    const stack = ctx.body.querySelector("#crStack");
    const ph = ctx.body.querySelector("#crPlaceholder");
    const navRow = ctx.body.querySelector("#crNavRow");
    const pageLbl = ctx.body.querySelector("#crPageLbl");
    const stageHint = ctx.body.querySelector("#crStageHint");
    const liveDims = ctx.body.querySelector("#crLiveDims");
    const sizeInfo = ctx.body.querySelector("#crSizeInfo");
    const statusEl = ctx.body.querySelector("#crStatus");

    const inputs = {
      t: ctx.body.querySelector("#crTop"),
      b: ctx.body.querySelector("#crBot"),
      l: ctx.body.querySelector("#crLeft"),
      r: ctx.body.querySelector("#crRight")
    };
    const ranges = {
      t: ctx.body.querySelector("#crTopRng"),
      b: ctx.body.querySelector("#crBotRng"),
      l: ctx.body.querySelector("#crLeftRng"),
      r: ctx.body.querySelector("#crRightRng")
    };
    const unitLbls = ["crTopUnit", "crBotUnit", "crLeftUnit", "crRightUnit"].map((id) => ctx.body.querySelector("#" + id));

    function getCurSize() {
      return pageSizesPt[curPage - 1] || { width: 595.28, height: 841.89 };
    }
    function getCurCrop() {
      if (!pageCropsPt[curPage - 1]) pageCropsPt[curPage - 1] = { t: 0, b: 0, l: 0, r: 0 };
      return pageCropsPt[curPage - 1];
    }
    function clampCrop(c, sz) {
      const w = sz.width, h = sz.height;
      let l = Math.max(0, Math.min(w - MIN_KEEP_PT, Number(c.l) || 0));
      let r = Math.max(0, Math.min(w - l - MIN_KEEP_PT, Number(c.r) || 0));
      let t = Math.max(0, Math.min(h - MIN_KEEP_PT, Number(c.t) || 0));
      let b = Math.max(0, Math.min(h - t - MIN_KEEP_PT, Number(c.b) || 0));
      return { t, b, l, r };
    }
    function ptToUnit(ptVal, axisLen) {
      if (unit === "mm") return ptVal / PT_PER_MM;
      if (unit === "in") return ptVal / PT_PER_IN;
      if (unit === "pct") return axisLen ? (ptVal / axisLen) * 100 : 0;
      return ptVal;
    }
    function unitToPt(uVal, axisLen) {
      const n = Number(uVal) || 0;
      if (unit === "mm") return n * PT_PER_MM;
      if (unit === "in") return n * PT_PER_IN;
      if (unit === "pct") return (n / 100) * axisLen;
      return n;
    }
    function fmtPair(wPt, hPt) {
      if (unit === "mm") return `${(wPt / PT_PER_MM).toFixed(1)} × ${(hPt / PT_PER_MM).toFixed(1)} mm`;
      if (unit === "in") return `${(wPt / PT_PER_IN).toFixed(2)} × ${(hPt / PT_PER_IN).toFixed(2)} in`;
      if (unit === "pct") return `${Math.round((wPt / getCurSize().width) * 100)}% × ${Math.round((hPt / getCurSize().height) * 100)}%`;
      return `${Math.round(wPt)} × ${Math.round(hPt)} pt`;
    }

    function syncInputsFromCrop() {
      const sz = getCurSize();
      const c = clampCrop(getCurCrop(), sz);
      pageCropsPt[curPage - 1] = c;
      const uText = unit === "pct" ? "%" : unit;
      unitLbls.forEach((el) => { if (el) el.textContent = uText; });
      const dec = unit === "in" ? 2 : unit === "pt" ? 0 : 1;
      const step = unit === "in" ? "0.05" : unit === "pt" ? "1" : "0.5";

      [["t", sz.height], ["b", sz.height], ["l", sz.width], ["r", sz.width]].forEach(([k, len]) => {
        const val = ptToUnit(c[k], len);
        const maxU = ptToUnit(Math.max(0, len - MIN_KEEP_PT), len);
        inputs[k].step = step;
        inputs[k].value = val.toFixed(dec);
        ranges[k].step = step;
        ranges[k].max = maxU.toFixed(dec);
        ranges[k].value = Math.min(maxU, val).toFixed(dec);
      });

      const nw = Math.max(MIN_KEEP_PT, sz.width - c.l - c.r);
      const nh = Math.max(MIN_KEEP_PT, sz.height - c.t - c.b);
      liveDims.textContent = fmtPair(nw, nh);
      sizeInfo.innerHTML =
        `<strong>Original (p.${curPage}):</strong> ${fmtPair(sz.width, sz.height)}<br />` +
        `<strong>After Crop:</strong> <span style="color:var(--primary);font-weight:800">${fmtPair(nw, nh)}</span> ` +
        `(${Math.round((nw / sz.width) * 100)}% × ${Math.round((nh / sz.height) * 100)}%)`;
    }

    function getOverlayRect() {
      const sz = getCurSize();
      const c = clampCrop(getCurCrop(), sz);
      const sx = ovCv.width / sz.width;
      const sy = ovCv.height / sz.height;
      const x = c.l * sx;
      const y = c.t * sy;
      const w = Math.max(8, ovCv.width - (c.l + c.r) * sx);
      const h = Math.max(8, ovCv.height - (c.t + c.b) * sy);
      return { x, y, w, h, sx, sy };
    }

    function drawOverlayAndResult() {
      if (!jsDoc) return;
      if (viewMode === "result") {
        stack.style.display = "none";
        resCv.style.display = "block";
        stageHint.textContent = "Showing exact live cropped output of this page.";
        const sz = getCurSize();
        const c = clampCrop(getCurCrop(), sz);
        const sx = baseCv.width / sz.width;
        const sy = baseCv.height / sz.height;
        const rx = Math.round(c.l * sx);
        const ry = Math.round(c.t * sy);
        const rw = Math.max(4, Math.round(baseCv.width - (c.l + c.r) * sx));
        const rh = Math.max(4, Math.round(baseCv.height - (c.t + c.b) * sy));
        resCv.width = rw;
        resCv.height = rh;
        const rctx = resCv.getContext("2d");
        rctx.fillStyle = "#ffffff";
        rctx.fillRect(0, 0, rw, rh);
        rctx.drawImage(baseCv, rx, ry, rw, rh, 0, 0, rw, rh);
        return;
      }

      resCv.style.display = "none";
      stack.style.display = "inline-block";
      stageHint.textContent = "Drag edges/corners to adjust, drag inside to move, or drag outside to draw a new crop box.";
      ovCv.width = baseCv.width;
      ovCv.height = baseCv.height;
      const oc = ovCv.getContext("2d");
      oc.clearRect(0, 0, ovCv.width, ovCv.height);

      const { x, y, w, h } = getOverlayRect();
      // Shade trimmed area with crisp semi-transparent dark mask
      oc.fillStyle = "rgba(15, 23, 42, 0.48)";
      oc.fillRect(0, 0, ovCv.width, y);
      oc.fillRect(0, y + h, ovCv.width, ovCv.height - (y + h));
      oc.fillRect(0, y, x, h);
      oc.fillRect(x + w, y, ovCv.width - (x + w), h);

      // Subtle rule-of-thirds guides inside crop box
      oc.strokeStyle = "rgba(255, 255, 255, 0.55)";
      oc.lineWidth = 1;
      oc.setLineDash([4, 4]);
      oc.beginPath();
      oc.moveTo(x + w / 3, y); oc.lineTo(x + w / 3, y + h);
      oc.moveTo(x + (2 * w) / 3, y); oc.lineTo(x + (2 * w) / 3, y + h);
      oc.moveTo(x, y + h / 3); oc.lineTo(x + w, y + h / 3);
      oc.moveTo(x, y + (2 * h) / 3); oc.lineTo(x + w, y + (2 * h) / 3);
      oc.stroke();
      oc.setLineDash([]);

      // Primary crisp border
      oc.strokeStyle = "#2563eb";
      oc.lineWidth = 2.5;
      oc.strokeRect(x + 1, y + 1, Math.max(2, w - 2), Math.max(2, h - 2));

      // 8 interactive drag handles (4 corners + 4 mid-edges)
      const handles = [
        [x, y], [x + w / 2, y], [x + w, y],
        [x + w, y + h / 2], [x + w, y + h],
        [x + w / 2, y + h], [x, y + h], [x, y + h / 2]
      ];
      handles.forEach(([hx, hy], idx) => {
        const hs = idx % 2 === 0 ? 11 : 9;
        oc.fillStyle = "#ffffff";
        oc.strokeStyle = "#1d4ed8";
        oc.lineWidth = 2;
        oc.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
        oc.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
      });

      // Small size badge inside top-left of crop box
      const sz = getCurSize();
      const c = getCurCrop();
      const label = fmtPair(Math.max(MIN_KEEP_PT, sz.width - c.l - c.r), Math.max(MIN_KEEP_PT, sz.height - c.t - c.b));
      oc.font = "bold 12px Arial, sans-serif";
      const tw = oc.measureText(label).width + 12;
      if (w > tw + 8 && h > 28) {
        oc.fillStyle = "rgba(37, 99, 235, 0.9)";
        oc.fillRect(x + 6, y + 6, tw, 20);
        oc.fillStyle = "#ffffff";
        oc.fillText(label, x + 12, y + 20);
      }
    }

    function updateAllViews() {
      syncInputsFromCrop();
      drawOverlayAndResult();
    }

    function propagateIfAllScope(newCrop) {
      if (applyScope === "all") {
        pageCropsPt = pageSizesPt.map((sz) => clampCrop(newCrop, sz));
      } else {
        pageCropsPt[curPage - 1] = clampCrop(newCrop, getCurSize());
      }
    }

    async function loadAndRenderPage(pNum) {
      if (!jsDoc) return;
      curPage = Math.max(1, Math.min(pageCount, pNum));
      const pg = await jsDoc.getPage(curPage);
      const vp1 = pg.getViewport({ scale: 1 });
      pageSizesPt[curPage - 1] = { width: vp1.width, height: vp1.height };
      const maxStageW = Math.min(540, Math.max(260, (ctx.body.querySelector("#crCanvasWrap")?.clientWidth || 500) - 36));
      curRenderScale = Math.max(0.35, Math.min(1.5, maxStageW / vp1.width));
      await renderPdfPage(jsDoc, curPage, curRenderScale, baseCv);
      ph.style.display = "none";
      navRow.style.display = "flex";
      pageLbl.textContent = `Page ${curPage} / ${pageCount}`;
      updateAllViews();
    }

    function pointerToCanvasPt(e) {
      const rect = ovCv.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * ovCv.width,
        y: ((e.clientY - rect.top) / rect.height) * ovCv.height,
        dispScaleX: rect.width / ovCv.width,
        dispScaleY: rect.height / ovCv.height
      };
    }

    function hitTestHandle(px, py) {
      const { x, y, w, h } = getOverlayRect();
      const pad = 14;
      const onL = Math.abs(px - x) <= pad;
      const onR = Math.abs(px - (x + w)) <= pad;
      const onT = Math.abs(py - y) <= pad;
      const onB = Math.abs(py - (y + h)) <= pad;
      const inX = px >= x - pad && px <= x + w + pad;
      const inY = py >= y - pad && py <= y + h + pad;
      if (onT && onL) return "nw";
      if (onT && onR) return "ne";
      if (onB && onL) return "sw";
      if (onB && onR) return "se";
      if (onT && inX) return "n";
      if (onB && inX) return "s";
      if (onL && inY) return "w";
      if (onR && inY) return "e";
      if (px > x && px < x + w && py > y && py < y + h) return "move";
      return "new";
    }

    const CURSOR_MAP = {
      nw: "nwse-resize", se: "nwse-resize",
      ne: "nesw-resize", sw: "nesw-resize",
      n: "ns-resize", s: "ns-resize",
      e: "ew-resize", w: "ew-resize",
      move: "move", new: "crosshair"
    };

    ovCv.addEventListener("pointerdown", (e) => {
      if (!jsDoc || viewMode !== "edit") return;
      e.preventDefault();
      ovCv.setPointerCapture(e.pointerId);
      const pt = pointerToCanvasPt(e);
      const mode = hitTestHandle(pt.x, pt.y);
      const sz = getCurSize();
      const c = getCurCrop();
      dragState = {
        mode,
        startX: pt.x,
        startY: pt.y,
        orig: { ...c },
        sx: ovCv.width / sz.width,
        sy: ovCv.height / sz.height
      };
    });

    ovCv.addEventListener("pointermove", (e) => {
      if (!jsDoc || viewMode !== "edit") return;
      const pt = pointerToCanvasPt(e);
      if (!dragState) {
        ovCv.style.cursor = CURSOR_MAP[hitTestHandle(pt.x, pt.y)] || "crosshair";
        return;
      }
      e.preventDefault();
      const sz = getCurSize();
      const dxPt = (pt.x - dragState.startX) / dragState.sx;
      const dyPt = (pt.y - dragState.startY) / dragState.sy;
      let { t, b, l, r } = dragState.orig;
      const m = dragState.mode;

      if (m === "move") {
        const keepW = sz.width - l - r;
        const keepH = sz.height - t - b;
        l = Math.max(0, Math.min(sz.width - keepW, l + dxPt));
        r = sz.width - keepW - l;
        t = Math.max(0, Math.min(sz.height - keepH, t + dyPt));
        b = sz.height - keepH - t;
      } else if (m === "new") {
        const x1 = Math.max(0, Math.min(ovCv.width, Math.min(dragState.startX, pt.x)));
        const x2 = Math.max(0, Math.min(ovCv.width, Math.max(dragState.startX, pt.x)));
        const y1 = Math.max(0, Math.min(ovCv.height, Math.min(dragState.startY, pt.y)));
        const y2 = Math.max(0, Math.min(ovCv.height, Math.max(dragState.startY, pt.y)));
        if (x2 - x1 > 10 && y2 - y1 > 10) {
          l = x1 / dragState.sx;
          r = (ovCv.width - x2) / dragState.sx;
          t = y1 / dragState.sy;
          b = (ovCv.height - y2) / dragState.sy;
        }
      } else {
        if (m.includes("w")) l = Math.max(0, Math.min(sz.width - r - MIN_KEEP_PT, l + dxPt));
        if (m.includes("e")) r = Math.max(0, Math.min(sz.width - l - MIN_KEEP_PT, r - dxPt));
        if (m.includes("n")) t = Math.max(0, Math.min(sz.height - b - MIN_KEEP_PT, t + dyPt));
        if (m.includes("s")) b = Math.max(0, Math.min(sz.height - t - MIN_KEEP_PT, b - dyPt));
      }

      const clamped = clampCrop({ t, b, l, r }, sz);
      propagateIfAllScope(clamped);
      updateAllViews();
    });

    const endDrag = () => { dragState = null; };
    ovCv.addEventListener("pointerup", endDrag);
    ovCv.addEventListener("pointercancel", endDrag);

    function bindMarginControl(k, isRange) {
      const el = isRange ? ranges[k] : inputs[k];
      el.addEventListener("input", () => {
        if (!jsDoc) return;
        const sz = getCurSize();
        const axis = (k === "t" || k === "b") ? sz.height : sz.width;
        const ptVal = Math.max(0, unitToPt(el.value, axis));
        const cur = { ...getCurCrop() };
        if (lockUniform) {
          cur.t = cur.b = cur.l = cur.r = ptVal;
        } else {
          cur[k] = ptVal;
        }
        propagateIfAllScope(clampCrop(cur, sz));
        updateAllViews();
      });
    }
    ["t", "b", "l", "r"].forEach((k) => { bindMarginControl(k, false); bindMarginControl(k, true); });

    ctx.body.querySelector("#crUnit").addEventListener("change", (e) => {
      unit = e.target.value;
      if (jsDoc) updateAllViews();
    });
    ctx.body.querySelector("#crLock").addEventListener("change", (e) => {
      lockUniform = e.target.checked;
    });
    ctx.body.querySelector("#crScope").addEventListener("change", (e) => {
      applyScope = e.target.value;
      ctx.body.querySelector("#crRangeWrap").hidden = applyScope !== "range";
    });
    ctx.body.querySelector("#crRange").addEventListener("input", (e) => { rangeStr = e.target.value; });
    ctx.body.querySelector("#crMethod").addEventListener("change", (e) => { cropMethod = e.target.value; });

    ctx.body.querySelectorAll("[data-crop-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        viewMode = btn.dataset.cropView;
        ctx.body.querySelectorAll("[data-crop-view]").forEach((b) => b.classList.toggle("active", b === btn));
        if (jsDoc) drawOverlayAndResult();
      });
    });

    ctx.body.querySelector("#crPrevBtn").addEventListener("click", () => loadAndRenderPage(curPage - 1));
    ctx.body.querySelector("#crNextBtn").addEventListener("click", () => loadAndRenderPage(curPage + 1));
    ctx.body.querySelector("#crCopyAllBtn").addEventListener("click", () => {
      if (!jsDoc) return;
      const cur = getCurCrop();
      pageCropsPt = pageSizesPt.map((sz) => clampCrop(cur, sz));
      window.showToast("Crop box copied to all " + pageCount + " page(s)!");
    });

    function autoTrimWhiteMargins() {
      if (!jsDoc) return;
      const w = baseCv.width, h = baseCv.height;
      const imgData = baseCv.getContext("2d").getImageData(0, 0, w, h).data;
      const isInk = (x, y) => {
        const i = (y * w + x) * 4;
        return imgData[i] < 245 || imgData[i + 1] < 245 || imgData[i + 2] < 245;
      };
      let top = 0, bottom = h - 1, left = 0, right = w - 1;
      let found = false;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x += 2) { if (isInk(x, y)) { top = y; found = true; break; } }
        if (found) break;
      }
      if (!found) { setStatus(statusEl, "Page looks completely blank — nothing to auto-trim.", "error"); return; }
      found = false;
      for (let y = h - 1; y >= top; y--) {
        for (let x = 0; x < w; x += 2) { if (isInk(x, y)) { bottom = y; found = true; break; } }
        if (found) break;
      }
      found = false;
      for (let x = 0; x < w; x++) {
        for (let y = top; y <= bottom; y += 2) { if (isInk(x, y)) { left = x; found = true; break; } }
        if (found) break;
      }
      found = false;
      for (let x = w - 1; x >= left; x--) {
        for (let y = top; y <= bottom; y += 2) { if (isInk(x, y)) { right = x; found = true; break; } }
        if (found) break;
      }
      const sz = getCurSize();
      const padPt = 8;
      const next = {
        t: Math.max(0, (top / h) * sz.height - padPt),
        b: Math.max(0, ((h - 1 - bottom) / h) * sz.height - padPt),
        l: Math.max(0, (left / w) * sz.width - padPt),
        r: Math.max(0, ((w - 1 - right) / w) * sz.width - padPt)
      };
      propagateIfAllScope(clampCrop(next, sz));
      updateAllViews();
      setStatus(statusEl, "White margins auto-trimmed with clean padding!", "success");
    }

    function applyAspectRatio(targetRatio) {
      const sz = getCurSize();
      let keepW = sz.width, keepH = sz.width / targetRatio;
      if (keepH > sz.height) {
        keepH = sz.height;
        keepW = sz.height * targetRatio;
      }
      const l = (sz.width - keepW) / 2;
      const t = (sz.height - keepH) / 2;
      propagateIfAllScope(clampCrop({ t, b: t, l, r: l }, sz));
      updateAllViews();
    }

    ctx.body.querySelectorAll("[data-cr-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!jsDoc) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
        const p = btn.dataset.crPreset;
        const sz = getCurSize();
        if (p === "auto") return autoTrimWhiteMargins();
        if (p === "reset") propagateIfAllScope({ t: 0, b: 0, l: 0, r: 0 });
        else if (p === "s5") { const v = 5 * PT_PER_MM; propagateIfAllScope(clampCrop({ t: v, b: v, l: v, r: v }, sz)); }
        else if (p === "s12") { const v = 12 * PT_PER_MM; propagateIfAllScope(clampCrop({ t: v, b: v, l: v, r: v }, sz)); }
        else if (p === "s20") { const v = 20 * PT_PER_MM; propagateIfAllScope(clampCrop({ t: v, b: v, l: v, r: v }, sz)); }
        else if (p === "half-l") propagateIfAllScope({ t: 0, b: 0, l: 0, r: sz.width / 2 });
        else if (p === "half-r") propagateIfAllScope({ t: 0, b: 0, l: sz.width / 2, r: 0 });
        else if (p === "half-t") propagateIfAllScope({ t: 0, b: sz.height / 2, l: 0, r: 0 });
        else if (p === "half-b") propagateIfAllScope({ t: sz.height / 2, b: 0, l: 0, r: 0 });
        else if (p === "r-sq") return applyAspectRatio(1);
        else if (p === "r-16-9") return applyAspectRatio(16 / 9);
        else if (p === "r-a4") return applyAspectRatio(210 / 297);
        updateAllViews();
      });
    });

    function visualMarginsToPdfBox(box, rotDeg, c) {
      const rot = ((rotDeg % 360) + 360) % 360;
      const bx = box.x || 0, by = box.y || 0, bw = box.width, bh = box.height;
      let nx = bx, ny = by, nw = bw, nh = bh;
      if (rot === 90) {
        nx = bx + c.t; ny = by + c.l;
        nw = bw - c.t - c.b; nh = bh - c.l - c.r;
      } else if (rot === 180) {
        nx = bx + c.r; ny = by + c.t;
        nw = bw - c.l - c.r; nh = bh - c.t - c.b;
      } else if (rot === 270) {
        nx = bx + c.b; ny = by + c.r;
        nw = bw - c.t - c.b; nh = bh - c.l - c.r;
      } else {
        nx = bx + c.l; ny = by + c.b;
        nw = bw - c.l - c.r; nh = bh - c.t - c.b;
      }
      return {
        x: nx,
        y: ny,
        width: Math.max(MIN_KEEP_PT, nw),
        height: Math.max(MIN_KEEP_PT, nh)
      };
    }

    function getTargetIndices() {
      const all = [];
      for (let i = 0; i < pageCount; i++) all.push(i);
      if (applyScope === "current") return new Set([curPage - 1]);
      if (applyScope === "odd") return new Set(all.filter((i) => (i + 1) % 2 === 1));
      if (applyScope === "even") return new Set(all.filter((i) => (i + 1) % 2 === 0));
      if (applyScope === "range") {
        const picked = parsePageRanges(rangeStr, pageCount);
        return new Set(picked.length ? picked : all);
      }
      return new Set(all);
    }

    wireFilePicker(tool, ctx, async (files) => {
      const resMount = document.getElementById("resultPanelMount");
      if (resMount) resMount.innerHTML = "";
      if (!files.length) {
        currentFile = null; pdfBytes = null; jsDoc = null; pageCount = 0;
        stack.style.display = "none"; resCv.style.display = "none";
        navRow.style.display = "none"; ph.style.display = "block";
        liveDims.textContent = "—";
        sizeInfo.innerHTML = "<strong>Original:</strong> —<br /><strong>After Crop:</strong> —";
        return;
      }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        setStatus(statusEl, "Loading PDF pages...");
        jsDoc = await openPdfJs(pdfBytes);
        pageCount = jsDoc.numPages;
        pageSizesPt = [];
        pageCropsPt = [];
        for (let i = 1; i <= pageCount; i++) {
          const vp = (await jsDoc.getPage(i)).getViewport({ scale: 1 });
          pageSizesPt.push({ width: vp.width, height: vp.height });
          pageCropsPt.push({ t: 0, b: 0, l: 0, r: 0 });
        }
        viewMode = "edit";
        ctx.body.querySelectorAll("[data-crop-view]").forEach((b) => b.classList.toggle("active", b.dataset.cropView === "edit"));
        await loadAndRenderPage(1);
        setStatus(statusEl, `Loaded ${pageCount} page(s). Drag corners/edges on preview or use presets!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not load PDF.", "error");
      }
    });

    ctx.body.querySelector("#crApplyBtn").addEventListener("click", async () => {
      if (!pdfBytes || !jsDoc) { setStatus(statusEl, "Upload a PDF file first.", "error"); return; }
      try {
        setStatus(statusEl, "Creating cropped PDF...");
        const { PDFDocument, degrees } = ensurePdfLib();
        const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const targets = getTargetIndices();
        let outBytes;

        if (cropMethod === "hard") {
          const dst = await PDFDocument.create();
          for (let i = 0; i < src.getPageCount(); i++) {
            const sp = src.getPage(i);
            const rot = sp.getRotation().angle || 0;
            const visibleBox = sp.getCropBox ? sp.getCropBox() : sp.getMediaBox();
            if (!targets.has(i)) {
              const [copied] = await dst.copyPages(src, [i]);
              dst.addPage(copied);
              continue;
            }
            const c = clampCrop(pageCropsPt[i] || pageCropsPt[curPage - 1], pageSizesPt[i]);
            const nb = visualMarginsToPdfBox(visibleBox, rot, c);
            const embedded = await dst.embedPage(sp, {
              left: nb.x,
              bottom: nb.y,
              right: nb.x + nb.width,
              top: nb.y + nb.height
            });
            const pg = dst.addPage([nb.width, nb.height]);
            pg.drawPage(embedded, { x: 0, y: 0, width: nb.width, height: nb.height });
            if (rot) pg.setRotation(degrees(rot));
          }
          outBytes = await dst.save({ useObjectStreams: true });
        } else {
          src.getPages().forEach((pg, i) => {
            if (!targets.has(i)) return;
            const rot = pg.getRotation().angle || 0;
            const visibleBox = pg.getCropBox ? pg.getCropBox() : pg.getMediaBox();
            const c = clampCrop(pageCropsPt[i] || pageCropsPt[curPage - 1], pageSizesPt[i]);
            const nb = visualMarginsToPdfBox(visibleBox, rot, c);
            pg.setCropBox(nb.x, nb.y, nb.width, nb.height);
            pg.setMediaBox(nb.x, nb.y, nb.width, nb.height);
            try { pg.setTrimBox(nb.x, nb.y, nb.width, nb.height); } catch (_) {}
          });
          outBytes = await src.save({ useObjectStreams: true });
        }

        downloadBytes(outBytes, `${baseName(currentFile?.name)}-cropped.pdf`);
        setStatus(statusEl, `Cropped ${targets.size} page(s) (${fmtSize(outBytes.length)}) — click Download below!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Failed to crop PDF.", "error");
      }
    });
  }

  /* =====================================================================
     5c. INTERACTIVE RESIZE PDF PAGES STUDIO (Live Sheet Preview)
     ===================================================================== */
  function mountResizePdf(tool, ctx) {
    const PT_PER_MM = 72 / 25.4;
    const PT_PER_IN = 72;
    const PRESETS = {
      A4: [595.28, 841.89],
      A3: [841.89, 1190.55],
      A5: [419.53, 595.28],
      B5: [498.9, 708.66],
      Letter: [612, 792],
      Legal: [612, 1008],
      Tabloid: [792, 1224],
      "4x6": [288, 432]
    };

    let currentFile = null, pdfBytes = null, jsDoc = null, pageCount = 0, curPage = 1;
    let pageSizes = [];
    const srcPreviewCv = document.createElement("canvas");

    ctx.body.innerHTML = `
      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span>Live Output Sheet Preview (exact fit, margins &amp; background)</span>
            <strong id="rsDims">—</strong>
          </div>
          <div class="crop-canvas-wrap">
            <div class="live-preview-placeholder" id="rsPlaceholder">Upload a PDF above to preview how your resized pages will look live.</div>
            <canvas id="rsPreviewCv" class="crop-result-cv" style="display:none"></canvas>
          </div>
          <div class="crop-nav-row" id="rsNavRow" style="display:none">
            <button type="button" class="tool-btn" id="rsPrev">◀ Prev</button>
            <span class="ctrl-label" id="rsPageLbl" style="margin:0;min-width:90px">Page 1 / 1</span>
            <button type="button" class="tool-btn" id="rsNext">Next ▶</button>
          </div>
        </div>

        <aside class="crop-side-panel">
          <div class="crop-size-pill" id="rsInfo"><strong>Original:</strong> —<br /><strong>New Size:</strong> —</div>

          <div class="field-group" style="margin:0">
            <label>Target Page Size</label>
            <select id="rsPreset" class="ctrl-select">
              <option value="A4" selected>A4 (210 × 297 mm)</option>
              <option value="A3">A3 (297 × 420 mm)</option>
              <option value="A5">A5 (148 × 210 mm)</option>
              <option value="B5">B5 (176 × 250 mm)</option>
              <option value="Letter">Letter (8.5 × 11 in)</option>
              <option value="Legal">Legal (8.5 × 14 in)</option>
              <option value="Tabloid">Tabloid (11 × 17 in)</option>
              <option value="4x6">4×6 Photo (102 × 152 mm)</option>
              <option value="Custom">Custom Size</option>
            </select>
          </div>

          <div id="rsCustomWrap" class="crop-margins-grid" hidden>
            <div class="crop-margin-item"><label>Width</label><input id="rsCW" type="number" min="20" value="210" step="1" /></div>
            <div class="crop-margin-item"><label>Height</label><input id="rsCH" type="number" min="20" value="297" step="1" /></div>
            <div class="field-group" style="grid-column:1 / -1;margin:0">
              <label>Custom Unit</label>
              <select id="rsCUnit" class="ctrl-select">
                <option value="mm" selected>Millimeters (mm)</option>
                <option value="in">Inches (in)</option>
                <option value="pt">Points (pt)</option>
              </select>
            </div>
          </div>

          <div class="field-group" style="margin:0">
            <label>Orientation</label>
            <select id="rsOrient" class="ctrl-select">
              <option value="auto" selected>Auto (Match Original Page)</option>
              <option value="portrait">Portrait (Vertical)</option>
              <option value="landscape">Landscape (Horizontal)</option>
            </select>
          </div>

          <div class="field-group" style="margin:0">
            <label>Content Scaling / Fit</label>
            <select id="rsFit" class="ctrl-select">
              <option value="contain" selected>Fit Inside (Keep Ratio — No Crop)</option>
              <option value="cover">Fill Sheet (Keep Ratio — Crops Edges)</option>
              <option value="stretch">Stretch to Fill</option>
              <option value="original">Center Original Size (100%)</option>
            </select>
          </div>

          <div class="crop-margin-item">
            <label><span>Margin / Padding</span><strong id="rsMarginVal">0 mm</strong></label>
            <input id="rsMargin" type="range" min="0" max="40" step="1" value="0" />
          </div>

          <div class="field-group" style="margin:0">
            <label>Background Color</label>
            <input id="rsBg" type="color" value="#ffffff" class="ctrl-color" style="width:100%;height:34px" />
          </div>

          <div class="field-group" style="margin:0">
            <label>Apply Resize To</label>
            <select id="rsScope" class="ctrl-select">
              <option value="all" selected>All pages</option>
              <option value="current">Current page only</option>
              <option value="odd">Odd pages</option>
              <option value="even">Even pages</option>
              <option value="range">Custom range</option>
            </select>
          </div>
          <div class="field-group" id="rsRangeWrap" style="margin:0" hidden>
            <label>Pages (e.g. 1-3, 5)</label>
            <input id="rsRange" class="ctrl-input" placeholder="e.g. 1-3, 5" />
          </div>
        </aside>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="rsStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="rsRunBtn">⚙️ Create Resized PDF</button>
      </div>
    `;

    const cv = ctx.body.querySelector("#rsPreviewCv");
    const ph = ctx.body.querySelector("#rsPlaceholder");
    const navRow = ctx.body.querySelector("#rsNavRow");
    const pageLbl = ctx.body.querySelector("#rsPageLbl");
    const dimsEl = ctx.body.querySelector("#rsDims");
    const infoEl = ctx.body.querySelector("#rsInfo");
    const statusEl = ctx.body.querySelector("#rsStatus");

    function getTargetSizeFor(orig) {
      const preset = ctx.body.querySelector("#rsPreset").value;
      let w, h;
      if (preset === "Custom") {
        const u = ctx.body.querySelector("#rsCUnit").value;
        const mul = u === "mm" ? PT_PER_MM : u === "in" ? PT_PER_IN : 1;
        w = Math.max(40, (Number(ctx.body.querySelector("#rsCW").value) || 210) * mul);
        h = Math.max(40, (Number(ctx.body.querySelector("#rsCH").value) || 297) * mul);
      } else {
        [w, h] = PRESETS[preset] || PRESETS.A4;
      }
      const orient = ctx.body.querySelector("#rsOrient").value;
      const minD = Math.min(w, h), maxD = Math.max(w, h);
      if (orient === "portrait") return [minD, maxD];
      if (orient === "landscape") return [maxD, minD];
      return (orig && orig.width > orig.height) ? [maxD, minD] : [minD, maxD];
    }

    function computePlacement(tw, th, ow, oh, fit, marginPt) {
      const availW = Math.max(10, tw - marginPt * 2);
      const availH = Math.max(10, th - marginPt * 2);
      let dw = ow, dh = oh;
      if (fit === "contain") {
        const s = Math.min(availW / ow, availH / oh);
        dw = ow * s; dh = oh * s;
      } else if (fit === "cover") {
        const s = Math.max(availW / ow, availH / oh);
        dw = ow * s; dh = oh * s;
      } else if (fit === "stretch") {
        dw = availW; dh = availH;
      }
      return { x: (tw - dw) / 2, y: (th - dh) / 2, dw, dh, scalePct: Math.round((dw / ow) * 100) };
    }

    function drawLivePreview() {
      if (!jsDoc) return;
      const orig = pageSizes[curPage - 1];
      const [tw, th] = getTargetSizeFor(orig);
      const marginMm = Number(ctx.body.querySelector("#rsMargin").value) || 0;
      const marginPt = marginMm * PT_PER_MM;
      const fit = ctx.body.querySelector("#rsFit").value;
      const bg = ctx.body.querySelector("#rsBg").value || "#ffffff";
      ctx.body.querySelector("#rsMarginVal").textContent = `${marginMm} mm`;

      const pl = computePlacement(tw, th, orig.width, orig.height, fit, marginPt);
      const dispScale = Math.min(440 / tw, 460 / th);
      cv.width = Math.max(120, Math.round(tw * dispScale));
      cv.height = Math.max(120, Math.round(th * dispScale));
      const c = cv.getContext("2d");
      c.fillStyle = bg;
      c.fillRect(0, 0, cv.width, cv.height);
      if (marginPt > 0) {
        c.strokeStyle = "rgba(37, 99, 235, 0.35)";
        c.setLineDash([4, 4]);
        c.strokeRect(marginPt * dispScale, marginPt * dispScale, (tw - marginPt * 2) * dispScale, (th - marginPt * 2) * dispScale);
        c.setLineDash([]);
      }
      c.drawImage(srcPreviewCv, pl.x * dispScale, (th - pl.y - pl.dh) * dispScale, pl.dw * dispScale, pl.dh * dispScale);
      c.strokeStyle = "#cbd5e1";
      c.lineWidth = 1;
      c.strokeRect(0.5, 0.5, cv.width - 1, cv.height - 1);

      const fmtMm = (w, h) => `${(w / PT_PER_MM).toFixed(0)} × ${(h / PT_PER_MM).toFixed(0)} mm`;
      dimsEl.textContent = fmtMm(tw, th);
      infoEl.innerHTML =
        `<strong>Original (p.${curPage}):</strong> ${fmtMm(orig.width, orig.height)}<br />` +
        `<strong>New Sheet:</strong> <span style="color:var(--primary);font-weight:800">${fmtMm(tw, th)}</span><br />` +
        `<strong>Content Scale:</strong> ${pl.scalePct}% (${fit})`;
    }

    async function loadPage(pNum) {
      if (!jsDoc) return;
      curPage = Math.max(1, Math.min(pageCount, pNum));
      const pg = await jsDoc.getPage(curPage);
      const vp = pg.getViewport({ scale: 1 });
      pageSizes[curPage - 1] = { width: vp.width, height: vp.height };
      await renderPdfPage(jsDoc, curPage, Math.min(1.2, 600 / vp.width), srcPreviewCv);
      ph.style.display = "none";
      cv.style.display = "block";
      navRow.style.display = "flex";
      pageLbl.textContent = `Page ${curPage} / ${pageCount}`;
      drawLivePreview();
    }

    ["rsPreset", "rsCW", "rsCH", "rsCUnit", "rsOrient", "rsFit", "rsMargin", "rsBg"].forEach((id) => {
      ctx.body.querySelector("#" + id).addEventListener("input", () => {
        ctx.body.querySelector("#rsCustomWrap").hidden = ctx.body.querySelector("#rsPreset").value !== "Custom";
        drawLivePreview();
      });
      ctx.body.querySelector("#" + id).addEventListener("change", () => {
        ctx.body.querySelector("#rsCustomWrap").hidden = ctx.body.querySelector("#rsPreset").value !== "Custom";
        drawLivePreview();
      });
    });
    ctx.body.querySelector("#rsScope").addEventListener("change", (e) => {
      ctx.body.querySelector("#rsRangeWrap").hidden = e.target.value !== "range";
    });
    ctx.body.querySelector("#rsPrev").addEventListener("click", () => loadPage(curPage - 1));
    ctx.body.querySelector("#rsNext").addEventListener("click", () => loadPage(curPage + 1));

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount");
      if (rm) rm.innerHTML = "";
      if (!files.length) { jsDoc = null; pdfBytes = null; cv.style.display = "none"; navRow.style.display = "none"; ph.style.display = "block"; return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        jsDoc = await openPdfJs(pdfBytes);
        pageCount = jsDoc.numPages;
        pageSizes = [];
        for (let i = 1; i <= pageCount; i++) {
          const vp = (await jsDoc.getPage(i)).getViewport({ scale: 1 });
          pageSizes.push({ width: vp.width, height: vp.height });
        }
        await loadPage(1);
        setStatus(statusEl, `Loaded ${pageCount} page(s). Change settings to preview resized sheet live!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not load PDF.", "error");
      }
    });

    ctx.body.querySelector("#rsRunBtn").addEventListener("click", async () => {
      if (!pdfBytes || !jsDoc) { setStatus(statusEl, "Upload a PDF file first.", "error"); return; }
      try {
        setStatus(statusEl, "Resizing PDF pages...");
        const { PDFDocument, rgb } = ensurePdfLib();
        const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const dst = await PDFDocument.create();
        const scope = ctx.body.querySelector("#rsScope").value;
        const rStr = ctx.body.querySelector("#rsRange").value;
        const targets = new Set(
          scope === "current" ? [curPage - 1]
          : scope === "odd" ? src.getPageIndices().filter((i) => (i + 1) % 2 === 1)
          : scope === "even" ? src.getPageIndices().filter((i) => (i + 1) % 2 === 0)
          : scope === "range" ? (parsePageRanges(rStr, src.getPageCount()).length ? parsePageRanges(rStr, src.getPageCount()) : src.getPageIndices())
          : src.getPageIndices()
        );
        const fit = ctx.body.querySelector("#rsFit").value;
        const marginPt = (Number(ctx.body.querySelector("#rsMargin").value) || 0) * PT_PER_MM;
        const bgRgb = hexToRgb01(ctx.body.querySelector("#rsBg").value || "#ffffff");

        for (let i = 0; i < src.getPageCount(); i++) {
          if (!targets.has(i)) {
            const [cp] = await dst.copyPages(src, [i]);
            dst.addPage(cp);
            continue;
          }
          const orig = pageSizes[i] || src.getPage(i).getSize();
          const [tw, th] = getTargetSizeFor(orig);
          const sp = src.getPage(i);
          const emb = await dst.embedPage(sp);
          const pg = dst.addPage([tw, th]);
          if (bgRgb.r < 0.999 || bgRgb.g < 0.999 || bgRgb.b < 0.999) {
            pg.drawRectangle({ x: 0, y: 0, width: tw, height: th, color: rgb(bgRgb.r, bgRgb.g, bgRgb.b) });
          }
          const pl = computePlacement(tw, th, emb.width, emb.height, fit, marginPt);
          pg.drawPage(emb, { x: pl.x, y: pl.y, width: pl.dw, height: pl.dh });
        }
        const out = await dst.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(currentFile.name)}-resized.pdf`);
        setStatus(statusEl, `Resized ${targets.size} page(s) (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Failed to resize PDF.", "error");
      }
    });
  }

  /* =====================================================================
     5d. EDIT PDF METADATA STUDIO (Live Before/After Diff + Keyword Chips)
     ===================================================================== */
  function mountMetadataPdf(tool, ctx) {
    let currentFile = null, pdfBytes = null, origMeta = {}, pageCount = 0, p1Size = "";

    ctx.body.innerHTML = `
      <div class="crop-toolbar">
        <div class="crop-mode-group">
          <button type="button" class="tool-btn" id="mdClearAll">🧹 Clear All Metadata (Privacy)</button>
          <button type="button" class="tool-btn" id="mdRestore">↺ Restore Original</button>
          <button type="button" class="tool-btn" id="mdTouchNow">🕒 Set Modified Date = Now</button>
        </div>
        <span class="sum-ai-badge" id="mdChangeBadge">0 changes</span>
      </div>

      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span>Live Document Properties Preview</span>
            <strong id="mdFileStats">—</strong>
          </div>
          <div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;text-align:left">
            <canvas id="mdThumbCv" style="max-width:140px;border:1px solid var(--border);border-radius:6px;background:#fff;display:none"></canvas>
            <div id="mdLiveCard" class="meta-live-card" style="flex:1;min-width:220px">
              <div class="live-preview-placeholder">Upload a PDF above to inspect &amp; edit its metadata live.</div>
            </div>
          </div>
          <div id="mdKwChips" class="sum-kw-wrap" style="margin-top:10px;justify-content:flex-start"></div>
        </div>

        <aside class="crop-side-panel">
          <div class="field-group" style="margin:0"><label>Title</label><input id="mdTitle" class="ctrl-input" placeholder="Document Title" /></div>
          <div class="field-group" style="margin:0"><label>Author</label><input id="mdAuthor" class="ctrl-input" placeholder="Author / Company Name" /></div>
          <div class="field-group" style="margin:0"><label>Subject</label><input id="mdSubject" class="ctrl-input" placeholder="Short description or topic" /></div>
          <div class="field-group" style="margin:0"><label>Keywords (comma-separated)</label><input id="mdKeywords" class="ctrl-input" placeholder="invoice, 2026, report" /></div>
          <div class="crop-margins-grid">
            <div class="field-group" style="margin:0"><label>Creator App</label><input id="mdCreator" class="ctrl-input" placeholder="PDFFoxTools" /></div>
            <div class="field-group" style="margin:0"><label>Producer</label><input id="mdProducer" class="ctrl-input" placeholder="PDFFoxTools" /></div>
          </div>
          <div class="crop-margins-grid">
            <div class="field-group" style="margin:0"><label>Created Date</label><input id="mdCDate" type="date" class="ctrl-input" /></div>
            <div class="field-group" style="margin:0"><label>Modified Date</label><input id="mdMDate" type="date" class="ctrl-input" /></div>
          </div>
          <div class="field-group" style="margin:0">
            <label>Document Language (e.g. en, hi, mr)</label>
            <input id="mdLang" class="ctrl-input" placeholder="en" maxlength="12" />
          </div>
        </aside>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="mdStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="mdSaveBtn">⚙️ Create Updated PDF</button>
      </div>
    `;

    const ids = ["mdTitle", "mdAuthor", "mdSubject", "mdKeywords", "mdCreator", "mdProducer", "mdCDate", "mdMDate", "mdLang"];
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("mdStatus");

    function readForm() {
      return {
        title: el("mdTitle").value,
        author: el("mdAuthor").value,
        subject: el("mdSubject").value,
        keywords: el("mdKeywords").value,
        creator: el("mdCreator").value,
        producer: el("mdProducer").value,
        cDate: el("mdCDate").value,
        mDate: el("mdMDate").value,
        lang: el("mdLang").value.trim()
      };
    }

    function writeForm(m) {
      el("mdTitle").value = m.title || "";
      el("mdAuthor").value = m.author || "";
      el("mdSubject").value = m.subject || "";
      el("mdKeywords").value = m.keywords || "";
      el("mdCreator").value = m.creator || "";
      el("mdProducer").value = m.producer || "";
      el("mdCDate").value = m.cDate || "";
      el("mdMDate").value = m.mDate || "";
      el("mdLang").value = m.lang || "";
      updateLiveCard();
    }

    function updateLiveCard() {
      if (!pdfBytes) return;
      const cur = readForm();
      const rows = [
        ["Title", origMeta.title, cur.title],
        ["Author", origMeta.author, cur.author],
        ["Subject", origMeta.subject, cur.subject],
        ["Keywords", origMeta.keywords, cur.keywords],
        ["Creator", origMeta.creator, cur.creator],
        ["Producer", origMeta.producer, cur.producer],
        ["Created", origMeta.cDate, cur.cDate],
        ["Modified", origMeta.mDate, cur.mDate],
        ["Language", origMeta.lang, cur.lang]
      ];
      let changed = 0;
      el("mdLiveCard").innerHTML = rows.map(([k, oldV, newV]) => {
        const diff = (oldV || "") !== (newV || "");
        if (diff) changed++;
        return `<div class="meta-live-row ${diff ? "meta-changed" : ""}">
          <span class="meta-lbl">${k}</span>
          <span class="meta-val">${esc(newV || "—")}${diff ? ` <em class="meta-tag">Edited</em>` : ""}</span>
        </div>`;
      }).join("");
      el("mdChangeBadge").textContent = `${changed} change${changed === 1 ? "" : "s"}`;
      const kws = cur.keywords.split(",").map((s) => s.trim()).filter(Boolean);
      el("mdKwChips").innerHTML = kws.map((k) => `<span class="sum-kw-chip">#${esc(k)}</span>`).join("");
    }

    ids.forEach((id) => el(id).addEventListener("input", updateLiveCard));
    el("mdClearAll").addEventListener("click", () => {
      if (!pdfBytes) return;
      writeForm({ title: "", author: "", subject: "", keywords: "", creator: "", producer: "", cDate: "", mDate: "", lang: "" });
      setStatus(statusEl, "All metadata cleared — click Create Updated PDF to save a clean private copy.", "success");
    });
    el("mdRestore").addEventListener("click", () => { if (pdfBytes) writeForm(origMeta); });
    el("mdTouchNow").addEventListener("click", () => {
      if (!pdfBytes) return;
      el("mdMDate").value = new Date().toISOString().slice(0, 10);
      updateLiveCard();
    });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount");
      if (rm) rm.innerHTML = "";
      if (!files.length) { pdfBytes = null; el("mdThumbCv").style.display = "none"; return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        pageCount = doc.getPageCount();
        const p0 = doc.getPage(0).getSize();
        p1Size = `${Math.round(p0.width / 2.8346)} × ${Math.round(p0.height / 2.8346)} mm`;
        const kwRaw = doc.getKeywords();
        const cD = doc.getCreationDate();
        const mD = doc.getModificationDate();
        origMeta = {
          title: doc.getTitle() || "",
          author: doc.getAuthor() || "",
          subject: doc.getSubject() || "",
          keywords: Array.isArray(kwRaw) ? kwRaw.join(", ") : (kwRaw || ""),
          creator: doc.getCreator() || "",
          producer: doc.getProducer() || "",
          cDate: cD ? cD.toISOString().slice(0, 10) : "",
          mDate: mD ? mD.toISOString().slice(0, 10) : "",
          lang: doc.getLanguage ? (doc.getLanguage() || "") : ""
        };
        el("mdFileStats").textContent = `${pageCount} pg • ${fmtSize(pdfBytes.length)} • ${p1Size}`;
        writeForm(origMeta);
        const jsDoc = await openPdfJs(pdfBytes);
        await renderPdfPage(jsDoc, 1, 0.35, el("mdThumbCv"));
        el("mdThumbCv").style.display = "block";
        setStatus(statusEl, "Metadata loaded! Edit any field to preview live changes.", "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not read metadata.", "error");
      }
    });

    el("mdSaveBtn").addEventListener("click", async () => {
      if (!pdfBytes) { setStatus(statusEl, "Upload a PDF file first.", "error"); return; }
      try {
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const cur = readForm();
        doc.setTitle(cur.title);
        doc.setAuthor(cur.author);
        doc.setSubject(cur.subject);
        doc.setKeywords(cur.keywords.split(",").map((s) => s.trim()).filter(Boolean));
        doc.setCreator(cur.creator);
        doc.setProducer(cur.producer);
        if (cur.lang && typeof doc.setLanguage === "function") doc.setLanguage(cur.lang);
        if (cur.cDate) doc.setCreationDate(new Date(cur.cDate + "T12:00:00Z"));
        if (cur.mDate) doc.setModificationDate(new Date(cur.mDate + "T12:00:00Z"));
        const out = await doc.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(currentFile.name)}-metadata.pdf`);
        setStatus(statusEl, `Updated PDF metadata saved (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Failed to update metadata.", "error");
      }
    });
  }

  /* =====================================================================
     5e. INTERACTIVE INSERT BLANK PAGE STUDIO (Live Strip + Paper Patterns)
     ===================================================================== */
  function mountInsertBlankPage(tool, ctx) {
    let currentFile = null, pdfBytes = null, origThumbs = [], origSizes = [];
    let insertPos = 1; // 0 = before p1, 1 = after p1, etc.

    ctx.body.innerHTML = `
      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group">
          <label>Where to Insert</label>
          <select id="ibMode" class="ctrl-select">
            <option value="after" selected>After specific page #</option>
            <option value="before">Before specific page #</option>
            <option value="start">At the very start</option>
            <option value="end">At the very end</option>
            <option value="between">Between EVERY page</option>
          </select>
        </div>
        <div class="field-group" id="ibPosWrap">
          <label>Page #</label>
          <input id="ibPos" type="number" min="1" value="1" class="ctrl-input" />
        </div>
        <div class="field-group">
          <label>Blank Pages to Add</label>
          <input id="ibCount" type="number" min="1" max="20" value="1" class="ctrl-input" />
        </div>
        <div class="field-group">
          <label>Paper Size</label>
          <select id="ibSize" class="ctrl-select">
            <option value="match" selected>Match Adjacent Page</option>
            <option value="A4">A4 (210 × 297 mm)</option>
            <option value="Letter">Letter (8.5 × 11 in)</option>
            <option value="Legal">Legal (8.5 × 14 in)</option>
            <option value="A5">A5 (148 × 210 mm)</option>
          </select>
        </div>
        <div class="field-group">
          <label>Orientation</label>
          <select id="ibOrient" class="ctrl-select">
            <option value="match" selected>Match Adjacent Page</option>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </div>
        <div class="field-group">
          <label>Page Style / Pattern</label>
          <select id="ibPattern" class="ctrl-select">
            <option value="blank" selected>Plain Blank</option>
            <option value="lined">Ruled Notebook Lines</option>
            <option value="grid">Graph Grid</option>
            <option value="dots">Dot Grid</option>
          </select>
        </div>
        <div class="field-group">
          <label>Paper Color</label>
          <input id="ibColor" type="color" value="#ffffff" class="ctrl-color" style="width:100%;height:34px" />
        </div>
      </div>

      <div class="split-summary-box" id="ibSummary">
        Upload a PDF above to visually preview <strong>exact blank page positions</strong> live (click any page card to insert after it).
      </div>
      <div class="canvas-stage">
        <div class="canvas-empty-msg" id="ibEmpty">Upload a PDF above to preview live page order with new blank pages highlighted.</div>
        <div class="split-thumb-grid" id="ibGrid" style="display:none"></div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="ibStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="ibRunBtn">⚙️ Create PDF with Blank Pages</button>
      </div>
    `;

    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("ibStatus");

    function buildPreviewPlan() {
      const mode = el("ibMode").value;
      const cnt = Math.max(1, Math.min(20, Number(el("ibCount").value) || 1));
      const pNum = Math.max(1, Math.min(origThumbs.length || 1, Number(el("ibPos").value) || 1));
      const plan = [];
      const addBlanks = () => { for (let k = 0; k < cnt; k++) plan.push({ kind: "blank", refIdx: Math.min(origThumbs.length - 1, Math.max(0, pNum - 1)) }); };

      if (mode === "start") addBlanks();
      origThumbs.forEach((_, idx) => {
        if (mode === "before" && idx === pNum - 1) addBlanks();
        plan.push({ kind: "orig", origIdx: idx });
        if (mode === "after" && idx === pNum - 1) addBlanks();
        if (mode === "between" && idx < origThumbs.length - 1) {
          for (let k = 0; k < cnt; k++) plan.push({ kind: "blank", refIdx: idx });
        }
      });
      if (mode === "end") addBlanks();
      return plan;
    }

    function blankPreviewStyle() {
      const col = el("ibColor").value || "#ffffff";
      const pat = el("ibPattern").value;
      if (pat === "lined") return `background-color:${col};background-image:repeating-linear-gradient(to bottom, transparent, transparent 11px, rgba(37,99,235,0.28) 12px);`;
      if (pat === "grid") return `background-color:${col};background-image:linear-gradient(to right, rgba(37,99,235,0.2) 1px, transparent 1px),linear-gradient(to bottom, rgba(37,99,235,0.2) 1px, transparent 1px);background-size:10px 10px;`;
      if (pat === "dots") return `background-color:${col};background-image:radial-gradient(rgba(37,99,235,0.45) 1px, transparent 1px);background-size:10px 10px;`;
      return `background-color:${col};`;
    }

    function renderPlan() {
      const mode = el("ibMode").value;
      el("ibPosWrap").hidden = !["after", "before"].includes(mode);
      if (!origThumbs.length) {
        el("ibGrid").style.display = "none";
        el("ibEmpty").style.display = "flex";
        return;
      }
      el("ibEmpty").style.display = "none";
      el("ibGrid").style.display = "grid";
      const plan = buildPreviewPlan();
      const added = plan.filter((x) => x.kind === "blank").length;
      const bStyle = blankPreviewStyle();
      const patLabel = el("ibPattern").value;

      el("ibSummary").innerHTML = `<strong>Original:</strong> ${origThumbs.length} page(s) &nbsp;→&nbsp; <strong>New Total:</strong> ${plan.length} page(s) <span class="split-part-pill">+${added} blank (${patLabel})</span> &nbsp;•&nbsp; <em>Click any original page card to move insert point there.</em>`;

      const shown = plan.slice(0, 60);
      el("ibGrid").innerHTML = shown.map((item, pos) => {
        if (item.kind === "blank") {
          return `<div class="thumb-card split-card blank-insert-card">
            <div class="split-card-badge" style="background:rgba(15,138,72,0.14);color:#0f8a48">NEW #${pos + 1}</div>
            <div class="split-thumb-wrap" style="${bStyle}border:2px dashed #0f8a48">
              <span style="font-size:0.68rem;font-weight:800;color:#0f8a48">${patLabel.toUpperCase()}</span>
            </div>
            <div class="thumb-meta">Blank Page</div>
          </div>`;
        }
        return `<div class="thumb-card split-card" data-orig="${item.origIdx}" style="cursor:pointer" title="Click to insert relative to Page ${item.origIdx + 1}">
          <div class="split-card-badge">#${pos + 1}</div>
          <div class="split-thumb-wrap"><img src="${origThumbs[item.origIdx]}" alt="Page ${item.origIdx + 1}" /></div>
          <div class="thumb-meta">Page ${item.origIdx + 1}</div>
        </div>`;
      }).join("") + (plan.length > 60 ? `<div class="thumb-card" style="justify-content:center"><strong>+${plan.length - 60} more</strong></div>` : "");

      el("ibGrid").querySelectorAll("[data-orig]").forEach((card) => {
        card.addEventListener("click", () => {
          const p = Number(card.dataset.orig) + 1;
          el("ibPos").value = p;
          if (!["after", "before"].includes(el("ibMode").value)) el("ibMode").value = "after";
          renderPlan();
        });
      });
    }

    ["ibMode", "ibPos", "ibCount", "ibSize", "ibOrient", "ibPattern", "ibColor"].forEach((id) => {
      el(id).addEventListener("input", renderPlan);
      el(id).addEventListener("change", renderPlan);
    });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount");
      if (rm) rm.innerHTML = "";
      if (!files.length) { origThumbs = []; origSizes = []; pdfBytes = null; renderPlan(); return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        setStatus(statusEl, "Rendering page thumbnails...");
        const doc = await openPdfJs(pdfBytes);
        origThumbs = []; origSizes = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const c = document.createElement("canvas");
          await renderPdfPage(doc, i, 0.34, c);
          origThumbs.push(c.toDataURL("image/jpeg", 0.78));
          const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
          origSizes.push([vp.width, vp.height]);
        }
        el("ibPos").max = doc.numPages;
        insertPos = 1;
        renderPlan();
        setStatus(statusEl, `Loaded ${doc.numPages} page(s). Choose pattern & position to preview live!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not load PDF.", "error");
      }
    });

    el("ibRunBtn").addEventListener("click", async () => {
      if (!pdfBytes || !origThumbs.length) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      try {
        const { PDFDocument, rgb } = ensurePdfLib();
        const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const dst = await PDFDocument.create();
        const plan = buildPreviewPlan();
        const sizeMode = el("ibSize").value;
        const orient = el("ibOrient").value;
        const pattern = el("ibPattern").value;
        const bg = hexToRgb01(el("ibColor").value || "#ffffff");

        function getBlankSize(refIdx) {
          let [w, h] = sizeMode === "match" ? (origSizes[refIdx] || PAGE_SIZES.A4) : (PAGE_SIZES[sizeMode] || PAGE_SIZES.A4);
          const minD = Math.min(w, h), maxD = Math.max(w, h);
          if (orient === "portrait") return [minD, maxD];
          if (orient === "landscape") return [maxD, minD];
          return [w, h];
        }

        for (const item of plan) {
          if (item.kind === "orig") {
            const [cp] = await dst.copyPages(src, [item.origIdx]);
            dst.addPage(cp);
          } else {
            const [bw, bh] = getBlankSize(item.refIdx);
            const pg = dst.addPage([bw, bh]);
            if (bg.r < 0.999 || bg.g < 0.999 || bg.b < 0.999) {
              pg.drawRectangle({ x: 0, y: 0, width: bw, height: bh, color: rgb(bg.r, bg.g, bg.b) });
            }
            const lineCol = rgb(0.55, 0.68, 0.92);
            if (pattern === "lined") {
              for (let y = bh - 48; y >= 40; y -= 24) {
                pg.drawLine({ start: { x: 36, y }, end: { x: bw - 36, y }, thickness: 0.6, color: lineCol });
              }
            } else if (pattern === "grid") {
              for (let x = 36; x <= bw - 36; x += 20) pg.drawLine({ start: { x, y: 36 }, end: { x, y: bh - 36 }, thickness: 0.45, color: lineCol });
              for (let y = 36; y <= bh - 36; y += 20) pg.drawLine({ start: { x: 36, y }, end: { x: bw - 36, y }, thickness: 0.45, color: lineCol });
            } else if (pattern === "dots") {
              for (let x = 36; x <= bw - 36; x += 20) {
                for (let y = 36; y <= bh - 36; y += 20) pg.drawCircle({ x, y, size: 0.9, color: lineCol });
              }
            }
          }
        }
        const out = await dst.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(currentFile.name)}-with-blank-pages.pdf`);
        setStatus(statusEl, `Done! Created ${plan.length}-page PDF (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Failed to insert blank pages.", "error");
      }
    });
  }

  /* =====================================================================
     5f. FLATTEN PDF STUDIO (Inspect Layers + Standard vs Deep Flatten)
     ===================================================================== */
  function mountFlattenPdf(tool, ctx) {
    let currentFile = null, pdfBytes = null, jsDoc = null, pageCount = 0, curPage = 1;
    let fieldCount = 0, annotCount = 0;

    ctx.body.innerHTML = `
      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span>Live Flattened Preview</span>
            <strong id="flPreviewTag">—</strong>
          </div>
          <div class="crop-canvas-wrap">
            <div class="live-preview-placeholder" id="flPlaceholder">Upload a PDF above to inspect its interactive fields, annotations &amp; live preview.</div>
            <canvas id="flCv" class="crop-result-cv" style="display:none"></canvas>
          </div>
          <div class="crop-nav-row" id="flNavRow" style="display:none">
            <button type="button" class="tool-btn" id="flPrev">◀ Prev</button>
            <span class="ctrl-label" id="flPageLbl" style="margin:0;min-width:90px">Page 1 / 1</span>
            <button type="button" class="tool-btn" id="flNext">Next ▶</button>
          </div>
        </div>

        <aside class="crop-side-panel">
          <div class="crop-size-pill" id="flStats">
            <strong>Interactive Fields:</strong> —<br />
            <strong>Annotations / Links:</strong> —<br />
            <strong>Pages / Size:</strong> —
          </div>
          <div class="field-group" style="margin:0">
            <label>Flatten Mode</label>
            <select id="flMode" class="ctrl-select">
              <option value="deep" selected>Deep Flatten (Rasterize — locks forms, edits &amp; annotations)</option>
              <option value="forms">Forms Only (Lossless — keeps sharp vector text)</option>
            </select>
          </div>
          <div id="flDeepOpts">
            <div class="field-group" style="margin-bottom:8px">
              <label>Render Resolution (DPI)</label>
              <select id="flDpi" class="ctrl-select">
                <option value="150">150 DPI (Smaller File / Screen)</option>
                <option value="200" selected>200 DPI (Balanced — Recommended)</option>
                <option value="300">300 DPI (Print Quality / Larger)</option>
              </select>
            </div>
            <div class="crop-margin-item" style="margin-bottom:8px">
              <label><span>Image Quality</span><strong id="flQVal">88%</strong></label>
              <input id="flQ" type="range" min="60" max="98" step="2" value="88" />
            </div>
            <label class="crop-check-row">
              <input type="checkbox" id="flGray" />
              <span>Convert to Black &amp; White (Grayscale)</span>
            </label>
          </div>
          <div id="flFormOpts" hidden>
            <label class="crop-check-row">
              <input type="checkbox" id="flStripAnnots" />
              <span>Also remove non-form annotations/comments</span>
            </label>
          </div>
          <div class="sum-ai-note" style="margin:0">
            <strong>Tip:</strong> Use <em>Deep Flatten</em> before sharing signed forms or invoices so nobody can edit text, move stamps, or change fields.
          </div>
        </aside>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="flStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="flRunBtn">⚙️ Create Flattened PDF</button>
      </div>
    `;

    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("flStatus");

    async function drawPage(pNum) {
      if (!jsDoc) return;
      curPage = Math.max(1, Math.min(pageCount, pNum));
      const cv = el("flCv");
      await renderPdfPage(jsDoc, curPage, 0.9, cv);
      const isGray = el("flMode").value === "deep" && el("flGray").checked;
      cv.style.filter = isGray ? "grayscale(100%)" : "none";
      el("flPlaceholder").style.display = "none";
      cv.style.display = "block";
      el("flNavRow").style.display = "flex";
      el("flPageLbl").textContent = `Page ${curPage} / ${pageCount}`;
      el("flPreviewTag").textContent = el("flMode").value === "deep"
        ? `Deep (${el("flDpi").value} DPI${isGray ? " • B&W" : ""})`
        : "Forms Only (Vector)";
    }

    function syncModeUI() {
      const deep = el("flMode").value === "deep";
      el("flDeepOpts").hidden = !deep;
      el("flFormOpts").hidden = deep;
      if (jsDoc) drawPage(curPage);
    }
    el("flMode").addEventListener("change", syncModeUI);
    el("flDpi").addEventListener("change", () => drawPage(curPage));
    el("flGray").addEventListener("change", () => drawPage(curPage));
    el("flQ").addEventListener("input", () => { el("flQVal").textContent = el("flQ").value + "%"; });
    el("flPrev").addEventListener("click", () => drawPage(curPage - 1));
    el("flNext").addEventListener("click", () => drawPage(curPage + 1));

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount");
      if (rm) rm.innerHTML = "";
      if (!files.length) { jsDoc = null; pdfBytes = null; el("flCv").style.display = "none"; el("flNavRow").style.display = "none"; el("flPlaceholder").style.display = "block"; return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        const { PDFDocument, PDFName } = ensurePdfLib();
        const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        try { fieldCount = doc.getForm().getFields().length; } catch (_) { fieldCount = 0; }
        annotCount = 0;
        doc.getPages().forEach((pg) => {
          try {
            const ann = pg.node.lookupMaybe(PDFName.of("Annots"));
            if (ann && typeof ann.size === "function") annotCount += ann.size();
          } catch (_) {}
        });
        jsDoc = await openPdfJs(pdfBytes);
        pageCount = jsDoc.numPages;
        el("flStats").innerHTML =
          `<strong>Interactive Fields:</strong> ${fieldCount}<br />` +
          `<strong>Annotations / Links:</strong> ${annotCount}<br />` +
          `<strong>Pages / Size:</strong> ${pageCount} pg • ${fmtSize(pdfBytes.length)}`;
        syncModeUI();
        setStatus(statusEl, `Inspected ${pageCount} page(s): ${fieldCount} form field(s), ${annotCount} annotation(s).`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not inspect PDF.", "error");
      }
    });

    el("flRunBtn").addEventListener("click", async () => {
      if (!pdfBytes || !jsDoc) { setStatus(statusEl, "Upload a PDF file first.", "error"); return; }
      try {
        const { PDFDocument } = ensurePdfLib();
        const mode = el("flMode").value;
        let out;
        if (mode === "forms") {
          setStatus(statusEl, "Flattening form fields losslessly...");
          const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
          try { doc.getForm().updateFieldAppearances(); } catch (_) {}
          try { doc.getForm().flatten(); } catch (_) {}
          if (el("flStripAnnots").checked) {
            const { PDFName } = ensurePdfLib();
            doc.getPages().forEach((pg) => { try { pg.node.delete(PDFName.of("Annots")); } catch (_) {} });
          }
          out = await doc.save({ useObjectStreams: true });
        } else {
          const dpi = Number(el("flDpi").value) || 200;
          const q = (Number(el("flQ").value) || 88) / 100;
          const isGray = el("flGray").checked;
          const scale = dpi / 72;
          const dst = await PDFDocument.create();
          for (let i = 1; i <= pageCount; i++) {
            setStatus(statusEl, `Deep flattening page ${i} / ${pageCount}...`);
            const c = document.createElement("canvas");
            await renderPdfPage(jsDoc, i, scale, c);
            if (isGray) {
              const gctx = c.getContext("2d");
              const idata = gctx.getImageData(0, 0, c.width, c.height);
              const d = idata.data;
              for (let p = 0; p < d.length; p += 4) {
                const v = Math.round(d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114);
                d[p] = d[p + 1] = d[p + 2] = v;
              }
              gctx.putImageData(idata, 0, 0);
            }
            const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", q));
            const img = await dst.embedJpg(new Uint8Array(await blob.arrayBuffer()));
            const vp1 = (await jsDoc.getPage(i)).getViewport({ scale: 1 });
            const pg = dst.addPage([vp1.width, vp1.height]);
            pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
          }
          out = await dst.save({ useObjectStreams: true });
        }
        downloadBytes(out, `${baseName(currentFile.name)}-flattened.pdf`);
        setStatus(statusEl, `Flattened ${pageCount} page(s) (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Failed to flatten PDF.", "error");
      }
    });
  }

  /* =====================================================================
     5g. FILL PDF FORMS STUDIO (Live Preview + All Field Types + Flatten)
     ===================================================================== */
  function mountFillForms(tool, ctx) {
    let currentFile = null, pdfBytes = null, pdfDoc = null, jsDoc = null;
    let pageCount = 1, curPage = 1, fieldsMeta = [], searchQ = "";
    let redrawTimer = null;

    ctx.body.innerHTML = `
      <div class="crop-toolbar">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <button type="button" class="tool-btn" id="fmTodayBtn">📅 Fill Date Fields (Today)</button>
          <button type="button" class="tool-btn" id="fmClearBtn">↺ Clear All Fields</button>
          <label class="crop-check-row" style="margin-left:4px"><input type="checkbox" id="fmFlatten" /><span>Flatten (lock answers)</span></label>
        </div>
        <span class="sum-ai-badge" id="fmCountBadge">0 fields</span>
      </div>

      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span>Live Form Preview (updates as you fill)</span>
            <strong id="fmPageInfo">—</strong>
          </div>
          <div class="crop-canvas-wrap">
            <div class="live-preview-placeholder" id="fmPlaceholder">Upload a fillable PDF above to preview &amp; fill fields live.</div>
            <canvas id="fmCv" class="crop-result-cv" style="display:none"></canvas>
          </div>
          <div class="crop-nav-row" id="fmNavRow" style="display:none">
            <button type="button" class="tool-btn" id="fmPrev">◀ Prev</button>
            <span class="ctrl-label" id="fmPageLbl" style="margin:0;min-width:90px">Page 1 / 1</span>
            <button type="button" class="tool-btn" id="fmNext">Next ▶</button>
          </div>
        </div>

        <aside class="crop-side-panel" style="max-height:560px;overflow-y:auto">
          <input type="text" id="fmSearch" class="ctrl-input" placeholder="Search form fields..." style="display:none" />
          <div id="fmFieldsWrap" class="studio-subtitle">Choose a fillable PDF above to inspect &amp; fill its fields.</div>
        </aside>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="fmStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="fmSaveBtn">⚙️ Create Filled PDF</button>
      </div>
    `;

    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("fmStatus");

    function updateProgressBadge() {
      if (!fieldsMeta.length) { el("fmCountBadge").textContent = "0 fields"; return; }
      let filled = 0;
      fieldsMeta.forEach((fm) => {
        if (fm.type === "check" && fm.val) filled++;
        else if (fm.val && String(fm.val).trim()) filled++;
      });
      el("fmCountBadge").textContent = `${filled} / ${fieldsMeta.length} filled`;
    }

    async function applyValuesToDoc(flatten) {
      if (!pdfDoc) return null;
      const form = pdfDoc.getForm();
      const fields = form.getFields();
      fieldsMeta.forEach((fm) => {
        const f = fields[fm.idx];
        if (!f) return;
        try {
          if (fm.type === "check") {
            if (fm.val && typeof f.check === "function") f.check();
            else if (!fm.val && typeof f.uncheck === "function") f.uncheck();
          } else if ((fm.type === "dropdown" || fm.type === "radio" || fm.type === "list") && typeof f.select === "function") {
            if (fm.val) f.select(fm.val);
          } else if (typeof f.setText === "function") {
            f.setText(String(fm.val ?? ""));
          }
        } catch (_) {}
      });
      try { form.updateFieldAppearances(); } catch (_) {}
      if (flatten) {
        const { PDFDocument } = ensurePdfLib();
        const cloned = await PDFDocument.load(await pdfDoc.save());
        try { cloned.getForm().updateFieldAppearances(); cloned.getForm().flatten(); } catch (_) {}
        return await cloned.save({ useObjectStreams: true });
      }
      return await pdfDoc.save({ useObjectStreams: true });
    }

    async function refreshLiveCanvas() {
      if (!pdfDoc) return;
      try {
        const bytes = await applyValuesToDoc(false);
        const tmpDoc = await openPdfJs(bytes);
        jsDoc = tmpDoc;
        await renderPdfPage(jsDoc, Math.min(curPage, jsDoc.numPages), 0.9, el("fmCv"));
        el("fmPlaceholder").style.display = "none";
        el("fmCv").style.display = "block";
        el("fmNavRow").style.display = "flex";
        el("fmPageLbl").textContent = `Page ${curPage} / ${pageCount}`;
        el("fmPageInfo").textContent = el("fmFlatten").checked ? "Will lock values" : "Editable PDF";
      } catch (_) {}
    }

    function scheduleLivePreview() {
      clearTimeout(redrawTimer);
      redrawTimer = setTimeout(refreshLiveCanvas, 260);
    }

    function renderFieldsList() {
      const wrap = el("fmFieldsWrap");
      if (!fieldsMeta.length) {
        el("fmSearch").style.display = "none";
        wrap.innerHTML = `<div class="sum-ai-note" style="margin:0">
          <strong>No interactive form fields detected.</strong><br />
          This PDF is a flat/non-fillable form. You can type directly anywhere on it using <a href="#/edit-pdf">Edit PDF</a> or add your signature with <a href="#/sign-pdf">Sign PDF</a>!
        </div>`;
        updateProgressBadge();
        return;
      }
      el("fmSearch").style.display = fieldsMeta.length > 5 ? "block" : "none";
      const q = searchQ.trim().toLowerCase();
      const visible = q ? fieldsMeta.filter((fm) => fm.name.toLowerCase().includes(q)) : fieldsMeta;

      wrap.innerHTML = visible.length ? visible.map((fm) => {
        const safeName = esc(fm.name);
        if (fm.type === "check") {
          return `<label class="crop-check-row" style="padding:7px 9px;border:1px solid var(--border);border-radius:8px;background:var(--surface);margin-bottom:7px"><input type="checkbox" data-fidx="${fm.idx}" ${fm.val ? "checked" : ""} /><span>${safeName}</span></label>`;
        }
        if (fm.type === "dropdown" || fm.type === "radio" || fm.type === "list") {
          return `<div class="field-group" style="margin-bottom:8px"><label>${safeName} <span class="sum-pg-badge">${fm.type}</span></label><select class="ctrl-select" data-fidx="${fm.idx}"><option value="">— Select —</option>${fm.options.map((o) => `<option value="${esc(o)}" ${o === fm.val ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></div>`;
        }
        if (fm.multiline) {
          return `<div class="field-group" style="margin-bottom:8px"><label>${safeName}</label><textarea class="ctrl-textarea" rows="3" data-fidx="${fm.idx}">${esc(fm.val)}</textarea></div>`;
        }
        return `<div class="field-group" style="margin-bottom:8px"><label>${safeName}</label><input type="text" class="ctrl-input" data-fidx="${fm.idx}" value="${esc(fm.val)}" /></div>`;
      }).join("") : `<div class="studio-subtitle">No fields match "${esc(searchQ)}".</div>`;

      wrap.querySelectorAll("[data-fidx]").forEach((inp) => {
        const handler = () => {
          const fm = fieldsMeta.find((x) => x.idx === Number(inp.dataset.fidx));
          if (!fm) return;
          fm.val = inp.type === "checkbox" ? inp.checked : inp.value;
          updateProgressBadge();
          scheduleLivePreview();
        };
        inp.addEventListener("input", handler);
        inp.addEventListener("change", handler);
      });
      updateProgressBadge();
    }

    el("fmSearch").addEventListener("input", (e) => { searchQ = e.target.value; renderFieldsList(); });
    el("fmFlatten").addEventListener("change", () => {
      el("fmPageInfo").textContent = el("fmFlatten").checked ? "Will lock values" : "Editable PDF";
    });
    el("fmPrev").addEventListener("click", () => { if (jsDoc && curPage > 1) { curPage--; refreshLiveCanvas(); } });
    el("fmNext").addEventListener("click", () => { if (jsDoc && curPage < pageCount) { curPage++; refreshLiveCanvas(); } });
    el("fmClearBtn").addEventListener("click", () => {
      fieldsMeta.forEach((fm) => { fm.val = fm.type === "check" ? false : ""; });
      renderFieldsList();
      scheduleLivePreview();
    });
    el("fmTodayBtn").addEventListener("click", () => {
      const today = new Date().toISOString().slice(0, 10);
      let hit = 0;
      fieldsMeta.forEach((fm) => {
        if (fm.type === "text" && /date/i.test(fm.name)) { fm.val = today; hit++; }
      });
      renderFieldsList();
      scheduleLivePreview();
      window.showToast(hit ? `Filled ${hit} date field(s) with ${today}` : "No field names containing 'date' found.");
    });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount");
      if (rm) rm.innerHTML = "";
      if (!files.length) { pdfDoc = null; jsDoc = null; fieldsMeta = []; el("fmCv").style.display = "none"; el("fmNavRow").style.display = "none"; el("fmPlaceholder").style.display = "block"; renderFieldsList(); return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        const { PDFDocument } = ensurePdfLib();
        pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        pageCount = pdfDoc.getPageCount();
        curPage = 1;
        searchQ = "";
        el("fmSearch").value = "";
        let fields = [];
        try { fields = pdfDoc.getForm().getFields(); } catch (_) { fields = []; }
        fieldsMeta = fields.map((f, idx) => {
          const name = f.getName();
          const ctor = f.constructor ? f.constructor.name : "";
          if (typeof f.isChecked === "function") return { idx, name, type: "check", val: !!f.isChecked() };
          if (typeof f.getOptions === "function") {
            const opts = f.getOptions() || [];
            const sel = typeof f.getSelected === "function" ? f.getSelected() : "";
            const val = Array.isArray(sel) ? (sel[0] || "") : (sel || "");
            const type = /Radio/i.test(ctor) ? "radio" : /OptionList/i.test(ctor) ? "list" : "dropdown";
            return { idx, name, type, options: opts, val };
          }
          const isMulti = typeof f.isMultiline === "function" ? !!f.isMultiline() : false;
          return { idx, name, type: "text", multiline: isMulti, val: typeof f.getText === "function" ? (f.getText() || "") : "" };
        });
        renderFieldsList();
        await refreshLiveCanvas();
        setStatus(statusEl, fieldsMeta.length ? `Loaded ${fieldsMeta.length} fillable field(s) across ${pageCount} page(s).` : "No AcroForm fields found — try Edit PDF instead!", fieldsMeta.length ? "success" : "");
      } catch (err) {
        pdfDoc = null; fieldsMeta = [];
        setStatus(statusEl, err.message || "Could not load PDF form.", "error");
      }
    });

    el("fmSaveBtn").addEventListener("click", async () => {
      if (!pdfDoc) { setStatus(statusEl, "Upload a fillable PDF first.", "error"); return; }
      try {
        const out = await applyValuesToDoc(el("fmFlatten").checked);
        downloadBytes(out, `${baseName(currentFile.name)}-filled.pdf`);
        setStatus(statusEl, `Filled PDF ready (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not save form values.", "error");
      }
    });
  }

  /* =====================================================================
     5h. DUPLICATE PDF PAGES STUDIO (Live Copy Grid + Modes)
     ===================================================================== */
  function mountDuplicatePdf(tool, ctx) {
    let currentFile = null, pdfBytes = null, thumbs = [], selected = new Set();

    ctx.body.innerHTML = `
      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group">
          <label>Duplicate Mode</label>
          <select id="dpMode" class="ctrl-select">
            <option value="selected" selected>Duplicate Selected Pages</option>
            <option value="all">Duplicate Every Page</option>
            <option value="document">Repeat Whole Document (1,2,3 → 1,2,3,1,2,3)</option>
          </select>
        </div>
        <div class="field-group">
          <label>Extra Copies to Add</label>
          <input id="dpCopies" type="number" min="1" max="10" value="1" class="ctrl-input" />
        </div>
        <div class="field-group" id="dpPlaceWrap">
          <label>Placement Order</label>
          <select id="dpPlace" class="ctrl-select">
            <option value="adjacent" selected>Side-by-Side (P1, P1, P2, P2)</option>
            <option value="append">Append Copies at End (P1, P2, P1, P2)</option>
          </select>
        </div>
        <div class="field-group" id="dpRangeWrap">
          <label>Pages Range (e.g. 1, 3-4)</label>
          <input id="dpRange" class="ctrl-input" placeholder="Click cards or type 1, 3" />
        </div>
      </div>
      <div class="studio-toolbar" style="margin-bottom:8px">
        <button type="button" class="tool-btn" id="dpAll">✓ Select All</button>
        <button type="button" class="tool-btn" id="dpNone">Clear</button>
        <button type="button" class="tool-btn" id="dpOdd">Odd Pages</button>
        <button type="button" class="tool-btn" id="dpEven">Even Pages</button>
      </div>
      <div class="split-summary-box" id="dpSummary">Upload a PDF above to preview every duplicated page live.</div>
      <div class="canvas-stage">
        <div class="canvas-empty-msg" id="dpEmpty">Upload a PDF above to see live original &amp; COPY cards.</div>
        <div class="split-thumb-grid" id="dpGrid" style="display:none"></div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="dpStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="dpRunBtn">📋 Create Duplicated PDF</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("dpStatus");

    function buildPlan() {
      const mode = el("dpMode").value;
      const copies = Math.max(1, Math.min(10, Number(el("dpCopies").value) || 1));
      const place = el("dpPlace").value;
      const plan = [];
      if (mode === "document") {
        for (let r = 0; r <= copies; r++) {
          thumbs.forEach((_, i) => plan.push({ origIdx: i, isCopy: r > 0 }));
        }
        return plan;
      }
      const isTarget = (i) => mode === "all" || selected.has(i);
      if (place === "append") {
        thumbs.forEach((_, i) => plan.push({ origIdx: i, isCopy: false }));
        for (let c = 0; c < copies; c++) {
          thumbs.forEach((_, i) => { if (isTarget(i)) plan.push({ origIdx: i, isCopy: true }); });
        }
      } else {
        thumbs.forEach((_, i) => {
          plan.push({ origIdx: i, isCopy: false });
          if (isTarget(i)) { for (let c = 0; c < copies; c++) plan.push({ origIdx: i, isCopy: true }); }
        });
      }
      return plan;
    }

    function syncRange() {
      const nums = Array.from(selected).sort((a, b) => a - b).map((x) => x + 1);
      el("dpRange").value = nums.join(", ");
    }

    function render() {
      const mode = el("dpMode").value;
      el("dpRangeWrap").hidden = mode !== "selected";
      el("dpPlaceWrap").hidden = mode === "document";
      if (!thumbs.length) { el("dpGrid").style.display = "none"; el("dpEmpty").style.display = "flex"; return; }
      el("dpEmpty").style.display = "none";
      el("dpGrid").style.display = "grid";
      const plan = buildPlan();
      const added = plan.length - thumbs.length;
      el("dpSummary").innerHTML = `<strong>Original:</strong> ${thumbs.length} page(s) &nbsp;→&nbsp; <strong>New Total:</strong> ${plan.length} page(s) <span class="split-part-pill">+${added} copy</span> &nbsp;•&nbsp; <em>${mode === "selected" ? "Click any original page to toggle copying." : "Showing live output preview."}</em>`;

      el("dpGrid").innerHTML = plan.slice(0, 60).map((it, pos) => `
        <div class="thumb-card split-card ${it.isCopy ? "selected" : ""}" ${!it.isCopy && mode === "selected" ? `data-dp-pick="${it.origIdx}" style="cursor:pointer"` : ""}>
          <div class="split-card-badge" style="${it.isCopy ? "background:rgba(15,138,72,0.16);color:#0f8a48" : ""}">${it.isCopy ? `COPY #${pos + 1}` : `#${pos + 1}`}</div>
          <div class="split-thumb-wrap"><img src="${thumbs[it.origIdx]}" alt="Page ${it.origIdx + 1}" /></div>
          <div class="thumb-meta">Page ${it.origIdx + 1}${it.isCopy ? " (copy)" : ""}</div>
        </div>
      `).join("") + (plan.length > 60 ? `<div class="thumb-card" style="justify-content:center"><strong>+${plan.length - 60} more</strong></div>` : "");

      el("dpGrid").querySelectorAll("[data-dp-pick]").forEach((card) => {
        card.addEventListener("click", () => {
          const i = Number(card.dataset.dpPick);
          if (selected.has(i)) selected.delete(i); else selected.add(i);
          syncRange();
          render();
        });
      });
    }

    ["dpMode", "dpCopies", "dpPlace"].forEach((id) => { el(id).addEventListener("input", render); el(id).addEventListener("change", render); });
    el("dpRange").addEventListener("input", () => {
      selected = new Set(parsePageRanges(el("dpRange").value, thumbs.length));
      render();
    });
    el("dpAll").addEventListener("click", () => { selected = new Set(thumbs.map((_, i) => i)); syncRange(); render(); });
    el("dpNone").addEventListener("click", () => { selected.clear(); syncRange(); render(); });
    el("dpOdd").addEventListener("click", () => { selected = new Set(thumbs.map((_, i) => i).filter((i) => i % 2 === 0)); syncRange(); render(); });
    el("dpEven").addEventListener("click", () => { selected = new Set(thumbs.map((_, i) => i).filter((i) => i % 2 === 1)); syncRange(); render(); });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      if (!files.length) { thumbs = []; pdfBytes = null; render(); return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        const doc = await openPdfJs(pdfBytes);
        thumbs = []; selected = new Set([0]);
        for (let i = 1; i <= doc.numPages; i++) {
          const c = document.createElement("canvas");
          await renderPdfPage(doc, i, 0.36, c);
          thumbs.push(c.toDataURL("image/jpeg", 0.78));
        }
        syncRange();
        render();
        setStatus(statusEl, `Loaded ${thumbs.length} page(s). Adjust copies or click pages!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("dpRunBtn").addEventListener("click", async () => {
      if (!pdfBytes || !thumbs.length) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      try {
        const plan = buildPlan();
        const { PDFDocument } = ensurePdfLib();
        const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const dst = await PDFDocument.create();
        for (const it of plan) {
          const [p] = await dst.copyPages(src, [it.origIdx]);
          dst.addPage(p);
        }
        const out = await dst.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(currentFile.name)}-duplicated.pdf`);
        setStatus(statusEl, `Created ${plan.length}-page PDF (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* =====================================================================
     5i. REVERSE PDF ORDER STUDIO (Live Before -> After Visual Strip)
     ===================================================================== */
  function mountReversePdf(tool, ctx) {
    let currentFile = null, pdfBytes = null, thumbs = [];

    ctx.body.innerHTML = `
      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group">
          <label>Reverse Mode</label>
          <select id="rvMode" class="ctrl-select">
            <option value="all" selected>Reverse All Pages (Last → First)</option>
            <option value="range">Reverse Only Selected Range</option>
            <option value="chunks">Reverse Within Chunks (e.g. Pairs: 2,1,4,3)</option>
            <option value="odd">Reverse Odd Pages Only</option>
            <option value="even">Reverse Even Pages Only</option>
          </select>
        </div>
        <div class="field-group" id="rvRangeWrap" hidden>
          <label>Range to Reverse (e.g. 2-5)</label>
          <input id="rvRange" class="ctrl-input" placeholder="e.g. 2-5" />
        </div>
        <div class="field-group" id="rvChunkWrap" hidden>
          <label>Chunk Size (N pages)</label>
          <input id="rvChunk" type="number" min="2" max="50" value="2" class="ctrl-input" />
        </div>
        <div class="field-group" style="justify-content:flex-end">
          <label class="crop-check-row"><input type="checkbox" id="rvRot180" /><span>Also Rotate Reversed Pages 180°</span></label>
        </div>
      </div>

      <div class="split-summary-box" id="rvSummary">Upload a PDF above to visually compare original vs reversed order live.</div>
      <div class="canvas-stage">
        <div class="canvas-empty-msg" id="rvEmpty">Upload a PDF above to see the live reversed page sequence.</div>
        <div class="split-thumb-grid" id="rvGrid" style="display:none"></div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="rvStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="rvRunBtn">⇄ Create Reversed PDF</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("rvStatus");

    function buildOrder() {
      const n = thumbs.length;
      const arr = thumbs.map((_, i) => i);
      if (!n) return [];
      const mode = el("rvMode").value;
      if (mode === "all") return arr.slice().reverse();
      if (mode === "range") {
        const idxs = parsePageRanges(el("rvRange").value, n);
        if (idxs.length < 2) return arr;
        const out = arr.slice();
        const revVals = idxs.map((i) => arr[i]).reverse();
        idxs.forEach((pos, k) => { out[pos] = revVals[k]; });
        return out;
      }
      if (mode === "chunks") {
        const cs = Math.max(2, Number(el("rvChunk").value) || 2);
        const out = [];
        for (let i = 0; i < n; i += cs) out.push(...arr.slice(i, i + cs).reverse());
        return out;
      }
      if (mode === "odd") {
        const odds = arr.filter((i) => i % 2 === 0).reverse();
        let oi = 0;
        return arr.map((i) => i % 2 === 0 ? odds[oi++] : i);
      }
      const evens = arr.filter((i) => i % 2 === 1).reverse();
      let ei = 0;
      return arr.map((i) => i % 2 === 1 ? evens[ei++] : i);
    }

    function render() {
      const mode = el("rvMode").value;
      el("rvRangeWrap").hidden = mode !== "range";
      el("rvChunkWrap").hidden = mode !== "chunks";
      if (!thumbs.length) { el("rvGrid").style.display = "none"; el("rvEmpty").style.display = "flex"; return; }
      el("rvEmpty").style.display = "none";
      el("rvGrid").style.display = "grid";
      const order = buildOrder();
      const rot180 = el("rvRot180").checked;
      const origSeq = thumbs.map((_, i) => `P${i + 1}`).slice(0, 10).join(" → ");
      const newSeq = order.map((i) => `P${i + 1}`).slice(0, 10).join(" → ");
      el("rvSummary").innerHTML = `<strong>Original:</strong> <code>${origSeq}${thumbs.length > 10 ? "…" : ""}</code><br /><strong>New Order:</strong> <code style="color:var(--primary)">${newSeq}${order.length > 10 ? "…" : ""}</code>${rot180 ? " • <strong>Rotated 180°</strong>" : ""}`;
      el("rvGrid").innerHTML = order.slice(0, 60).map((origIdx, pos) => `
        <div class="thumb-card split-card ${origIdx !== pos ? "selected" : ""}">
          <div class="split-card-badge">New #${pos + 1}</div>
          <div class="split-thumb-wrap"><img src="${thumbs[origIdx]}" alt="Page ${origIdx + 1}" style="transform:rotate(${rot180 ? 180 : 0}deg)" /></div>
          <div class="thumb-meta">Was Page ${origIdx + 1}</div>
        </div>
      `).join("");
    }

    ["rvMode", "rvRange", "rvChunk", "rvRot180"].forEach((id) => { el(id).addEventListener("input", render); el(id).addEventListener("change", render); });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      if (!files.length) { thumbs = []; pdfBytes = null; render(); return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        const doc = await openPdfJs(pdfBytes);
        thumbs = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const c = document.createElement("canvas");
          await renderPdfPage(doc, i, 0.36, c);
          thumbs.push(c.toDataURL("image/jpeg", 0.78));
        }
        el("rvRange").value = doc.numPages >= 2 ? `1-${doc.numPages}` : "1";
        render();
        setStatus(statusEl, `Loaded ${thumbs.length} page(s). Previewing live reversed order!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("rvRunBtn").addEventListener("click", async () => {
      if (!pdfBytes || !thumbs.length) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      try {
        const order = buildOrder();
        const rot180 = el("rvRot180").checked;
        const { PDFDocument, degrees } = ensurePdfLib();
        const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const dst = await PDFDocument.create();
        for (let pos = 0; pos < order.length; pos++) {
          const origIdx = order[pos];
          const [p] = await dst.copyPages(src, [origIdx]);
          if (rot180) p.setRotation(degrees(((p.getRotation().angle || 0) + 180) % 360));
          dst.addPage(p);
        }
        const out = await dst.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(currentFile.name)}-reversed.pdf`);
        setStatus(statusEl, `Reversed ${order.length} page(s) (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* =====================================================================
     5j. ALTERNATE & MIX PDFs STUDIO (Dual Slots + Duplex Reverse + Live Preview)
     ===================================================================== */
  function mountAlternateMix(tool, ctx) {
    let fileA = null, fileB = null, bytesA = null, bytesB = null, thumbsA = [], thumbsB = [];

    ctx.body.innerHTML = `
      <div class="mix-slots-row">
        <div class="mix-slot-card slot-a">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">
            <strong style="color:#2563eb">PDF A (Front Scans)</strong>
            <button type="button" class="tool-btn" id="mxPickA" style="padding:3px 9px;font-size:0.74rem">Choose A</button>
            <input type="file" id="mxInpA" accept=".pdf,application/pdf" class="file-input-hidden" />
          </div>
          <div id="mxNameA" style="color:var(--text-muted);font-size:0.76rem">No file selected</div>
        </div>
        <div class="mix-slot-card slot-b">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">
            <strong style="color:#059669">PDF B (Back Scans)</strong>
            <button type="button" class="tool-btn" id="mxPickB" style="padding:3px 9px;font-size:0.74rem">Choose B</button>
            <input type="file" id="mxInpB" accept=".pdf,application/pdf" class="file-input-hidden" />
          </div>
          <div id="mxNameB" style="color:var(--text-muted);font-size:0.76rem">No file selected</div>
        </div>
      </div>

      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group">
          <label>Interleave Pattern</label>
          <select id="mxPattern" class="ctrl-select">
            <option value="ab" selected>A1, B1, A2, B2 (Standard)</option>
            <option value="ba">B1, A1, B2, A2 (Start with B)</option>
            <option value="nm">Custom Take N from A, M from B</option>
          </select>
        </div>
        <div class="field-group" id="mxTakeWrap" hidden>
          <label>Take N (A) / M (B)</label>
          <div style="display:flex;gap:6px">
            <input id="mxTakeA" type="number" min="1" max="20" value="1" class="ctrl-input" title="Pages from A" />
            <input id="mxTakeB" type="number" min="1" max="20" value="1" class="ctrl-input" title="Pages from B" />
          </div>
        </div>
        <div class="field-group">
          <label>If Page Counts Differ</label>
          <select id="mxUneven" class="ctrl-select">
            <option value="append" selected>Append Remaining Pages</option>
            <option value="pad">Insert Blank Spacer Pages</option>
            <option value="stop">Stop at Shorter PDF</option>
          </select>
        </div>
        <div class="field-group">
          <label>Rotate A / B</label>
          <div style="display:flex;gap:6px">
            <select id="mxRotA" class="ctrl-select"><option value="0">A: 0°</option><option value="90">A: 90°</option><option value="180">A: 180°</option><option value="270">A: 270°</option></select>
            <select id="mxRotB" class="ctrl-select"><option value="0">B: 0°</option><option value="90">B: 90°</option><option value="180">B: 180°</option><option value="270">B: 270°</option></select>
          </div>
        </div>
      </div>

      <div class="studio-toolbar" style="margin-bottom:8px">
        <label class="crop-check-row"><input type="checkbox" id="mxRevA" /><span>Reverse PDF A</span></label>
        <label class="crop-check-row"><input type="checkbox" id="mxRevB" /><span><strong>Reverse PDF B</strong> (Duplex Back Scans!)</span></label>
        <button type="button" class="tool-btn" id="mxSwap">⇄ Swap A ↔ B</button>
      </div>

      <div class="split-summary-box" id="mxSummary">Upload 2 PDFs (drop both together or use Choose A / Choose B) to preview the exact interleaved output live.</div>
      <div class="canvas-stage">
        <div class="canvas-empty-msg" id="mxEmpty">Waiting for PDF A and PDF B…</div>
        <div class="split-thumb-grid" id="mxGrid" style="display:none"></div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="mxStatus">Select PDF A and PDF B to start.</div>
        <button type="button" class="btn-primary-green" id="mxRunBtn">🔀 Create Mixed PDF</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("mxStatus");

    function buildMixPlan() {
      const revA = el("mxRevA").checked, revB = el("mxRevB").checked;
      const listA = thumbsA.map((_, i) => ({ src: "A", idx: i }));
      const listB = thumbsB.map((_, i) => ({ src: "B", idx: i }));
      if (revA) listA.reverse();
      if (revB) listB.reverse();
      const pat = el("mxPattern").value;
      const uneven = el("mxUneven").value;
      const nA = pat === "nm" ? Math.max(1, Number(el("mxTakeA").value) || 1) : 1;
      const nB = pat === "nm" ? Math.max(1, Number(el("mxTakeB").value) || 1) : 1;
      const firstB = pat === "ba";
      let ia = 0, ib = 0;
      const plan = [];
      const pull = (list, count, isA) => {
        for (let k = 0; k < count; k++) {
          const ptr = isA ? ia : ib;
          if (ptr < list.length) {
            plan.push(list[ptr]);
            if (isA) ia++; else ib++;
          } else if (uneven === "pad") {
            plan.push({ src: "BLANK", idx: -1 });
          }
        }
      };
      while (ia < listA.length || ib < listB.length) {
        if (uneven === "stop" && (ia >= listA.length || ib >= listB.length)) break;
        if (firstB) { pull(listB, nB, false); pull(listA, nA, true); }
        else { pull(listA, nA, true); pull(listB, nB, false); }
      }
      return plan;
    }

    function render() {
      el("mxTakeWrap").hidden = el("mxPattern").value !== "nm";
      el("mxNameA").textContent = fileA ? `${fileA.name} (${thumbsA.length} pg)` : "No file selected";
      el("mxNameB").textContent = fileB ? `${fileB.name} (${thumbsB.length} pg)` : "No file selected";
      if (!thumbsA.length && !thumbsB.length) { el("mxGrid").style.display = "none"; el("mxEmpty").style.display = "flex"; return; }
      el("mxEmpty").style.display = "none";
      el("mxGrid").style.display = "grid";
      const plan = buildMixPlan();
      const rotA = Number(el("mxRotA").value) || 0, rotB = Number(el("mxRotB").value) || 0;
      const seq = plan.slice(0, 12).map((x) => x.src === "BLANK" ? "Blank" : `${x.src}${x.idx + 1}`).join(" → ");
      el("mxSummary").innerHTML = `<strong>Output: ${plan.length} page(s)</strong> — Order: <code>${seq}${plan.length > 12 ? "…" : ""}</code>`;

      el("mxGrid").innerHTML = plan.slice(0, 60).map((it, pos) => {
        if (it.src === "BLANK") {
          return `<div class="thumb-card split-card"><div class="split-card-badge">Blank</div><div class="split-thumb-wrap" style="border:2px dashed #94a3b8"><span style="font-size:0.68rem;color:var(--text-muted)">SPACER</span></div><div class="thumb-meta">#${pos + 1}</div></div>`;
        }
        const isA = it.src === "A";
        const rot = isA ? rotA : rotB;
        const badgeStyle = isA ? "background:rgba(37,99,235,0.14);color:#2563eb" : "background:rgba(5,150,105,0.14);color:#059669";
        return `<div class="thumb-card split-card" style="border-color:${isA ? "#2563eb" : "#059669"}">
          <div class="split-card-badge" style="${badgeStyle}">${it.src}${it.idx + 1} (#${pos + 1})</div>
          <div class="split-thumb-wrap"><img src="${isA ? thumbsA[it.idx] : thumbsB[it.idx]}" alt="${it.src}${it.idx + 1}" style="transform:rotate(${rot}deg)" /></div>
          <div class="thumb-meta">PDF ${it.src} • P${it.idx + 1}</div>
        </div>`;
      }).join("");
    }

    async function loadSlot(slot, f) {
      if (!f) return;
      try {
        const bytes = await readBytes(f);
        const doc = await openPdfJs(bytes);
        const arr = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const c = document.createElement("canvas");
          await renderPdfPage(doc, i, 0.34, c);
          arr.push(c.toDataURL("image/jpeg", 0.78));
        }
        if (slot === "A") { fileA = f; bytesA = bytes; thumbsA = arr; }
        else { fileB = f; bytesB = bytes; thumbsB = arr; }
        render();
        setStatus(statusEl, thumbsA.length && thumbsB.length ? "Both PDFs loaded — previewing mixed order live!" : `Loaded PDF ${slot}. Now add the second PDF!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    }

    el("mxPickA").addEventListener("click", () => el("mxInpA").click());
    el("mxPickB").addEventListener("click", () => el("mxInpB").click());
    el("mxInpA").addEventListener("change", () => loadSlot("A", el("mxInpA").files[0]));
    el("mxInpB").addEventListener("change", () => loadSlot("B", el("mxInpB").files[0]));
    el("mxSwap").addEventListener("click", () => {
      [fileA, fileB] = [fileB, fileA];
      [bytesA, bytesB] = [bytesB, bytesA];
      [thumbsA, thumbsB] = [thumbsB, thumbsA];
      render();
    });
    ["mxPattern", "mxTakeA", "mxTakeB", "mxUneven", "mxRotA", "mxRotB", "mxRevA", "mxRevB"].forEach((id) => {
      el(id).addEventListener("input", render);
      el(id).addEventListener("change", render);
    });

    wireFilePicker(tool, ctx, async (files) => {
      if (files[0]) await loadSlot("A", files[0]);
      if (files[1]) await loadSlot("B", files[1]);
    });

    el("mxRunBtn").addEventListener("click", async () => {
      if (!bytesA || !bytesB) { setStatus(statusEl, "Please load both PDF A and PDF B.", "error"); return; }
      try {
        const { PDFDocument, degrees } = ensurePdfLib();
        const dA = await PDFDocument.load(bytesA, { ignoreEncryption: true });
        const dB = await PDFDocument.load(bytesB, { ignoreEncryption: true });
        const dst = await PDFDocument.create();
        const rotA = Number(el("mxRotA").value) || 0, rotB = Number(el("mxRotB").value) || 0;
        const plan = buildMixPlan();
        for (const it of plan) {
          if (it.src === "BLANK") {
            const sz = dA.getPage(0).getSize();
            dst.addPage([sz.width, sz.height]);
            continue;
          }
          const srcDoc = it.src === "A" ? dA : dB;
          const rot = it.src === "A" ? rotA : rotB;
          const [p] = await dst.copyPages(srcDoc, [it.idx]);
          if (rot) p.setRotation(degrees(((p.getRotation().angle || 0) + rot) % 360));
          dst.addPage(p);
        }
        const out = await dst.save({ useObjectStreams: true });
        downloadBytes(out, "mixed-pdffoxtools.pdf");
        setStatus(statusEl, `Mixed ${plan.length} page(s) (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* =====================================================================
     5k. CREATE BOOKLET STUDIO (Pro Imposition + Live Spread Preview)
     ===================================================================== */
  function mountBookletPdf(tool, ctx) {
    let currentFile = null, pdfBytes = null, thumbs = [], curSheet = 0;

    ctx.body.innerHTML = `
      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span id="bkSpreadLabel">Live Spread Preview (Fold Line &amp; Page Order)</span>
            <strong id="bkSheetCount">—</strong>
          </div>
          <div class="crop-canvas-wrap">
            <div class="live-preview-placeholder" id="bkPlaceholder">Upload a PDF above to preview exact printable booklet sheets (Front &amp; Back) live.</div>
            <canvas id="bkCv" class="crop-result-cv" style="display:none"></canvas>
          </div>
          <div class="crop-nav-row" id="bkNavRow" style="display:none">
            <button type="button" class="tool-btn" id="bkPrev">◀ Prev Sheet</button>
            <span class="ctrl-label" id="bkLbl" style="margin:0;min-width:120px">Sheet 1 / 1</span>
            <button type="button" class="tool-btn" id="bkNext">Next Sheet ▶</button>
          </div>
        </div>

        <aside class="crop-side-panel">
          <div class="field-group" style="margin:0">
            <label>Imposition Layout</label>
            <select id="bkMode" class="ctrl-select">
              <option value="saddle" selected>Saddle-Stitch Booklet (True Fold Order)</option>
              <option value="2up">2-Up Side-by-Side (1-2, 3-4…)</option>
              <option value="flip">Vertical Top-Bottom (Flipbook)</option>
            </select>
          </div>
          <div class="field-group" style="margin:0">
            <label>Binding Edge</label>
            <select id="bkBind" class="ctrl-select">
              <option value="left" selected>Left Edge (Standard LTR)</option>
              <option value="right">Right Edge (RTL / Manga)</option>
            </select>
          </div>
          <div class="field-group" style="margin:0">
            <label>Output Sheet Size</label>
            <select id="bkSize" class="ctrl-select">
              <option value="A4" selected>A4 Landscape (297 × 210 mm)</option>
              <option value="A3">A3 Landscape (420 × 297 mm)</option>
              <option value="Letter">Letter Landscape (11 × 8.5 in)</option>
              <option value="Legal">Legal Landscape (14 × 8.5 in)</option>
            </select>
          </div>
          <div class="field-group" style="margin:0">
            <label>Output Sides Filter</label>
            <select id="bkSides" class="ctrl-select">
              <option value="both" selected>Both Sides (Duplex Order)</option>
              <option value="front">Front Sides Only</option>
              <option value="back">Back Sides Only</option>
            </select>
          </div>
          <div class="crop-margins-grid">
            <div class="crop-margin-item"><label>Gutter (mm)</label><input id="bkGutter" type="number" min="0" max="24" value="6" /></div>
            <div class="crop-margin-item"><label>Outer Margin</label><input id="bkMargin" type="number" min="0" max="20" value="6" /></div>
          </div>
          <label class="crop-check-row"><input type="checkbox" id="bkFoldLine" checked /><span>Draw Dashed Fold Line</span></label>
          <label class="crop-check-row"><input type="checkbox" id="bkBorders" /><span>Draw Thin Page Borders</span></label>
          <label class="crop-check-row"><input type="checkbox" id="bkFlipBack" /><span>Flip Back Sides 180° (Short-Edge Print)</span></label>
        </aside>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="bkStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="bkRunBtn">📖 Create Booklet PDF</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("bkStatus");
    const PT_MM = 72 / 25.4;

    function buildSpreads() {
      const n = thumbs.length;
      if (!n) return [];
      const mode = el("bkMode").value;
      const rtl = el("bkBind").value === "right";
      const sides = el("bkSides").value;
      let spreads = [];
      if (mode === "saddle") {
        const padded = Math.ceil(n / 4) * 4;
        const pIdx = (num1) => (num1 >= 1 && num1 <= n) ? (num1 - 1) : -1;
        for (let s = 0; s < padded / 4; s++) {
          const frontL = pIdx(padded - 2 * s);
          const frontR = pIdx(1 + 2 * s);
          const backL = pIdx(2 + 2 * s);
          const backR = pIdx(padded - 1 - 2 * s);
          spreads.push({ label: `Sheet ${s + 1} Front`, isBack: false, a: rtl ? frontR : frontL, b: rtl ? frontL : frontR });
          spreads.push({ label: `Sheet ${s + 1} Back`, isBack: true, a: rtl ? backR : backL, b: rtl ? backL : backR });
        }
      } else {
        for (let i = 0; i < n; i += 2) {
          const idxA = i, idxB = (i + 1 < n) ? i + 1 : -1;
          spreads.push({ label: `Spread ${Math.floor(i / 2) + 1}`, isBack: false, a: rtl ? idxB : idxA, b: rtl ? idxA : idxB });
        }
      }
      if (sides === "front") spreads = spreads.filter((sp) => !sp.isBack);
      if (sides === "back") spreads = spreads.filter((sp) => sp.isBack);
      return spreads;
    }

    function drawPreview() {
      const spreads = buildSpreads();
      if (!spreads.length) { el("bkCv").style.display = "none"; el("bkNavRow").style.display = "none"; el("bkPlaceholder").style.display = "block"; return; }
      curSheet = Math.max(0, Math.min(spreads.length - 1, curSheet));
      const sp = spreads[curSheet];
      const flipVert = el("bkMode").value === "flip";
      const [baseW, baseH] = PAGE_SIZES[el("bkSize").value] || PAGE_SIZES.A4;
      const sw = flipVert ? Math.min(baseW, baseH) : Math.max(baseW, baseH);
      const sh = flipVert ? Math.max(baseW, baseH) : Math.min(baseW, baseH);
      const scale = Math.min(500 / sw, 420 / sh);
      const cv = el("bkCv");
      cv.width = Math.round(sw * scale);
      cv.height = Math.round(sh * scale);
      const c = cv.getContext("2d");
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, cv.width, cv.height);

      const m = (Number(el("bkMargin").value) || 0) * PT_MM * scale;
      const g = (Number(el("bkGutter").value) || 0) * PT_MM * scale;
      const drawBorder = el("bkBorders").checked;
      const drawSlot = (imgIdx, x, y, w, h) => {
        if (imgIdx < 0) {
          c.fillStyle = "#f8fafc";
          c.fillRect(x, y, w, h);
          c.fillStyle = "#94a3b8";
          c.font = "bold 12px Arial";
          c.textAlign = "center";
          c.fillText("BLANK", x + w / 2, y + h / 2);
        } else {
          const im = thumbs[imgIdx];
          const sc = Math.min(w / im.width, h / im.height);
          const dw = im.width * sc, dh = im.height * sc;
          c.drawImage(im, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
        }
        if (drawBorder) {
          c.strokeStyle = "#cbd5e1";
          c.lineWidth = 1;
          c.strokeRect(x, y, w, h);
        }
      };

      c.save();
      if (sp.isBack && el("bkFlipBack").checked) {
        c.translate(cv.width / 2, cv.height / 2);
        c.rotate(Math.PI);
        c.translate(-cv.width / 2, -cv.height / 2);
      }
      if (flipVert) {
        const ch = (cv.height - m * 2 - g) / 2;
        const cw = cv.width - m * 2;
        drawSlot(sp.a, m, m, cw, ch);
        drawSlot(sp.b, m, m + ch + g, cw, ch);
      } else {
        const cw = (cv.width - m * 2 - g) / 2;
        const ch = cv.height - m * 2;
        drawSlot(sp.a, m, m, cw, ch);
        drawSlot(sp.b, m + cw + g, m, cw, ch);
      }
      if (el("bkFoldLine").checked) {
        c.strokeStyle = "rgba(37, 99, 235, 0.55)";
        c.lineWidth = 1.5;
        c.setLineDash([6, 4]);
        c.beginPath();
        if (flipVert) { c.moveTo(0, cv.height / 2); c.lineTo(cv.width, cv.height / 2); }
        else { c.moveTo(cv.width / 2, 0); c.lineTo(cv.width / 2, cv.height); }
        c.stroke();
        c.setLineDash([]);
      }
      c.restore();

      el("bkPlaceholder").style.display = "none";
      cv.style.display = "block";
      el("bkNavRow").style.display = "flex";
      const lblA = sp.a >= 0 ? `P${sp.a + 1}` : "Blank";
      const lblB = sp.b >= 0 ? `P${sp.b + 1}` : "Blank";
      el("bkLbl").textContent = `${sp.label} (${curSheet + 1}/${spreads.length})`;
      el("bkSpreadLabel").textContent = `${sp.label}: [ ${lblA} | ${lblB} ]`;
      el("bkSheetCount").textContent = `${spreads.length} output sheet(s)`;
    }

    ["bkMode", "bkBind", "bkSize", "bkSides", "bkGutter", "bkMargin", "bkFoldLine", "bkBorders", "bkFlipBack"].forEach((id) => {
      el(id).addEventListener("input", () => { curSheet = 0; drawPreview(); });
      el(id).addEventListener("change", () => { curSheet = 0; drawPreview(); });
    });
    el("bkPrev").addEventListener("click", () => { curSheet--; drawPreview(); });
    el("bkNext").addEventListener("click", () => { curSheet++; drawPreview(); });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      if (!files.length) { thumbs = []; pdfBytes = null; drawPreview(); return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        const doc = await openPdfJs(pdfBytes);
        thumbs = []; curSheet = 0;
        for (let i = 1; i <= doc.numPages; i++) {
          const c = document.createElement("canvas");
          await renderPdfPage(doc, i, 0.55, c);
          thumbs.push(c);
        }
        drawPreview();
        setStatus(statusEl, `Loaded ${doc.numPages} page(s) → ${buildSpreads().length} printable booklet sheet(s).`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("bkRunBtn").addEventListener("click", async () => {
      if (!pdfBytes || !thumbs.length) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      try {
        const spreads = buildSpreads();
        const flipVert = el("bkMode").value === "flip";
        const [baseW, baseH] = PAGE_SIZES[el("bkSize").value] || PAGE_SIZES.A4;
        const sw = flipVert ? Math.min(baseW, baseH) : Math.max(baseW, baseH);
        const sh = flipVert ? Math.max(baseW, baseH) : Math.min(baseW, baseH);
        const m = (Number(el("bkMargin").value) || 0) * PT_MM;
        const g = (Number(el("bkGutter").value) || 0) * PT_MM;
        const drawFold = el("bkFoldLine").checked;
        const drawBorder = el("bkBorders").checked;
        const flipBack = el("bkFlipBack").checked;

        const { PDFDocument, rgb, degrees } = ensurePdfLib();
        const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const dst = await PDFDocument.create();
        const embPages = await dst.embedPdf(src, src.getPageIndices());

        spreads.forEach((sp) => {
          const pg = dst.addPage([sw, sh]);
          const drawOne = (idx, x, y, w, h) => {
            if (idx >= 0 && embPages[idx]) {
              const ep = embPages[idx];
              const sc = Math.min(w / ep.width, h / ep.height);
              const dw = ep.width * sc, dh = ep.height * sc;
              pg.drawPage(ep, { x: x + (w - dw) / 2, y: y + (h - dh) / 2, width: dw, height: dh });
            }
            if (drawBorder) pg.drawRectangle({ x, y, width: w, height: h, borderWidth: 0.6, borderColor: rgb(0.75, 0.78, 0.84) });
          };
          if (flipVert) {
            const ch = (sh - m * 2 - g) / 2, cw = sw - m * 2;
            drawOne(sp.a, m, m + ch + g, cw, ch);
            drawOne(sp.b, m, m, cw, ch);
          } else {
            const cw = (sw - m * 2 - g) / 2, ch = sh - m * 2;
            drawOne(sp.a, m, m, cw, ch);
            drawOne(sp.b, m + cw + g, m, cw, ch);
          }
          if (drawFold) {
            const fc = rgb(0.5, 0.6, 0.85);
            if (flipVert) pg.drawLine({ start: { x: 0, y: sh / 2 }, end: { x: sw, y: sh / 2 }, thickness: 0.6, dashArray: [4, 3], color: fc });
            else pg.drawLine({ start: { x: sw / 2, y: 0 }, end: { x: sw / 2, y: sh }, thickness: 0.6, dashArray: [4, 3], color: fc });
          }
          if (sp.isBack && flipBack) pg.setRotation(degrees(180));
        });
        const out = await dst.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(currentFile.name)}-booklet.pdf`);
        setStatus(statusEl, `Booklet ready: ${spreads.length} sheet(s) (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* =====================================================================
     5l. PDF TO GRAYSCALE STUDIO (Live Before/After Split Preview + Modes)
     ===================================================================== */
  function mountGrayscalePdf(tool, ctx) {
    let currentFile = null, pdfBytes = null, jsDoc = null, pageCount = 1, curPage = 1;
    const origCv = document.createElement("canvas");

    ctx.body.innerHTML = `
      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span>Live Before (Color) / After (Grayscale) Compare</span>
            <strong id="gsModeLbl">Standard Balanced</strong>
          </div>
          <div class="crop-canvas-wrap" style="flex-direction:column">
            <div class="live-preview-placeholder" id="gsPlaceholder">Upload a PDF above to preview live grayscale conversion with split compare slider.</div>
            <div class="split-compare-wrap" id="gsWrap" style="display:none"><canvas id="gsCv"></canvas></div>
            <input type="range" class="split-compare-range" id="gsSplit" min="0" max="100" value="50" style="display:none" title="Drag to compare Original vs Grayscale" />
          </div>
          <div class="crop-nav-row" id="gsNavRow" style="display:none">
            <button type="button" class="tool-btn" id="gsPrev">◀ Prev</button>
            <span class="ctrl-label" id="gsPageLbl" style="margin:0;min-width:90px">Page 1 / 1</span>
            <button type="button" class="tool-btn" id="gsNext">Next ▶</button>
          </div>
        </div>

        <aside class="crop-side-panel">
          <div class="field-group" style="margin:0">
            <label>Grayscale Style</label>
            <select id="gsStyle" class="ctrl-select">
              <option value="standard" selected>Standard Balanced Gray</option>
              <option value="bw">Pure Black &amp; White (Crisp Text / Scan)</option>
              <option value="high">High-Contrast Print</option>
              <option value="inksaver">Ink-Saver Light (Less Toner)</option>
              <option value="sepia">Warm Sepia Vintage</option>
              <option value="soft">Soft Newspaper Gray</option>
            </select>
          </div>
          <div class="crop-margin-item"><label><span>Brightness</span><strong id="gsBrV">0</strong></label><input id="gsBr" type="range" min="-60" max="60" value="0" /></div>
          <div class="crop-margin-item"><label><span>Contrast</span><strong id="gsCtV">0</strong></label><input id="gsCt" type="range" min="-50" max="80" value="0" /></div>
          <div class="crop-margin-item" id="gsThreshWrap" hidden><label><span>B&amp;W Threshold</span><strong id="gsThV">165</strong></label><input id="gsTh" type="range" min="80" max="230" value="165" /></div>
          <div class="crop-margin-item"><label><span>Resolution (DPI)</span><strong id="gsDpiV">180</strong></label><input id="gsDpi" type="range" min="100" max="300" step="10" value="180" /></div>
          <div class="crop-margin-item"><label><span>JPEG Quality</span><strong id="gsQV">88%</strong></label><input id="gsQ" type="range" min="50" max="98" value="88" /></div>
          <button type="button" class="tool-btn" id="gsReset">↺ Reset Sliders</button>
        </aside>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="gsStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="gsRunBtn">⚙️ Create Grayscale PDF</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("gsStatus");

    function applyGrayFilter(canvas, opts) {
      const cc = canvas.getContext("2d");
      const idata = cc.getImageData(0, 0, canvas.width, canvas.height);
      const d = idata.data;
      const cf = Math.pow((100 + opts.contrast) / 100, 2);
      for (let i = 0; i < d.length; i += 4) {
        let g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (opts.style === "high") g = (g - 128) * 1.45 + 128;
        else if (opts.style === "inksaver") g = g * 0.72 + 72;
        else if (opts.style === "soft") g = g * 0.8 + 26;
        g = (g - 128) * cf + 128 + opts.bright;
        g = Math.max(0, Math.min(255, g));
        if (opts.style === "bw") {
          const bw = g >= opts.thresh ? 255 : 0;
          d[i] = d[i + 1] = d[i + 2] = bw;
        } else if (opts.style === "sepia") {
          d[i] = Math.min(255, g * 1.07);
          d[i + 1] = Math.min(255, g * 0.94);
          d[i + 2] = Math.min(255, g * 0.74);
        } else {
          d[i] = d[i + 1] = d[i + 2] = g;
        }
      }
      cc.putImageData(idata, 0, 0);
    }

    function getOpts() {
      return {
        style: el("gsStyle").value,
        bright: Number(el("gsBr").value) || 0,
        contrast: Number(el("gsCt").value) || 0,
        thresh: Number(el("gsTh").value) || 165
      };
    }

    function drawCompare() {
      if (!jsDoc) return;
      const opts = getOpts();
      el("gsThreshWrap").hidden = opts.style !== "bw";
      el("gsBrV").textContent = opts.bright;
      el("gsCtV").textContent = opts.contrast;
      el("gsThV").textContent = opts.thresh;
      el("gsDpiV").textContent = el("gsDpi").value;
      el("gsQV").textContent = el("gsQ").value + "%";
      el("gsModeLbl").textContent = el("gsStyle").selectedOptions[0]?.textContent || opts.style;

      const tmp = document.createElement("canvas");
      tmp.width = origCv.width; tmp.height = origCv.height;
      tmp.getContext("2d").drawImage(origCv, 0, 0);
      applyGrayFilter(tmp, opts);

      const cv = el("gsCv");
      cv.width = origCv.width; cv.height = origCv.height;
      const cc = cv.getContext("2d");
      cc.drawImage(tmp, 0, 0);
      const splitX = Math.round((Number(el("gsSplit").value) / 100) * cv.width);
      if (splitX > 0) {
        cc.save();
        cc.beginPath();
        cc.rect(0, 0, splitX, cv.height);
        cc.clip();
        cc.drawImage(origCv, 0, 0);
        cc.restore();
      }
      if (splitX > 2 && splitX < cv.width - 2) {
        cc.strokeStyle = "#2563eb";
        cc.lineWidth = 2;
        cc.beginPath();
        cc.moveTo(splitX, 0); cc.lineTo(splitX, cv.height);
        cc.stroke();
      }
    }

    async function loadPage(p) {
      if (!jsDoc) return;
      curPage = Math.max(1, Math.min(pageCount, p));
      await renderPdfPage(jsDoc, curPage, 0.85, origCv);
      el("gsPlaceholder").style.display = "none";
      el("gsWrap").style.display = "inline-block";
      el("gsSplit").style.display = "block";
      el("gsNavRow").style.display = "flex";
      el("gsPageLbl").textContent = `Page ${curPage} / ${pageCount}`;
      drawCompare();
    }

    ["gsStyle", "gsBr", "gsCt", "gsTh", "gsDpi", "gsQ", "gsSplit"].forEach((id) => {
      el(id).addEventListener("input", drawCompare);
      el(id).addEventListener("change", drawCompare);
    });
    el("gsReset").addEventListener("click", () => {
      el("gsBr").value = 0; el("gsCt").value = 0; el("gsTh").value = 165; el("gsSplit").value = 50;
      drawCompare();
    });
    el("gsPrev").addEventListener("click", () => loadPage(curPage - 1));
    el("gsNext").addEventListener("click", () => loadPage(curPage + 1));

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      if (!files.length) { jsDoc = null; el("gsWrap").style.display = "none"; el("gsSplit").style.display = "none"; el("gsNavRow").style.display = "none"; el("gsPlaceholder").style.display = "block"; return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        jsDoc = await openPdfJs(pdfBytes);
        pageCount = jsDoc.numPages;
        await loadPage(1);
        setStatus(statusEl, `Loaded ${pageCount} page(s). Drag slider under preview to compare Color vs Grayscale!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("gsRunBtn").addEventListener("click", async () => {
      if (!pdfBytes || !jsDoc) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      try {
        const dpi = Number(el("gsDpi").value) || 180;
        const qual = (Number(el("gsQ").value) || 88) / 100;
        const opts = getOpts();
        const scale = dpi / 72;
        const { PDFDocument } = ensurePdfLib();
        const dst = await PDFDocument.create();
        for (let i = 1; i <= pageCount; i++) {
          setStatus(statusEl, `Converting page ${i} / ${pageCount} to grayscale...`);
          const c = document.createElement("canvas");
          await renderPdfPage(jsDoc, i, scale, c);
          applyGrayFilter(c, opts);
          const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", qual));
          const img = await dst.embedJpg(new Uint8Array(await blob.arrayBuffer()));
          const vp1 = (await jsDoc.getPage(i)).getViewport({ scale: 1 });
          const pg = dst.addPage([vp1.width, vp1.height]);
          pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        }
        const out = await dst.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(currentFile.name)}-grayscale.pdf`);
        setStatus(statusEl, `Grayscale PDF ready (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* =====================================================================
     5m. INVERT PDF COLORS PRO STUDIO (Full Color Themes + Duotone + Hue)
     ===================================================================== */
  function mountInvertColorsPdf(tool, ctx) {
    const THEMES = [
      { id: "classic", name: "Classic Invert", bg: "#000000", fg: "#ffffff", mode: "invert" },
      { id: "night", name: "Night Dark", bg: "#0b0f19", fg: "#e2e8f0", mode: "duotone" },
      { id: "midnight", name: "Midnight Blue", bg: "#0f1e38", fg: "#dbeafe", mode: "duotone" },
      { id: "amber", name: "Warm Amber", bg: "#1c1610", fg: "#fde68a", mode: "duotone" },
      { id: "matrix", name: "Forest Green", bg: "#071a12", fg: "#86efac", mode: "duotone" },
      { id: "sepiaDark", name: "Sepia Kindle", bg: "#261d15", fg: "#f3e5c9", mode: "duotone" },
      { id: "purple", name: "Deep Purple", bg: "#1b102d", fg: "#e9d5ff", mode: "duotone" },
      { id: "blueprint", name: "Blueprint", bg: "#0b3a75", fg: "#ffffff", mode: "duotone" },
      { id: "solarized", name: "Solarized Dark", bg: "#002b36", fg: "#fdf6e3", mode: "duotone" },
      { id: "crimson", name: "Ruby Dark", bg: "#260b10", fg: "#fecdd3", mode: "duotone" },
      { id: "luma", name: "Smart Luma", bg: "#18181b", fg: "#fafafa", mode: "luma" },
      { id: "custom", name: "Custom Color", bg: "#1e293b", fg: "#38bdf8", mode: "duotone" }
    ];

    let activeTheme = "classic";
    let currentFile = null, pdfBytes = null, jsDoc = null, pageCount = 1, curPage = 1;
    const origCv = document.createElement("canvas");

    ctx.body.innerHTML = `
      <div class="color-theme-grid" id="ivThemes">
        ${THEMES.map((t) => `
          <button type="button" class="color-theme-btn ${t.id === activeTheme ? "active" : ""}" data-iv-theme="${t.id}">
            <span class="color-swatch-pair" style="background:${t.bg};color:${t.fg}">Aa</span>
            <span>${t.name}</span>
          </button>
        `).join("")}
      </div>

      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span>Live Before / After Compare (drag slider below)</span>
            <strong id="ivThemeLbl">Classic Invert</strong>
          </div>
          <div class="crop-canvas-wrap" style="flex-direction:column">
            <div class="live-preview-placeholder" id="ivPlaceholder">Upload a PDF above to preview all color themes &amp; inversions live!</div>
            <div class="split-compare-wrap" id="ivWrap" style="display:none"><canvas id="ivCv"></canvas></div>
            <input type="range" class="split-compare-range" id="ivSplit" min="0" max="100" value="0" style="display:none" title="Drag to compare Original vs Colored" />
          </div>
          <div class="crop-nav-row" id="ivNavRow" style="display:none">
            <button type="button" class="tool-btn" id="ivPrev">◀ Prev</button>
            <span class="ctrl-label" id="ivPageLbl" style="margin:0;min-width:90px">Page 1 / 1</span>
            <button type="button" class="tool-btn" id="ivNext">Next ▶</button>
          </div>
        </div>

        <aside class="crop-side-panel">
          <div class="crop-margins-grid">
            <div class="field-group" style="margin:0"><label>Background Color</label><input id="ivBg" type="color" value="#000000" class="ctrl-color" style="width:100%;height:34px" /></div>
            <div class="field-group" style="margin:0"><label>Text / Ink Color</label><input id="ivFg" type="color" value="#ffffff" class="ctrl-color" style="width:100%;height:34px" /></div>
          </div>
          <div class="field-group" style="margin:0">
            <label>Color Transform Mode</label>
            <select id="ivMode" class="ctrl-select">
              <option value="invert" selected>Full Negative Invert (All RGB)</option>
              <option value="duotone">Custom Duotone (Any BG + Text Color)</option>
              <option value="luma">Smart Dark Mode (Flip Light/Dark, Keep Hues)</option>
            </select>
          </div>
          <div class="crop-margin-item"><label><span>Hue Shift</span><strong id="ivHueV">0°</strong></label><input id="ivHue" type="range" min="0" max="360" value="0" /></div>
          <div class="crop-margin-item"><label><span>Saturation</span><strong id="ivSatV">100%</strong></label><input id="ivSat" type="range" min="0" max="200" value="100" /></div>
          <div class="crop-margin-item"><label><span>Brightness</span><strong id="ivBrV">0</strong></label><input id="ivBr" type="range" min="-60" max="60" value="0" /></div>
          <div class="crop-margin-item"><label><span>Contrast</span><strong id="ivCtV">0</strong></label><input id="ivCt" type="range" min="-40" max="80" value="0" /></div>
          <div class="crop-margin-item"><label><span>Effect Intensity</span><strong id="ivMixV">100%</strong></label><input id="ivMix" type="range" min="10" max="100" value="100" /></div>
          <div class="crop-margins-grid">
            <div class="crop-margin-item"><label>DPI</label><input id="ivDpi" type="number" min="96" max="300" value="180" /></div>
            <div class="crop-margin-item"><label>Quality %</label><input id="ivQ" type="number" min="50" max="98" value="88" /></div>
          </div>
          <button type="button" class="tool-btn" id="ivReset">↺ Reset Adjustments</button>
        </aside>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="ivStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="ivRunBtn">🎨 Create Color-Inverted PDF</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("ivStatus");

    function hex255(h) {
      const rgb = hexToRgb01(h);
      return [rgb.r * 255, rgb.g * 255, rgb.b * 255];
    }

    function applyColorTransform(srcCv, dstCv) {
      dstCv.width = srcCv.width; dstCv.height = srcCv.height;
      const mode = el("ivMode").value;
      const [brR, brG, brB] = hex255(el("ivBg").value);
      const [frR, frG, frB] = hex255(el("ivFg").value);
      const hue = Number(el("ivHue").value) || 0;
      const sat = (Number(el("ivSat").value) || 100) / 100;
      const bright = Number(el("ivBr").value) || 0;
      const contrast = Number(el("ivCt").value) || 0;
      const mix = Math.max(0.1, Math.min(1, (Number(el("ivMix").value) || 100) / 100));
      const cf = Math.pow((100 + contrast) / 100, 2);

      // Apply Hue & Saturation via fast native canvas filter first when needed
      const dctx = dstCv.getContext("2d");
      dctx.filter = (hue || sat !== 1) ? `hue-rotate(${hue}deg) saturate(${sat})` : "none";
      dctx.drawImage(srcCv, 0, 0);
      dctx.filter = "none";

      const oData = srcCv.getContext("2d").getImageData(0, 0, srcCv.width, srcCv.height).data;
      const idata = dctx.getImageData(0, 0, dstCv.width, dstCv.height);
      const d = idata.data;
      for (let i = 0; i < d.length; i += 4) {
        let r = d[i], g = d[i + 1], b = d[i + 2];
        if (mode === "invert") {
          r = 255 - r; g = 255 - g; b = 255 - b;
        } else if (mode === "duotone") {
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          const ink = 1 - lum; // dark text -> fg color, white page -> bg color
          r = brR + (frR - brR) * ink;
          g = brG + (frG - brG) * ink;
          b = brB + (frB - brB) * ink;
        } else {
          // Smart luma invert: flip luminance while preserving color hue/saturation
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          const l = (mx + mn) / 2;
          const delta = 255 - 2 * l;
          r = r + delta; g = g + delta; b = b + delta;
        }
        r = (r - 128) * cf + 128 + bright;
        g = (g - 128) * cf + 128 + bright;
        b = (b - 128) * cf + 128 + bright;
        d[i] = Math.max(0, Math.min(255, oData[i] * (1 - mix) + r * mix));
        d[i + 1] = Math.max(0, Math.min(255, oData[i + 1] * (1 - mix) + g * mix));
        d[i + 2] = Math.max(0, Math.min(255, oData[i + 2] * (1 - mix) + b * mix));
      }
      dctx.putImageData(idata, 0, 0);
    }

    function drawCompare() {
      el("ivHueV").textContent = el("ivHue").value + "°";
      el("ivSatV").textContent = el("ivSat").value + "%";
      el("ivBrV").textContent = el("ivBr").value;
      el("ivCtV").textContent = el("ivCt").value;
      el("ivMixV").textContent = el("ivMix").value + "%";
      if (!jsDoc) return;

      const tmp = document.createElement("canvas");
      applyColorTransform(origCv, tmp);
      const cv = el("ivCv");
      cv.width = origCv.width; cv.height = origCv.height;
      const cc = cv.getContext("2d");
      cc.drawImage(tmp, 0, 0);
      const splitX = Math.round((Number(el("ivSplit").value) / 100) * cv.width);
      if (splitX > 0) {
        cc.save();
        cc.beginPath(); cc.rect(0, 0, splitX, cv.height); cc.clip();
        cc.drawImage(origCv, 0, 0);
        cc.restore();
      }
      if (splitX > 2 && splitX < cv.width - 2) {
        cc.strokeStyle = "#2563eb"; cc.lineWidth = 2;
        cc.beginPath(); cc.moveTo(splitX, 0); cc.lineTo(splitX, cv.height); cc.stroke();
      }
    }

    async function loadPage(p) {
      if (!jsDoc) return;
      curPage = Math.max(1, Math.min(pageCount, p));
      await renderPdfPage(jsDoc, curPage, 0.85, origCv);
      el("ivPlaceholder").style.display = "none";
      el("ivWrap").style.display = "inline-block";
      el("ivSplit").style.display = "block";
      el("ivNavRow").style.display = "flex";
      el("ivPageLbl").textContent = `Page ${curPage} / ${pageCount}`;
      drawCompare();
    }

    ctx.body.querySelectorAll("[data-iv-theme]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = THEMES.find((x) => x.id === btn.dataset.ivTheme);
        if (!t) return;
        activeTheme = t.id;
        ctx.body.querySelectorAll("[data-iv-theme]").forEach((b) => b.classList.toggle("active", b === btn));
        el("ivBg").value = t.bg;
        el("ivFg").value = t.fg;
        el("ivMode").value = t.mode;
        el("ivThemeLbl").textContent = t.name;
        drawCompare();
      });
    });

    ["ivBg", "ivFg", "ivMode"].forEach((id) => {
      el(id).addEventListener("input", () => {
        if (id !== "ivMode") {
          el("ivMode").value = "duotone";
          el("ivThemeLbl").textContent = "Custom Color";
        }
        drawCompare();
      });
      el(id).addEventListener("change", drawCompare);
    });
    ["ivHue", "ivSat", "ivBr", "ivCt", "ivMix", "ivSplit"].forEach((id) => el(id).addEventListener("input", drawCompare));
    el("ivReset").addEventListener("click", () => {
      el("ivHue").value = 0; el("ivSat").value = 100; el("ivBr").value = 0; el("ivCt").value = 0; el("ivMix").value = 100; el("ivSplit").value = 0;
      drawCompare();
    });
    el("ivPrev").addEventListener("click", () => loadPage(curPage - 1));
    el("ivNext").addEventListener("click", () => loadPage(curPage + 1));

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      if (!files.length) { jsDoc = null; el("ivWrap").style.display = "none"; el("ivSplit").style.display = "none"; el("ivNavRow").style.display = "none"; el("ivPlaceholder").style.display = "block"; return; }
      try {
        currentFile = files[0];
        pdfBytes = await readBytes(currentFile);
        jsDoc = await openPdfJs(pdfBytes);
        pageCount = jsDoc.numPages;
        await loadPage(1);
        setStatus(statusEl, `Loaded ${pageCount} page(s). Pick any color theme or customize BG/Text color live!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("ivRunBtn").addEventListener("click", async () => {
      if (!pdfBytes || !jsDoc) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      try {
        const dpi = Math.max(96, Math.min(300, Number(el("ivDpi").value) || 180));
        const qual = Math.max(0.5, Math.min(0.98, (Number(el("ivQ").value) || 88) / 100));
        const scale = dpi / 72;
        const { PDFDocument } = ensurePdfLib();
        const dst = await PDFDocument.create();
        for (let i = 1; i <= pageCount; i++) {
          setStatus(statusEl, `Applying color theme to page ${i} / ${pageCount}...`);
          const sc = document.createElement("canvas");
          const dc = document.createElement("canvas");
          await renderPdfPage(jsDoc, i, scale, sc);
          applyColorTransform(sc, dc);
          const blob = await new Promise((res) => dc.toBlob(res, "image/jpeg", qual));
          const img = await dst.embedJpg(new Uint8Array(await blob.arrayBuffer()));
          const vp1 = (await jsDoc.getPage(i)).getViewport({ scale: 1 });
          const pg = dst.addPage([vp1.width, vp1.height]);
          pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        }
        const out = await dst.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(currentFile.name)}-${activeTheme}.pdf`);
        setStatus(statusEl, `Color PDF ready (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* =====================================================================
     5n. REPAIR PDF STUDIO (Live Diagnostics + Structural/Visual Recovery)
     ===================================================================== */
  function mountRepairPdf(tool, ctx) {
    let currentFile = null, pdfBytes = null, jsDoc = null, pageCount = 0;

    ctx.body.innerHTML = `
      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span>Live Diagnostic Health Report</span>
            <strong id="rxHealth">—</strong>
          </div>
          <div class="diag-list" id="rxDiag">
            <div class="live-preview-placeholder">Upload a PDF above to run a full local health diagnostic.</div>
          </div>
          <div style="margin-top:10px;display:flex;justify-content:center">
            <canvas id="rxCv" style="max-width:220px;display:none;border:1px solid var(--border);border-radius:6px;background:#fff"></canvas>
          </div>
          <div class="diag-log" id="rxLog" hidden></div>
        </div>

        <aside class="crop-side-panel">
          <div class="field-group" style="margin:0">
            <label>Repair Strategy</label>
            <select id="rxMode" class="ctrl-select">
              <option value="smart" selected>Smart Rebuild (Lossless — fixes xref &amp; tables)</option>
              <option value="clean">Deep Clean (Rebuild + Strip Broken Annots)</option>
              <option value="visual">Visual Recovery (Rasterize Damaged Pages)</option>
            </select>
          </div>
          <div class="field-group" id="rxDpiWrap" hidden style="margin:0">
            <label>Recovery DPI</label>
            <select id="rxDpi" class="ctrl-select">
              <option value="150">150 DPI (Standard / Fast)</option>
              <option value="200" selected>200 DPI (Sharp / Recommended)</option>
              <option value="300">300 DPI (High Resolution)</option>
            </select>
          </div>
          <label class="crop-check-row"><input type="checkbox" id="rxFixMeta" checked /><span>Fix missing / corrupt metadata fields</span></label>
          <div class="sum-ai-note" style="margin:0">
            <strong>How it works:</strong> Runs completely in your browser. If lossless structural rebuild fails on a heavily damaged PDF, it automatically falls back to visual page recovery.
          </div>
        </aside>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="rxStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="rxRunBtn">🛠️ Repair &amp; Create PDF</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("rxStatus");
    const logEl = el("rxLog");

    function addLog(msg) {
      logEl.hidden = false;
      logEl.textContent += (logEl.textContent ? "\n" : "") + msg;
      logEl.scrollTop = logEl.scrollHeight;
    }

    el("rxMode").addEventListener("change", () => {
      el("rxDpiWrap").hidden = el("rxMode").value !== "visual";
    });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      logEl.textContent = ""; logEl.hidden = true;
      el("rxCv").style.display = "none";
      if (!files.length) { pdfBytes = null; jsDoc = null; el("rxDiag").innerHTML = `<div class="live-preview-placeholder">Upload a PDF above to run a full local health diagnostic.</div>`; return; }
      currentFile = files[0];
      pdfBytes = await readBytes(currentFile);
      const checks = [];
      let headerStr = "";
      try { headerStr = new TextDecoder("latin1").decode(pdfBytes.slice(0, 12)); } catch (_) {}
      const hasHeader = /^%PDF-\d\.\d/.test(headerStr);
      checks.push(["PDF Header", hasHeader ? headerStr.match(/%PDF-\d\.\d/)[0] : "Missing/Offset", hasHeader ? "ok" : "warn"]);

      let libOk = false, formFields = 0, annotCnt = 0;
      try {
        const { PDFDocument, PDFName } = ensurePdfLib();
        const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        pageCount = doc.getPageCount();
        libOk = true;
        try { formFields = doc.getForm().getFields().length; } catch (_) {}
        doc.getPages().forEach((pg) => {
          try { const a = pg.node.lookupMaybe(PDFName.of("Annots")); if (a && typeof a.size === "function") annotCnt += a.size(); } catch (_) {}
        });
        checks.push(["Structure Parse (pdf-lib)", `Valid (${pageCount} pages)`, "ok"]);
        checks.push(["Metadata", doc.getTitle() ? `Title: ${doc.getTitle().slice(0, 24)}` : "Empty / No Title", doc.getTitle() ? "ok" : "warn"]);
        checks.push(["Forms / Annotations", `${formFields} fields • ${annotCnt} annots`, "ok"]);
      } catch (err) {
        checks.push(["Structure Parse (pdf-lib)", "Damaged — Recovery Recommended", "bad"]);
      }

      let renderOk = false;
      try {
        jsDoc = await openPdfJs(pdfBytes);
        pageCount = jsDoc.numPages;
        await renderPdfPage(jsDoc, 1, 0.35, el("rxCv"));
        el("rxCv").style.display = "block";
        renderOk = true;
        checks.push(["Visual Render (pdf.js)", `OK (${jsDoc.numPages} pages readable)`, "ok"]);
      } catch (err) {
        jsDoc = null;
        checks.push(["Visual Render (pdf.js)", "Failed to render page 1", "bad"]);
      }
      checks.push(["File Size", fmtSize(pdfBytes.length), pdfBytes.length > 0 ? "ok" : "bad"]);

      el("rxDiag").innerHTML = checks.map(([lbl, val, cls]) => `<div class="diag-row"><strong>${esc(lbl)}</strong><span class="diag-${cls}">${esc(val)}</span></div>`).join("");
      el("rxHealth").textContent = (libOk && renderOk && hasHeader) ? "Healthy (Can Rebuild)" : renderOk ? "Needs Repair (Recoverable)" : "Severely Damaged";
      setStatus(statusEl, "Diagnostic complete! Choose a Repair Strategy and click Repair.", renderOk ? "success" : "error");
    });

    el("rxRunBtn").addEventListener("click", async () => {
      if (!pdfBytes) { setStatus(statusEl, "Upload a PDF file first.", "error"); return; }
      logEl.textContent = ""; logEl.hidden = false;
      const mode = el("rxMode").value;
      const fixMeta = el("rxFixMeta").checked;
      const { PDFDocument, PDFName } = ensurePdfLib();
      let out = null;

      try {
        if (mode !== "visual") {
          try {
            addLog("• Loading PDF structure (ignoreEncryption: true)...");
            const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
            const dst = await PDFDocument.create();
            addLog(`• Rebuilding ${src.getPageCount()} page(s) into fresh xref table...`);
            const copied = await dst.copyPages(src, src.getPageIndices());
            copied.forEach((p) => {
              if (mode === "clean") { try { p.node.delete(PDFName.of("Annots")); } catch (_) {} }
              dst.addPage(p);
            });
            if (fixMeta) {
              dst.setTitle(src.getTitle() || baseName(currentFile.name));
              dst.setProducer("PDFFoxTools Repair Studio");
              dst.setModificationDate(new Date());
            }
            out = await dst.save({ useObjectStreams: true });
            addLog(`✓ Lossless rebuild complete: ${fmtSize(out.length)}`);
          } catch (e1) {
            addLog(`! Structural rebuild failed (${e1.message}). Switching to Visual Recovery...`);
          }
        }
        if (!out) {
          if (!jsDoc) jsDoc = await openPdfJs(pdfBytes);
          const dpi = Number(el("rxDpi").value) || 200;
          const scale = dpi / 72;
          const dst = await PDFDocument.create();
          for (let i = 1; i <= jsDoc.numPages; i++) {
            addLog(`• Visually recovering page ${i} / ${jsDoc.numPages} (${dpi} DPI)...`);
            const c = document.createElement("canvas");
            await renderPdfPage(jsDoc, i, scale, c);
            const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
            const img = await dst.embedJpg(new Uint8Array(await blob.arrayBuffer()));
            const vp1 = (await jsDoc.getPage(i)).getViewport({ scale: 1 });
            const pg = dst.addPage([vp1.width, vp1.height]);
            pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
          }
          if (fixMeta) {
            dst.setTitle(baseName(currentFile.name));
            dst.setProducer("PDFFoxTools Visual Recovery");
            dst.setModificationDate(new Date());
          }
          out = await dst.save({ useObjectStreams: true });
          addLog(`✓ Visual recovery complete: ${fmtSize(out.length)}`);
        }
        downloadBytes(out, `${baseName(currentFile.name)}-repaired.pdf`);
        setStatus(statusEl, `Repaired PDF ready (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) {
        addLog(`✗ Repair failed: ${err.message}`);
        setStatus(statusEl, err.message || "Could not repair this PDF.", "error");
      }
    });
  }

  /* =====================================================================
     6. WATERMARK / PAGE NUMBERS / HEADER & FOOTER
     ===================================================================== */
  function mountOverlayTextTool(tool, ctx) {
    let html = "";
    if (tool.id === "add-watermark") {
      html = `
        <div class="form-grid">
          <div class="field-group"><label>Watermark Text</label><input id="wmText" class="ctrl-input" value="CONFIDENTIAL" /></div>
          <div class="field-group"><label>Font Size: <strong id="wmSizeV">44</strong> pt</label><input id="wmSize" type="range" value="44" min="14" max="120" /></div>
          <div class="field-group"><label>Rotation: <strong id="wmAngV">35</strong>°</label><input id="wmAng" type="range" value="35" min="-90" max="90" /></div>
          <div class="field-group"><label>Opacity: <strong id="wmOpV">25</strong>%</label><input id="wmOp" type="range" min="5" max="100" value="25" /></div>
          <div class="field-group"><label>Color</label><input id="wmCol" type="color" value="#dc2626" class="ctrl-color" style="width:100%;height:34px" /></div>
          <div class="field-group"><label>Pattern</label><select id="wmMode" class="ctrl-select"><option value="single" selected>Single (Drag Anywhere)</option><option value="tile">Repeated Diagonal Grid</option></select></div>
        </div>
        <div class="studio-toolbar" style="margin-bottom:8px">
          <button type="button" class="tool-btn" data-wm-pos="0.5,0.5">Center</button>
          <button type="button" class="tool-btn" data-wm-pos="0.5,0.18">Top</button>
          <button type="button" class="tool-btn" data-wm-pos="0.5,0.82">Bottom</button>
        </div>`;
    } else if (tool.id === "add-page-numbers") {
      html = `
        <div class="form-grid">
          <div class="field-group"><label>Position</label><select id="pnPos" class="ctrl-select"><option value="bottom-center">Bottom Center</option><option value="bottom-right">Bottom Right</option><option value="bottom-left">Bottom Left</option><option value="top-center">Top Center</option><option value="top-right">Top Right</option><option value="top-left">Top Left</option></select></div>
          <div class="field-group"><label>Format</label><select id="pnFmt" class="ctrl-select"><option value="num">1, 2, 3...</option><option value="pageof">Page 1 of N</option><option value="slash">1 / N</option></select></div>
          <div class="field-group"><label>Start Number</label><input id="pnStart" type="number" value="1" min="1" class="ctrl-input" /></div>
          <div class="field-group"><label>Font Size</label><input id="pnSize" type="number" value="12" min="8" max="28" class="ctrl-input" /></div>
          <div class="field-group"><label>Color</label><input id="pnCol" type="color" value="#1e293b" class="ctrl-color" style="width:100%;height:34px" /></div>
        </div>`;
    } else {
      html = `
        <div class="form-grid">
          <div class="field-group"><label>Header Left</label><input id="hfHL" class="ctrl-input" placeholder="Company Name" value="PDFFoxTools" /></div>
          <div class="field-group"><label>Header Right</label><input id="hfHR" class="ctrl-input" placeholder="Date / Doc ID" /></div>
          <div class="field-group"><label>Footer Left</label><input id="hfFL" class="ctrl-input" placeholder="Confidential" /></div>
          <div class="field-group"><label>Footer Center</label><input id="hfFC" class="ctrl-input" placeholder="Created with PDFFoxTools" /></div>
          <div class="field-group"><label>Font Size</label><input id="hfSize" type="number" value="10" min="7" max="20" class="ctrl-input" /></div>
          <div class="field-group"><label>Text Color</label><input id="hfCol" type="color" value="#334155" class="ctrl-color" style="width:100%;height:34px" /></div>
        </div>
        <label class="ctrl-label" style="margin-bottom:8px"><input type="checkbox" id="hfLines" /> Add Header &amp; Footer Divider Lines</label>`;
    }
    ctx.body.innerHTML = `
      ${html}
      <div class="studio-controls-row" style="margin-top:6px">
        <span class="studio-subtitle">${tool.id === "add-watermark" ? "Live Preview — Drag or click on the PDF page to move watermark!" : "Live Preview updates instantly as you type or adjust options."}</span>
        <div class="studio-controls-right">
          <button type="button" class="tool-btn" id="ovPrevBtn">◀ Prev</button>
          <span class="ctrl-label" id="ovPageLbl">Page 1 / 1</span>
          <button type="button" class="tool-btn" id="ovNextBtn">Next ▶</button>
        </div>
      </div>
      <div class="canvas-stage">
        <div class="canvas-empty-msg" id="ovEmpty">Upload a PDF above to see a live interactive preview.</div>
        <div class="editor-canvas-stack" id="ovStack" style="display:none;max-width:100%">
          <canvas id="ovPdfC"></canvas>
          <canvas id="ovTopC" class="overlay-canvas" style="cursor:${tool.id === "add-watermark" ? "grab" : "default"}"></canvas>
        </div>
      </div>
      <div class="studio-footer"><div class="studio-status" id="ovStatus">Choose a PDF file above.</div><button type="button" class="btn-primary-green" id="ovBtn">⚙️ Apply &amp; Create PDF</button></div>
    `;
    const statusEl = ctx.body.querySelector("#ovStatus");
    const pdfC = ctx.body.querySelector("#ovPdfC");
    const topC = ctx.body.querySelector("#ovTopC");
    const topCtx = topC.getContext("2d");
    let file = null, jsDoc = null, pageNum = 1, total = 1, wmNx = 0.5, wmNy = 0.5, vp1Pt = { width: 595, height: 842 };

    function fmtNumLabel(idx) {
      const fmt = ctx.body.querySelector("#pnFmt")?.value || "num";
      const start = Math.max(1, Number(ctx.body.querySelector("#pnStart")?.value) || 1);
      const n = start + idx;
      const tot = start + total - 1;
      if (fmt === "pageof") return `Page ${n} of ${tot}`;
      if (fmt === "slash") return `${n} / ${tot}`;
      return `${n}`;
    }

    function drawLiveOverlay() {
      if (!jsDoc) return;
      topCtx.clearRect(0, 0, topC.width, topC.height);
      const sx = topC.width / vp1Pt.width;
      if (tool.id === "add-watermark") {
        const text = ctx.body.querySelector("#wmText").value || "WATERMARK";
        const sz = Number(ctx.body.querySelector("#wmSize").value) || 44;
        const ang = Number(ctx.body.querySelector("#wmAng").value) || 35;
        const op = Math.max(0.05, Math.min(1, (Number(ctx.body.querySelector("#wmOp").value) || 25) / 100));
        const col = ctx.body.querySelector("#wmCol").value || "#dc2626";
        const mode = ctx.body.querySelector("#wmMode").value;
        ctx.body.querySelector("#wmSizeV").textContent = sz;
        ctx.body.querySelector("#wmAngV").textContent = ang;
        ctx.body.querySelector("#wmOpV").textContent = Math.round(op * 100);
        topCtx.save();
        topCtx.globalAlpha = op;
        topCtx.fillStyle = col;
        topCtx.font = `700 ${Math.round(sz * sx)}px Arial, sans-serif`;
        topCtx.textAlign = "center";
        topCtx.textBaseline = "middle";
        if (mode === "tile") {
          const stepX = Math.max(140, topC.width * 0.42);
          const stepY = Math.max(120, topC.height * 0.25);
          for (let y = stepY * 0.5; y < topC.height; y += stepY) {
            for (let x = stepX * 0.4; x < topC.width; x += stepX) {
              topCtx.save(); topCtx.translate(x, y); topCtx.rotate((-ang * Math.PI) / 180); topCtx.fillText(text, 0, 0); topCtx.restore();
            }
          }
        } else {
          topCtx.translate(wmNx * topC.width, wmNy * topC.height);
          topCtx.rotate((-ang * Math.PI) / 180);
          topCtx.fillText(text, 0, 0);
        }
        topCtx.restore();
      } else if (tool.id === "add-page-numbers") {
        const pos = ctx.body.querySelector("#pnPos").value;
        const sz = Number(ctx.body.querySelector("#pnSize").value) || 12;
        const col = ctx.body.querySelector("#pnCol").value || "#1e293b";
        const label = fmtNumLabel(pageNum - 1);
        topCtx.save();
        topCtx.fillStyle = col;
        topCtx.font = `700 ${Math.round(sz * sx)}px Arial, sans-serif`;
        topCtx.textBaseline = "middle";
        const pad = 28 * sx;
        const y = pos.startsWith("top") ? 24 * sx : topC.height - 20 * sx;
        topCtx.textAlign = pos.endsWith("left") ? "left" : pos.endsWith("right") ? "right" : "center";
        const x = pos.endsWith("left") ? pad : pos.endsWith("right") ? topC.width - pad : topC.width / 2;
        topCtx.fillText(label, x, y);
        topCtx.restore();
      } else {
        const sz = Number(ctx.body.querySelector("#hfSize").value) || 10;
        const col = ctx.body.querySelector("#hfCol").value || "#334155";
        const hl = ctx.body.querySelector("#hfHL").value;
        const hr = ctx.body.querySelector("#hfHR").value;
        const fl = ctx.body.querySelector("#hfFL").value;
        const fc = ctx.body.querySelector("#hfFC").value;
        const lines = !!ctx.body.querySelector("#hfLines")?.checked;
        topCtx.save();
        topCtx.fillStyle = col;
        topCtx.strokeStyle = col;
        topCtx.font = `700 ${Math.round(sz * sx)}px Arial, sans-serif`;
        topCtx.textBaseline = "middle";
        const pad = 28 * sx;
        if (hl) { topCtx.textAlign = "left"; topCtx.fillText(hl, pad, 20 * sx); }
        if (hr) { topCtx.textAlign = "right"; topCtx.fillText(hr, topC.width - pad, 20 * sx); }
        if (fl) { topCtx.textAlign = "left"; topCtx.fillText(fl, pad, topC.height - 18 * sx); }
        if (fc) { topCtx.textAlign = "center"; topCtx.fillText(fc, topC.width / 2, topC.height - 18 * sx); }
        if (lines) {
          topCtx.lineWidth = 1;
          topCtx.beginPath(); topCtx.moveTo(pad, 34 * sx); topCtx.lineTo(topC.width - pad, 34 * sx); topCtx.stroke();
          topCtx.beginPath(); topCtx.moveTo(pad, topC.height - 32 * sx); topCtx.lineTo(topC.width - pad, topC.height - 32 * sx); topCtx.stroke();
        }
        topCtx.restore();
      }
    }

    async function showOvPage(n) {
      if (!jsDoc) return;
      pageNum = Math.max(1, Math.min(total, n));
      await renderPdfPage(jsDoc, pageNum, 1.0, pdfC);
      const vp = (await jsDoc.getPage(pageNum)).getViewport({ scale: 1 });
      vp1Pt = { width: vp.width, height: vp.height };
      topC.width = pdfC.width;
      topC.height = pdfC.height;
      ctx.body.querySelector("#ovPageLbl").textContent = `Page ${pageNum} / ${total}`;
      drawLiveOverlay();
    }

    if (tool.id === "add-watermark") {
      let dragging = false;
      const moveAt = (e) => {
        const r = topC.getBoundingClientRect();
        wmNx = Math.max(0.05, Math.min(0.95, (e.clientX - r.left) / r.width));
        wmNy = Math.max(0.05, Math.min(0.95, (e.clientY - r.top) / r.height));
        drawLiveOverlay();
      };
      topC.addEventListener("pointerdown", (e) => { if (!jsDoc || ctx.body.querySelector("#wmMode").value === "tile") return; dragging = true; topC.setPointerCapture(e.pointerId); moveAt(e); });
      topC.addEventListener("pointermove", (e) => { if (dragging) moveAt(e); });
      topC.addEventListener("pointerup", () => { dragging = false; });
      ctx.body.querySelectorAll("[data-wm-pos]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const [x, y] = btn.dataset.wmPos.split(",").map(Number);
          wmNx = x; wmNy = y;
          drawLiveOverlay();
        });
      });
    }

    ctx.body.querySelectorAll("input, select").forEach((el) => {
      el.addEventListener("input", drawLiveOverlay);
      el.addEventListener("change", drawLiveOverlay);
    });
    ctx.body.querySelector("#ovPrevBtn").addEventListener("click", () => showOvPage(pageNum - 1));
    ctx.body.querySelector("#ovNextBtn").addEventListener("click", () => showOvPage(pageNum + 1));

    wireFilePicker(tool, ctx, async (files) => {
      file = files[0] || null;
      if (!file) {
        jsDoc = null;
        ctx.body.querySelector("#ovEmpty").style.display = "flex";
        ctx.body.querySelector("#ovStack").style.display = "none";
        setStatus(statusEl, "Choose a PDF file above.");
        return;
      }
      try {
        jsDoc = await openPdfJs(await readBytes(file));
        total = jsDoc.numPages;
        ctx.body.querySelector("#ovEmpty").style.display = "none";
        ctx.body.querySelector("#ovStack").style.display = "inline-block";
        await showOvPage(1);
        setStatus(statusEl, `Ready: ${file.name} (${total} page(s))`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not open PDF.", "error");
      }
    });

    ctx.body.querySelector("#ovBtn").addEventListener("click", async () => {
      if (!file) { setStatus(statusEl, "Choose a PDF file first.", "error"); return; }
      try {
        const { PDFDocument, StandardFonts, rgb, degrees } = ensurePdfLib();
        const doc = await PDFDocument.load(await readBytes(file), { ignoreEncryption: true });
        const font = await doc.embedFont(StandardFonts.HelveticaBold);
        const pages = doc.getPages();

        pages.forEach((pg, i) => {
          const { width, height } = pg.getSize();
          if (tool.id === "add-watermark") {
            const text = ctx.body.querySelector("#wmText").value || "WATERMARK";
            const sz = Number(ctx.body.querySelector("#wmSize").value) || 44;
            const ang = Number(ctx.body.querySelector("#wmAng").value) || 35;
            const op = Math.max(0.05, Math.min(1, (Number(ctx.body.querySelector("#wmOp").value) || 25) / 100));
            const c = hexToRgb01(ctx.body.querySelector("#wmCol").value);
            const mode = ctx.body.querySelector("#wmMode").value;
            const drawAt = (cx, cy) => {
              const tw = font.widthOfTextAtSize(text, sz);
              const rad = (ang * Math.PI) / 180;
              pg.drawText(text, {
                x: cx - (tw / 2) * Math.cos(rad) + (sz / 3) * Math.sin(rad),
                y: cy - (tw / 2) * Math.sin(rad) - (sz / 3) * Math.cos(rad),
                size: sz, font, color: rgb(c.r, c.g, c.b), opacity: op, rotate: degrees(ang)
              });
            };
            if (mode === "tile") {
              const stepX = Math.max(180, width * 0.42);
              const stepY = Math.max(150, height * 0.25);
              for (let y = stepY * 0.5; y < height; y += stepY) {
                for (let x = stepX * 0.4; x < width; x += stepX) drawAt(x, y);
              }
            } else {
              drawAt(wmNx * width, height - wmNy * height);
            }
          } else if (tool.id === "add-page-numbers") {
            const pos = ctx.body.querySelector("#pnPos").value;
            const sz = Number(ctx.body.querySelector("#pnSize").value) || 12;
            const c = hexToRgb01(ctx.body.querySelector("#pnCol").value);
            const label = fmtNumLabel(i);
            const tw = font.widthOfTextAtSize(label, sz);
            const y = pos.startsWith("top") ? height - 26 : 18;
            const x = pos.endsWith("left") ? 28 : pos.endsWith("right") ? width - tw - 28 : (width - tw) / 2;
            pg.drawText(label, { x, y, size: sz, font, color: rgb(c.r, c.g, c.b) });
          } else {
            const sz = Number(ctx.body.querySelector("#hfSize").value) || 10;
            const c = hexToRgb01(ctx.body.querySelector("#hfCol").value);
            const colRgb = rgb(c.r, c.g, c.b);
            const hl = ctx.body.querySelector("#hfHL").value;
            const hr = ctx.body.querySelector("#hfHR").value;
            const fl = ctx.body.querySelector("#hfFL").value;
            const fc = ctx.body.querySelector("#hfFC").value;
            const lines = !!ctx.body.querySelector("#hfLines")?.checked;
            if (hl) pg.drawText(hl, { x: 28, y: height - 24, size: sz, font, color: colRgb });
            if (hr) { const tw = font.widthOfTextAtSize(hr, sz); pg.drawText(hr, { x: width - tw - 28, y: height - 24, size: sz, font, color: colRgb }); }
            if (fl) pg.drawText(fl, { x: 28, y: 18, size: sz, font, color: colRgb });
            if (fc) { const tw = font.widthOfTextAtSize(fc, sz); pg.drawText(fc, { x: (width - tw) / 2, y: 18, size: sz, font, color: colRgb }); }
            if (lines) {
              pg.drawLine({ start: { x: 28, y: height - 34 }, end: { x: width - 28, y: height - 34 }, thickness: 0.7, color: colRgb });
              pg.drawLine({ start: { x: 28, y: 32 }, end: { x: width - 28, y: 32 }, thickness: 0.7, color: colRgb });
            }
          }
        });

        const out = await doc.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(file.name)}-${tool.id}.pdf`);
        setStatus(statusEl, `Done! Saved (${fmtSize(out.length)}).`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });
  }

  /* =====================================================================
     7. RASTER PDF TOOLS (Compress / Grayscale / Invert / Protect & Seal)
     With high-DPI defaults, Vector-Safe lossless compress & manual sliders!
     ===================================================================== */
  function mountRasterPdf(tool, ctx) {
    const isCompress = tool.id === "compress-pdf" || tool.id === "web-optimize-pdf";
    const isSeal = tool.id === "protect-pdf";
    ctx.body.innerHTML = `
      <div class="form-grid">
        ${isCompress ? `
          <div class="field-group">
            <label>Compression Mode</label>
            <select id="rpPreset" class="ctrl-select">
              <option value="smart">Smart Vector-Safe (Sharpest Text, Zero Blur)</option>
              <option value="print">Print Quality (200 DPI, 90% Quality)</option>
              <option value="balanced" selected>High-Quality Balanced (150 DPI, 85% Quality)</option>
              <option value="small">Compact Size (120 DPI, 72% Quality)</option>
              <option value="custom">Custom Manual Settings (Sliders Below)</option>
            </select>
          </div>
          <div class="field-group">
            <label>Color Mode</label>
            <select id="rpColor" class="ctrl-select">
              <option value="color" selected>Keep Original Color</option>
              <option value="gray">Grayscale (Smaller Size)</option>
            </select>
          </div>
          <div class="field-group">
            <label>Target Max Size (KB, optional)</label>
            <input id="rpTargetKb" type="number" min="20" max="50000" placeholder="Auto (leave blank)" class="ctrl-input" />
          </div>` : ""}
        ${isSeal ? `
          <div class="field-group">
            <label>Seal Label (optional)</label>
            <input id="rpSeal" class="ctrl-input" value="PROTECTED — DO NOT EDIT" />
          </div>` : ""}
        <div class="field-group">
          <label>Resolution: <strong id="rpDpiVal">${isCompress ? "150" : "180"}</strong> DPI</label>
          <input id="rpDpi" type="range" min="72" max="300" step="6" value="${isCompress ? "150" : "180"}" />
        </div>
        <div class="field-group">
          <label>Image Quality: <strong id="rpQualVal">${isCompress ? "85" : "92"}</strong>%</label>
          <input id="rpQual" type="range" min="35" max="98" step="1" value="${isCompress ? "85" : "92"}" />
        </div>
      </div>
      ${isCompress ? `<p class="studio-subtitle" style="margin-bottom:10px">Tip: Use <strong>Smart Vector-Safe</strong> for text/office PDFs (zero blur!). For scanned or photo-heavy PDFs, use <strong>High-Quality Balanced (150 DPI / 85%)</strong> or tune the sliders manually.</p>` : ""}
      ${isSeal ? `<p class="studio-subtitle" style="margin-bottom:10px">Note: Pages are flattened into crisp read-only images (default 180 DPI / 92%) with an optional seal so text/forms cannot be edited casually in browser. For AES password encryption, use a desktop tool like Adobe/LibreOffice.</p>` : ""}
      ${livePreviewMarkup("rpPrev", "Upload a PDF above to preview page 1 here.")}
      <div class="studio-footer">
        <div class="studio-status" id="rpStatus">Select a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="rpBtn">⚙️ ${isCompress ? "Compress PDF" : "Process PDF"}</button>
      </div>
    `;
    const statusEl = ctx.body.querySelector("#rpStatus");
    const presetEl = ctx.body.querySelector("#rpPreset");
    const dpiEl = ctx.body.querySelector("#rpDpi");
    const qualEl = ctx.body.querySelector("#rpQual");
    const dpiValEl = ctx.body.querySelector("#rpDpiVal");
    const qualValEl = ctx.body.querySelector("#rpQualVal");

    function syncPresetToSliders() {
      if (!presetEl) return;
      const v = presetEl.value;
      if (v === "print") { dpiEl.value = 200; qualEl.value = 90; }
      else if (v === "balanced") { dpiEl.value = 150; qualEl.value = 85; }
      else if (v === "small") { dpiEl.value = 120; qualEl.value = 72; }
      dpiValEl.textContent = dpiEl.value;
      qualValEl.textContent = qualEl.value;
    }

    if (presetEl) presetEl.addEventListener("change", syncPresetToSliders);
    dpiEl.addEventListener("input", () => {
      dpiValEl.textContent = dpiEl.value;
      if (presetEl) presetEl.value = "custom";
    });
    qualEl.addEventListener("input", () => {
      qualValEl.textContent = qualEl.value;
      if (presetEl) presetEl.value = "custom";
    });

    let file = null, rpBaseCanvas = null;
    async function renderRpLivePreview() {
      const ph = ctx.body.querySelector("#rpPrevPlaceholder");
      const cv = ctx.body.querySelector("#rpPrevCanvas");
      if (!cv || !ph) return;
      if (!rpBaseCanvas) { cv.style.display = "none"; ph.style.display = "block"; return; }
      cv.width = rpBaseCanvas.width; cv.height = rpBaseCanvas.height;
      const cc = cv.getContext("2d");
      cc.drawImage(rpBaseCanvas, 0, 0);
      const makeGray = tool.id === "grayscale-pdf" || ctx.body.querySelector("#rpColor")?.value === "gray";
      const makeInv = tool.id === "invert-pdf-colors";
      if (makeGray || makeInv) {
        const idata = cc.getImageData(0, 0, cv.width, cv.height);
        const d = idata.data;
        for (let p = 0; p < d.length; p += 4) {
          if (makeInv) { d[p] = 255 - d[p]; d[p + 1] = 255 - d[p + 1]; d[p + 2] = 255 - d[p + 2]; }
          else { const g = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]; d[p] = d[p + 1] = d[p + 2] = g; }
        }
        cc.putImageData(idata, 0, 0);
      }
      const sealTxt = isSeal ? (ctx.body.querySelector("#rpSeal")?.value || "").trim() : "";
      if (sealTxt) {
        cc.save();
        cc.globalAlpha = 0.25;
        cc.fillStyle = "#b91c1c";
        cc.font = `bold ${Math.round(cv.width * 0.045)}px Arial`;
        cc.translate(cv.width / 2, cv.height / 2);
        cc.rotate(-0.45);
        cc.textAlign = "center";
        cc.fillText(sealTxt, 0, 0);
        cc.restore();
      }
      ph.style.display = "none";
      cv.style.display = "inline-block";
    }
    ctx.body.querySelector("#rpColor")?.addEventListener("change", renderRpLivePreview);
    ctx.body.querySelector("#rpSeal")?.addEventListener("input", renderRpLivePreview);

    wireFilePicker(tool, ctx, async (files) => {
      file = files[0] || null;
      setStatus(statusEl, file ? `Ready: ${file.name} (${fmtSize(file.size)})` : "Select a PDF file above.");
      if (!file) { rpBaseCanvas = null; renderRpLivePreview(); return; }
      try {
        const jsDoc = await openPdfJs(await readBytes(file));
        rpBaseCanvas = document.createElement("canvas");
        await renderPdfPage(jsDoc, 1, 0.8, rpBaseCanvas);
        renderRpLivePreview();
      } catch (_) {
        rpBaseCanvas = null;
        renderRpLivePreview();
      }
    });

    async function renderRasterDoc(jsDoc, dpi, quality, makeGray, sealTxt, modeId) {
      const { PDFDocument } = ensurePdfLib();
      const outDoc = await PDFDocument.create();
      const scale = Math.max(1, Math.min(4.2, dpi / 72));
      for (let i = 1; i <= jsDoc.numPages; i++) {
        setStatus(statusEl, `Processing page ${i} / ${jsDoc.numPages} (${dpi} DPI, ${Math.round(quality * 100)}%)...`);
        const c = document.createElement("canvas");
        await renderPdfPage(jsDoc, i, scale, c);
        const cc = c.getContext("2d");

        if (makeGray || modeId === "grayscale-pdf" || modeId === "invert-pdf-colors") {
          const imgData = cc.getImageData(0, 0, c.width, c.height);
          const d = imgData.data;
          for (let p = 0; p < d.length; p += 4) {
            if (modeId === "invert-pdf-colors") {
              d[p] = 255 - d[p];
              d[p + 1] = 255 - d[p + 1];
              d[p + 2] = 255 - d[p + 2];
            } else {
              const g = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
              d[p] = d[p + 1] = d[p + 2] = g;
            }
          }
          cc.putImageData(imgData, 0, 0);
        }

        if (sealTxt) {
          cc.save();
          cc.globalAlpha = 0.22;
          cc.fillStyle = "#b91c1c";
          cc.font = `bold ${Math.round(c.width * 0.045)}px Arial`;
          cc.translate(c.width / 2, c.height / 2);
          cc.rotate(-0.45);
          cc.textAlign = "center";
          cc.fillText(sealTxt, 0, 0);
          cc.restore();
        }

        const jpg = await new Promise((res) => c.toBlob(res, "image/jpeg", quality));
        const jpgBytes = new Uint8Array(await jpg.arrayBuffer());
        const img = await outDoc.embedJpg(jpgBytes);
        const origPage = await jsDoc.getPage(i);
        const vp1 = origPage.getViewport({ scale: 1 });
        const pg = outDoc.addPage([vp1.width, vp1.height]);
        pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      }
      return await outDoc.save({ useObjectStreams: true });
    }

    ctx.body.querySelector("#rpBtn").addEventListener("click", async () => {
      if (!file) { setStatus(statusEl, "Select a PDF file first.", "error"); return; }
      try {
        const bytes = await readBytes(file);
        const { PDFDocument } = ensurePdfLib();
        const mode = presetEl ? presetEl.value : "raster";
        const makeGray = ctx.body.querySelector("#rpColor")?.value === "gray";
        const sealTxt = isSeal ? ctx.body.querySelector("#rpSeal").value.trim() : "";
        let dpi = Number(dpiEl.value) || (isCompress ? 150 : 180);
        let quality = Math.max(0.35, Math.min(0.98, (Number(qualEl.value) || 85) / 100));
        const targetKb = Number(ctx.body.querySelector("#rpTargetKb")?.value) || 0;

        let out;
        if (isCompress && mode === "smart" && !makeGray && !targetKb) {
          setStatus(statusEl, "Optimizing PDF losslessly (keeping vector text 100% sharp)...");
          const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
          const clean = await PDFDocument.create();
          const copied = await clean.copyPages(src, src.getPageIndices());
          copied.forEach((p) => clean.addPage(p));
          out = await clean.save({ useObjectStreams: true });
          const delta = Math.round((1 - out.length / bytes.length) * 100);
          const pick = out.length <= bytes.length ? out : bytes;
          downloadBytes(pick, `${baseName(file.name)}-${tool.id}.pdf`);
          setStatus(statusEl, out.length < bytes.length
            ? `Vector-safe optimized! ${fmtSize(bytes.length)} → ${fmtSize(out.length)} (${delta}% smaller, 100% original sharpness).`
            : `Already well-optimized! Kept crisp original (${fmtSize(bytes.length)}). Try High-Quality Balanced or Grayscale for scanned PDFs.`, "success");
          return;
        }

        const jsDoc = await openPdfJs(bytes);
        if (isCompress && targetKb > 0) {
          const targetBytes = targetKb * 1024;
          const tries = [
            { d: dpi, q: quality },
            { d: Math.min(dpi, 150), q: 0.78 },
            { d: Math.min(dpi, 125), q: 0.65 },
            { d: Math.min(dpi, 100), q: 0.52 },
            { d: 88, q: 0.42 }
          ];
          for (let t = 0; t < tries.length; t++) {
            dpi = tries[t].d;
            quality = tries[t].q;
            out = await renderRasterDoc(jsDoc, dpi, quality, makeGray, sealTxt, tool.id);
            if (out.length <= targetBytes) break;
          }
        } else {
          out = await renderRasterDoc(jsDoc, dpi, quality, makeGray, sealTxt, tool.id);
        }

        // Prevent compress-pdf from silently outputting a bloated file larger than original
        if (isCompress && !makeGray && !targetKb && out.length > bytes.length) {
          downloadBytes(bytes, `${baseName(file.name)}-original-sharp.pdf`);
          setStatus(statusEl, `Notice: Re-encoding at ${dpi} DPI/${Math.round(quality * 100)}% made it larger (${fmtSize(out.length)} vs ${fmtSize(bytes.length)}). Returned crisp original instead! Use Smart Vector-Safe or lower DPI/Quality slightly.`, "success");
          return;
        }

        downloadBytes(out, `${baseName(file.name)}-${tool.id}.pdf`);
        const delta = Math.round((1 - out.length / bytes.length) * 100);
        setStatus(statusEl, `Done (${dpi} DPI, ${Math.round(quality * 100)}%)! ${fmtSize(bytes.length)} → ${fmtSize(out.length)} (${delta >= 0 ? delta + "% smaller" : Math.abs(delta) + "% larger"}).`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });
  }

  /* =====================================================================
     8. SIGN PDF (Interactive Draw / Type / Upload Signature + Place on PDF)
     ===================================================================== */
  function mountSignPdf(tool, ctx) {
    ctx.body.innerHTML = `
      <div class="form-grid">
        <div class="field-group">
          <label>Draw Signature Below</label>
          <canvas id="sigPad" class="sig-pad" width="320" height="100"></canvas>
          <div style="display:flex;gap:6px;margin-top:4px">
            <button type="button" class="tool-btn" id="sigClearPad">Clear</button>
            <input type="color" id="sigColor" class="ctrl-color" value="#1e3a8a" title="Ink color" />
          </div>
        </div>
        <div class="field-group">
          <label>Or Type / Upload Signature</label>
          <input id="sigType" class="ctrl-input" placeholder="Your Full Name" />
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
            <button type="button" class="tool-btn" id="sigUseType">Use Typed Signature</button>
            <button type="button" class="tool-btn" id="sigUploadBtn">Upload Image</button>
            <input type="file" id="sigUploadInput" accept="image/*" style="display:none" />
          </div>
          <label style="margin-top:10px">Signature Width (<span id="sigWidthVal">150</span> px)</label>
          <input id="sigWidth" type="range" min="60" max="320" value="150" />
        </div>
      </div>

      <div class="studio-controls-row">
        <div class="studio-controls-left">
          <span class="studio-subtitle">Click on the PDF page to place your signature (or click again to move).</span>
        </div>
        <div class="studio-controls-right">
          <button type="button" class="tool-btn" id="sigClearPage">Clear Page</button>
          <button type="button" class="tool-btn" id="sigPrev">◀ Prev</button>
          <span class="ctrl-label" id="sigPageLbl">Page 1 / 1</span>
          <button type="button" class="tool-btn" id="sigNext">Next ▶</button>
        </div>
      </div>

      <div class="canvas-stage">
        <div class="canvas-empty-msg" id="sigEmpty">Choose a PDF above to place your signature.</div>
        <div class="editor-canvas-stack" id="sigStack" style="display:none">
          <canvas id="sigPdfC"></canvas>
          <canvas id="sigOvC" class="overlay-canvas"></canvas>
        </div>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="sigStatus">Draw or type your signature, then click the PDF page.</div>
        <button type="button" class="btn-primary-green" id="sigSaveBtn">⚙️ Create Signed PDF</button>
      </div>
    `;
    const pad = ctx.body.querySelector("#sigPad");
    const pCtx = pad.getContext("2d");
    const pdfC = ctx.body.querySelector("#sigPdfC");
    const ovC = ctx.body.querySelector("#sigOvC");
    const ovCtx = ovC.getContext("2d");
    const statusEl = ctx.body.querySelector("#sigStatus");
    const emptyEl = ctx.body.querySelector("#sigEmpty");
    const stackEl = ctx.body.querySelector("#sigStack");
    const pageLbl = ctx.body.querySelector("#sigPageLbl");
    let drawing = false;
    let sigDataUrl = null;
    let pdfFile = null, pdfBytes = null, jsDoc = null, pageNum = 1, total = 1;
    let placements = {}; // pageNum -> { x, y, w, h, dataUrl }

    pad.addEventListener("pointerdown", (e) => {
      drawing = true;
      const r = pad.getBoundingClientRect();
      pCtx.strokeStyle = ctx.body.querySelector("#sigColor").value;
      pCtx.lineWidth = 2.6;
      pCtx.lineCap = "round";
      pCtx.beginPath();
      pCtx.moveTo((e.clientX - r.left) * (pad.width / r.width), (e.clientY - r.top) * (pad.height / r.height));
    });
    pad.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      const r = pad.getBoundingClientRect();
      pCtx.lineTo((e.clientX - r.left) * (pad.width / r.width), (e.clientY - r.top) * (pad.height / r.height));
      pCtx.stroke();
    });
    pad.addEventListener("pointerup", () => {
      drawing = false;
      sigDataUrl = pad.toDataURL("image/png");
    });

    ctx.body.querySelector("#sigClearPad").addEventListener("click", () => {
      pCtx.clearRect(0, 0, pad.width, pad.height);
      sigDataUrl = null;
    });
    ctx.body.querySelector("#sigUseType").addEventListener("click", () => {
      const name = ctx.body.querySelector("#sigType").value.trim() || "Signature";
      pCtx.clearRect(0, 0, pad.width, pad.height);
      pCtx.fillStyle = ctx.body.querySelector("#sigColor").value;
      pCtx.font = "italic bold 36px Georgia, serif";
      pCtx.textAlign = "center";
      pCtx.textBaseline = "middle";
      pCtx.fillText(name, pad.width / 2, pad.height / 2);
      sigDataUrl = pad.toDataURL("image/png");
      window.showToast("Typed signature ready — click the PDF!");
    });
    const sigUpInput = ctx.body.querySelector("#sigUploadInput");
    ctx.body.querySelector("#sigUploadBtn").addEventListener("click", () => sigUpInput.click());
    sigUpInput.addEventListener("change", async () => {
      const f = sigUpInput.files && sigUpInput.files[0];
      if (!f) return;
      const im = await loadImage(f);
      pCtx.clearRect(0, 0, pad.width, pad.height);
      const sc = Math.min(pad.width / im.naturalWidth, pad.height / im.naturalHeight);
      const dw = im.naturalWidth * sc, dh = im.naturalHeight * sc;
      pCtx.drawImage(im, (pad.width - dw) / 2, (pad.height - dh) / 2, dw, dh);
      sigDataUrl = pad.toDataURL("image/png");
      window.showToast("Signature image loaded — click the PDF!");
    });
    ctx.body.querySelector("#sigWidth").addEventListener("input", (e) => {
      const v = Number(e.target.value) || 150;
      ctx.body.querySelector("#sigWidthVal").textContent = v;
      if (placements[pageNum]) {
        const ratio = placements[pageNum].h / placements[pageNum].w;
        placements[pageNum].w = v;
        placements[pageNum].h = v * ratio;
        drawPlacement();
      }
    });
    ctx.body.querySelector("#sigClearPage").addEventListener("click", () => {
      delete placements[pageNum];
      drawPlacement();
    });

    async function drawPlacement() {
      ovCtx.clearRect(0, 0, ovC.width, ovC.height);
      const pl = placements[pageNum];
      if (!pl) return;
      const img = await loadImage(pl.dataUrl);
      ovCtx.drawImage(img, pl.x, pl.y, pl.w, pl.h);
      ovCtx.strokeStyle = "#2563eb";
      ovCtx.setLineDash([4, 3]);
      ovCtx.strokeRect(pl.x, pl.y, pl.w, pl.h);
    }

    ovC.addEventListener("click", (e) => {
      if (!sigDataUrl) {
        setStatus(statusEl, "Draw, type, or upload a signature first!", "error");
        return;
      }
      const r = ovC.getBoundingClientRect();
      const x = (e.clientX - r.left) * (ovC.width / r.width);
      const y = (e.clientY - r.top) * (ovC.height / r.height);
      const w = Number(ctx.body.querySelector("#sigWidth").value) || 150;
      const h = w * (pad.height / pad.width);
      // Store ovW/ovH per placement so mixed-size multi-page PDFs export accurately!
      placements[pageNum] = { x: x - w / 2, y: y - h / 2, w, h, ovW: ovC.width, ovH: ovC.height, dataUrl: sigDataUrl };
      drawPlacement();
      setStatus(statusEl, `Signature placed on page ${pageNum}. Click Create Signed PDF!`, "success");
    });

    async function showPage(n) {
      if (!jsDoc) return;
      pageNum = Math.max(1, Math.min(total, n));
      await renderPdfPage(jsDoc, pageNum, 1.25, pdfC);
      ovC.width = pdfC.width;
      ovC.height = pdfC.height;
      pageLbl.textContent = `Page ${pageNum} / ${total}`;
      drawPlacement();
    }

    ctx.body.querySelector("#sigPrev").addEventListener("click", () => showPage(pageNum - 1));
    ctx.body.querySelector("#sigNext").addEventListener("click", () => showPage(pageNum + 1));

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) return;
      try {
        pdfFile = files[0];
        pdfBytes = await readBytes(pdfFile);
        jsDoc = await openPdfJs(pdfBytes);
        total = jsDoc.numPages;
        placements = {};
        emptyEl.style.display = "none";
        stackEl.style.display = "inline-block";
        await showPage(1);
        setStatus(statusEl, `Loaded ${total} page(s). Draw or type a signature, then click on the page.`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not open PDF. Make sure it is not password-protected.", "error");
      }
    });

    ctx.body.querySelector("#sigSaveBtn").addEventListener("click", async () => {
      if (!pdfBytes || !Object.keys(placements).length) {
        setStatus(statusEl, "Upload a PDF and place at least one signature.", "error");
        return;
      }
      try {
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        for (const [pn, pl] of Object.entries(placements)) {
          const pg = doc.getPage(Number(pn) - 1);
          const { width, height } = pg.getSize();
          const png = await doc.embedPng(pl.dataUrl);
          const sx = width / (pl.ovW || ovC.width);
          const sy = height / (pl.ovH || ovC.height);
          pg.drawImage(png, {
            x: pl.x * sx,
            y: height - (pl.y + pl.h) * sy,
            width: pl.w * sx,
            height: pl.h * sy
          });
        }
        const out = await doc.save();
        downloadBytes(out, `${baseName(pdfFile.name)}-signed.pdf`);
        setStatus(statusEl, `Signed PDF ready (${fmtSize(out.length)}) — click Download below!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });
  }

  /* =====================================================================
     9. REDACT PDF (Permanent Black Boxes Flattened to Images)
     ===================================================================== */
  function mountRedact(tool, ctx) {
    ctx.body.innerHTML = `
      <div class="studio-controls-row">
        <span class="studio-subtitle">Drag rectangles over sensitive areas to black them out permanently.</span>
        <div class="studio-controls-right">
          <button type="button" class="tool-btn" id="rdUndo">↩ Undo</button>
          <button type="button" class="tool-btn" id="rdPrev">◀ Prev</button>
          <span class="ctrl-label" id="rdLbl">Page 1 / 1</span>
          <button type="button" class="tool-btn" id="rdNext">Next ▶</button>
        </div>
      </div>
      <div class="canvas-stage">
        <div class="canvas-empty-msg" id="rdEmpty">Choose a PDF above to permanently redact sensitive areas.</div>
        <div class="editor-canvas-stack" id="rdStack" style="display:none">
          <canvas id="rdPdfC"></canvas>
          <canvas id="rdOvC" class="overlay-canvas"></canvas>
        </div>
      </div>
      <div class="form-grid" style="margin-bottom:8px">
        <div class="field-group">
          <label>Export Resolution: <strong id="rdDpiVal">180</strong> DPI</label>
          <input id="rdDpi" type="range" min="120" max="300" step="10" value="180" />
        </div>
        <div class="field-group">
          <label>Image Quality: <strong id="rdQualVal">92</strong>%</label>
          <input id="rdQual" type="range" min="60" max="98" step="1" value="92" />
        </div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="rdStatus"></div>
        <button type="button" class="btn-primary-green" id="rdSave">⚙️ Apply Redactions</button>
      </div>
    `;
    const pdfC = ctx.body.querySelector("#rdPdfC");
    const ovC = ctx.body.querySelector("#rdOvC");
    const ovCtx = ovC.getContext("2d");
    const statusEl = ctx.body.querySelector("#rdStatus");
    const rdDpi = ctx.body.querySelector("#rdDpi");
    const rdQual = ctx.body.querySelector("#rdQual");
    rdDpi.addEventListener("input", () => (ctx.body.querySelector("#rdDpiVal").textContent = rdDpi.value));
    rdQual.addEventListener("input", () => (ctx.body.querySelector("#rdQualVal").textContent = rdQual.value));
    let file = null, jsDoc = null, pageNum = 1, total = 1, boxes = {}, active = null;

    function draw() {
      ovCtx.clearRect(0, 0, ovC.width, ovC.height);
      ovCtx.fillStyle = "#000000";
      (boxes[pageNum] || []).forEach((b) => ovCtx.fillRect(b.x, b.y, b.w, b.h));
      if (active) ovCtx.fillRect(active.x, active.y, active.w, active.h);
    }

    function pos(e) {
      const r = ovC.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (ovC.width / r.width), y: (e.clientY - r.top) * (ovC.height / r.height) };
    }

    ovC.addEventListener("pointerdown", (e) => {
      if (!jsDoc) return;
      ovC.setPointerCapture(e.pointerId);
      const p = pos(e);
      active = { x: p.x, y: p.y, w: 0, h: 0 };
    });
    ovC.addEventListener("pointermove", (e) => {
      if (!active) return;
      const p = pos(e);
      active.w = p.x - active.x;
      active.h = p.y - active.y;
      draw();
    });
    ovC.addEventListener("pointerup", () => {
      if (!active) return;
      if (!boxes[pageNum]) boxes[pageNum] = [];
      if (Math.abs(active.w) > 3 && Math.abs(active.h) > 3) boxes[pageNum].push(active);
      active = null;
      draw();
    });

    async function show(n) {
      if (!jsDoc) return;
      pageNum = Math.max(1, Math.min(total, n));
      await renderPdfPage(jsDoc, pageNum, 1.3, pdfC);
      ovC.width = pdfC.width;
      ovC.height = pdfC.height;
      ctx.body.querySelector("#rdLbl").textContent = `Page ${pageNum} / ${total}`;
      draw();
    }

    ctx.body.querySelector("#rdPrev").addEventListener("click", () => show(pageNum - 1));
    ctx.body.querySelector("#rdNext").addEventListener("click", () => show(pageNum + 1));
    ctx.body.querySelector("#rdUndo").addEventListener("click", () => { if (boxes[pageNum]) boxes[pageNum].pop(); draw(); });

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) return;
      try {
        file = files[0];
        jsDoc = await openPdfJs(await readBytes(file));
        total = jsDoc.numPages;
        boxes = {};
        ctx.body.querySelector("#rdEmpty").style.display = "none";
        ctx.body.querySelector("#rdStack").style.display = "inline-block";
        await show(1);
        setStatus(statusEl, `Loaded ${total} page(s). Drag black rectangles over sensitive text.`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not open PDF.", "error");
      }
    });

    ctx.body.querySelector("#rdSave").addEventListener("click", async () => {
      if (!jsDoc) { setStatus(statusEl, "Choose a PDF first.", "error"); return; }
      const totalBoxes = Object.values(boxes).reduce((acc, arr) => acc + (arr ? arr.length : 0), 0);
      if (!totalBoxes) {
        setStatus(statusEl, "Draw at least one black redaction box on a page first.", "error");
        return;
      }
      try {
        const { PDFDocument } = ensurePdfLib();
        const outDoc = await PDFDocument.create();
        const rdScale = Math.max(1.5, Math.min(4.2, (Number(rdDpi.value) || 180) / 72));
        const rdQ = Math.max(0.6, Math.min(0.98, (Number(rdQual.value) || 92) / 100));
        for (let i = 1; i <= total; i++) {
          setStatus(statusEl, `Flattening page ${i} / ${total} (${rdDpi.value} DPI)...`);
          const c = document.createElement("canvas");
          await renderPdfPage(jsDoc, i, rdScale, c);
          const cc = c.getContext("2d");
          cc.fillStyle = "#000000";
          const sx = c.width / pdfC.width;
          const sy = c.height / pdfC.height;
          (boxes[i] || []).forEach((b) => cc.fillRect(b.x * sx, b.y * sy, b.w * sx, b.h * sy));
          const jpg = await new Promise((res) => c.toBlob(res, "image/jpeg", rdQ));
          const img = await outDoc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
          const vp1 = (await jsDoc.getPage(i)).getViewport({ scale: 1 });
          const pg = outDoc.addPage([vp1.width, vp1.height]);
          pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        }
        const out = await outDoc.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(file.name)}-redacted.pdf`);
        setStatus(statusEl, `Permanently redacted PDF saved at ${rdDpi.value} DPI (${fmtSize(out.length)})!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });
  }

  /* ---- Shared Line & Box Paper Style Controls (Used by ALL Create & Invoice Tools) ---- */
  function paperStyleControlsHtml(pfx, defaults = {}) {
    const defStyle = defaults.style || "ruled-boxed";
    const defColor = defaults.color || "#2563eb";
    const defTextCol = defaults.textColor || "#0f172a";
    const defBgCol = defaults.bgColor || "#ffffff";
    const defHdrFill = defaults.headerFill || "#dbeafe";
    const defSpacing = defaults.spacing || 18;
    const defMargin = defaults.margin || 28;
    const defSize = defaults.pageSize || "A4";
    const showFont = defaults.showFont !== false;
    const showSign = defaults.showSign !== false;
    const lineSwatches = ["#2563eb","#059669","#dc2626","#ea580c","#7c3aed","#1e3a8a","#d97706","#0f172a"];
    const bgSwatches = ["#ffffff","#fffbeb","#eff6ff","#ecfdf5","#fff1f2","#f5f3ff"];
    return `
      <div class="pp-section" style="margin:10px 0 12px" data-paper-pfx="${pfx}">
        <div class="pp-section-title">Paper Line, Box &amp; Color Options</div>
        <div class="form-grid" style="margin-bottom:8px">
          <div class="field-group">
            <label>Line / Box Style</label>
            <select id="${pfx}Style" class="ctrl-select">
              <option value="plain" ${defStyle === "plain" ? "selected" : ""}>Clean Plain (No Box / Lines)</option>
              <option value="boxed" ${defStyle === "boxed" ? "selected" : ""}>Outer Box Frame (Bordered)</option>
              <option value="double-box" ${defStyle === "double-box" ? "selected" : ""}>Double Frame Box (Official)</option>
              <option value="ruled" ${defStyle === "ruled" ? "selected" : ""}>Ruled Notebook Lines</option>
              <option value="ruled-boxed" ${defStyle === "ruled-boxed" ? "selected" : ""}>Ruled Lines + Outer Box</option>
              <option value="grid" ${defStyle === "grid" ? "selected" : ""}>Graph / Square Box Grid</option>
              <option value="grid-boxed" ${defStyle === "grid-boxed" ? "selected" : ""}>Box Grid + Outer Frame</option>
              <option value="dots" ${defStyle === "dots" ? "selected" : ""}>Dot Grid</option>
            </select>
          </div>
          <div class="field-group">
            <label>Page Size</label>
            <select id="${pfx}Size" class="ctrl-select">
              <option value="A4" ${defSize === "A4" ? "selected" : ""}>A4</option>
              <option value="Letter" ${defSize === "Letter" ? "selected" : ""}>Letter</option>
              <option value="Legal" ${defSize === "Legal" ? "selected" : ""}>Legal</option>
              <option value="A5" ${defSize === "A5" ? "selected" : ""}>A5</option>
            </select>
          </div>
          <div class="field-group">
            <label>Line / Box Color</label>
            <div class="pp-swatch-row" style="margin-top:0">
              ${lineSwatches.map((hex) => `<button type="button" class="pp-swatch ${hex.toLowerCase() === defColor.toLowerCase() ? "active" : ""}" data-ps-target="${pfx}Color" data-ps-val="${hex}" style="background:${hex};width:22px;height:22px" title="${hex}"></button>`).join("")}
              <input id="${pfx}Color" type="color" value="${defColor}" class="ctrl-color" style="width:32px;height:24px" title="Custom Line/Box Color" />
            </div>
          </div>
          <div class="field-group">
            <label>Paper Background Color</label>
            <div class="pp-swatch-row" style="margin-top:0">
              ${bgSwatches.map((hex) => `<button type="button" class="pp-swatch ${hex.toLowerCase() === defBgCol.toLowerCase() ? "active" : ""}" data-ps-target="${pfx}BgCol" data-ps-val="${hex}" style="background:${hex};width:22px;height:22px" title="${hex}"></button>`).join("")}
              <input id="${pfx}BgCol" type="color" value="${defBgCol}" class="ctrl-color" style="width:32px;height:24px" title="Custom Paper Color" />
            </div>
          </div>
          <div class="field-group">
            <label>Header Box Fill Color</label>
            <input id="${pfx}HdrFill" type="color" value="${defHdrFill}" class="ctrl-color" style="width:100%;height:34px" />
          </div>
          ${showFont ? `
          <div class="field-group">
            <label>Text Color</label>
            <input id="${pfx}TextCol" type="color" value="${defTextCol}" class="ctrl-color" style="width:100%;height:34px" />
          </div>` : ""}
          <div class="field-group">
            <label>Line Thickness (pt)</label>
            <input id="${pfx}Thick" type="number" min="0.4" max="3" step="0.2" value="1.0" class="ctrl-input" />
          </div>
          <div class="field-group">
            <label>Line / Grid Spacing (pt)</label>
            <input id="${pfx}Space" type="number" min="12" max="38" value="${defSpacing}" class="ctrl-input" />
          </div>
          <div class="field-group">
            <label>Box Margin (pt)</label>
            <input id="${pfx}Margin" type="number" min="16" max="54" value="${defMargin}" class="ctrl-input" />
          </div>
          ${showFont ? `
          <div class="field-group">
            <label>Font Size (pt)</label>
            <input id="${pfx}FontSize" type="number" min="8" max="18" value="${defaults.fontSize || 10.5}" class="ctrl-input" />
          </div>` : ""}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:0.78rem">
          <label class="ctrl-label"><input type="checkbox" id="${pfx}RedMargin" ${defaults.redMargin ? "checked" : ""} /> Red Margin Line</label>
          <label class="ctrl-label"><input type="checkbox" id="${pfx}HeaderBox" ${defaults.headerBox !== false ? "checked" : ""} /> Title / Date Header Box</label>
          <label class="ctrl-label"><input type="checkbox" id="${pfx}PageNum" checked /> Page Numbers</label>
          ${showSign ? `<label class="ctrl-label"><input type="checkbox" id="${pfx}SignBox" /> Signature Box</label>` : ""}
        </div>
      </div>
    `;
  }

  function bindPaperStyleSwatches(root) {
    root.querySelectorAll("[data-ps-target]").forEach((btn) => {
      if (btn.dataset.psBound) return;
      btn.dataset.psBound = "1";
      btn.addEventListener("click", () => {
        const targetId = btn.dataset.psTarget;
        const val = btn.dataset.psVal;
        const inp = root.querySelector("#" + targetId);
        if (!inp) return;
        inp.value = val;
        root.querySelectorAll(`[data-ps-target="${targetId}"]`).forEach((b) => b.classList.toggle("active", b === btn));
        // Auto-tint header box softly when line/box color changes
        if (targetId.endsWith("Color")) {
          const pfx = targetId.slice(0, -5);
          const hdrEl = root.querySelector("#" + pfx + "HdrFill");
          if (hdrEl) {
            const c = hexToRgb01(val);
            const r = Math.round((c.r + (1 - c.r) * 0.84) * 255).toString(16).padStart(2, "0");
            const g = Math.round((c.g + (1 - c.g) * 0.84) * 255).toString(16).padStart(2, "0");
            const b = Math.round((c.b + (1 - c.b) * 0.84) * 255).toString(16).padStart(2, "0");
            hdrEl.value = "#" + r + g + b;
            hdrEl.dispatchEvent(new Event("input"));
          }
        }
        inp.dispatchEvent(new Event("input"));
        inp.dispatchEvent(new Event("change"));
      });
    });
  }

  function readPaperStyle(root, pfx) {
    return {
      style: root.querySelector(`#${pfx}Style`)?.value || "ruled-boxed",
      pageSize: root.querySelector(`#${pfx}Size`)?.value || "A4",
      color: root.querySelector(`#${pfx}Color`)?.value || "#2563eb",
      bgColor: root.querySelector(`#${pfx}BgCol`)?.value || "#ffffff",
      headerFill: root.querySelector(`#${pfx}HdrFill`)?.value || "#dbeafe",
      textColor: root.querySelector(`#${pfx}TextCol`)?.value || "#0f172a",
      thick: Math.max(0.3, Math.min(3, Number(root.querySelector(`#${pfx}Thick`)?.value) || 1.0)),
      spacing: Math.max(12, Math.min(40, Number(root.querySelector(`#${pfx}Space`)?.value) || 18)),
      margin: Math.max(16, Math.min(60, Number(root.querySelector(`#${pfx}Margin`)?.value) || 28)),
      fontSize: Math.max(8, Math.min(18, Number(root.querySelector(`#${pfx}FontSize`)?.value) || 10.5)),
      redMargin: !!root.querySelector(`#${pfx}RedMargin`)?.checked,
      headerBox: !!root.querySelector(`#${pfx}HeaderBox`)?.checked,
      pageNum: !!root.querySelector(`#${pfx}PageNum`)?.checked,
      signBox: !!root.querySelector(`#${pfx}SignBox`)?.checked
    };
  }

  function drawPaperPageStyle(pg, opts, rgbFn, titleText, fBold, fReg, pageIndex, totalPages, sanitizeFn) {
    const { width: w, height: h } = pg.getSize();
    const m = opts.margin;
    const c = hexToRgb01(opts.color);
    const bg = hexToRgb01(opts.bgColor || "#ffffff");
    const hf = hexToRgb01(opts.headerFill || "#dbeafe");
    const tc = hexToRgb01(opts.textColor || "#0f172a");
    const col = rgbFn(c.r, c.g, c.b);
    const softCol = rgbFn(Math.min(1, c.r + (1 - c.r) * 0.5), Math.min(1, c.g + (1 - c.g) * 0.5), Math.min(1, c.b + (1 - c.b) * 0.5));
    const textRgb = rgbFn(tc.r, tc.g, tc.b);
    const st = opts.style;
    const th = opts.thick;

    // 0. Paper background tint (if non-white)
    if ((opts.bgColor || "#ffffff").toLowerCase() !== "#ffffff") {
      pg.drawRectangle({ x: 0, y: 0, width: w, height: h, color: rgbFn(bg.r, bg.g, bg.b) });
    }

    // 1. Grid / Dots / Ruled lines background
    if (st === "grid" || st === "grid-boxed") {
      for (let x = m; x <= w - m; x += opts.spacing) {
        pg.drawLine({ start: { x, y: m }, end: { x, y: h - m }, thickness: Math.max(0.35, th * 0.5), color: softCol });
      }
      for (let y = h - m; y >= m; y -= opts.spacing) {
        pg.drawLine({ start: { x: m, y }, end: { x: w - m, y }, thickness: Math.max(0.35, th * 0.5), color: softCol });
      }
    } else if (st === "dots") {
      for (let x = m + 4; x <= w - m; x += opts.spacing) {
        for (let y = h - m - 4; y >= m; y -= opts.spacing) {
          pg.drawCircle({ x, y, size: Math.max(0.85, th * 0.9), color: softCol });
        }
      }
    } else if (st === "ruled" || st === "ruled-boxed") {
      const topStart = opts.headerBox ? h - m - 48 : h - m - opts.spacing;
      const botStop = opts.signBox ? m + 64 : m + 16;
      for (let y = topStart; y >= botStop; y -= opts.spacing) {
        pg.drawLine({ start: { x: m + 4, y }, end: { x: w - m - 4, y }, thickness: Math.max(0.45, th * 0.65), color: softCol });
      }
    }

    // 2. Red vertical notebook margin line
    if (opts.redMargin) {
      pg.drawLine({ start: { x: m + 34, y: m }, end: { x: m + 34, y: h - m }, thickness: Math.max(0.9, th), color: rgbFn(0.88, 0.25, 0.25) });
    }

    // 3. Outer frame box / Double box
    if (st === "boxed" || st === "ruled-boxed" || st === "grid-boxed" || st === "double-box") {
      pg.drawRectangle({ x: m, y: m, width: w - m * 2, height: h - m * 2, borderColor: col, borderWidth: Math.max(1.1, th * 1.25) });
    }
    if (st === "double-box") {
      pg.drawRectangle({ x: m + 5, y: m + 5, width: w - (m + 5) * 2, height: h - (m + 5) * 2, borderColor: col, borderWidth: Math.max(0.65, th * 0.75) });
    }

    // 4. Colored Header Title Box
    let contentTop = h - m - 24;
    if (opts.headerBox && (titleText || pageIndex === 0)) {
      const hdrH = 38;
      pg.drawRectangle({ x: m + 6, y: h - m - hdrH - 6, width: w - (m + 6) * 2, height: hdrH, color: rgbFn(hf.r, hf.g, hf.b), borderColor: col, borderWidth: Math.max(0.8, th * 0.95) });
      const safeTitle = sanitizeFn ? sanitizeFn(titleText || "Document") : String(titleText || "Document");
      if (fBold) pg.drawText(safeTitle.slice(0, 56), { x: m + 16, y: h - m - 29, size: 13.5, font: fBold, color: col });
      if (fReg) pg.drawText(`Date: ${new Date().toISOString().slice(0, 10)}`, { x: w - m - 108, y: h - m - 28, size: 8.5, font: fReg, color: textRgb });
      contentTop = h - m - hdrH - 22;
    }

    // 5. Optional Signature Box
    if (opts.signBox) {
      const sw = 154, sh = 50;
      pg.drawRectangle({ x: w - m - sw - 8, y: m + 10, width: sw, height: sh, color: rgbFn(1, 1, 1), borderColor: col, borderWidth: Math.max(0.8, th * 0.85) });
      if (fBold) pg.drawText("Authorized Signatory", { x: w - m - sw + 18, y: m + 18, size: 8, font: fBold, color: col });
    }

    // 6. Optional Page Numbers
    if (opts.pageNum && fReg) {
      const lbl = totalPages ? `Page ${pageIndex + 1} of ${totalPages}` : `Page ${pageIndex + 1}`;
      pg.drawText(lbl, { x: m + 10, y: Math.max(10, m - 12), size: 8, font: fReg, color: col });
    }

    const contentLeft = opts.redMargin ? m + 42 : m + 14;
    const contentBottom = opts.signBox ? m + 70 : m + 20;
    return { contentLeft, contentTop, contentBottom, contentWidth: w - contentLeft - (m + 14), textRgb, borderRgb: col };
  }

  /* =====================================================================
     10. CREATE PDF INVOICE VISUALLY
     ===================================================================== */
  function mountInvoice(tool, ctx) {
    const isEInv = tool.id === "create-e-invoice";
    ctx.body.innerHTML = `
      <div class="form-grid">
        <div class="field-group"><label>Your Business / Name</label><input id="ivFrom" class="ctrl-input" value="PDFFoxTools Studio" /></div>
        <div class="field-group"><label>Bill To (Client)</label><input id="ivTo" class="ctrl-input" value="Client Name" /></div>
        <div class="field-group"><label>Business GSTIN / Tax ID</label><input id="ivGstin" class="ctrl-input" placeholder="e.g. 27ABCDE1234F1Z5" /></div>
        <div class="field-group"><label>Paper / Line Box Style</label>
          <select id="ivBoxStyle" class="ctrl-select">
            <option value="boxed" selected>Paper Line Box (Full Grid &amp; Border)</option>
            <option value="double-box">Double Frame Box (Official GST Bill)</option>
            <option value="ledger">Ruled Paper Bill (Classic Register)</option>
            <option value="minimal">Clean Minimal</option>
          </select>
        </div>
        <div class="field-group"><label>Page Size</label><select id="ivPageSize" class="ctrl-select"><option value="A4">A4</option><option value="Letter">Letter</option></select></div>
        <div class="field-group"><label>Border / Line Color</label><input id="ivBorderCol" type="color" value="#1d4ed8" class="ctrl-color" style="width:100%;height:34px" /></div>
        <div class="field-group"><label>Invoice Theme Color</label><input id="ivThemeCol" type="color" value="#1e3a8a" class="ctrl-color" style="width:100%;height:34px" /></div>
        <div class="field-group"><label>Invoice #</label><input id="ivNum" class="ctrl-input" value="INV-001" /></div>
        <div class="field-group"><label>Date</label><input id="ivDate" type="date" class="ctrl-input" value="${new Date().toISOString().slice(0, 10)}" /></div>
        <div class="field-group"><label>Discount (%)</label><input id="ivDisc" type="number" min="0" max="100" value="0" class="ctrl-input" /></div>
        <div class="field-group"><label>Tax / GST (%)</label><input id="ivTax" type="number" min="0" max="100" value="18" class="ctrl-input" /></div>
        <div class="field-group"><label>Currency Symbol</label><input id="ivCur" class="ctrl-input" value="Rs." /></div>
      </div>

      <table class="invoice-table">
        <thead><tr><th style="width:48%">Description</th><th style="width:14%">Qty</th><th style="width:18%">Rate</th><th style="width:14%">Amount</th><th style="width:6%"></th></tr></thead>
        <tbody id="ivRows"></tbody>
      </table>
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
        <button type="button" class="tool-btn" id="ivAddRow">+ Add Item</button>
        <label class="ctrl-label"><input type="checkbox" id="ivShowSign" checked /> Include Signature Box</label>
        <label class="ctrl-label"><input type="checkbox" id="ivShowNotesBox" checked /> Box Around Notes</label>
      </div>

      <div class="field-group" style="margin-top:8px">
        <label>Notes / Payment Info</label>
        <input id="ivNotes" class="ctrl-input" placeholder="Thank you for your business!" value="Thank you for your business! — pdffoxtools.com" />
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="ivTotals" style="font-weight:700"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${isEInv ? `<button type="button" class="btn-secondary" id="ivXmlBtn">Create XML E-Invoice</button>` : ""}
          <button type="button" class="btn-primary-green" id="ivSaveBtn">⚙️ Create Invoice PDF</button>
        </div>
      </div>
    `;
    let rows = [
      { desc: "PDF Design & Setup Service", qty: 1, rate: 1500 },
      { desc: "Document Formatting", qty: 2, rate: 500 }
    ];
    const tbody = ctx.body.querySelector("#ivRows");
    const totalsEl = ctx.body.querySelector("#ivTotals");

    function calc() {
      const cur = ctx.body.querySelector("#ivCur").value || "Rs.";
      const discPct = Math.max(0, Math.min(100, Number(ctx.body.querySelector("#ivDisc")?.value) || 0));
      const taxPct = Math.max(0, Number(ctx.body.querySelector("#ivTax").value) || 0);
      const sub = rows.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.rate) || 0), 0);
      const disc = sub * (discPct / 100);
      const taxable = Math.max(0, sub - disc);
      const tax = taxable * (taxPct / 100);
      totalsEl.textContent = `Subtotal: ${cur} ${sub.toFixed(2)}${disc > 0 ? ` | Disc: -${cur} ${disc.toFixed(2)}` : ""} | Tax: ${cur} ${tax.toFixed(2)} | Total: ${cur} ${(taxable + tax).toFixed(2)}`;
      return { cur, discPct, disc, taxPct, sub, tax, total: taxable + tax };
    }

    function renderRows() {
      tbody.innerHTML = rows.map((r, i) => `
        <tr>
          <td><input data-f="desc" data-i="${i}" value="${esc(r.desc)}" /></td>
          <td><input type="number" min="0" data-f="qty" data-i="${i}" value="${r.qty}" /></td>
          <td><input type="number" min="0" data-f="rate" data-i="${i}" value="${r.rate}" /></td>
          <td style="font-weight:600">${((Number(r.qty) || 0) * (Number(r.rate) || 0)).toFixed(2)}</td>
          <td><button type="button" class="icon-mini-btn danger" data-del="${i}">×</button></td>
        </tr>
      `).join("");
      tbody.querySelectorAll("input").forEach((inp) => {
        inp.addEventListener("input", () => {
          const idx = Number(inp.dataset.i);
          rows[idx][inp.dataset.f] = inp.dataset.f === "desc" ? inp.value : Number(inp.value) || 0;
          const tr = inp.closest("tr");
          if (tr) tr.children[3].textContent = (rows[idx].qty * rows[idx].rate).toFixed(2);
          calc();
        });
      });
      tbody.querySelectorAll("[data-del]").forEach((btn) => {
        btn.addEventListener("click", () => {
          rows.splice(Number(btn.dataset.del), 1);
          renderRows();
        });
      });
      calc();
    }

    ctx.body.querySelector("#ivAddRow").addEventListener("click", () => { rows.push({ desc: "Item", qty: 1, rate: 0 }); renderRows(); });
    ctx.body.querySelector("#ivTax").addEventListener("input", calc);
    ctx.body.querySelector("#ivDisc").addEventListener("input", calc);
    ctx.body.querySelector("#ivCur").addEventListener("input", calc);
    renderRows();

    const xmlBtn = ctx.body.querySelector("#ivXmlBtn");
    if (xmlBtn) {
      xmlBtn.addEventListener("click", () => {
        const t = calc();
        const invNum = ctx.body.querySelector("#ivNum").value || "INV-001";
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<Invoice>\n  <InvoiceNumber>${esc(invNum)}</InvoiceNumber>\n  <IssueDate>${esc(ctx.body.querySelector("#ivDate").value)}</IssueDate>\n  <Seller>${esc(ctx.body.querySelector("#ivFrom").value)}</Seller>\n  <SellerTaxID>${esc(ctx.body.querySelector("#ivGstin").value)}</SellerTaxID>\n  <Buyer>${esc(ctx.body.querySelector("#ivTo").value)}</Buyer>\n  <Currency>${esc(t.cur)}</Currency>\n  <Lines>\n${rows.map((r) => `    <Line><Description>${esc(r.desc)}</Description><Qty>${r.qty}</Qty><Rate>${r.rate}</Rate><Amount>${(r.qty * r.rate).toFixed(2)}</Amount></Line>`).join("\n")}\n  </Lines>\n  <Subtotal>${t.sub.toFixed(2)}</Subtotal>\n  <Discount>${t.disc.toFixed(2)}</Discount>\n  <TaxRate>${t.taxPct}</TaxRate>\n  <TaxAmount>${t.tax.toFixed(2)}</TaxAmount>\n  <Total>${t.total.toFixed(2)}</Total>\n</Invoice>`;
        downloadBlob(new Blob([xml], { type: "application/xml" }), `${invNum}-einvoice.xml`);
      });
    }

    ctx.body.querySelector("#ivSaveBtn").addEventListener("click", async () => {
      try {
        const { PDFDocument, StandardFonts, rgb } = ensurePdfLib();
        const doc = await PDFDocument.create();
        const pgSize = PAGE_SIZES[ctx.body.querySelector("#ivPageSize")?.value] || PAGE_SIZES.A4;
        const pg = doc.addPage(pgSize);
        const fReg = await doc.embedFont(StandardFonts.Helvetica);
        const fBold = await doc.embedFont(StandardFonts.HelveticaBold);
        const { width, height } = pg.getSize();
        const t = calc();
        const boxStyle = ctx.body.querySelector("#ivBoxStyle").value;
        const showSign = ctx.body.querySelector("#ivShowSign").checked;
        const showNotesBox = ctx.body.querySelector("#ivShowNotesBox").checked;
        const gstin = ctx.body.querySelector("#ivGstin").value.trim();
        const bc = hexToRgb01(ctx.body.querySelector("#ivBorderCol")?.value || "#1d4ed8");
        const tc = hexToRgb01(ctx.body.querySelector("#ivThemeCol")?.value || "#1e3a8a");
        const ink = rgb(0.12, 0.16, 0.24);
        const borderInk = rgb(bc.r, bc.g, bc.b);
        const themeInk = rgb(tc.r, tc.g, tc.b);

        if (boxStyle !== "minimal") {
          pg.drawRectangle({ x: 24, y: 24, width: width - 48, height: height - 48, borderColor: borderInk, borderWidth: 1.5 });
        }
        if (boxStyle === "double-box") {
          pg.drawRectangle({ x: 29, y: 29, width: width - 58, height: height - 58, borderColor: borderInk, borderWidth: 0.75 });
        }

        if (boxStyle === "ledger") {
          pg.drawRectangle({ x: 24, y: height - 88, width: width - 48, height: 64, color: rgb(Math.min(1, tc.r + (1 - tc.r) * 0.88), Math.min(1, tc.g + (1 - tc.g) * 0.88), Math.min(1, tc.b + (1 - tc.b) * 0.88)), borderColor: borderInk, borderWidth: 1 });
          pg.drawText("TAX INVOICE", { x: 40, y: height - 62, size: 22, font: fBold, color: themeInk });
        } else {
          pg.drawRectangle({ x: boxStyle === "minimal" ? 0 : 29, y: height - 92, width: boxStyle === "minimal" ? width : width - 58, height: boxStyle === "minimal" ? 92 : 63, color: themeInk });
          pg.drawText(boxStyle === "double-box" ? "TAX INVOICE" : "INVOICE", { x: 40, y: height - 62, size: 24, font: fBold, color: rgb(1, 1, 1) });
        }
        const metaCol = boxStyle === "ledger" ? ink : rgb(0.96, 0.62, 0.04);
        pg.drawText(ctx.body.querySelector("#ivNum").value, { x: width - 165, y: height - 50, size: 12, font: fBold, color: metaCol });
        pg.drawText(`Date: ${ctx.body.querySelector("#ivDate").value}`, { x: width - 165, y: height - 68, size: 10, font: fReg, color: boxStyle === "ledger" ? ink : rgb(0.88, 0.9, 0.94) });

        let y = height - 116;
        if (boxStyle !== "minimal") {
          pg.drawRectangle({ x: 36, y: y - 42, width: (width - 72) / 2, height: 54, borderColor: borderInk, borderWidth: 0.9 });
          pg.drawRectangle({ x: 36 + (width - 72) / 2, y: y - 42, width: (width - 72) / 2, height: 54, borderColor: borderInk, borderWidth: 0.9 });
        }
        pg.drawText("FROM:", { x: 44, y: y - 2, size: 8.5, font: fBold, color: rgb(0.4, 0.45, 0.52) });
        pg.drawText("BILL TO:", { x: 44 + (width - 72) / 2, y: y - 2, size: 8.5, font: fBold, color: rgb(0.4, 0.45, 0.52) });
        pg.drawText(ctx.body.querySelector("#ivFrom").value, { x: 44, y: y - 18, size: 12, font: fBold, color: ink });
        if (gstin) pg.drawText(`GSTIN: ${gstin}`, { x: 44, y: y - 34, size: 8.5, font: fReg, color: rgb(0.35, 0.4, 0.48) });
        pg.drawText(ctx.body.querySelector("#ivTo").value, { x: 44 + (width - 72) / 2, y: y - 18, size: 12, font: fBold, color: ink });

        y -= 68;
        const tableLeft = 36, tableW = width - 72;
        const colX = [tableLeft, tableLeft + tableW * 0.56, tableLeft + tableW * 0.69, tableLeft + tableW * 0.84, tableLeft + tableW];
        const headerH = 24;
        const rowH = 22;
        const minRows = boxStyle === "minimal" ? rows.length : Math.max(rows.length, 9);

        pg.drawRectangle({ x: tableLeft, y: y - headerH, width: tableW, height: headerH, color: rgb(0.92, 0.94, 0.97), borderColor: boxStyle !== "minimal" ? borderInk : undefined, borderWidth: boxStyle !== "minimal" ? 1 : 0 });
        pg.drawText("Description", { x: colX[0] + 8, y: y - 16, size: 9.5, font: fBold });
        pg.drawText("Qty", { x: colX[1] + 8, y: y - 16, size: 9.5, font: fBold });
        pg.drawText("Rate", { x: colX[2] + 8, y: y - 16, size: 9.5, font: fBold });
        pg.drawText("Amount", { x: colX[3] + 8, y: y - 16, size: 9.5, font: fBold });
        y -= headerH;

        for (let i = 0; i < minRows; i++) {
          const r = rows[i];
          if (boxStyle !== "minimal") {
            pg.drawRectangle({ x: tableLeft, y: y - rowH, width: tableW, height: rowH, borderColor: borderInk, borderWidth: 0.55 });
            for (let c = 1; c < colX.length - 1; c++) {
              pg.drawLine({ start: { x: colX[c], y }, end: { x: colX[c], y: y - rowH }, thickness: 0.55, color: borderInk });
            }
          }
          if (r) {
            pg.drawText(String(r.desc || "").slice(0, 44), { x: colX[0] + 8, y: y - 15, size: 9.5, font: fReg });
            pg.drawText(String(r.qty), { x: colX[1] + 8, y: y - 15, size: 9.5, font: fReg });
            pg.drawText(Number(r.rate).toFixed(2), { x: colX[2] + 8, y: y - 15, size: 9.5, font: fReg });
            pg.drawText((r.qty * r.rate).toFixed(2), { x: colX[3] + 8, y: y - 15, size: 9.5, font: fReg });
          }
          y -= rowH;
        }
        if (boxStyle !== "minimal") {
          for (let c = 1; c < colX.length - 1; c++) {
            pg.drawLine({ start: { x: colX[c], y: y + minRows * rowH + headerH }, end: { x: colX[c], y: y + minRows * rowH }, thickness: 0.55, color: borderInk });
          }
        }

        y -= 14;
        const totH = t.disc > 0 ? 80 : 66;
        if (boxStyle !== "minimal") {
          pg.drawRectangle({ x: width - 252, y: y - totH, width: 216, height: totH + 6, borderColor: borderInk, borderWidth: 0.9, color: rgb(0.98, 0.99, 1) });
        }
        let ty = y - 14;
        pg.drawText(`Subtotal: ${t.cur} ${t.sub.toFixed(2)}`, { x: width - 240, y: ty, size: 10, font: fReg });
        ty -= 16;
        if (t.disc > 0) { pg.drawText(`Discount (${t.discPct}%): -${t.cur} ${t.disc.toFixed(2)}`, { x: width - 240, y: ty, size: 9.5, font: fReg }); ty -= 16; }
        pg.drawText(`Tax (${t.taxPct}%): ${t.cur} ${t.tax.toFixed(2)}`, { x: width - 240, y: ty, size: 10, font: fReg });
        ty -= 20;
        pg.drawText(`TOTAL: ${t.cur} ${t.total.toFixed(2)}`, { x: width - 240, y: ty, size: 12.5, font: fBold, color: rgb(0.06, 0.54, 0.28) });

        if (showSign) {
          pg.drawRectangle({ x: width - 216, y: 46, width: 180, height: 64, borderColor: borderInk, borderWidth: 0.85 });
          pg.drawText("Authorized Signatory", { x: width - 178, y: 55, size: 9, font: fBold, color: rgb(0.35, 0.4, 0.48) });
        }

        const notes = ctx.body.querySelector("#ivNotes").value;
        if (notes) {
          if (showNotesBox && boxStyle !== "minimal") {
            pg.drawRectangle({ x: 36, y: 46, width: width - 264, height: 64, borderColor: borderInk, borderWidth: 0.75 });
            pg.drawText("NOTES / PAYMENT INFO", { x: 44, y: 96, size: 7.5, font: fBold, color: rgb(0.4, 0.45, 0.52) });
          }
          wrapLines(notes, 42).slice(0, 3).forEach((ln, li) => pg.drawText(ln, { x: 44, y: 80 - li * 13, size: 9, font: fReg, color: rgb(0.35, 0.4, 0.48) }));
        }

        const out = await doc.save();
        downloadBytes(out, `${ctx.body.querySelector("#ivNum").value || "invoice"}.pdf`);
        window.showToast("Invoice PDF ready — click Download below!");
      } catch (err) {
        window.showToast(err.message);
      }
    });
  }

  /* =====================================================================
     11. TEXT / MARKDOWN / CSV / JSON / HTML / NOTEBOOK TO PDF
     (All now include full Line & Box Paper Studio options!)
     ===================================================================== */
  function mountDocCreator(tool, ctx) {
    if (tool.id === "notebook-paper-pdf") {
      ctx.body.innerHTML = `
        <div class="form-grid" style="margin-bottom:8px">
          <div class="field-group"><label>Sheet Title (optional)</label><input id="nbTitle" class="ctrl-input" value="Notebook Sheet" /></div>
          <div class="field-group"><label>Number of Pages</label><input id="nbPages" type="number" min="1" max="100" value="5" class="ctrl-input" /></div>
        </div>
        ${paperStyleControlsHtml("nb", { style: "ruled-boxed", color: "#2563eb", headerFill: "#dbeafe", spacing: 22, showFont: false, redMargin: true, headerBox: true, showSign: true })}
        <div class="studio-footer"><div class="studio-status" id="nbStatus">Generate crisp printable ruled, grid, dot, or boxed sheets.</div><button type="button" class="btn-primary-green" id="nbBtn">⚙️ Generate Paper PDF</button></div>
      `;
      bindPaperStyleSwatches(ctx.body);
      ctx.body.querySelector("#nbBtn").addEventListener("click", async () => {
        try {
          const { PDFDocument, StandardFonts, rgb } = ensurePdfLib();
          const doc = await PDFDocument.create();
          const fBold = await doc.embedFont(StandardFonts.HelveticaBold);
          const fReg = await doc.embedFont(StandardFonts.Helvetica);
          const opts = readPaperStyle(ctx.body, "nb");
          const sz = PAGE_SIZES[opts.pageSize] || PAGE_SIZES.A4;
          const title = ctx.body.querySelector("#nbTitle").value.trim() || "Notebook Sheet";
          const count = Math.max(1, Math.min(100, Number(ctx.body.querySelector("#nbPages").value) || 5));
          const sanitize = (str) => String(str || "").replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
          for (let p = 0; p < count; p++) {
            const pg = doc.addPage(sz);
            drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, p, count, sanitize);
          }
          const out = await doc.save({ useObjectStreams: true });
          downloadBytes(out, `${opts.style}-paper.pdf`);
          setStatus(ctx.body.querySelector("#nbStatus"), `Generated ${count} page(s) (${fmtSize(out.length)})!`, "success");
        } catch (err) {
          setStatus(ctx.body.querySelector("#nbStatus"), err.message || "Generation failed.", "error");
        }
      });
      return;
    }

    const sample = tool.id === "csv-to-pdf"
      ? 'Name,Role,City\nAmit,Designer,"Delhi, IN"\nPriya,Developer,"Mumbai, MH"\nRahul,Manager,Jaipur'
      : tool.id === "json-to-pdf"
      ? '{\n  "brand": "PDFFoxTools",\n  "offline": true,\n  "privacy": "100% browser-based"\n}'
      : tool.id === "markdown-to-pdf"
      ? "# Project Notes\n\n## Highlights\n- Built with PDFFoxTools\n- **100% private** browser processing\n- Export clean A4 PDFs\n\nWrite Markdown text here."
      : tool.id === "html-to-pdf"
      ? "<h2>Hello from PDFFoxTools</h2>\n<p>Edit this HTML and click <strong>Print / Save PDF</strong> to export cleanly.</p>"
      : tool.id === "rtf-to-pdf"
      ? "{\\rtf1\\ansi\\deff0 {\\fonttbl {\\f0 Arial;}} Hello from PDFFoxTools!\\par This RTF text will be cleaned before exporting to PDF.}"
      : tool.id === "eml-to-pdf"
      ? "From: sender@example.com\nTo: receiver@example.com\nSubject: Sample Invoice Email\nDate: Fri, 25 Dec 2026 10:00:00 +0530\n\nHello,\n\nPlease find the invoice details attached below.\nThank you!"
      : "Write or paste your document text here...";

    const defaultStyle = (tool.id === "csv-to-pdf" || tool.id === "json-to-pdf") ? "boxed" : "ruled-boxed";
    const showHtmlPreview = tool.id === "html-to-pdf";
    ctx.body.innerHTML = `
      <div class="field-group" style="margin-bottom:10px">
        <label>Document Title</label>
        <input id="dcTitle" class="ctrl-input" value="PDFFoxTools Document" />
      </div>
      <div class="field-group">
        <label>Content (or upload a file above)</label>
        <textarea id="dcArea" class="ctrl-textarea" rows="8">${esc(sample)}</textarea>
      </div>
      ${paperStyleControlsHtml("dc", { style: defaultStyle, color: "#2563eb", headerFill: "#dbeafe", spacing: 18, headerBox: true, showSign: true })}
      ${showHtmlPreview ? `
        <div class="live-preview-box" style="margin-top:12px">
          <div class="live-preview-label">Sandboxed Live HTML Preview (with Line / Box Style)</div>
          <iframe id="dcHtmlPrev" sandbox="" title="HTML Preview" style="width:100%;height:220px;border:1px solid var(--border);border-radius:6px;background:#fff"></iframe>
        </div>
      ` : ""}
      <div class="studio-footer">
        <div class="studio-status" id="dcStatus"></div>
        <button type="button" class="btn-primary-green" id="dcBtn">⚙️ ${showHtmlPreview ? "Print / Save PDF" : "Create PDF"}</button>
      </div>
    `;
    bindPaperStyleSwatches(ctx.body);
    const area = ctx.body.querySelector("#dcArea");
    const statusEl = ctx.body.querySelector("#dcStatus");
    const htmlPrevFrame = ctx.body.querySelector("#dcHtmlPrev");

    function buildHtmlPrintCss(opts) {
      const c = opts.color;
      const baseBg = opts.bgColor || "#ffffff";
      let bg = baseBg, border = "none", outline = "none";
      if (opts.style === "boxed" || opts.style === "ruled-boxed" || opts.style === "grid-boxed") border = `${Math.max(1, opts.thick * 1.4)}px solid ${c}`;
      if (opts.style === "double-box") { border = `${Math.max(1.5, opts.thick * 1.6)}px solid ${c}`; outline = `1px solid ${c}`; }
      if (opts.style === "ruled" || opts.style === "ruled-boxed") bg = `repeating-linear-gradient(to bottom, ${baseBg}, ${baseBg} ${opts.spacing - 1}px, ${c}55 ${opts.spacing}px)`;
      if (opts.style === "grid" || opts.style === "grid-boxed") bg = `linear-gradient(to right, ${c}44 1px, transparent 1px), linear-gradient(to bottom, ${c}44 1px, transparent 1px), ${baseBg}`;
      if (opts.style === "dots") bg = `radial-gradient(${c}77 1.2px, ${baseBg} 1.2px)`;
      const bgSize = (opts.style === "grid" || opts.style === "grid-boxed" || opts.style === "dots") ? `background-size:${opts.spacing}px ${opts.spacing}px;` : "";
      const marginRule = opts.redMargin ? `border-left:2px solid #e11d48;padding-left:16px;` : "";
      return `body{font-family:Arial,sans-serif;font-size:${opts.fontSize}pt;margin:${opts.margin}px;color:${opts.textColor};line-height:1.55;background:${bg};${bgSize}border:${border};${outline !== "none" ? `outline:${outline};outline-offset:-6px;` : ""}padding:18px;min-height:92vh;box-sizing:border-box}@media print{body{margin:12px}} .hdr-box{border:1px solid ${c};background:${opts.headerFill};color:${c};padding:8px 12px;margin-bottom:14px;font-weight:700} .inner{${marginRule}} .sig-box{margin-top:28px;margin-left:auto;width:180px;height:54px;border:1px solid ${c};background:#fff;padding:6px;text-align:center;font-size:9pt;color:${c}}`;
    }

    if (htmlPrevFrame) {
      const syncHtml = () => {
        const opts = readPaperStyle(ctx.body, "dc");
        const title = ctx.body.querySelector("#dcTitle").value || "Document";
        const hdr = opts.headerBox ? `<div class="hdr-box">${esc(title)}</div>` : "";
        const sig = opts.signBox ? `<div class="sig-box">Authorized Signatory</div>` : "";
        htmlPrevFrame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>${buildHtmlPrintCss(opts)}</style></head><body>${hdr}<div class="inner">${area.value}</div>${sig}</body></html>`;
      };
      syncHtml();
      area.addEventListener("input", syncHtml);
      ctx.body.querySelector("#dcTitle").addEventListener("input", syncHtml);
      ["dcStyle","dcSize","dcColor","dcBgCol","dcHdrFill","dcTextCol","dcThick","dcSpace","dcMargin","dcFontSize","dcRedMargin","dcHeaderBox","dcPageNum","dcSignBox"].forEach((k) => {
        const el = ctx.body.querySelector("#" + k);
        if (el) { el.addEventListener("input", syncHtml); el.addEventListener("change", syncHtml); }
      });
    }

    function parseCsvRows(raw) {
      const rows = [];
      let row = [], cur = "", inQuotes = false;
      for (let i = 0; i < raw.length; i++) {
        const ch = raw[i], next = raw[i + 1];
        if (inQuotes) {
          if (ch === '"' && next === '"') { cur += '"'; i++; }
          else if (ch === '"') inQuotes = false;
          else cur += ch;
        } else {
          if (ch === '"') inQuotes = true;
          else if (ch === ",") { row.push(cur.trim()); cur = ""; }
          else if (ch === "\n") { row.push(cur.trim()); rows.push(row); row = []; cur = ""; }
          else if (ch !== "\r") cur += ch;
        }
      }
      if (cur.length || row.length) { row.push(cur.trim()); rows.push(row); }
      return rows.filter((r) => r.some((c) => c !== ""));
    }

    function stripRtf(raw) {
      if (!/\{\s*\\rtf/i.test(raw)) return raw;
      return raw
        .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object|header|footer|generator)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, "")
        .replace(/\\par[d]?\b|\\line\b/gi, "\n")
        .replace(/\\tab\b/gi, "\t")
        .replace(/\\'([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/\\[a-z]+-?\d* ?/gi, "")
        .replace(/[{}]/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    }

    function parseEml(raw) {
      const normalized = raw.replace(/\r\n/g, "\n");
      const splitIdx = normalized.indexOf("\n\n");
      const headerBlock = splitIdx >= 0 ? normalized.slice(0, splitIdx) : "";
      let body = splitIdx >= 0 ? normalized.slice(splitIdx + 2) : normalized;
      const getHdr = (name) => {
        const m = headerBlock.match(new RegExp("^" + name + ":\\s*(.+)$", "im"));
        return m ? m[1].trim() : "";
      };
      // If MIME multipart, prefer the text/plain part
      const boundaryMatch = headerBlock.match(/boundary="?([^"\n;]+)"?/i);
      if (boundaryMatch) {
        const parts = body.split("--" + boundaryMatch[1]);
        const plainPart = parts.find((p) => /content-type:\s*text\/plain/i.test(p));
        const htmlPart = parts.find((p) => /content-type:\s*text\/html/i.test(p));
        const picked = plainPart || htmlPart;
        if (picked) {
          const pSplit = picked.indexOf("\n\n");
          let pBody = pSplit >= 0 ? picked.slice(pSplit + 2) : picked;
          if (/quoted-printable/i.test(picked)) {
            pBody = pBody.replace(/=\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
          }
          if (!plainPart) pBody = pBody.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ");
          body = pBody.trim();
        }
      }
      const meta = [
        getHdr("From") ? "From: " + getHdr("From") : "",
        getHdr("To") ? "To: " + getHdr("To") : "",
        getHdr("Date") ? "Date: " + getHdr("Date") : "",
        getHdr("Subject") ? "Subject: " + getHdr("Subject") : ""
      ].filter(Boolean);
      return (meta.length ? meta.join("\n") + "\n" + "-".repeat(60) + "\n\n" : "") + body.trim();
    }

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) return;
      try {
        area.value = await files[0].text();
        ctx.body.querySelector("#dcTitle").value = baseName(files[0].name);
        if (htmlPrevFrame) area.dispatchEvent(new Event("input"));
        setStatus(statusEl, `Loaded ${files[0].name}.`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not read file.", "error");
      }
    });

    ctx.body.querySelector("#dcBtn").addEventListener("click", async () => {
      try {
        const title = ctx.body.querySelector("#dcTitle").value || "Document";
        const opts = readPaperStyle(ctx.body, "dc");
        if (tool.id === "html-to-pdf") {
          const w = window.open("", "_blank");
          if (!w) { setStatus(statusEl, "Popup blocked — allow popups for this site to print HTML to PDF.", "error"); return; }
          const hdr = opts.headerBox ? `<div class="hdr-box">${esc(title)}</div>` : "";
          const sig = opts.signBox ? `<div class="sig-box">Authorized Signatory</div>` : "";
          w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${buildHtmlPrintCss(opts)}</style></head><body>${hdr}<div class="inner">${area.value}</div>${sig}</body></html>`);
          w.document.close();
          w.focus();
          setTimeout(() => w.print(), 250);
          setStatus(statusEl, "Print dialog opened — choose 'Save as PDF'.", "success");
          return;
        }

        const { PDFDocument, StandardFonts, rgb } = ensurePdfLib();
        const doc = await PDFDocument.create();
        const fReg = await doc.embedFont(StandardFonts.Helvetica);
        const fBold = await doc.embedFont(StandardFonts.HelveticaBold);
        const fMono = await doc.embedFont(StandardFonts.Courier);
        const pgSize = PAGE_SIZES[opts.pageSize] || PAGE_SIZES.A4;
        const sanitize = (str) => String(str || "").replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
        const bc = hexToRgb01(opts.color);
        const borderCol = rgb(bc.r, bc.g, bc.b);

        if (tool.id === "csv-to-pdf") {
          const rows = parseCsvRows(area.value);
          if (!rows.length) { setStatus(statusEl, "Enter CSV rows first.", "error"); return; }
          const colCount = Math.max(...rows.map((r) => r.length));
          const rowH = Math.max(18, opts.spacing + 2);
          let pageIdx = 0;
          let pg = doc.addPage(pgSize);
          let areaBox = drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, pageIdx, 0, sanitize);
          const left = areaBox.contentLeft, availW = areaBox.contentWidth, colW = availW / Math.max(1, colCount);
          let y = areaBox.contentTop;
          rows.forEach((r, rIdx) => {
            if (y - rowH < areaBox.contentBottom) {
              pageIdx++;
              pg = doc.addPage(pgSize);
              areaBox = drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, pageIdx, 0, sanitize);
              y = areaBox.contentTop;
            }
            const isHead = rIdx === 0;
            pg.drawRectangle({ x: left, y: y - rowH, width: availW, height: rowH, color: isHead ? rgb(0.91, 0.94, 0.98) : rgb(1, 1, 1), borderColor: borderCol, borderWidth: Math.max(0.5, opts.thick * 0.7) });
            for (let c = 0; c < colCount; c++) {
              const x = left + c * colW;
              if (c > 0) pg.drawLine({ start: { x, y }, end: { x, y: y - rowH }, thickness: Math.max(0.4, opts.thick * 0.6), color: borderCol });
              const maxChars = Math.max(6, Math.floor((colW - 8) / (opts.fontSize * 0.56)));
              pg.drawText(sanitize((r[c] || "").slice(0, maxChars)), { x: x + 4, y: y - rowH + 6, size: Math.min(11, opts.fontSize - 1), font: isHead ? fBold : fReg, color: isHead ? areaBox.borderRgb : areaBox.textRgb });
            }
            y -= rowH;
          });
          downloadBytes(await doc.save({ useObjectStreams: true }), `${title}.pdf`);
          setStatus(statusEl, `Table PDF exported (${rows.length} rows, ${opts.style})!`, "success");
          return;
        }

        if (tool.id === "markdown-to-pdf") {
          let pageIdx = 0;
          let pg = doc.addPage(pgSize);
          let areaBox = drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, pageIdx, 0, sanitize);
          let y = areaBox.contentTop;
          area.value.replace(/\r/g, "").split("\n").forEach((rawLine) => {
            const trimmed = rawLine.trim();
            if (!trimmed) { y -= opts.spacing * 0.55; return; }
            if (/^---+$/.test(trimmed)) {
              if (y < areaBox.contentBottom + 10) { pageIdx++; pg = doc.addPage(pgSize); areaBox = drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, pageIdx, 0, sanitize); y = areaBox.contentTop; }
              pg.drawLine({ start: { x: areaBox.contentLeft, y: y + 4 }, end: { x: areaBox.contentLeft + areaBox.contentWidth, y: y + 4 }, thickness: Math.max(0.6, opts.thick * 0.8), color: borderCol });
              y -= opts.spacing;
              return;
            }
            const hMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
            const isBullet = /^[-*]\s+/.test(trimmed);
            let txt = hMatch ? hMatch[2] : isBullet ? "• " + trimmed.replace(/^[-*]\s+/, "") : trimmed;
            txt = txt.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1").replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
            const sz = hMatch ? (hMatch[1].length === 1 ? opts.fontSize + 4.5 : hMatch[1].length === 2 ? opts.fontSize + 2.5 : opts.fontSize + 1) : opts.fontSize;
            const useFont = hMatch ? fBold : fReg;
            const maxChars = Math.max(24, Math.floor(areaBox.contentWidth / (sz * 0.54)));
            const wrapped = wrapLines(sanitize(txt), maxChars);
            if (hMatch) y -= 4;
            wrapped.forEach((ln) => {
              if (y < areaBox.contentBottom) { pageIdx++; pg = doc.addPage(pgSize); areaBox = drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, pageIdx, 0, sanitize); y = areaBox.contentTop; }
              pg.drawText(ln, { x: isBullet ? areaBox.contentLeft + 10 : areaBox.contentLeft, y, size: sz, font: useFont, color: hMatch ? areaBox.borderRgb : areaBox.textRgb });
              y -= Math.max(opts.spacing, sz + 5);
            });
          });
          downloadBytes(await doc.save({ useObjectStreams: true }), `${title}.pdf`);
          setStatus(statusEl, `Markdown PDF exported (${opts.style})!`, "success");
          return;
        }

        const isMono = tool.id === "json-to-pdf";
        const font = isMono ? fMono : fReg;
        let text = area.value;
        if (tool.id === "json-to-pdf") {
          try { text = JSON.stringify(JSON.parse(text), null, 2); } catch (_) {}
        } else if (tool.id === "rtf-to-pdf") {
          text = stripRtf(text);
        } else if (tool.id === "eml-to-pdf") {
          text = parseEml(text);
        }

        let pageIdx = 0;
        let pg = doc.addPage(pgSize);
        let areaBox = drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, pageIdx, 0, sanitize);
        const charW = isMono ? opts.fontSize * 0.62 : opts.fontSize * 0.52;
        const maxChars = Math.max(24, Math.floor(areaBox.contentWidth / charW));
        const lines = wrapLines(sanitize(text), maxChars);
        let y = areaBox.contentTop;
        for (const ln of lines) {
          if (y < areaBox.contentBottom) {
            pageIdx++;
            pg = doc.addPage(pgSize);
            areaBox = drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, pageIdx, 0, sanitize);
            y = areaBox.contentTop;
          }
          pg.drawText(ln, { x: areaBox.contentLeft, y, size: opts.fontSize, font, color: areaBox.textRgb });
          y -= opts.spacing;
        }
        downloadBytes(await doc.save({ useObjectStreams: true }), `${title}.pdf`);
        setStatus(statusEl, `PDF exported (${opts.style}, ${opts.pageSize})!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });
  }

  /* =====================================================================
     12. QR CODE ON PDF
     ===================================================================== */
  function mountQrPdf(tool, ctx) {
    const qrSwatches = ["#0f172a","#2563eb","#059669","#dc2626","#7c3aed","#ea580c","#0f766e","#1e3a8a"];
    ctx.body.innerHTML = `
      <div class="pp-layout">
        <div class="pp-controls">
          <div class="pp-section">
            <div class="pp-section-title">1. QR Content &amp; Pattern Style</div>
            <div class="form-grid" style="margin-bottom:6px">
              <div class="field-group"><label>QR URL or Text</label><input id="qrText" class="ctrl-input" value="https://pdffoxtools.com" /></div>
              <div class="field-group"><label>QR Module Pattern</label>
                <select id="qrPattern" class="ctrl-select">
                  <option value="classic" selected>Classic Squares</option>
                  <option value="rounded">Rounded Squares</option>
                  <option value="dots">Circular Dots</option>
                  <option value="diamond">Diamond Pattern</option>
                </select>
              </div>
              <div class="field-group"><label>QR Color</label>
                <div class="pp-swatch-row" style="margin-top:0">
                  ${qrSwatches.map((hex) => `<button type="button" class="pp-swatch ${hex === "#0f172a" ? "active" : ""}" data-qr-col="${hex}" style="background:${hex};width:22px;height:22px" title="${hex}"></button>`).join("")}
                  <input id="qrFgCol" type="color" value="#0f172a" class="ctrl-color" style="width:30px;height:24px" />
                </div>
              </div>
              <div class="field-group"><label>Background Color</label><input id="qrBgCol" type="color" value="#ffffff" class="ctrl-color" style="width:100%;height:34px" /></div>
            </div>
          </div>

          <div class="pp-section">
            <div class="pp-section-title">2. Frame Box, Label &amp; Size</div>
            <div class="form-grid" style="margin-bottom:6px">
              <div class="field-group"><label>Stamp Box Style</label>
                <select id="qrBoxStyle" class="ctrl-select">
                  <option value="plain">Plain QR (No Box)</option>
                  <option value="boxed" selected>Single Box + Label</option>
                  <option value="double-box">Double Frame Badge</option>
                  <option value="rounded-card">Rounded Card Badge</option>
                </select>
              </div>
              <div class="field-group"><label>Label Caption (optional)</label><input id="qrCaption" class="ctrl-input" value="Scan to Verify" /></div>
              <div class="field-group"><label>Size: <strong id="qrSizeV">95</strong> pt</label><input id="qrSize" type="range" min="45" max="220" value="95" /></div>
              <div class="field-group"><label>Opacity: <strong id="qrOpV">100</strong>%</label><input id="qrOp" type="range" min="25" max="100" value="100" /></div>
              <div class="field-group"><label>Apply to Pages</label>
                <select id="qrScope" class="ctrl-select">
                  <option value="current">Current Page Only</option>
                  <option value="first">First Page Only</option>
                  <option value="all" selected>All Pages</option>
                </select>
              </div>
            </div>
          </div>

          <div class="pp-section">
            <div class="pp-section-title">3. Quick Position (or Drag Directly on PDF!)</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px">
              <button type="button" class="tool-btn" data-qr-pos="0.14,0.14">Top Left</button>
              <button type="button" class="tool-btn" data-qr-pos="0.86,0.14">Top Right</button>
              <button type="button" class="tool-btn" data-qr-pos="0.5,0.5">Center</button>
              <button type="button" class="tool-btn" data-qr-pos="0.14,0.85">Bottom Left</button>
              <button type="button" class="tool-btn" data-qr-pos="0.86,0.85">Bottom Right</button>
            </div>
            <div style="margin-top:8px;text-align:center" id="qrPreview"></div>
          </div>
        </div>

        <div class="pp-preview-sticky">
          <div class="studio-controls-row" style="margin-bottom:6px">
            <div class="live-preview-label" style="margin:0">Live PDF Placement (Drag QR Anywhere!)</div>
            <div class="studio-controls-right">
              <button type="button" class="tool-btn" id="qrPrevPg">◀</button>
              <span class="ctrl-label" id="qrPgLbl">Page 1 / 1</span>
              <button type="button" class="tool-btn" id="qrNextPg">▶</button>
            </div>
          </div>
          <div class="live-preview-placeholder" id="qrEmpty">Upload a PDF above to drag &amp; place your custom QR code live on the page.</div>
          <div class="editor-canvas-stack" id="qrStack" style="display:none;max-width:100%">
            <canvas id="qrPdfC"></canvas>
            <canvas id="qrOvC" class="overlay-canvas" style="cursor:grab;touch-action:none"></canvas>
          </div>
        </div>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="qrStatus">Choose a PDF file above (or customize your QR preview first).</div>
        <button type="button" class="btn-primary-green" id="qrBtn">⚙️ Apply QR &amp; Create PDF</button>
      </div>
    `;

    const statusEl = ctx.body.querySelector("#qrStatus");
    const prevEl = ctx.body.querySelector("#qrPreview");
    const pdfC = ctx.body.querySelector("#qrPdfC");
    const ovC = ctx.body.querySelector("#qrOvC");
    const ovCtx = ovC.getContext("2d");
    let file = null, jsDoc = null, pageNum = 1, total = 1, vp1Pt = { width: 595, height: 842 };
    let nx = 0.84, ny = 0.84; // Normalized center position on page
    let qrStampCanvas = null;

    function renderPatternQrCanvas() {
      const txt = ctx.body.querySelector("#qrText").value || "https://pdffoxtools.com";
      const pattern = ctx.body.querySelector("#qrPattern").value;
      const fg = ctx.body.querySelector("#qrFgCol").value || "#0f172a";
      const bg = ctx.body.querySelector("#qrBgCol").value || "#ffffff";
      const bs = ctx.body.querySelector("#qrBoxStyle").value;
      const cap = (ctx.body.querySelector("#qrCaption").value || "").trim();

      if (!window.QRCode) return null;
      const tmp = document.createElement("div");
      const qrInst = new window.QRCode(tmp, { text: txt, width: 256, height: 256, correctLevel: window.QRCode.CorrectLevel.H });
      const mods = qrInst && qrInst._oQRCode && qrInst._oQRCode.modules;
      const count = mods ? mods.length : 25;

      const qrPx = 320;
      const pad = bs === "plain" ? 14 : 24;
      const capH = bs !== "plain" && cap ? 44 : 0;
      const outW = qrPx + pad * 2;
      const outH = qrPx + pad * 2 + capH;

      const c = document.createElement("canvas");
      c.width = outW;
      c.height = outH;
      const cc = c.getContext("2d");

      // Background / Card Frame
      cc.fillStyle = bg;
      if (bs === "rounded-card") {
        const r = 22;
        cc.beginPath(); cc.moveTo(r, 0); cc.arcTo(outW, 0, outW, outH, r); cc.arcTo(outW, outH, 0, outH, r); cc.arcTo(0, outH, 0, 0, r); cc.arcTo(0, 0, outW, 0, r); cc.closePath(); cc.fill();
        cc.strokeStyle = fg; cc.lineWidth = 6; cc.stroke();
      } else {
        cc.fillRect(0, 0, outW, outH);
        if (bs === "boxed") { cc.strokeStyle = fg; cc.lineWidth = 7; cc.strokeRect(3.5, 3.5, outW - 7, outH - 7); }
        if (bs === "double-box") { cc.strokeStyle = fg; cc.lineWidth = 6; cc.strokeRect(3, 3, outW - 6, outH - 6); cc.lineWidth = 3; cc.strokeRect(13, 13, outW - 26, outH - 26); }
      }

      // Draw patterned QR modules
      const cell = qrPx / count;
      cc.fillStyle = fg;
      if (mods) {
        for (let r = 0; r < count; r++) {
          for (let col = 0; col < count; col++) {
            if (!mods[r][col]) continue;
            const x = pad + col * cell;
            const y = pad + r * cell;
            const isFinder = (r < 7 && col < 7) || (r < 7 && col >= count - 7) || (r >= count - 7 && col < 7);
            if (pattern === "dots" && !isFinder) {
              cc.beginPath();
              cc.arc(x + cell / 2, y + cell / 2, cell * 0.44, 0, Math.PI * 2);
              cc.fill();
            } else if (pattern === "rounded" && !isFinder) {
              const rr = cell * 0.28;
              const s = cell * 0.92;
              const ox = x + cell * 0.04, oy = y + cell * 0.04;
              cc.beginPath(); cc.moveTo(ox + rr, oy); cc.arcTo(ox + s, oy, ox + s, oy + s, rr); cc.arcTo(ox + s, oy + s, ox, oy + s, rr); cc.arcTo(ox, oy + s, ox, oy, rr); cc.arcTo(ox, oy, ox + s, oy, rr); cc.closePath(); cc.fill();
            } else if (pattern === "diamond" && !isFinder) {
              const cx = x + cell / 2, cy = y + cell / 2, rad = cell * 0.5;
              cc.beginPath(); cc.moveTo(cx, cy - rad); cc.lineTo(cx + rad, cy); cc.lineTo(cx, cy + rad); cc.lineTo(cx - rad, cy); cc.closePath(); cc.fill();
            } else {
              cc.fillRect(x, y, cell + 0.5, cell + 0.5);
            }
          }
        }
      } else {
        const fallback = tmp.querySelector("canvas");
        if (fallback) cc.drawImage(fallback, pad, pad, qrPx, qrPx);
      }

      if (bs !== "plain" && cap) {
        cc.fillStyle = fg;
        cc.font = "800 24px Arial, sans-serif";
        cc.textAlign = "center";
        cc.textBaseline = "middle";
        cc.fillText(cap.slice(0, 24), outW / 2, qrPx + pad + capH * 0.42);
      }

      // Update mini preview swatch box
      qrStampCanvas = c;
      prevEl.innerHTML = "";
      const mini = document.createElement("img");
      mini.src = c.toDataURL("image/png");
      mini.alt = "QR preview";
      mini.style.width = "108px";
      mini.style.borderRadius = "6px";
      mini.style.boxShadow = "0 2px 8px rgba(0,0,0,0.12)";
      prevEl.appendChild(mini);
      drawQrOverlay();
      return c;
    }

    function drawQrOverlay() {
      if (!jsDoc || !qrStampCanvas) return;
      ovCtx.clearRect(0, 0, ovC.width, ovC.height);
      const szPt = Number(ctx.body.querySelector("#qrSize").value) || 95;
      const op = Math.max(0.25, Math.min(1, (Number(ctx.body.querySelector("#qrOp").value) || 100) / 100));
      ctx.body.querySelector("#qrSizeV").textContent = szPt;
      ctx.body.querySelector("#qrOpV").textContent = Math.round(op * 100);
      const sx = ovC.width / vp1Pt.width;
      const dw = szPt * sx;
      const dh = dw * (qrStampCanvas.height / qrStampCanvas.width);
      const dx = nx * ovC.width - dw / 2;
      const dy = ny * ovC.height - dh / 2;
      ovCtx.save();
      ovCtx.globalAlpha = op;
      ovCtx.drawImage(qrStampCanvas, dx, dy, dw, dh);
      ovCtx.globalAlpha = 1;
      ovCtx.strokeStyle = "#2563eb";
      ovCtx.lineWidth = 1.5;
      ovCtx.setLineDash([5, 3]);
      ovCtx.strokeRect(dx - 2, dy - 2, dw + 4, dh + 4);
      ovCtx.restore();
    }

    async function showQrPage(n) {
      if (!jsDoc) return;
      pageNum = Math.max(1, Math.min(total, n));
      await renderPdfPage(jsDoc, pageNum, 1.0, pdfC);
      const vp = (await jsDoc.getPage(pageNum)).getViewport({ scale: 1 });
      vp1Pt = { width: vp.width, height: vp.height };
      ovC.width = pdfC.width;
      ovC.height = pdfC.height;
      ctx.body.querySelector("#qrPgLbl").textContent = `Page ${pageNum} / ${total}`;
      drawQrOverlay();
    }

    // Drag or click directly on PDF canvas to place QR
    let qrDrag = false;
    const placeQr = (e) => {
      const r = ovC.getBoundingClientRect();
      nx = Math.max(0.05, Math.min(0.95, (e.clientX - r.left) / r.width));
      ny = Math.max(0.05, Math.min(0.95, (e.clientY - r.top) / r.height));
      drawQrOverlay();
    };
    ovC.addEventListener("pointerdown", (e) => { if (!jsDoc) return; qrDrag = true; ovC.style.cursor = "grabbing"; ovC.setPointerCapture(e.pointerId); placeQr(e); });
    ovC.addEventListener("pointermove", (e) => { if (qrDrag) placeQr(e); });
    ovC.addEventListener("pointerup", () => { qrDrag = false; ovC.style.cursor = "grab"; });

    ctx.body.querySelectorAll("[data-qr-col]").forEach((sw) => {
      sw.addEventListener("click", () => {
        ctx.body.querySelectorAll("[data-qr-col]").forEach((s) => s.classList.toggle("active", s === sw));
        ctx.body.querySelector("#qrFgCol").value = sw.dataset.qrCol;
        renderPatternQrCanvas();
      });
    });
    ctx.body.querySelectorAll("[data-qr-pos]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [x, y] = btn.dataset.qrPos.split(",").map(Number);
        nx = x; ny = y;
        drawQrOverlay();
      });
    });
    ["qrText","qrPattern","qrFgCol","qrBgCol","qrBoxStyle","qrCaption"].forEach((k) => {
      const el = ctx.body.querySelector("#" + k);
      if (el) { el.addEventListener("input", renderPatternQrCanvas); el.addEventListener("change", renderPatternQrCanvas); }
    });
    ["qrSize","qrOp"].forEach((k) => {
      const el = ctx.body.querySelector("#" + k);
      if (el) el.addEventListener("input", drawQrOverlay);
    });
    ctx.body.querySelector("#qrPrevPg").addEventListener("click", () => showQrPage(pageNum - 1));
    ctx.body.querySelector("#qrNextPg").addEventListener("click", () => showQrPage(pageNum + 1));

    renderPatternQrCanvas();

    wireFilePicker(tool, ctx, async (files) => {
      file = files[0] || null;
      if (!file) {
        jsDoc = null;
        ctx.body.querySelector("#qrEmpty").style.display = "flex";
        ctx.body.querySelector("#qrStack").style.display = "none";
        setStatus(statusEl, "Choose a PDF file above.");
        return;
      }
      try {
        jsDoc = await openPdfJs(await readBytes(file));
        total = jsDoc.numPages;
        ctx.body.querySelector("#qrEmpty").style.display = "none";
        ctx.body.querySelector("#qrStack").style.display = "inline-block";
        await showQrPage(1);
        renderPatternQrCanvas();
        setStatus(statusEl, `Loaded ${file.name} (${total} page(s)). Drag the QR code to exact position!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not open PDF.", "error");
      }
    });

    ctx.body.querySelector("#qrBtn").addEventListener("click", async () => {
      if (!file) { setStatus(statusEl, "Select a PDF first.", "error"); return; }
      try {
        const c = renderPatternQrCanvas();
        if (!c) throw new Error("QR library still loading.");
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.load(await readBytes(file), { ignoreEncryption: true });
        const img = await doc.embedPng(c.toDataURL("image/png"));
        const szPt = Number(ctx.body.querySelector("#qrSize").value) || 95;
        const op = Math.max(0.25, Math.min(1, (Number(ctx.body.querySelector("#qrOp").value) || 100) / 100));
        const scope = ctx.body.querySelector("#qrScope").value;
        const targets = scope === "all" ? doc.getPages() : scope === "current" ? [doc.getPage(pageNum - 1)] : [doc.getPage(0)];
        targets.forEach((pg) => {
          const { width, height } = pg.getSize();
          const dw = szPt;
          const dh = dw * (c.height / c.width);
          const x = nx * width - dw / 2;
          const y = height - ny * height - dh / 2;
          pg.drawImage(img, { x, y, width: dw, height: dh, opacity: op });
        });
        const out = await doc.save({ useObjectStreams: true });
        downloadBytes(out, `${baseName(file.name)}-qr.pdf`);
        setStatus(statusEl, `QR code stamped (${fmtSize(out.length)})!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });
  }

  /* =====================================================================
     13. IMAGES TO PDF / PNG TO PDF / SCAN TO PDF
     ===================================================================== */
  function mountImagesToPdf(tool, ctx) {
    const isScan = tool.id === "scan-to-pdf";
    ctx.body.innerHTML = `
      <div class="form-grid">
        <div class="field-group"><label>Page Size</label><select id="i2pSize" class="ctrl-select"><option value="A4">A4</option><option value="Letter">Letter</option><option value="fit">Fit to Image</option></select></div>
        <div class="field-group"><label>Margin (pt)</label><input id="i2pMargin" type="number" min="0" max="72" value="18" class="ctrl-input" /></div>
        <div class="field-group"><label>Output Quality Mode</label><select id="i2pMode" class="ctrl-select"><option value="jpg" selected>High-Quality JPG (Balanced Size)</option><option value="png">Lossless PNG (Sharpest Quality)</option></select></div>
        <div class="field-group"><label>JPG Quality: <strong id="i2pQVal">92</strong>%</label><input id="i2pQ" type="range" min="50" max="98" step="1" value="92" /></div>
        ${isScan ? `<div class="field-group"><label>Scan Filter</label><select id="i2pFilter" class="ctrl-select"><option value="bw">Clean B&amp;W Document</option><option value="contrast">High Contrast Color</option><option value="none">Original Photo</option></select></div>` : ""}
      </div>
      <div class="live-preview-box">
        <div class="live-preview-label">Live Preview</div>
        <div class="live-preview-placeholder" id="i2pEmpty">Select one or more images above to preview them here.</div>
        <div class="thumb-grid" id="i2pGrid" style="display:none"></div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="i2pStatus">Select one or more images above.</div>
        <button type="button" class="btn-primary-green" id="i2pBtn">⚙️ Create PDF</button>
      </div>
    `;
    const statusEl = ctx.body.querySelector("#i2pStatus");
    const i2pEmpty = ctx.body.querySelector("#i2pEmpty");
    const i2pQEl = ctx.body.querySelector("#i2pQ");
    if (i2pQEl) i2pQEl.addEventListener("input", () => (ctx.body.querySelector("#i2pQVal").textContent = i2pQEl.value));
    const i2pGrid = ctx.body.querySelector("#i2pGrid");
    let previewUrls = [];
    const picker = wireFilePicker(tool, ctx, (files) => {
      previewUrls.forEach((u) => URL.revokeObjectURL(u));
      previewUrls = [];
      setStatus(statusEl, files.length ? `${files.length} image(s) ready.` : "Select one or more images above.");
      if (!files.length) {
        i2pGrid.style.display = "none";
        i2pEmpty.style.display = "block";
        i2pGrid.innerHTML = "";
        return;
      }
      i2pEmpty.style.display = "none";
      i2pGrid.style.display = "grid";
      i2pGrid.innerHTML = files.map((f, i) => {
        const u = URL.createObjectURL(f);
        previewUrls.push(u);
        return `
        <div class="thumb-card">
          <img src="${u}" alt="${esc(f.name)}" />
          <div class="thumb-meta">#${i + 1} • ${fmtSize(f.size)}</div>
        </div>
      `;
      }).join("");
    });

    ctx.body.querySelector("#i2pBtn").addEventListener("click", async () => {
      const files = picker.getFiles();
      if (!files.length) { setStatus(statusEl, "Select at least 1 image.", "error"); return; }
      try {
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.create();
        const sizeOpt = ctx.body.querySelector("#i2pSize").value;
        const margin = Math.max(0, Number(ctx.body.querySelector("#i2pMargin").value) || 0);
        const filter = isScan ? ctx.body.querySelector("#i2pFilter").value : "none";

        for (const f of files) {
          const im = await loadImage(f);
          const c = document.createElement("canvas");
          c.width = im.naturalWidth;
          c.height = im.naturalHeight;
          const cc = c.getContext("2d");
          cc.fillStyle = "#ffffff";
          cc.fillRect(0, 0, c.width, c.height);
          if (filter === "bw") cc.filter = "grayscale(1) contrast(1.45) brightness(1.08)";
          else if (filter === "contrast") cc.filter = "contrast(1.28) brightness(1.05)";
          cc.drawImage(im, 0, 0);
          const modeOut = ctx.body.querySelector("#i2pMode")?.value || "jpg";
          const qVal = Math.max(0.5, Math.min(0.98, (Number(ctx.body.querySelector("#i2pQ")?.value) || 92) / 100));
          let emb;
          if (modeOut === "png") {
            const png = await new Promise((res) => c.toBlob(res, "image/png"));
            emb = await doc.embedPng(new Uint8Array(await png.arrayBuffer()));
          } else {
            const jpg = await new Promise((res) => c.toBlob(res, "image/jpeg", qVal));
            emb = await doc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
          }

          if (sizeOpt === "fit") {
            const pg = doc.addPage([c.width, c.height]);
            pg.drawImage(emb, { x: 0, y: 0, width: c.width, height: c.height });
          } else {
            const [pw, ph] = PAGE_SIZES[sizeOpt] || PAGE_SIZES.A4;
            const pg = doc.addPage([pw, ph]);
            const availW = pw - margin * 2;
            const availH = ph - margin * 2;
            const sc = Math.min(availW / c.width, availH / c.height);
            const dw = c.width * sc, dh = c.height * sc;
            pg.drawImage(emb, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
          }
        }
        const out = await doc.save();
        downloadBytes(out, `${tool.id}.pdf`);
        setStatus(statusEl, `Created ${files.length}-page PDF (${fmtSize(out.length)})!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });
  }

  /* =====================================================================
     14. PDF TO JPG / PNG / ZIP / SNAPSHOT
     ===================================================================== */
  function mountPdfToImages(tool, ctx) {
    const isPng = tool.id === "pdf-to-png" || tool.id === "pdf-snapshot";
    ctx.body.innerHTML = `
      <div class="form-grid">
        <div class="field-group"><label>Output Format</label><select id="p2iFmt" class="ctrl-select"><option value="image/jpeg" ${!isPng ? "selected" : ""}>JPG</option><option value="image/png" ${isPng ? "selected" : ""}>PNG (Lossless)</option></select></div>
        <div class="field-group"><label>Resolution Scale</label><select id="p2iScale" class="ctrl-select"><option value="1.5">Standard (1.5x / ~108 DPI)</option><option value="2" selected>High (2x / ~144 DPI)</option><option value="3">Print Sharp (3x / ~216 DPI)</option><option value="4">Ultra Studio (4x / ~288 DPI)</option></select></div>
        <div class="field-group"><label>JPG Quality: <strong id="p2iQVal">92</strong>%</label><input id="p2iQ" type="range" min="50" max="98" step="1" value="92" /></div>
      </div>
      <div class="canvas-stage" id="p2iStage"><div class="canvas-empty-msg">Choose a PDF to render images.</div></div>
      <div class="studio-footer">
        <div class="studio-status" id="p2iStatus"></div>
        <button type="button" class="btn-primary-green" id="p2iZipBtn">⚙️ Create Images ZIP</button>
      </div>
    `;
    const stage = ctx.body.querySelector("#p2iStage");
    const statusEl = ctx.body.querySelector("#p2iStatus");
    let file = null, rendered = [], p2iUrls = [];

    async function run() {
      if (!file) return;
      try {
        p2iUrls.forEach((u) => URL.revokeObjectURL(u));
        p2iUrls = [];
        const mime = ctx.body.querySelector("#p2iFmt").value;
        const ext = mime === "image/png" ? "png" : "jpg";
        const sc = Number(ctx.body.querySelector("#p2iScale").value) || 2;
        const jsDoc = await openPdfJs(await readBytes(file));
        rendered = [];
        stage.innerHTML = `<div class="thumb-grid" id="p2iGrid"></div>`;
        const grid = stage.querySelector("#p2iGrid");

        for (let i = 1; i <= jsDoc.numPages; i++) {
          setStatus(statusEl, `Rendering page ${i} / ${jsDoc.numPages}...`);
          const c = document.createElement("canvas");
          await renderPdfPage(jsDoc, i, sc, c);
          const p2iQ = Math.max(0.5, Math.min(0.98, (Number(ctx.body.querySelector("#p2iQ")?.value) || 92) / 100));
          const blob = await new Promise((res) => c.toBlob(res, mime, p2iQ));
          const url = URL.createObjectURL(blob);
          p2iUrls.push(url);
          const fname = `${baseName(file.name)}-page-${i}.${ext}`;
          rendered.push({ blob, fname });

          const card = document.createElement("div");
          card.className = "thumb-card";
          card.innerHTML = `<img src="${url}" alt="Page ${i}" /><div class="thumb-meta">Page ${i} • ${fmtSize(blob.size)}</div><button type="button" class="btn-secondary" style="margin-top:5px;padding:4px 8px;font-size:0.7rem">Download</button>`;
          card.querySelector("button").addEventListener("click", () => downloadBlob(blob, fname));
          grid.appendChild(card);
        }
        setStatus(statusEl, `Rendered ${rendered.length} page(s)!`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    }

    wireFilePicker(tool, ctx, (files) => { file = files[0] || null; run(); });
    ctx.body.querySelector("#p2iFmt").addEventListener("change", run);
    ctx.body.querySelector("#p2iScale").addEventListener("change", run);
    const p2iQEl = ctx.body.querySelector("#p2iQ");
    if (p2iQEl) {
      p2iQEl.addEventListener("input", () => (ctx.body.querySelector("#p2iQVal").textContent = p2iQEl.value));
      p2iQEl.addEventListener("change", run);
    }
    ctx.body.querySelector("#p2iZipBtn").addEventListener("click", async () => {
      if (!rendered.length) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      if (!window.JSZip) { setStatus(statusEl, "ZIP library is still loading. Please retry.", "error"); return; }
      try {
        const zip = new window.JSZip();
        rendered.forEach((r) => zip.file(r.fname, r.blob));
        downloadBlob(await zip.generateAsync({ type: "blob" }), `${baseName(file.name)}-images.zip`);
        setStatus(statusEl, "ZIP archive ready below!", "success");
      } catch (err) {
        setStatus(statusEl, err.message || "ZIP export failed.", "error");
      }
    });
  }

  /* =====================================================================
     15. TEXT / OCR / WORD / EXCEL / SUMMARIZER / TRANSLATE
     ===================================================================== */
  function mountTextExtractor(tool, ctx) {
    const isTrans = tool.id === "translate-pdf";
    const isSum = tool.id === "ai-summarizer";
    ctx.body.innerHTML = `
      ${isTrans ? `
        <div class="form-grid" style="margin-bottom:10px">
          <div class="field-group">
            <label>Target Translation Language</label>
            <select id="txLang" class="ctrl-select">
              <option value="hi" selected>Hindi (हिन्दी)</option>
              <option value="mr">Marathi (मराठी)</option>
              <option value="en">English</option>
              <option value="bn">Bengali (বাংলা)</option>
              <option value="ta">Tamil (தமிழ்)</option>
              <option value="te">Telugu (తెలుగు)</option>
              <option value="gu">Gujarati (ગુજરાતી)</option>
              <option value="ur">Urdu (اردو)</option>
              <option value="es">Spanish (Español)</option>
              <option value="fr">French (Français)</option>
              <option value="de">German (Deutsch)</option>
              <option value="ar">Arabic (العربية)</option>
              <option value="pt">Portuguese</option>
              <option value="ja">Japanese</option>
              <option value="zh-CN">Chinese (Simplified)</option>
            </select>
          </div>
        </div>
        <p class="studio-subtitle" style="margin-bottom:10px">Text is extracted 100% locally first. Clicking <strong>Open in Google Translate</strong> opens Google Translate in a new tab with up to 1,800 characters at a time.</p>
      ` : ""}
      ${tool.id === "pdf-ocr" ? `<p class="studio-subtitle" style="margin-bottom:10px">Extracts embedded selectable text from digital PDFs locally. Scanned image-only PDFs without a text layer cannot be OCR'd offline in this tool.</p>` : ""}
      <div class="field-group">
        <label>${isSum ? "Local Summary, Stats & Key Keywords" : "Extracted Content"}</label>
        <textarea id="txOut" class="ctrl-textarea" rows="10" placeholder="Upload a PDF above to extract text locally..."></textarea>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="txStatus"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-secondary" id="txCopy">Copy Text</button>
          ${isTrans ? `<button type="button" class="btn-primary-green" id="txTrans">🌐 Open in Google Translate</button>` : ""}
          ${tool.id === "pdf-to-word" ? `<button type="button" class="btn-primary-green" id="txWord">⚙️ Create Word (.DOC)</button>` : ""}
          ${tool.id === "pdf-to-excel" ? `<button type="button" class="btn-primary-green" id="txCsv">⚙️ Create Excel (.CSV)</button>` : ""}
          ${(tool.id === "pdf-ocr" || isSum) ? `<button type="button" class="btn-primary-green" id="txTxt">⚙️ Create TXT</button>` : ""}
        </div>
      </div>
    `;
    const out = ctx.body.querySelector("#txOut");
    const statusEl = ctx.body.querySelector("#txStatus");
    let file = null;
    let csvContent = "";

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) return;
      file = files[0];
      try {
        setStatus(statusEl, "Extracting text locally...");
        const jsDoc = await openPdfJs(await readBytes(file));
        let fullText = "";
        let emptyPages = 0;
        const csvLines = [];
        for (let i = 1; i <= jsDoc.numPages; i++) {
          const pg = await jsDoc.getPage(i);
          const tc = await pg.getTextContent();
          const rowMap = new Map();
          tc.items.forEach((it) => {
            const y = Math.round(it.transform[5] / 5) * 5;
            if (!rowMap.has(y)) rowMap.set(y, []);
            rowMap.get(y).push(it.str);
          });
          const sortedYs = Array.from(rowMap.keys()).sort((a, b) => b - a);
          const pageLines = sortedYs.map((y) => rowMap.get(y).join(" ").trim()).filter(Boolean);
          if (!pageLines.length) emptyPages++;
          fullText += `\n--- Page ${i} ---\n` + pageLines.join("\n") + "\n";
          sortedYs.forEach((y) => {
            const cells = rowMap.get(y).map((c) => `"${String(c).replace(/"/g, '""')}"`);
            if (cells.length) csvLines.push(cells.join(","));
          });
        }
        csvContent = csvLines.join("\n");

        if (isSum) {
          const cleanBody = fullText.replace(/--- Page \d+ ---/g, " ").replace(/\s+/g, " ").trim();
          const words = cleanBody.split(/\s+/).filter(Boolean);
          const stop = new Set(["the","and","for","that","this","with","from","your","have","are","was","were","will","into","about","not","but","you","our","has","can","more","one","all","its","their","they","been","also","than","then","when","which","who","what"]);
          const freq = new Map();
          words.forEach((w) => {
            const k = w.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, "");
            if (k.length >= 4 && !stop.has(k)) freq.set(k, (freq.get(k) || 0) + 1);
          });
          const topKw = Array.from(freq.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} (${n})`);
          const sentences = cleanBody.split(/(?<=[.?!।])\s+/).map((s) => s.trim()).filter((s) => s.length > 30);
          const scored = sentences.map((s, idx) => {
            let score = 0;
            s.toLowerCase().split(/\W+/).forEach((w) => { if (freq.has(w)) score += freq.get(w); });
            return { s, idx, score: score / Math.max(6, Math.sqrt(s.split(/\s+/).length)) };
          }).sort((a, b) => b.score - a.score).slice(0, 6).sort((a, b) => a.idx - b.idx);
          const top = scored.map((x) => "• " + x.s).join("\n");
          out.value =
            `Pages: ${jsDoc.numPages} | Words: ${words.length} | Characters: ${cleanBody.length} | Est. Reading Time: ${Math.max(1, Math.ceil(words.length / 200))} min\n` +
            `Top Keywords: ${topKw.join(", ") || "N/A"}\n\n` +
            `Key Sentences (Local Frequency Ranking):\n${top || "No long embedded sentences found (this PDF may be scanned)."}`;
        } else {
          out.value = fullText.trim() || "No embedded text found (this PDF appears to be a scanned image).";
        }
        const warn = emptyPages ? ` (${emptyPages} page(s) had no selectable text)` : "";
        setStatus(statusEl, `Done! Extracted from ${jsDoc.numPages} page(s)${warn}.`, "success");
      } catch (err) {
        setStatus(statusEl, err.message, "error");
      }
    });

    ctx.body.querySelector("#txCopy").addEventListener("click", () => {
      if (!out.value) return;
      navigator.clipboard?.writeText(out.value);
      window.showToast("Copied to clipboard!");
    });
    const trans = ctx.body.querySelector("#txTrans");
    if (trans) trans.addEventListener("click", () => {
      if (!out.value.trim()) { setStatus(statusEl, "Upload a PDF first to extract text.", "error"); return; }
      const tl = ctx.body.querySelector("#txLang")?.value || "hi";
      window.open("https://translate.google.com/?sl=auto&tl=" + encodeURIComponent(tl) + "&text=" + encodeURIComponent(out.value.slice(0, 1800)), "_blank", "noopener");
    });
    const word = ctx.body.querySelector("#txWord");
    if (word) word.addEventListener("click", () => {
      if (!out.value.trim()) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      const html = `<html><body><pre style="font-family:Arial,sans-serif;white-space:pre-wrap">${esc(out.value)}</pre></body></html>`;
      downloadBlob(new Blob([html], { type: "application/msword" }), `${baseName(file?.name)}.doc`);
    });
    const csv = ctx.body.querySelector("#txCsv");
    if (csv) csv.addEventListener("click", () => {
      if (!out.value.trim() && !csvContent) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      downloadBlob(new Blob([csvContent || out.value], { type: "text/csv;charset=utf-8" }), `${baseName(file?.name)}.csv`);
    });
    const txt = ctx.body.querySelector("#txTxt");
    if (txt) txt.addEventListener("click", () => {
      if (!out.value.trim()) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      downloadBlob(new Blob([out.value], { type: "text/plain;charset=utf-8" }), `${baseName(file?.name)}.txt`);
    });
  }

  /* =====================================================================
     15d. PRO OFFICE OOXML HELPERS + WORD / EXCEL / PPT / OCR STUDIOS
     ===================================================================== */
  function xmlEsc(str) {
    return String(str ?? "")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function excelColLetter(idx0) {
    let n = idx0 + 1, s = "";
    while (n > 0) {
      const r = (n - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function dataUrlToUint8(dataUrl) {
    const b64 = String(dataUrl || "").split(",")[1] || "";
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  async function extractPdfLinesWithCoords(jsDoc, pageNum) {
    const pg = await jsDoc.getPage(pageNum);
    const tc = await pg.getTextContent();
    const vp = pg.getViewport({ scale: 1 });
    const rows = [];
    (tc.items || []).forEach((it) => {
      const raw = String(it.str || "");
      if (!raw.trim()) return;
      const x = it.transform ? it.transform[4] : 0;
      const y = it.transform ? it.transform[5] : 0;
      const h = it.height || (it.transform ? Math.abs(it.transform[3]) : 10) || 10;
      const w = it.width || (raw.length * h * 0.45);
      let bucket = rows.find((r) => Math.abs(r.y - y) <= Math.max(2.5, h * 0.45));
      if (!bucket) { bucket = { y, maxH: h, items: [] }; rows.push(bucket); }
      bucket.maxH = Math.max(bucket.maxH, h);
      bucket.items.push({ x, w, h, str: raw });
    });
    rows.sort((a, b) => b.y - a.y);
    rows.forEach((r) => r.items.sort((a, b) => a.x - b.x));
    return { rows, width: vp.width, height: vp.height };
  }

  function rowsToCleanText(rows) {
    return rows.map((r) => {
      let line = "", prevEnd = null;
      r.items.forEach((it) => {
        if (prevEnd !== null && !line.endsWith(" ") && !it.str.startsWith(" ")) {
          const gap = it.x - prevEnd;
          if (gap > Math.max(1.5, it.h * 0.2)) line += " ";
        }
        line += it.str;
        prevEnd = it.x + it.w;
      });
      return line.replace(/\s+/g, " ").trim();
    }).filter(Boolean);
  }

  function rowsToTableCells(rows, colGapMult = 1.45) {
    // Cluster X-positions across all rows into columns when items align vertically
    const segments = [];
    rows.forEach((r) => {
      // First merge touching items within the same cell
      const merged = [];
      r.items.forEach((it) => {
        const last = merged[merged.length - 1];
        const gapThresh = Math.max(4, it.h * 0.55 * colGapMult);
        if (last && (it.x - (last.x + last.w)) <= gapThresh) {
          const sep = (it.x - (last.x + last.w)) > 1.2 ? " " : "";
          last.str = (last.str + sep + it.str).replace(/\s+/g, " ").trim();
          last.w = Math.max(last.w, (it.x + it.w) - last.x);
        } else {
          merged.push({ x: it.x, w: it.w, h: it.h, str: it.str.trim() });
        }
      });
      segments.push(merged);
    });

    // Build column anchor X starts by clustering similar start positions
    const anchors = [];
    segments.forEach((seg) => {
      seg.forEach((cell) => {
        const found = anchors.find((a) => Math.abs(a.x - cell.x) <= 18);
        if (found) {
          found.sum += cell.x; found.cnt++; found.x = found.sum / found.cnt;
        } else {
          anchors.push({ x: cell.x, sum: cell.x, cnt: 1 });
        }
      });
    });
    anchors.sort((a, b) => a.x - b.x);
    if (anchors.length > 24) {
      // Too many micro-columns; fall back directly to merged segments per row
      return segments.map((seg) => seg.map((c) => c.str));
    }

    const colCount = Math.max(1, anchors.length);
    const out = [];
    segments.forEach((seg) => {
      const rowArr = new Array(colCount).fill("");
      seg.forEach((cell) => {
        let bestIdx = 0, bestDist = Infinity;
        anchors.forEach((a, idx) => {
          const d = Math.abs(a.x - cell.x);
          if (d < bestDist) { bestDist = d; bestIdx = idx; }
        });
        rowArr[bestIdx] = rowArr[bestIdx] ? `${rowArr[bestIdx]} ${cell.str}` : cell.str;
      });
      if (rowArr.some((c) => c !== "")) out.push(rowArr);
    });
    // Drop completely empty columns
    const keepCols = [];
    for (let c = 0; c < colCount; c++) {
      if (out.some((r) => (r[c] || "").trim() !== "")) keepCols.push(c);
    }
    return out.map((r) => keepCols.map((c) => r[c] || ""));
  }

  /* Pure-JS real .DOCX builder via JSZip */
  async function buildDocxBlob(pages, opts) {
    if (!window.JSZip) throw new Error("ZIP engine is still loading. Retry in a second.");
    const zip = new window.JSZip();
    const fontName = opts.font || "Calibri";
    const halfPts = Math.round((Number(opts.fontSize) || 11) * 2);
    const lineTwips = Math.round((Number(opts.lineSpacing) || 1.15) * 240);
    const addBreaks = !!opts.pageBreaks;
    const addHeaders = !!opts.pageHeaders;
    const hybrid = opts.mode === "hybrid";

    const relsExtra = [];
    const mediaTypes = [];
    let bodyXml = "";
    let rIdCounter = 10;

    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i];
      if (addBreaks && i > 0) {
        bodyXml += `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
      }
      if (addHeaders) {
        bodyXml += `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="2563EB"/><w:sz w:val="20"/></w:rPr><w:t>Page ${pg.num}</w:t></w:r></w:p>`;
      }
      if (hybrid && pg.imgDataUrl) {
        const rid = `rId${rIdCounter++}`;
        const fname = `page${pg.num}.jpg`;
        zip.file(`word/media/${fname}`, dataUrlToUint8(pg.imgDataUrl));
        relsExtra.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${fname}"/>`);
        if (!mediaTypes.includes("jpg")) mediaTypes.push("jpg");
        // Fit nicely on A4 content width (~6.5 in = 5943600 EMU)
        const maxEmuW = 5943600;
        const ratio = (pg.imgH || 1400) / (pg.imgW || 1000);
        const emuH = Math.min(8200000, Math.round(maxEmuW * ratio));
        const emuW = Math.round(emuH / ratio);
        bodyXml += `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${emuW}" cy="${emuH}"/><wp:docPr id="${i + 1}" name="Page ${pg.num}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${i + 1}" name="${fname}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emuW}" cy="${emuH}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
      }
      const lines = (pg.lines && pg.lines.length) ? pg.lines : String(pg.text || "").split(/\r?\n/);
      lines.forEach((rawLine) => {
        const ln = String(rawLine || "");
        if (!ln.trim()) { bodyXml += `<w:p/>`; return; }
        const isHeading = ln.length < 75 && ((ln === ln.toUpperCase() && /[A-Z]/.test(ln)) || /^#{1,3}\s/.test(ln));
        const cleanLn = ln.replace(/^#{1,3}\s+/, "");
        const bTag = isHeading ? "<w:b/>" : "";
        const szVal = isHeading ? halfPts + 4 : halfPts;
        bodyXml += `<w:p><w:pPr><w:spacing w:after="100" w:line="${lineTwips}" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${xmlEsc(fontName)}" w:hAnsi="${xmlEsc(fontName)}" w:cs="${xmlEsc(fontName)}"/>${bTag}<w:sz w:val="${szVal}"/><w:szCs w:val="${szVal}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(cleanLn)}</w:t></w:r></w:p>`;
      });
    }

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${mediaTypes.includes("jpg") ? `<Default Extension="jpg" ContentType="image/jpeg"/>` : ""}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

    const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  ${relsExtra.join("\n  ")}
</Relationships>`;

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr><w:rFonts w:ascii="${xmlEsc(fontName)}" w:hAnsi="${xmlEsc(fontName)}"/><w:sz w:val="${halfPts}"/></w:rPr>
  </w:style>
</w:styles>`;

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyXml}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>
  </w:body>
</w:document>`;

    zip.file("[Content_Types].xml", contentTypes);
    zip.file("_rels/.rels", rootRels);
    zip.file("word/_rels/document.xml.rels", docRels);
    zip.file("word/styles.xml", stylesXml);
    zip.file("word/document.xml", documentXml);
    return await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }

  /* Pure-JS real multi-sheet .XLSX builder via JSZip */
  async function buildXlsxBlob(sheets, opts) {
    if (!window.JSZip) throw new Error("ZIP engine is still loading. Retry in a second.");
    const zip = new window.JSZip();
    const boldHeader = opts.boldHeader !== false;

    const overrides = sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("\n  ");
    const sheetEntries = sheets.map((sh, i) => {
      const safeName = xmlEsc(String(sh.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || `Sheet${i + 1}`);
      return `<sheet name="${safeName}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`;
    }).join("\n    ");
    const wbRels = sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("\n  ");

    sheets.forEach((sh, i) => {
      const rows = sh.rows || [];
      let maxCols = 1;
      const colWidths = [];
      rows.forEach((r) => {
        if (r.length > maxCols) maxCols = r.length;
        r.forEach((val, ci) => {
          const len = String(val ?? "").length;
          colWidths[ci] = Math.min(48, Math.max(colWidths[ci] || 10, len + 3));
        });
      });
      const colsXml = colWidths.map((w, ci) => `<col min="${ci + 1}" max="${ci + 1}" width="${w}" customWidth="1"/>`).join("");
      const sheetDataXml = rows.map((r, ri) => {
        const isHdr = boldHeader && ri === 0;
        const cells = r.map((val, ci) => {
          const ref = `${excelColLetter(ci)}${ri + 1}`;
          const strVal = String(val ?? "");
          const sAttr = isHdr ? ` s="1"` : "";
          const numClean = strVal.replace(/,/g, "").trim();
          const isNum = !isHdr && /^-?\d+(?:\.\d+)?$/.test(numClean) && numClean.length < 15;
          if (isNum) {
            return `<c r="${ref}"${sAttr}><v>${numClean}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${sAttr}><is><t xml:space="preserve">${xmlEsc(strVal)}</t></is></c>`;
        }).join("");
        return `<row r="${ri + 1}">${cells}</row>`;
      }).join("\n    ");

      const wsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml ? `<cols>${colsXml}</cols>` : ""}
  <sheetData>
    ${sheetDataXml}
  </sheetData>
</worksheet>`;
      zip.file(`xl/worksheets/sheet${i + 1}.xml`, wsXml);
    });

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDBEAFE"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`;

    zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${overrides}
</Types>`);
    zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`);
    zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetEntries}
  </sheets>
</workbook>`);
    zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRels}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`);
    zip.file("xl/styles.xml", stylesXml);
    return await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  /* Pure-JS real .PPTX builder via JSZip */
  async function buildPptxBlob(slides, opts) {
    if (!window.JSZip) throw new Error("ZIP engine is still loading. Retry in a second.");
    const zip = new window.JSZip();
    const bgHex = String(opts.bgColor || "#ffffff").replace("#", "").toUpperCase();
    // EMU dimensions (1 inch = 914400 EMU)
    let cx = 12192000, cy = 6858000, sldType = "screen16x9";
    if (opts.ratio === "4x3") { cx = 9144000; cy = 6858000; sldType = "screen4x3"; }
    else if (opts.ratio === "match" && slides[0]) {
      const r = (slides[0].h || 842) / (slides[0].w || 595);
      cx = r > 1 ? 6858000 : 12192000;
      cy = Math.round(cx * r);
      sldType = "custom";
    }

    const slideOverrides = [];
    const slideIdEntries = [];
    const presRels = [];

    slides.forEach((sl, i) => {
      const n = i + 1;
      const imgFile = `slide${n}.jpg`;
      zip.file(`ppt/media/${imgFile}`, dataUrlToUint8(sl.dataUrl));

      const iw = sl.w || 1280, ih = sl.h || 720;
      let ex = cx, ey = cy, ox = 0, oy = 0;
      if (opts.fit === "cover") {
        const sc = Math.max(cx / iw, cy / ih);
        ex = Math.round(iw * sc); ey = Math.round(ih * sc);
        ox = Math.round((cx - ex) / 2); oy = Math.round((cy - ey) / 2);
      } else {
        const sc = Math.min(cx / iw, cy / ih);
        ex = Math.round(iw * sc); ey = Math.round(ih * sc);
        ox = Math.round((cx - ex) / 2); oy = Math.round((cy - ey) / 2);
      }

      const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bgHex}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="2" name="Slide ${n}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr><a:xfrm><a:off x="${ox}" y="${oy}"/><a:ext cx="${ex}" cy="${ey}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      </p:pic>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`;

      zip.file(`ppt/slides/slide${n}.xml`, slideXml);
      let sldRel = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${imgFile}"/>`;

      if (opts.includeNotes && sl.notes) {
        sldRel += `\n  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>`;
        const notesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr/>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
      <p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${xmlEsc(sl.notes.slice(0, 6000))}</a:t></a:r></a:p></p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:notes>`;
        zip.file(`ppt/notesSlides/notesSlide${n}.xml`, notesXml);
        zip.file(`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${n}.xml"/>
</Relationships>`);
        slideOverrides.push(`<Override PartName="/ppt/notesSlides/notesSlide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`);
      }

      sldRel += `\n</Relationships>`;
      zip.file(`ppt/slides/_rels/slide${n}.xml.rels`, sldRel);
      slideOverrides.push(`<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);
      slideIdEntries.push(`<p:sldId id="${255 + n}" r:id="rId${n + 2}"/>`);
      presRels.push(`<Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${n}.xml"/>`);
    });

    zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${slideOverrides.join("\n  ")}
</Types>`);
    zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`);
    zip.file("ppt/_rels/presentation.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
  ${presRels.join("\n  ")}
</Relationships>`);
    zip.file("ppt/presentation.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${slideIdEntries.join("")}</p:sldIdLst>
  <p:sldSz cx="${cx}" cy="${cy}" type="${sldType}"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`);
    zip.file("ppt/slideMasters/slideMaster1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`);
    zip.file("ppt/slideMasters/_rels/slideMaster1.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`);
    zip.file("ppt/slideLayouts/slideLayout1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`);
    zip.file("ppt/slideLayouts/_rels/slideLayout1.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`);
    zip.file("ppt/theme/theme1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="PDFFoxTools">
  <a:themeElements>
    <a:clrScheme name="Office"><a:dk1><a:srgbClr val="0F172A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="334155"/></a:dk2><a:lt2><a:srgbClr val="F8FAFC"/></a:lt2><a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="0F8A48"/></a:accent2><a:accent3><a:srgbClr val="F59E0B"/></a:accent3><a:accent4><a:srgbClr val="DC2626"/></a:accent4><a:accent5><a:srgbClr val="7C3AED"/></a:accent5><a:accent6><a:srgbClr val="0EA5E9"/></a:accent6><a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>
    <a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>
    <a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements>
</a:theme>`);
    return await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
  }

  /* Helper: shared scanned-PDF OCR banner for Word/Excel/OCR tools */
  function renderInlineOcrBanner(wrapEl, pdfBytes, numPages, statusEl, onDone) {
    if (!wrapEl) return;
    wrapEl.hidden = false;
    wrapEl.innerHTML = `
      <div class="sum-ocr-banner" style="margin:8px 0">
        <div>
          <strong>Image / Scanned PDF detected (${numPages} page(s) have little or no selectable text).</strong>
          Click <strong>Run Local OCR</strong> to read text directly inside your browser:
          <div class="sum-progress-wrap" id="inOcrPW" hidden><div class="sum-progress-bar" id="inOcrPB"></div></div>
          <div id="inOcrPT" style="font-size:0.76rem;color:var(--text-muted);margin-top:4px" hidden></div>
        </div>
        <div class="sum-ocr-actions">
          <select id="inOcrLang" class="ctrl-select" style="min-width:120px">
            <option value="eng">English</option>
            <option value="hin">Hindi (हिन्दी)</option>
            <option value="mar">Marathi (मराठी)</option>
            <option value="eng+hin" selected>English + Hindi</option>
            <option value="eng+mar">English + Marathi</option>
          </select>
          <button type="button" class="btn-choose" id="inOcrBtn" style="min-width:0;padding:8px 16px;font-size:0.86rem">🔍 Run Local OCR</button>
        </div>
      </div>`;
    wrapEl.querySelector("#inOcrBtn")?.addEventListener("click", async () => {
      const btn = wrapEl.querySelector("#inOcrBtn");
      const pw = wrapEl.querySelector("#inOcrPW");
      const pb = wrapEl.querySelector("#inOcrPB");
      const pt = wrapEl.querySelector("#inOcrPT");
      const lang = wrapEl.querySelector("#inOcrLang")?.value || "eng+hin";
      btn.disabled = true; btn.textContent = "Reading OCR...";
      pw.hidden = false; pt.hidden = false;
      pt.textContent = "Loading local OCR engine (first run downloads language pack)...";
      try {
        await loadExternalScriptOnce("pdffox-tesseract-js", "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js");
        const jDoc = await openPdfJs(pdfBytes);
        const ocrPages = [];
        for (let i = 1; i <= jDoc.numPages; i++) {
          pt.textContent = `OCR reading Page ${i}/${jDoc.numPages}...`;
          const cv = document.createElement("canvas");
          await renderPdfPage(jDoc, i, 2.0, cv);
          const res = await window.Tesseract.recognize(cv, lang, {
            logger: (m) => {
              if (m.status === "recognizing text" && typeof m.progress === "number") {
                pb.style.width = `${Math.round(((i - 1 + m.progress) / jDoc.numPages) * 100)}%`;
                pt.textContent = `OCR reading Page ${i}/${jDoc.numPages} — ${Math.round(m.progress * 100)}%`;
              }
            }
          });
          const txt = String(res?.data?.text || "").trim();
          ocrPages.push({ num: i, lines: txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), text: txt });
        }
        pb.style.width = "100%";
        pt.textContent = "OCR complete! Preview updated below.";
        if (onDone) onDone(ocrPages);
      } catch (err) {
        setStatus(statusEl, err.message || "OCR failed.", "error");
      } finally {
        btn.disabled = false; btn.textContent = "🔍 Run Local OCR";
      }
    });
  }

  /* ---- 1. PRO PDF TO WORD (.DOCX / Hybrid .DOCX / .DOC) ---- */
  function mountPdfToWord(tool, ctx) {
    let file = null, pdfBytes = null, pages = [];
    ctx.body.innerHTML = `
      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group">
          <label>Output Word Format</label>
          <select id="pwFmt" class="ctrl-select">
            <option value="docx" selected>Real Editable Word (.DOCX — Recommended)</option>
            <option value="hybrid">Hybrid Word (.DOCX — Page Images + Editable Text)</option>
            <option value="doc">Rich Formatted Word (.DOC)</option>
          </select>
        </div>
        <div class="field-group">
          <label>Font Family</label>
          <select id="pwFont" class="ctrl-select">
            <option value="Calibri" selected>Calibri</option>
            <option value="Arial">Arial</option>
            <option value="Times New Roman">Times New Roman</option>
            <option value="Georgia">Georgia</option>
            <option value="Verdana">Verdana</option>
          </select>
        </div>
        <div class="field-group">
          <label>Font Size (pt)</label>
          <select id="pwSize" class="ctrl-select"><option value="10">10 pt</option><option value="11" selected>11 pt</option><option value="12">12 pt</option><option value="13">13 pt</option><option value="14">14 pt</option></select>
        </div>
        <div class="field-group">
          <label>Line Spacing</label>
          <select id="pwSpace" class="ctrl-select"><option value="1.0">Single (1.0)</option><option value="1.15" selected>Standard (1.15)</option><option value="1.5">Wide (1.5)</option></select>
        </div>
        <div class="field-group">
          <label>Pages (blank = all)</label>
          <input id="pwRange" class="ctrl-input" placeholder="e.g. 1-3, 5" />
        </div>
      </div>
      <div class="studio-toolbar" style="margin-bottom:8px">
        <label class="crop-check-row"><input type="checkbox" id="pwBreaks" checked /><span>Insert Page Breaks</span></label>
        <label class="crop-check-row"><input type="checkbox" id="pwHeaders" checked /><span>Add "Page X" Labels</span></label>
      </div>
      <div id="pwOcrWrap" hidden></div>
      <div class="sum-stats-grid" id="pwStats" hidden></div>
      <div class="office-doc-preview" id="pwPreview">
        <div class="live-preview-placeholder">Upload a PDF above to preview your formatted Word document live.</div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="pwStatus">Choose a PDF file above.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-secondary" id="pwCopy">Copy Text</button>
          <button type="button" class="btn-primary-green" id="pwSave">📄 Create Word Document</button>
        </div>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("pwStatus");

    function getSelectedPages() {
      if (!pages.length) return [];
      const r = el("pwRange").value.trim();
      if (!r) return pages;
      const set = new Set(parsePageRanges(r, pages.length));
      return pages.filter((_, i) => set.has(i));
    }

    function renderPreview() {
      const sel = getSelectedPages();
      if (!sel.length) { el("pwPreview").innerHTML = `<div class="live-preview-placeholder">No pages loaded.</div>`; el("pwStats").hidden = true; return; }
      const totalWords = sel.reduce((acc, p) => acc + p.text.split(/\s+/).filter(Boolean).length, 0);
      const totalChars = sel.reduce((acc, p) => acc + p.text.length, 0);
      el("pwStats").hidden = false;
      el("pwStats").innerHTML = `
        <div class="sum-stat-card"><div class="sum-stat-val">${sel.length}</div><div class="sum-stat-lbl">Pages</div></div>
        <div class="sum-stat-card"><div class="sum-stat-val">${totalWords.toLocaleString()}</div><div class="sum-stat-lbl">Words</div></div>
        <div class="sum-stat-card"><div class="sum-stat-val">${totalChars.toLocaleString()}</div><div class="sum-stat-lbl">Characters</div></div>
        <div class="sum-stat-card"><div class="sum-stat-val">${el("pwFmt").value.toUpperCase()}</div><div class="sum-stat-lbl">Format</div></div>`;
      const prev = el("pwPreview");
      prev.style.fontFamily = el("pwFont").value + ", Arial, sans-serif";
      prev.style.fontSize = el("pwSize").value + "pt";
      prev.style.lineHeight = el("pwSpace").value;
      const showHdr = el("pwHeaders").checked;
      prev.innerHTML = sel.map((pg) => {
        const body = (pg.lines && pg.lines.length)
          ? pg.lines.map((l) => `<p style="margin:0 0 6px">${esc(l)}</p>`).join("")
          : `<p style="color:#94a3b8"><em>(No selectable text on this page)</em></p>`;
        return `${showHdr ? `<div class="office-doc-pg-sep">Page ${pg.num}</div>` : `<hr style="border:none;border-top:1px dashed #cbd5e1;margin:10px 0"/>`}${body}`;
      }).join("");
    }

    ["pwFmt", "pwFont", "pwSize", "pwSpace", "pwRange", "pwBreaks", "pwHeaders"].forEach((id) => {
      el(id).addEventListener("input", renderPreview);
      el(id).addEventListener("change", renderPreview);
    });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      el("pwOcrWrap").hidden = true; el("pwOcrWrap").innerHTML = "";
      if (!files.length) return;
      file = files[0];
      try {
        setStatus(statusEl, "Extracting structured pages locally...");
        pdfBytes = await readBytes(file);
        const jsDoc = await openPdfJs(pdfBytes);
        pages = [];
        let realChars = 0;
        for (let i = 1; i <= jsDoc.numPages; i++) {
          const { rows } = await extractPdfLinesWithCoords(jsDoc, i);
          const lines = rowsToCleanText(rows);
          const text = lines.join("\n");
          realChars += text.length;
          pages.push({ num: i, lines, text });
        }
        renderPreview();
        if (realChars < 10) {
          renderInlineOcrBanner(el("pwOcrWrap"), pdfBytes, jsDoc.numPages, statusEl, (ocrPages) => {
            pages = ocrPages;
            renderPreview();
            setStatus(statusEl, "OCR text loaded into Word preview! Click Create Word Document.", "success");
          });
          setStatus(statusEl, "Image-only PDF detected — click Run Local OCR above or switch to Hybrid DOCX.", "error");
        } else {
          setStatus(statusEl, `Ready! Extracted ${jsDoc.numPages} page(s) into live Word preview.`, "success");
        }
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("pwCopy").addEventListener("click", () => {
      const txt = getSelectedPages().map((p) => `--- Page ${p.num} ---\n${p.text}`).join("\n\n");
      if (!txt) return;
      navigator.clipboard?.writeText(txt);
      window.showToast("Word text copied!");
    });

    el("pwSave").addEventListener("click", async () => {
      const sel = getSelectedPages();
      if (!sel.length || !pdfBytes) { setStatus(statusEl, "Upload a PDF file first.", "error"); return; }
      const mode = el("pwFmt").value;
      const font = el("pwFont").value;
      const fontSize = Number(el("pwSize").value) || 11;
      const lineSpacing = Number(el("pwSpace").value) || 1.15;
      try {
        if (mode === "doc") {
          const html = `<html><head><meta charset="utf-8"><style>body{font-family:'${font}',Arial,sans-serif;font-size:${fontSize}pt;line-height:${lineSpacing}}</style></head><body>${
            sel.map((p, idx) => `${el("pwBreaks").checked && idx > 0 ? '<div style="page-break-before:always"></div>' : ""}${el("pwHeaders").checked ? `<h3 style="color:#2563eb">Page ${p.num}</h3>` : ""}${(p.lines || []).map((l) => `<p>${esc(l)}</p>`).join("")}`).join("")
          }</body></html>`;
          downloadBlob(new Blob([html], { type: "application/msword" }), `${baseName(file.name)}.doc`);
          setStatus(statusEl, "Rich .DOC ready — click Download below!", "success");
          return;
        }
        if (mode === "hybrid") {
          setStatus(statusEl, "Rendering crisp page images for Hybrid .DOCX...");
          const jsDoc = await openPdfJs(pdfBytes);
          for (const p of sel) {
            const cv = document.createElement("canvas");
            await renderPdfPage(jsDoc, p.num, 1.8, cv);
            p.imgDataUrl = cv.toDataURL("image/jpeg", 0.85);
            p.imgW = cv.width; p.imgH = cv.height;
          }
        }
        const blob = await buildDocxBlob(sel, { mode, font, fontSize, lineSpacing, pageBreaks: el("pwBreaks").checked, pageHeaders: el("pwHeaders").checked });
        downloadBlob(blob, `${baseName(file.name)}.docx`);
        setStatus(statusEl, `Real Word .DOCX ready (${fmtSize(blob.size)}) — click Download below!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* ---- 2. PRO PDF TO EXCEL (Smart Columns + Live Editable Grid + Real .XLSX) ---- */
  function mountPdfToExcel(tool, ctx) {
    let file = null, pdfBytes = null, rawPagesRows = [], sheets = [], activeSheetIdx = 0;

    ctx.body.innerHTML = `
      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group">
          <label>Output Format</label>
          <select id="pxFmt" class="ctrl-select">
            <option value="xlsx" selected>Real Excel Workbook (.XLSX — Recommended)</option>
            <option value="csv">CSV Spreadsheet (.csv)</option>
            <option value="tsv">TSV Tab-Separated (.tsv)</option>
          </select>
        </div>
        <div class="field-group">
          <label>Sheet Layout</label>
          <select id="pxSheets" class="ctrl-select">
            <option value="combined" selected>Combine All Pages in 1 Sheet</option>
            <option value="separate">Separate Sheet Tab per PDF Page</option>
          </select>
        </div>
        <div class="field-group">
          <label>Column Gap Sensitivity: <strong id="pxGapV">1.45x</strong></label>
          <input id="pxGap" type="range" min="0.8" max="3.0" step="0.05" value="1.45" />
        </div>
        <div class="field-group">
          <label>Pages (blank = all)</label>
          <input id="pxRange" class="ctrl-input" placeholder="e.g. 1-3, 5" />
        </div>
      </div>
      <div class="studio-toolbar" style="margin-bottom:8px">
        <label class="crop-check-row"><input type="checkbox" id="pxHeader" checked /><span>Style Row 1 as Bold Header</span></label>
        <label class="crop-check-row"><input type="checkbox" id="pxBom" checked /><span>UTF-8 BOM (Hindi/Excel safe CSV)</span></label>
        <select id="pxSheetPick" class="ctrl-select" style="display:none;max-width:180px"></select>
      </div>
      <div id="pxOcrWrap" hidden></div>
      <div class="sum-stats-grid" id="pxStats" hidden></div>
      <div class="office-table-wrap" id="pxTableWrap">
        <div class="live-preview-placeholder" style="padding:28px">Upload a PDF above to detect table columns and edit cells live before exporting to Excel!</div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="pxStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="pxSave">📊 Create Excel Workbook</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("pxStatus");

    function rebuildSheets() {
      const gap = Number(el("pxGap").value) || 1.45;
      el("pxGapV").textContent = gap.toFixed(2) + "x";
      const rStr = el("pxRange").value.trim();
      const idxs = rStr ? new Set(parsePageRanges(rStr, rawPagesRows.length)) : null;
      const picked = rawPagesRows.filter((_, i) => !idxs || idxs.has(i));
      const separate = el("pxSheets").value === "separate";

      if (separate) {
        sheets = picked.map((p) => ({ name: `Page ${p.num}`, rows: rowsToTableCells(p.rows, gap) }));
      } else {
        const allRows = [];
        picked.forEach((p) => { allRows.push(...rowsToTableCells(p.rows, gap)); });
        sheets = [{ name: "Sheet1", rows: allRows }];
      }
      activeSheetIdx = Math.min(activeSheetIdx, Math.max(0, sheets.length - 1));
      renderTable();
    }

    function renderTable() {
      const pick = el("pxSheetPick");
      if (sheets.length > 1) {
        pick.style.display = "inline-block";
        pick.innerHTML = sheets.map((s, i) => `<option value="${i}" ${i === activeSheetIdx ? "selected" : ""}>${esc(s.name)} (${s.rows.length} rows)</option>`).join("");
      } else {
        pick.style.display = "none";
      }
      const cur = sheets[activeSheetIdx];
      if (!cur || !cur.rows.length) {
        el("pxStats").hidden = true;
        el("pxTableWrap").innerHTML = `<div class="live-preview-placeholder" style="padding:28px">No table rows detected yet.</div>`;
        return;
      }
      const maxCols = cur.rows.reduce((m, r) => Math.max(m, r.length), 1);
      const totalRows = sheets.reduce((acc, s) => acc + s.rows.length, 0);
      el("pxStats").hidden = false;
      el("pxStats").innerHTML = `
        <div class="sum-stat-card"><div class="sum-stat-val">${sheets.length}</div><div class="sum-stat-lbl">Sheets</div></div>
        <div class="sum-stat-card"><div class="sum-stat-val">${totalRows}</div><div class="sum-stat-lbl">Total Rows</div></div>
        <div class="sum-stat-card"><div class="sum-stat-val">${maxCols}</div><div class="sum-stat-lbl">Columns</div></div>
        <div class="sum-stat-card"><div class="sum-stat-val">${el("pxFmt").value.toUpperCase()}</div><div class="sum-stat-lbl">Format</div></div>`;

      const boldHdr = el("pxHeader").checked;
      const shown = cur.rows.slice(0, 120);
      const hdrHtml = `<thead><tr>${Array.from({ length: maxCols }, (_, ci) => `<th>${excelColLetter(ci)}</th>`).join("")}</tr></thead>`;
      const bodyHtml = shown.map((r, ri) => {
        const tag = boldHdr && ri === 0 ? "th" : "td";
        return `<tr>${Array.from({ length: maxCols }, (_, ci) => `<${tag} contenteditable="true" data-r="${ri}" data-c="${ci}">${esc(r[ci] || "")}</${tag}>`).join("")}</tr>`;
      }).join("");
      el("pxTableWrap").innerHTML = `<table class="office-table">${hdrHtml}<tbody>${bodyHtml}</tbody></table>` +
        (cur.rows.length > 120 ? `<div style="padding:8px;font-size:0.78rem;color:var(--text-muted)">Showing first 120 of ${cur.rows.length} rows — all rows are included in export.</div>` : "");

      el("pxTableWrap").querySelectorAll("[contenteditable='true']").forEach((cell) => {
        cell.addEventListener("input", () => {
          const ri = Number(cell.dataset.r), ci = Number(cell.dataset.c);
          if (!cur.rows[ri]) return;
          cur.rows[ri][ci] = cell.textContent;
        });
      });
    }

    ["pxGap", "pxRange", "pxSheets"].forEach((id) => {
      el(id).addEventListener("input", rebuildSheets);
      el(id).addEventListener("change", rebuildSheets);
    });
    ["pxFmt", "pxHeader"].forEach((id) => el(id).addEventListener("change", renderTable));
    el("pxSheetPick").addEventListener("change", (e) => { activeSheetIdx = Number(e.target.value) || 0; renderTable(); });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      el("pxOcrWrap").hidden = true; el("pxOcrWrap").innerHTML = "";
      if (!files.length) return;
      file = files[0];
      try {
        setStatus(statusEl, "Detecting table rows & columns locally...");
        pdfBytes = await readBytes(file);
        const jsDoc = await openPdfJs(pdfBytes);
        rawPagesRows = [];
        let totalItems = 0;
        for (let i = 1; i <= jsDoc.numPages; i++) {
          const { rows } = await extractPdfLinesWithCoords(jsDoc, i);
          totalItems += rows.length;
          rawPagesRows.push({ num: i, rows });
        }
        rebuildSheets();
        if (totalItems === 0) {
          renderInlineOcrBanner(el("pxOcrWrap"), pdfBytes, jsDoc.numPages, statusEl, (ocrPages) => {
            sheets = [{ name: "OCR_Data", rows: ocrPages.flatMap((p) => p.lines.map((ln) => ln.split(/\s{2,}|\t/))) }];
            renderTable();
            setStatus(statusEl, "OCR rows loaded! Click cells to tweak or export Excel.", "success");
          });
          setStatus(statusEl, "Image-only PDF detected — click Run Local OCR above.", "error");
        } else {
          setStatus(statusEl, `Detected tables across ${jsDoc.numPages} page(s). Adjust Column Gap slider or edit cells directly!`, "success");
        }
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("pxSave").addEventListener("click", async () => {
      if (!sheets.length || !sheets.some((s) => s.rows.length)) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      const fmt = el("pxFmt").value;
      try {
        if (fmt === "xlsx") {
          const blob = await buildXlsxBlob(sheets, { boldHeader: el("pxHeader").checked });
          downloadBlob(blob, `${baseName(file.name)}.xlsx`);
          setStatus(statusEl, `Real Excel .XLSX ready (${fmtSize(blob.size)}) — click Download below!`, "success");
        } else {
          const delim = fmt === "tsv" ? "\t" : ",";
          const allRows = sheets.flatMap((s) => s.rows);
          const text = allRows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(delim)).join("\r\n");
          const bom = el("pxBom").checked ? "\uFEFF" : "";
          downloadBlob(new Blob([bom + text], { type: fmt === "tsv" ? "text/tab-separated-values;charset=utf-8" : "text/csv;charset=utf-8" }), `${baseName(file.name)}.${fmt}`);
          setStatus(statusEl, `${fmt.toUpperCase()} ready — click Download below!`, "success");
        }
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* ---- 3. NEW! PRO PDF TO POWERPOINT (Real .PPTX + Speaker Notes!) ---- */
  function mountPdfToPpt(tool, ctx) {
    let file = null, pdfBytes = null, slidesMeta = [];

    ctx.body.innerHTML = `
      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group">
          <label>Slide Aspect Ratio</label>
          <select id="ppRatio" class="ctrl-select">
            <option value="16x9" selected>16:9 Widescreen (Modern PPT)</option>
            <option value="4x3">4:3 Standard</option>
            <option value="match">Match PDF Page Ratio</option>
          </select>
        </div>
        <div class="field-group">
          <label>Slide Fit Mode</label>
          <select id="ppFit" class="ctrl-select">
            <option value="contain" selected>Fit Inside (No Crop)</option>
            <option value="cover">Fill Slide (Crop Edges)</option>
          </select>
        </div>
        <div class="field-group">
          <label>Slide Resolution (DPI)</label>
          <select id="ppDpi" class="ctrl-select"><option value="150">150 DPI (Compact)</option><option value="200" selected>200 DPI (Sharp)</option><option value="250">250 DPI (Ultra)</option></select>
        </div>
        <div class="field-group">
          <label>Slide Background</label>
          <input id="ppBg" type="color" value="#ffffff" class="ctrl-color" style="width:100%;height:34px" />
        </div>
      </div>
      <div class="studio-toolbar" style="margin-bottom:8px">
        <label class="crop-check-row"><input type="checkbox" id="ppNotes" checked /><span>Include PDF text as PowerPoint Speaker Notes</span></label>
        <button type="button" class="tool-btn" id="ppAll">✓ Select All</button>
        <button type="button" class="tool-btn" id="ppNone">Clear</button>
      </div>
      <div class="split-summary-box" id="ppSummary">Upload a PDF above to preview every slide before generating a real <strong>.PPTX</strong> PowerPoint presentation.</div>
      <div class="canvas-stage">
        <div class="canvas-empty-msg" id="ppEmpty">Upload a PDF above to preview slides live.</div>
        <div class="split-thumb-grid" id="ppGrid" style="display:none"></div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="ppStatus">Choose a PDF file above.</div>
        <button type="button" class="btn-primary-green" id="ppSave">📽️ Create PowerPoint (.PPTX)</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("ppStatus");

    function renderGrid() {
      if (!slidesMeta.length) { el("ppGrid").style.display = "none"; el("ppEmpty").style.display = "flex"; return; }
      el("ppEmpty").style.display = "none"; el("ppGrid").style.display = "grid";
      const bg = el("ppBg").value || "#ffffff";
      const picked = slidesMeta.filter((s) => s.selected).length;
      el("ppSummary").innerHTML = `<strong>Selected: ${picked} of ${slidesMeta.length} slide(s)</strong> (${el("ppRatio").value}) — click any slide to include/skip.`;
      el("ppGrid").innerHTML = slidesMeta.map((s, i) => `
        <div class="thumb-card split-card ${s.selected ? "selected" : "split-dim"}" data-sl="${i}" style="cursor:pointer">
          <div class="split-card-badge">${s.selected ? `Slide #${i + 1}` : "Skip"}</div>
          <div class="split-thumb-wrap" style="aspect-ratio:${el("ppRatio").value === "4x3" ? "4/3" : "16/9"};background:${bg}">
            <img src="${s.thumb}" alt="Slide ${i + 1}" />
          </div>
          <div class="thumb-meta">Page ${s.num}${s.notes ? " • +Notes" : ""}</div>
        </div>
      `).join("");
      el("ppGrid").querySelectorAll("[data-sl]").forEach((card) => {
        card.addEventListener("click", () => {
          const i = Number(card.dataset.sl);
          slidesMeta[i].selected = !slidesMeta[i].selected;
          renderGrid();
        });
      });
    }

    ["ppRatio", "ppBg"].forEach((id) => el(id).addEventListener("change", renderGrid));
    el("ppAll").addEventListener("click", () => { slidesMeta.forEach((s) => { s.selected = true; }); renderGrid(); });
    el("ppNone").addEventListener("click", () => { slidesMeta.forEach((s) => { s.selected = false; }); renderGrid(); });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      if (!files.length) { slidesMeta = []; renderGrid(); return; }
      file = files[0];
      try {
        setStatus(statusEl, "Rendering slide thumbnails...");
        pdfBytes = await readBytes(file);
        const jsDoc = await openPdfJs(pdfBytes);
        slidesMeta = [];
        for (let i = 1; i <= jsDoc.numPages; i++) {
          const cv = document.createElement("canvas");
          await renderPdfPage(jsDoc, i, 0.4, cv);
          const { rows } = await extractPdfLinesWithCoords(jsDoc, i);
          const notes = rowsToCleanText(rows).join("\n");
          slidesMeta.push({ num: i, thumb: cv.toDataURL("image/jpeg", 0.8), notes, selected: true });
        }
        renderGrid();
        setStatus(statusEl, `Loaded ${slidesMeta.length} slide(s). Adjust ratio/notes and click Create PowerPoint!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("ppSave").addEventListener("click", async () => {
      const chosen = slidesMeta.filter((s) => s.selected);
      if (!chosen.length || !pdfBytes) { setStatus(statusEl, "Select at least 1 slide first.", "error"); return; }
      try {
        const dpi = Number(el("ppDpi").value) || 200;
        const scale = dpi / 72;
        const jsDoc = await openPdfJs(pdfBytes);
        const built = [];
        for (let k = 0; k < chosen.length; k++) {
          const s = chosen[k];
          setStatus(statusEl, `Rendering slide ${k + 1} / ${chosen.length} (${dpi} DPI)...`);
          const cv = document.createElement("canvas");
          await renderPdfPage(jsDoc, s.num, scale, cv);
          built.push({ dataUrl: cv.toDataURL("image/jpeg", 0.9), w: cv.width, h: cv.height, notes: s.notes });
        }
        const blob = await buildPptxBlob(built, {
          ratio: el("ppRatio").value,
          fit: el("ppFit").value,
          bgColor: el("ppBg").value,
          includeNotes: el("ppNotes").checked
        });
        downloadBlob(blob, `${baseName(file.name)}.pptx`);
        setStatus(statusEl, `PowerPoint .PPTX ready: ${built.length} slide(s) (${fmtSize(blob.size)})!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* ---- 4. PRO PDF TEXT EXTRACTOR + ON-DEVICE OCR + FIND & REPLACE ---- */
  function mountPdfOcr(tool, ctx) {
    let file = null, pdfBytes = null, pages = [];

    ctx.body.innerHTML = `
      <div class="studio-toolbar" style="margin-bottom:8px">
        <label class="crop-check-row"><input type="checkbox" id="ocJoin" /><span>Join Broken Hyphenated Lines</span></label>
        <label class="crop-check-row"><input type="checkbox" id="ocNoBlank" /><span>Remove Extra Blank Lines</span></label>
        <label class="crop-check-row"><input type="checkbox" id="ocHeaders" checked /><span>Include Page Headers</span></label>
      </div>
      <div class="office-fr-row" style="margin-bottom:8px">
        <input type="text" id="ocFind" class="ctrl-input" placeholder="Find word or text..." />
        <input type="text" id="ocRep" class="ctrl-input" placeholder="Replace with..." />
        <button type="button" class="tool-btn" id="ocRepBtn">Replace All</button>
      </div>
      <div id="ocOcrWrap" hidden></div>
      <div class="sum-stats-grid" id="ocStats" hidden></div>
      <textarea id="ocOut" class="ctrl-textarea" rows="13" placeholder="Upload any PDF (digital or scanned!) above to extract text locally..."></textarea>
      <div class="studio-footer">
        <div class="studio-status" id="ocStatus">Choose a PDF file above.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-secondary" id="ocCopy">Copy Text</button>
          <button type="button" class="btn-secondary" id="ocDocx">⚙️ Create Word (.DOCX)</button>
          <button type="button" class="btn-primary-green" id="ocTxt">⚙️ Create TXT</button>
        </div>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("ocStatus");

    function updateStats(txt) {
      const words = txt.trim() ? txt.trim().split(/\s+/).length : 0;
      const lines = txt.trim() ? txt.split(/\r?\n/).length : 0;
      el("ocStats").hidden = !txt.length;
      el("ocStats").innerHTML = `
        <div class="sum-stat-card"><div class="sum-stat-val">${pages.length}</div><div class="sum-stat-lbl">Pages</div></div>
        <div class="sum-stat-card"><div class="sum-stat-val">${words.toLocaleString()}</div><div class="sum-stat-lbl">Words</div></div>
        <div class="sum-stat-card"><div class="sum-stat-val">${lines.toLocaleString()}</div><div class="sum-stat-lbl">Lines</div></div>
        <div class="sum-stat-card"><div class="sum-stat-val">${txt.length.toLocaleString()}</div><div class="sum-stat-lbl">Chars</div></div>`;
    }

    function rebuildText() {
      const join = el("ocJoin").checked, noBlank = el("ocNoBlank").checked, hdr = el("ocHeaders").checked;
      const text = pages.map((p) => {
        let body = p.text || "";
        if (join) body = body.replace(/-\r?\n(?=[a-zA-Z])/g, "");
        if (noBlank) body = body.replace(/\n{2,}/g, "\n").trim();
        return hdr ? `--- Page ${p.num} ---\n${body}` : body;
      }).join("\n\n").trim();
      el("ocOut").value = text;
      updateStats(text);
    }

    ["ocJoin", "ocNoBlank", "ocHeaders"].forEach((id) => el(id).addEventListener("change", rebuildText));
    el("ocOut").addEventListener("input", () => updateStats(el("ocOut").value));
    el("ocRepBtn").addEventListener("click", () => {
      const f = el("ocFind").value, r = el("ocRep").value;
      if (!f) return;
      const parts = el("ocOut").value.split(f);
      const count = parts.length - 1;
      el("ocOut").value = parts.join(r);
      updateStats(el("ocOut").value);
      window.showToast(count ? `Replaced ${count} match(es)!` : "No matches found.");
    });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      el("ocOcrWrap").hidden = true; el("ocOcrWrap").innerHTML = "";
      if (!files.length) return;
      file = files[0];
      try {
        pdfBytes = await readBytes(file);
        const jsDoc = await openPdfJs(pdfBytes);
        pages = [];
        let realChars = 0;
        for (let i = 1; i <= jsDoc.numPages; i++) {
          const { rows } = await extractPdfLinesWithCoords(jsDoc, i);
          const lines = rowsToCleanText(rows);
          const text = lines.join("\n");
          realChars += text.length;
          pages.push({ num: i, lines, text });
        }
        rebuildText();
        if (realChars < 10) {
          renderInlineOcrBanner(el("ocOcrWrap"), pdfBytes, jsDoc.numPages, statusEl, (ocrPages) => {
            pages = ocrPages; rebuildText();
            setStatus(statusEl, "OCR text extracted cleanly!", "success");
          });
          setStatus(statusEl, "Scanned PDF detected — click Run Local OCR above!", "error");
        } else {
          setStatus(statusEl, `Extracted text from ${jsDoc.numPages} page(s)!`, "success");
        }
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("ocCopy").addEventListener("click", () => { if (el("ocOut").value) { navigator.clipboard?.writeText(el("ocOut").value); window.showToast("Copied!"); } });
    el("ocTxt").addEventListener("click", () => {
      if (!el("ocOut").value.trim()) { setStatus(statusEl, "Extract text first.", "error"); return; }
      downloadBlob(new Blob([el("ocOut").value], { type: "text/plain;charset=utf-8" }), `${baseName(file?.name)}-ocr.txt`);
    });
    el("ocDocx").addEventListener("click", async () => {
      if (!el("ocOut").value.trim()) { setStatus(statusEl, "Extract text first.", "error"); return; }
      const blob = await buildDocxBlob([{ num: 1, lines: el("ocOut").value.split(/\r?\n/), text: el("ocOut").value }], { font: "Calibri", fontSize: 11, lineSpacing: 1.15, pageHeaders: false, pageBreaks: false });
      downloadBlob(blob, `${baseName(file?.name)}-ocr.docx`);
    });
  }

  /* ---- 5. NEW! WORD (.DOCX / .DOC / .TXT) TO PDF ---- */
  function mountWordToPdf(tool, ctx) {
    let file = null, paragraphs = [];

    ctx.body.innerHTML = `
      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group"><label>Paper Size</label><select id="wpSize" class="ctrl-select"><option value="A4" selected>A4</option><option value="Letter">Letter</option><option value="Legal">Legal</option><option value="A5">A5</option></select></div>
        <div class="field-group"><label>Font Size (pt)</label><select id="wpFont" class="ctrl-select"><option value="10">10 pt</option><option value="11" selected>11 pt</option><option value="12">12 pt</option><option value="14">14 pt</option></select></div>
        <div class="field-group"><label>Margin (px)</label><input id="wpMargin" type="number" min="24" max="120" value="56" class="ctrl-input" /></div>
        <div class="field-group"><label>Heading Color</label><input id="wpColor" type="color" value="#1d4ed8" class="ctrl-color" style="width:100%;height:34px" /></div>
      </div>
      <div class="office-doc-preview" id="wpPreview">
        <div class="live-preview-placeholder">Upload a <strong>.docx</strong>, <strong>.doc</strong>, or <strong>.txt</strong> file above to preview and convert it to a crisp PDF.</div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="wpStatus">Choose a Word (.docx / .doc) file above.</div>
        <button type="button" class="btn-primary-green" id="wpSave">⚙️ Create PDF</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("wpStatus");

    function renderPrev() {
      if (!paragraphs.length) return;
      const fs = Number(el("wpFont").value) || 11;
      const col = el("wpColor").value || "#1d4ed8";
      el("wpPreview").style.fontSize = fs + "pt";
      el("wpPreview").innerHTML = paragraphs.map((p) =>
        p.isHeading
          ? `<h3 style="color:${col};margin:10px 0 4px;font-size:${fs + 3}pt">${esc(p.text)}</h3>`
          : `<p style="margin:0 0 6px">${esc(p.text)}</p>`
      ).join("");
    }
    ["wpFont", "wpColor"].forEach((id) => el(id).addEventListener("input", renderPrev));

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      if (!files.length) return;
      file = files[0];
      try {
        paragraphs = [];
        if (/\.docx$/i.test(file.name)) {
          if (!window.JSZip) throw new Error("ZIP engine still loading.");
          const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
          const docXmlFile = zip.file("word/document.xml");
          if (!docXmlFile) throw new Error("Invalid .docx file (missing word/document.xml).");
          const xmlText = await docXmlFile.async("text");
          const dom = new DOMParser().parseFromString(xmlText, "application/xml");
          const pNodes = Array.from(dom.getElementsByTagName("w:p"));
          pNodes.forEach((p) => {
            const texts = Array.from(p.getElementsByTagName("w:t")).map((t) => t.textContent || "").join("").trim();
            if (!texts) return;
            const styleEl = p.getElementsByTagName("w:pStyle")[0];
            const isHeading = !!(styleEl && /heading|title/i.test(styleEl.getAttribute("w:val") || "")) || (!!p.getElementsByTagName("w:b")[0] && texts.length < 75);
            paragraphs.push({ text: texts, isHeading });
          });
        } else {
          const raw = await file.text();
          const cleaned = /<html|<body/i.test(raw)
            ? raw.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<\/p>|<\/div>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")
            : raw;
          cleaned.split(/\r?\n/).forEach((ln) => {
            const t = ln.trim();
            if (t) paragraphs.push({ text: t, isHeading: t.length < 65 && t === t.toUpperCase() && /[A-Z]/.test(t) });
          });
        }
        renderPrev();
        setStatus(statusEl, `Loaded ${paragraphs.length} paragraph(s) from ${file.name}!`, "success");
      } catch (err) { setStatus(statusEl, err.message || "Could not read Word file.", "error"); }
    });

    el("wpSave").addEventListener("click", async () => {
      if (!paragraphs.length) { setStatus(statusEl, "Upload a Word file first.", "error"); return; }
      try {
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.create();
        const pgSize = PAGE_SIZES[el("wpSize").value] || PAGE_SIZES.A4;
        const cw = Math.round(pgSize[0] * 2), ch = Math.round(pgSize[1] * 2);
        const pad = Math.round((Number(el("wpMargin").value) || 56) * 1.4);
        const fsPx = Math.round((Number(el("wpFont").value) || 11) * 2.1);
        const hCol = el("wpColor").value || "#1d4ed8";

        const makePg = () => {
          const cv = document.createElement("canvas");
          cv.width = cw; cv.height = ch;
          const x = cv.getContext("2d");
          x.fillStyle = "#ffffff"; x.fillRect(0, 0, cw, ch);
          return { cv, x };
        };
        let { cv, x } = makePg();
        const outPages = [cv];
        let y = pad + fsPx;

        paragraphs.forEach((p) => {
          const font = `${p.isHeading ? "bold " : ""}${p.isHeading ? fsPx + 6 : fsPx}px Inter, 'Noto Sans Devanagari', Arial, sans-serif`;
          x.font = font;
          const words = p.text.split(/\s+/);
          let line = "";
          const flush = () => {
            if (!line) return;
            if (y > ch - pad) { ({ cv, x } = makePg()); outPages.push(cv); y = pad + fsPx; }
            x.font = font;
            x.fillStyle = p.isHeading ? hCol : "#0f172a";
            x.fillText(line, pad, y);
            y += Math.round((p.isHeading ? fsPx + 10 : fsPx + 8) * 1.25);
            line = "";
          };
          words.forEach((w) => {
            const t = line ? line + " " + w : w;
            if (x.measureText(t).width > cw - pad * 2 && line) { flush(); line = w; }
            else line = t;
          });
          flush();
          y += p.isHeading ? 4 : 8;
        });

        for (const pcv of outPages) {
          const blob = await new Promise((r) => pcv.toBlob(r, "image/jpeg", 0.92));
          const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
          const pg = doc.addPage(pgSize);
          pg.drawImage(img, { x: 0, y: 0, width: pgSize[0], height: pgSize[1] });
        }
        downloadBytes(await doc.save({ useObjectStreams: true }), `${baseName(file.name)}.pdf`);
        setStatus(statusEl, `Converted to ${outPages.length}-page PDF!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* ---- 6. NEW! EXCEL (.XLSX / .CSV / .TSV) TO PDF ---- */
  function mountExcelToPdf(tool, ctx) {
    let file = null, wbSheets = [], activeIdx = 0;

    ctx.body.innerHTML = `
      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group"><label>Worksheet Tab</label><select id="epSheet" class="ctrl-select"><option>Upload Excel / CSV first</option></select></div>
        <div class="field-group"><label>Orientation</label><select id="epOrient" class="ctrl-select"><option value="landscape" selected>Landscape (Best for Wide Tables)</option><option value="portrait">Portrait</option></select></div>
        <div class="field-group"><label>Paper Size</label><select id="epSize" class="ctrl-select"><option value="A4" selected>A4</option><option value="Letter">Letter</option><option value="Legal">Legal</option></select></div>
        <div class="field-group"><label>Header Color</label><input id="epColor" type="color" value="#2563eb" class="ctrl-color" style="width:100%;height:34px" /></div>
      </div>
      <div class="office-table-wrap" id="epPreview">
        <div class="live-preview-placeholder" style="padding:28px">Upload an <strong>.xlsx</strong>, <strong>.csv</strong>, or <strong>.tsv</strong> file above to preview your spreadsheet before exporting to PDF.</div>
      </div>
      <div class="studio-footer">
        <div class="studio-status" id="epStatus">Choose an Excel (.xlsx / .csv) file above.</div>
        <button type="button" class="btn-primary-green" id="epSave">⚙️ Create Table PDF</button>
      </div>
    `;
    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("epStatus");

    function colRefToIdx(ref) {
      const m = String(ref || "").match(/^([A-Z]+)/i);
      if (!m) return 0;
      let idx = 0;
      for (const ch of m[1].toUpperCase()) idx = idx * 26 + (ch.charCodeAt(0) - 64);
      return idx - 1;
    }

    async function parseXlsx(buf) {
      const zip = await window.JSZip.loadAsync(buf);
      let shared = [];
      const sst = zip.file("xl/sharedStrings.xml");
      if (sst) {
        const dom = new DOMParser().parseFromString(await sst.async("text"), "application/xml");
        shared = Array.from(dom.getElementsByTagName("si")).map((si) =>
          Array.from(si.getElementsByTagName("t")).map((t) => t.textContent || "").join("")
        );
      }
      const names = [];
      const wb = zip.file("xl/workbook.xml");
      if (wb) {
        const dom = new DOMParser().parseFromString(await wb.async("text"), "application/xml");
        Array.from(dom.getElementsByTagName("sheet")).forEach((s) => names.push(s.getAttribute("name") || "Sheet"));
      }
      const sheetFiles = Object.keys(zip.files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort((a, b) => {
        const na = parseInt(a.match(/\d+/)[0], 10), nb = parseInt(b.match(/\d+/)[0], 10);
        return na - nb;
      });
      const out = [];
      for (let i = 0; i < sheetFiles.length; i++) {
        const dom = new DOMParser().parseFromString(await zip.file(sheetFiles[i]).async("text"), "application/xml");
        const rows = [];
        Array.from(dom.getElementsByTagName("row")).forEach((rNode) => {
          const row = [];
          Array.from(rNode.getElementsByTagName("c")).forEach((c) => {
            const ci = colRefToIdx(c.getAttribute("r"));
            const tp = c.getAttribute("t");
            let val = "";
            if (tp === "s") {
              const v = c.getElementsByTagName("v")[0];
              val = v ? (shared[parseInt(v.textContent, 10)] || "") : "";
            } else if (tp === "inlineStr") {
              val = Array.from(c.getElementsByTagName("t")).map((t) => t.textContent || "").join("");
            } else {
              const v = c.getElementsByTagName("v")[0];
              val = v ? v.textContent : "";
            }
            row[ci] = val;
          });
          if (row.some((x) => x !== undefined && String(x).trim() !== "")) rows.push(row.map((x) => x ?? ""));
        });
        out.push({ name: names[i] || `Sheet ${i + 1}`, rows });
      }
      return out;
    }

    function parseDelim(raw, delim) {
      return raw.split(/\r?\n/).filter((l) => l.trim()).map((line) => {
        const out = []; let cur = "", inQ = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (inQ) {
            if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
            else if (ch === '"') inQ = false;
            else cur += ch;
          } else if (ch === '"') inQ = true;
          else if (ch === delim) { out.push(cur.trim()); cur = ""; }
          else cur += ch;
        }
        out.push(cur.trim());
        return out;
      });
    }

    function renderPrev() {
      const sh = wbSheets[activeIdx];
      if (!sh || !sh.rows.length) { el("epPreview").innerHTML = `<div class="live-preview-placeholder" style="padding:28px">Empty sheet.</div>`; return; }
      const col = el("epColor").value || "#2563eb";
      const maxC = sh.rows.reduce((m, r) => Math.max(m, r.length), 1);
      const rows = sh.rows.slice(0, 100);
      el("epPreview").innerHTML = `<table class="office-table"><thead><tr>${
        Array.from({ length: maxC }, (_, i) => `<th style="background:${col};color:#fff">${esc(rows[0][i] || excelColLetter(i))}</th>`).join("")
      }</tr></thead><tbody>${
        rows.slice(1).map((r) => `<tr>${Array.from({ length: maxC }, (_, i) => `<td>${esc(r[i] || "")}</td>`).join("")}</tr>`).join("")
      }</tbody></table>`;
    }

    el("epSheet").addEventListener("change", (e) => { activeIdx = Number(e.target.value) || 0; renderPrev(); });
    el("epColor").addEventListener("input", renderPrev);

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      if (!files.length) return;
      file = files[0];
      try {
        if (/\.xlsx$/i.test(file.name)) {
          wbSheets = await parseXlsx(await file.arrayBuffer());
        } else {
          const delim = /\.tsv$/i.test(file.name) ? "\t" : ",";
          wbSheets = [{ name: baseName(file.name), rows: parseDelim(await file.text(), delim) }];
        }
        activeIdx = 0;
        el("epSheet").innerHTML = wbSheets.map((s, i) => `<option value="${i}">${esc(s.name)} (${s.rows.length} rows)</option>`).join("");
        renderPrev();
        setStatus(statusEl, `Loaded ${wbSheets.length} sheet(s) from ${file.name}!`, "success");
      } catch (err) { setStatus(statusEl, err.message || "Could not read spreadsheet.", "error"); }
    });

    el("epSave").addEventListener("click", async () => {
      const sh = wbSheets[activeIdx];
      if (!sh || !sh.rows.length) { setStatus(statusEl, "Upload a spreadsheet first.", "error"); return; }
      try {
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.create();
        const base = PAGE_SIZES[el("epSize").value] || PAGE_SIZES.A4;
        const pgSize = el("epOrient").value === "landscape" ? [Math.max(...base), Math.min(...base)] : [Math.min(...base), Math.max(...base)];
        const cw = Math.round(pgSize[0] * 2), ch = Math.round(pgSize[1] * 2), pad = 48;
        const maxC = sh.rows.reduce((m, r) => Math.max(m, r.length), 1);
        const colW = (cw - pad * 2) / maxC;
        const rowH = 38;
        const hCol = el("epColor").value || "#2563eb";

        const makePg = () => {
          const cv = document.createElement("canvas");
          cv.width = cw; cv.height = ch;
          const x = cv.getContext("2d");
          x.fillStyle = "#ffffff"; x.fillRect(0, 0, cw, ch);
          return { cv, x };
        };
        let { cv, x } = makePg();
        const outPages = [cv];
        let y = pad;

        const drawRow = (r, isHdr) => {
          if (y + rowH > ch - pad) { ({ cv, x } = makePg()); outPages.push(cv); y = pad; }
          for (let c = 0; c < maxC; c++) {
            const rx = pad + c * colW;
            x.fillStyle = isHdr ? hCol : "#ffffff";
            x.fillRect(rx, y, colW, rowH);
            x.strokeStyle = "#cbd5e1"; x.lineWidth = 1;
            x.strokeRect(rx, y, colW, rowH);
            x.fillStyle = isHdr ? "#ffffff" : "#0f172a";
            x.font = `${isHdr ? "bold " : ""}17px Inter, 'Noto Sans Devanagari', Arial, sans-serif`;
            const txt = String(r[c] ?? "").slice(0, Math.max(6, Math.floor(colW / 9.5)));
            x.fillText(txt, rx + 8, y + 25);
          }
          y += rowH;
        };

        drawRow(sh.rows[0], true);
        for (let i = 1; i < sh.rows.length; i++) drawRow(sh.rows[i], false);

        for (const pcv of outPages) {
          const blob = await new Promise((r) => pcv.toBlob(r, "image/jpeg", 0.92));
          const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
          const pg = doc.addPage(pgSize);
          pg.drawImage(img, { x: 0, y: 0, width: pgSize[0], height: pgSize[1] });
        }
        downloadBytes(await doc.save({ useObjectStreams: true }), `${baseName(file.name)}.pdf`);
        setStatus(statusEl, `Table PDF ready: ${outPages.length} page(s)!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  /* =====================================================================
     15b. ADVANCED LOCAL PDF SUMMARIZER (Overview, Page-by-Page, Key Facts, OCR)
     ===================================================================== */
  function loadExternalScriptOnce(id, src) {
    return new Promise((resolve, reject) => {
      const existing = document.getElementById(id);
      if (existing && existing.dataset.loaded === "1") return resolve();
      if (existing) {
        existing.addEventListener("load", () => resolve(), { once: true });
        existing.addEventListener("error", () => reject(new Error("Could not load script: " + src)), { once: true });
        return;
      }
      const s = document.createElement("script");
      s.id = id;
      s.src = src;
      s.async = true;
      s.onload = () => { s.dataset.loaded = "1"; resolve(); };
      s.onerror = () => reject(new Error("Could not load OCR engine. Check your internet connection."));
      document.head.appendChild(s);
    });
  }

  function tokenizeUnicode(text) {
    try {
      return String(text || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    } catch (_) {
      return String(text || "").toLowerCase().match(/[a-z0-9\u0900-\u097f]+/g) || [];
    }
  }

  function mountPdfSummarizer(tool, ctx) {
    const STOP_WORDS = new Set([
      "the","and","for","that","this","with","from","your","have","are","was","were","will","into","about","not","but","you","our","has","can","more","one","all","its","their","they","been","also","than","then","when","which","who","what","where","there","these","those","other","such","some","would","could","should","may","might","must","only","very","just","each","both","after","before","over","under","between","through","during","without","within","page","http","https","www","com","org","net","pdf","using","used","like","make","made","many","much","most","same","here","them","him","her","his","she","while","because","however","therefore","shall","being","does","did","done","had","gets","got",
      "है","हैं","था","थी","थे","का","की","के","को","में","से","पर","और","या","यह","वह","इस","उस","ने","हो","होता","होती","होते","कर","किया","करना","किये","एक","भी","तो","ही","जो","कि","नहीं","लिए","साथ","तथा","एवं","गया","गयी","गए","सकता","सकती","रहा","रही","रहे","अपने","अपना","अपनी","कह","बाद","पहले",
      "आहे","आहेत","नाही","आणि","किंवा","च्या","मध्ये","वर","तून","ने","ला","ही","हा","हे","तो","ती","ते","एक","पण","तर","होते","होता","होती","केले","करून","साठी","त्या","या","असून","असे","असा"
    ]);

    const LS_GEMINI_KEY = "pdffox_gemini_key_v1";
    let file = null;
    let pdfBytes = null;
    let meta = {};
    let pagesData = [];
    let summaryMode = "balanced"; // short | balanced | detailed | all
    let activeTab = "overview";   // overview | pages | facts | full | ai
    let fullSearch = "";
    let lastAnalysis = null;
    let ocrBusy = false;
    let aiBusy = false;
    let aiText = "";
    let aiError = "";
    let aiModelUsed = "";
    let aiSampleNote = "";
    let aiLang = "English";
    let aiStyle = "complete";
    let aiModel = "gemini-3.8-flash";
    let aiQuestion = "";

    function getSavedGeminiKey() {
      try { return (localStorage.getItem(LS_GEMINI_KEY) || "").trim(); } catch (_) { return ""; }
    }
    function setSavedGeminiKey(val) {
      try {
        if (val) localStorage.setItem(LS_GEMINI_KEY, val.trim());
        else localStorage.removeItem(LS_GEMINI_KEY);
      } catch (_) {}
    }

    function safeMarkdownToHtml(md) {
      const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
      const out = [];
      let inUl = false;
      const closeUl = () => { if (inUl) { out.push("</ul>"); inUl = false; } };
      const fmtInline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
      lines.forEach((raw) => {
        const ln = raw.trim();
        if (!ln) { closeUl(); return; }
        if (/^#{1,4}\s+/.test(ln)) {
          closeUl();
          out.push(`<h3>${fmtInline(ln.replace(/^#{1,4}\s+/, ""))}</h3>`);
          return;
        }
        if (/^[-*•]\s+/.test(ln)) {
          if (!inUl) { out.push("<ul>"); inUl = true; }
          out.push(`<li>${fmtInline(ln.replace(/^[-*•]\s+/, ""))}</li>`);
          return;
        }
        if (/^\d+[.)]\s+/.test(ln)) {
          if (!inUl) { out.push("<ul>"); inUl = true; }
          out.push(`<li>${fmtInline(ln)}</li>`);
          return;
        }
        closeUl();
        out.push(`<p>${fmtInline(ln)}</p>`);
      });
      closeUl();
      return out.join("\n");
    }

    function buildAiSampledText(a, maxChars = 90000) {
      const joined = a.pageSummaries.map((ps) => `[Page ${ps.num}]\n${ps.text}`).join("\n\n").trim();
      if (joined.length <= maxChars) return { text: joined, note: "" };
      // Evenly sample Beginning, Middle & End across pages for huge PDFs
      const perPageBudget = Math.max(450, Math.floor((maxChars * 0.92) / Math.max(1, a.pageCount)));
      const sampled = [];
      let used = 0;
      const step = a.pageCount > 80 ? Math.ceil(a.pageCount / 60) : 1;
      for (let i = 0; i < a.pageSummaries.length && used < maxChars; i += step) {
        const ps = a.pageSummaries[i];
        if (!ps.text.trim()) continue;
        const snippet = ps.text.length > perPageBudget ? ps.text.slice(0, perPageBudget) + " ..." : ps.text;
        sampled.push(`[Page ${ps.num}]\n${snippet}`);
        used += snippet.length + 14;
      }
      // Always include last page so ending/conclusion isn't missed
      const lastPg = a.pageSummaries[a.pageSummaries.length - 1];
      if (lastPg && lastPg.text.trim() && !sampled[sampled.length - 1]?.startsWith(`[Page ${lastPg.num}]`)) {
        sampled.push(`[Page ${lastPg.num}]\n${lastPg.text.slice(0, perPageBudget)}`);
      }
      return {
        text: sampled.join("\n\n").slice(0, maxChars),
        note: `Large PDF sampled across ${sampled.length} sections of ${a.pageCount} pages to fit free-tier limits.`
      };
    }

    ctx.body.innerHTML = `
      <div class="sum-controls-bar">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="ctrl-label" style="margin:0">Summary Detail:</span>
          <div class="sum-seg-group" id="sumLenGroup">
            <button type="button" class="sum-seg-btn" data-len="short">Short</button>
            <button type="button" class="sum-seg-btn active" data-len="balanced">Balanced</button>
            <button type="button" class="sum-seg-btn" data-len="detailed">Detailed</button>
            <button type="button" class="sum-seg-btn" data-len="all">All Key Points</button>
          </div>
        </div>
        <span class="ctrl-label" style="margin:0;color:var(--badge-green)">100% Local Processing</span>
      </div>

      <div id="sumOcrWrap" hidden></div>
      <div id="sumStatsWrap" hidden></div>

      <div class="sum-tabs" id="sumTabs" hidden>
        <button type="button" class="sum-tab-btn active" data-sum-tab="overview">📋 Overview &amp; Summary</button>
        <button type="button" class="sum-tab-btn" data-sum-tab="pages">📄 Page-by-Page</button>
        <button type="button" class="sum-tab-btn" data-sum-tab="facts">🔢 Key Facts &amp; Keywords</button>
        <button type="button" class="sum-tab-btn" data-sum-tab="full">📝 Full PDF Text</button>
      </div>

      <div class="sum-panel" id="sumPanel">
        <div class="sum-empty">Upload any PDF above to generate a complete summary, page-by-page breakdown, key facts, dates, amounts, and keywords locally in your browser.</div>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="sumStatus">Ready — choose a PDF file above.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-secondary" id="sumCopyBtn">Copy Summary</button>
          <button type="button" class="btn-secondary" id="sumTxtBtn">⚙️ Create TXT</button>
          <button type="button" class="btn-primary-green" id="sumPdfBtn">⚙️ Create Summary PDF</button>
        </div>
      </div>
    `;

    const ocrWrap = ctx.body.querySelector("#sumOcrWrap");
    const statsWrap = ctx.body.querySelector("#sumStatsWrap");
    const tabsEl = ctx.body.querySelector("#sumTabs");
    const panel = ctx.body.querySelector("#sumPanel");
    const statusEl = ctx.body.querySelector("#sumStatus");

    function extractLineRows(tc) {
      const buckets = [];
      (tc.items || []).forEach((it) => {
        const rawStr = String(it.str || "");
        if (!rawStr) return;
        const x = it.transform ? it.transform[4] : 0;
        const y = it.transform ? it.transform[5] : 0;
        const h = it.height || (it.transform ? Math.abs(it.transform[3]) : 10) || 10;
        let row = buckets.find((b) => Math.abs(b.y - y) <= Math.max(2.5, h * 0.4));
        if (!row) {
          row = { y, maxH: h, items: [] };
          buckets.push(row);
        }
        row.maxH = Math.max(row.maxH, h);
        row.items.push({ x, str: rawStr, w: it.width || 0, hasEOL: !!it.hasEOL });
      });
      buckets.sort((a, b) => b.y - a.y);
      return buckets.map((b) => {
        b.items.sort((a, c) => a.x - c.x);
        // Estimate average character width on this line to distinguish word gaps from letter kerning
        let charSum = 0, widthSum = 0;
        b.items.forEach((it) => {
          const t = it.str.trim();
          if (t.length > 0 && it.w > 0) {
            charSum += t.length;
            widthSum += it.w;
          }
        });
        const avgCharW = charSum ? (widthSum / charSum) : (b.maxH * 0.5);
        const spaceGapThresh = Math.max(1.5, Math.min(avgCharW * 0.28, b.maxH * 0.35));

        let line = "";
        let prevEnd = null;
        b.items.forEach((it) => {
          if (!it.str.trim()) {
            // Preserve explicit whitespace items as word breaks
            if (line && !line.endsWith(" ")) line += " ";
            if (it.x + it.w > (prevEnd || 0)) prevEnd = it.x + it.w;
            return;
          }
          if (prevEnd !== null && line && !line.endsWith(" ") && !it.str.startsWith(" ")) {
            const gap = it.x - prevEnd;
            if (gap > spaceGapThresh) line += " ";
          }
          line += it.str;
          prevEnd = it.x + it.w;
        });

        // Clean extra spaces without destroying real word boundaries
        let clean = line.replace(/\s+/g, " ").trim();
        // Fix spaced-out single-character runs like "O N B L A C K" only when 4+ isolated letters occur consecutively
        clean = clean.replace(/\b(?:[A-Za-z]\s){3,}[A-Za-z]\b/g, (m) => m.replace(/\s+/g, ""));
        // Fix glued camel/punct transitions slightly? Never guess inside unknown languages, keep source faithful.
        return { text: clean, h: b.maxH };
      }).filter((r) => r.text);
    }

    function isNoiseLine(s) {
      const t = String(s || "").trim();
      if (!t) return true;
      // Reject pure screenplay/navigation cues, page markers, tiny labels, or lines with almost no lowercase prose
      if (/^(page\s*\d+|p\.?\s*\d+|\d+\s*(\/\s*\d+)?)$/i.test(t)) return true;
      if (/^(\)?\s*\(?\s*cont'?d\s*\)?|cut\s*to:?|fade\s*(in|out):?|dissolve\s*to:?|on\s*black:?|int\.|ext\.|int\/ext\.|smash\s*cut:?|match\s*cut:?)$/i.test(t)) return true;
      if (/^(INT\.|EXT\.|INT\/EXT\.|CUT\s*TO:|FADE\s*(IN|OUT)|ON\s*BLACK)/i.test(t) && t.length < 48) return true;
      if (/^[A-Z0-9\s().:'"_-]{1,34}$/.test(t) && /[A-Z]/.test(t) && !/[a-z]/.test(t)) return true;
      if (/^\)+/.test(t) || /^[\W_]+$/.test(t)) return true;
      return false;
    }

    function splitIntoSentences(lines) {
      const units = [];
      let buffer = "";
      const flush = () => {
        const clean = buffer.replace(/\s+/g, " ").trim();
        if (clean) units.push(clean);
        buffer = "";
      };
      lines.forEach((lineObj) => {
        const ln = typeof lineObj === "string" ? lineObj.trim() : lineObj.text.trim();
        if (!ln) { flush(); return; }
        const isBullet = /^([•●▪◦\-*]\s+|\d+[.)]\s+)/.test(ln);
        const isKV = /^[A-Za-z\u0900-\u097f][^:]{1,36}:\s*\S+/.test(ln) && !/^(CUT\s*TO|FADE\s*(IN|OUT)|ON\s*BLACK|INT|EXT):/i.test(ln);
        const isShortCapsCue = ln.length <= 45 && ln === ln.toUpperCase() && /[A-Z]/.test(ln);
        const isHeading = (typeof lineObj === "object" && lineObj.h >= 13.5 && ln.length <= 120);
        if (isBullet || isKV || isShortCapsCue || isHeading) {
          flush();
          units.push(ln.replace(/^[•●▪◦\-*]\s+/, ""));
          return;
        }
        buffer = buffer ? (buffer.endsWith("-") ? buffer.slice(0, -1) + ln : buffer + " " + ln) : ln;
        if (/[.?!।]["'”’)]*$/.test(ln) && !/\b(Mr|Mrs|Ms|Dr|Prof|Jr|Sr|No|Rs|St|vs|etc|e\.g|i\.e|V\.O|O\.S|INT|EXT|p)\.$/i.test(ln)) {
          flush();
        }
      });
      flush();

      const out = [];
      const abbrevProtect = /\b(Mr|Mrs|Ms|Dr|Prof|Jr|Sr|No|Rs|St|vs|etc|INT|EXT|V|O|p)\.\s+/gi;
      units.forEach((u) => {
        const safe = u.replace(abbrevProtect, (m) => m.replace(/\./g, "__DOT__"));
        const parts = safe.split(/(?<=[.?!।])\s+/).map((s) => s.replace(/__DOT__/g, ".").trim());
        parts.forEach((p) => {
          if (p.length >= 10) out.push(p);
        });
      });
      return out;
    }

    function analyzeDocument() {
      const freq = new Map();
      const allSents = [];
      let totalWords = 0;
      let totalChars = 0;
      const scannedPages = [];
      const pageSummaries = [];

      // Also track document frequency across pages so header/watermark repeats don't dominate keywords
      const docFreq = new Map();
      const NOISE_WORDS = new Set(["cont", "fade", "black", "cut", "int", "ext", "dissolve", "smash", "close", "angle", "shot", "back", "still", "more", "just", "now", "like", "then", "into", "said", "looks", "look", "sees", "goes", "comes", "turns", "walks", "voice", "over", "off"]);

      pagesData.forEach((pg) => {
        const text = pg.text || "";
        const toks = tokenizeUnicode(text);
        totalWords += toks.length;
        totalChars += text.length;
        if (toks.length < 4 && !pg.ocrDone) scannedPages.push(pg.num);

        const pageUniq = new Set();
        toks.forEach((tk) => {
          if (tk.length >= 3 && !/^\d+$/.test(tk) && !STOP_WORDS.has(tk) && !NOISE_WORDS.has(tk)) {
            freq.set(tk, (freq.get(tk) || 0) + 1);
            pageUniq.add(tk);
          }
        });
        pageUniq.forEach((tk) => docFreq.set(tk, (docFreq.get(tk) || 0) + 1));

        const sents = splitIntoSentences(pg.lineObjs && pg.lineObjs.length ? pg.lineObjs : text.split(/\n+/));
        sents.forEach((s, si) => {
          allSents.push({ text: s, page: pg.num, order: allSents.length, localIdx: si });
        });
      });

      const topKeywords = Array.from(freq.entries())
        .map(([word, count]) => ({ word, count, pages: docFreq.get(word) || 1 }))
        .sort((a, b) => (b.count * Math.log(1 + b.pages)) - (a.count * Math.log(1 + a.pages)))
        .slice(0, 18)
        .map(({ word, count }) => ({ word, count }));

      const seenNorm = new Set();
      function scoreSentence(item) {
        const s = item.text;
        if (isNoiseLine(s)) return -1;
        const toks = tokenizeUnicode(s);
        // Require substantive prose (allow shorter only for real structured key:value lines like Invoice No: INV-2026-408)
        const isStructuredKV = /^[A-Za-z\u0900-\u097f][A-Za-z0-9\u0900-\u097f .\/()_-]{2,28}:\s+\S+/.test(s) && s.length >= 14 && toks.length >= 3;
        if (!isStructuredKV && (toks.length < 6 || s.length < 35)) return -1;
        // Reject lines dominated by very short glued/broken characters
        const longWords = toks.filter((tk) => tk.length >= 3).length;
        if (longWords < Math.min(3, toks.length)) return -1;

        let kwScore = 0;
        const uniq = new Set();
        toks.forEach((tk) => {
          if (freq.has(tk) && !uniq.has(tk)) {
            kwScore += Math.log(1 + freq.get(tk));
            uniq.add(tk);
          }
        });
        let boost = 0;
        if (item.page === 1 && item.localIdx === 0) boost += 1.2; // Slight boost only for doc title/opening
        if (isStructuredKV) boost += 2.2;
        if (/\d/.test(s)) boost += 0.9;
        if (/[₹$€%]/.test(s)) boost += 1.4;
        const idealLenBoost = (toks.length >= 10 && toks.length <= 36) ? 1.25 : 1.0;
        const lenPenalty = Math.max(4, Math.sqrt(toks.length));
        const tooLongPenalty = toks.length > 70 ? 0.65 : 1;
        return ((kwScore + boost) / lenPenalty) * idealLenBoost * tooLongPenalty;
      }

      const scoredAll = allSents
        .map((item) => ({ ...item, score: scoreSentence(item) }))
        .filter((item) => item.score > 0);

      // Deduplicate similar lines keeping best score
      const deduped = [];
      scoredAll.slice().sort((a, b) => b.score - a.score).forEach((item) => {
        const norm = item.text.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, "").slice(0, 75);
        if (!norm || seenNorm.has(norm)) return;
        seenNorm.add(norm);
        deduped.push(item);
      });

      let targetCount = 12;
      if (summaryMode === "short") targetCount = 6;
      else if (summaryMode === "balanced") targetCount = Math.min(18, Math.max(8, Math.ceil(deduped.length * 0.25)));
      else if (summaryMode === "detailed") targetCount = Math.min(36, Math.max(15, Math.ceil(deduped.length * 0.45)));
      else targetCount = Math.min(80, deduped.length);

      // Spread chosen points EVENLY across the whole document (Beginning -> Middle -> End), not just pages 1–20!
      const chosenSet = new Set();
      const chosen = [];
      const docPages = pagesData.length;
      if (deduped.length <= targetCount) {
        deduped.forEach((item) => { chosen.push(item); chosenSet.add(item.order); });
      } else {
        const numBuckets = Math.min(targetCount, Math.max(1, docPages));
        for (let b = 0; b < numBuckets; b++) {
          const pStart = Math.floor((b * docPages) / numBuckets) + 1;
          const pEnd = Math.floor(((b + 1) * docPages) / numBuckets) + (b === numBuckets - 1 ? 1 : 0);
          const candidate = deduped.find((x) => !chosenSet.has(x.order) && x.page >= pStart && x.page <= Math.max(pStart, pEnd));
          if (candidate) {
            chosen.push(candidate);
            chosenSet.add(candidate.order);
          }
        }
        for (const item of deduped) {
          if (chosen.length >= targetCount) break;
          if (!chosenSet.has(item.order)) {
            chosen.push(item);
            chosenSet.add(item.order);
          }
        }
      }
      chosen.sort((a, b) => a.order - b.order);

      // Page-by-page breakdown
      pagesData.forEach((pg) => {
        const pgItems = deduped.filter((x) => x.page === pg.num);
        const perPgMax = summaryMode === "short" ? 3 : summaryMode === "balanced" ? 4 : summaryMode === "detailed" ? 8 : 16;
        const picked = pgItems.slice(0, perPgMax).sort((a, b) => a.order - b.order);
        const rawWords = tokenizeUnicode(pg.text).length;
        pageSummaries.push({
          num: pg.num,
          words: rawWords,
          heading: (pg.lineObjs && pg.lineObjs[0] ? pg.lineObjs[0].text : (pg.text.split("\n")[0] || "")).slice(0, 90),
          bullets: picked.map((x) => x.text),
          text: pg.text || "",
          ocrDone: !!pg.ocrDone
        });
      });

      // Extract real Key Facts across full document
      const fullTextAll = pagesData.map((p) => p.text || "").join("\n");
      const uniqMatch = (re, max = 14) => {
        const found = [];
        const seen = new Set();
        let m;
        while ((m = re.exec(fullTextAll)) !== null) {
          const val = m[0].replace(/\s+/g, " ").trim();
          const key = val.toLowerCase();
          if (val.length >= 2 && !seen.has(key)) {
            seen.add(key);
            found.push(val);
            if (found.length >= max) break;
          }
        }
        return found;
      };

      const dates = uniqMatch(/\b(?:\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*,?\s+\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})\b/gi, 12);
      const amounts = uniqMatch(/(?:₹|Rs\.?|INR|\$|€|£|USD|EUR)\s?\d[\d,]*(?:\.\d{1,2})?/gi, 12);
      const percents = uniqMatch(/\b\d{1,3}(?:\.\d{1,2})?\s?%/g, 10);
      const emails = uniqMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, 10);
      const phones = uniqMatch(/(?:\+?\d{1,3}[\s-]?)?(?:\d{10}|\d{5}[\s-]\d{5}|\d{3}[\s-]\d{3}[\s-]\d{4})\b/g, 10);
      const urls = uniqMatch(/(?:https?:\/\/|www\.)[^\s)<>"']+/gi, 8);

      const kvPairs = [];
      const seenKv = new Set();
      pagesData.forEach((pg) => {
        (pg.text || "").split(/\n+/).forEach((ln) => {
          const trimmed = ln.trim();
          if (isNoiseLine(trimmed)) return;
          const m = trimmed.match(/^([A-Za-z\u0900-\u097f][A-Za-z0-9\u0900-\u097f .\/()#_-]{1,30}):\s*(.{2,90})$/);
          if (m && !/^(https?|cut\s*to|fade\s*in|fade\s*out|on\s*black|int|ext)$/i.test(m[1].trim())) {
            const label = m[1].trim();
            const val = m[2].trim();
            // Skip dialogue cues where label is ALL CAPS single word and value is another cue
            if (/^[A-Z]+$/.test(label) && val.length < 4) return;
            const k = label.toLowerCase();
            if (!seenKv.has(k) && kvPairs.length < 18) {
              seenKv.add(k);
              kvPairs.push({ k: label, v: val, page: pg.num });
            }
          }
        });
      });

      // Executive Overview: top 3-4 highest-scoring substantive prose sentences in document order with clean punctuation
      const proseTop = deduped
        .filter((x) => tokenizeUnicode(x.text).length >= 7 && x.text.length >= 42)
        .slice(0, 4)
        .sort((a, b) => a.order - b.order);
      const fallbackTop = proseTop.length ? proseTop : chosen.slice(0, Math.min(4, chosen.length));
      const overviewSents = fallbackTop
        .map((x) => {
          const txt = x.text.trim();
          return /[.?!।]$/.test(txt) ? txt : txt + ".";
        })
        .join(" ");
      const factCount = dates.length + amounts.length + percents.length + emails.length + phones.length + kvPairs.length;

      return {
        pageCount: pagesData.length,
        totalWords,
        totalChars,
        totalSentences: allSents.length,
        readMin: totalWords ? Math.max(1, Math.ceil(totalWords / 200)) : 0,
        scannedPages,
        topKeywords,
        overview: overviewSents,
        keyPoints: chosen,
        pageSummaries,
        facts: { dates, amounts, percents, emails, phones, urls, kvPairs },
        factCount,
        fullTextAll
      };
    }

    function buildPlainTextReport(a) {
      const lines = [];
      lines.push(`PDF SUMMARY REPORT: ${file ? file.name : "Document"}`);
      if (meta.Title) lines.push(`Title: ${meta.Title}`);
      if (meta.Author) lines.push(`Author: ${meta.Author}`);
      lines.push(`Pages: ${a.pageCount} | Words: ${a.totalWords} | Characters: ${a.totalChars} | Read Time: ${a.readMin} min | Key Facts: ${a.factCount}`);
      lines.push("=".repeat(64));
      if (aiText) {
        lines.push(`\nAI SUMMARY (${aiModelUsed || "Gemini"} — ${aiLang}):`);
        lines.push(aiText.replace(/\*\*/g, "").replace(/^#+\s*/gm, ""));
        lines.push("\n" + "=".repeat(64));
      }
      lines.push("\nEXECUTIVE OVERVIEW:");
      lines.push(a.overview || "No readable text found. If scanned, click Run Local OCR first.");
      if (a.topKeywords.length) {
        lines.push("\nTOP KEYWORDS:");
        lines.push(a.topKeywords.slice(0, 12).map((k) => `${k.word} (${k.count})`).join(", "));
      }
      lines.push(`\nKEY POINTS (${a.keyPoints.length}):`);
      a.keyPoints.forEach((p) => lines.push(`[p.${p.page}] • ${p.text}`));
      if (a.facts.kvPairs.length) {
        lines.push("\nKEY DETAILS FOUND:");
        a.facts.kvPairs.forEach((kv) => lines.push(`• ${kv.k}: ${kv.v} [p.${kv.page}]`));
      }
      if (a.facts.dates.length) lines.push(`\nDATES: ${a.facts.dates.join(" | ")}`);
      if (a.facts.amounts.length) lines.push(`AMOUNTS: ${a.facts.amounts.join(" | ")}`);
      if (a.facts.percents.length) lines.push(`PERCENTAGES: ${a.facts.percents.join(" | ")}`);
      if (a.facts.emails.length) lines.push(`EMAILS: ${a.facts.emails.join(" | ")}`);
      if (a.facts.phones.length) lines.push(`PHONES: ${a.facts.phones.join(" | ")}`);
      lines.push("\n" + "=".repeat(64));
      lines.push("PAGE-BY-PAGE SUMMARY:");
      a.pageSummaries.forEach((ps) => {
        lines.push(`\n--- Page ${ps.num} (${ps.words} words) ---`);
        if (ps.bullets.length) ps.bullets.forEach((b) => lines.push(`• ${b}`));
        else lines.push("(No embedded text on this page)");
      });
      return lines.join("\n");
    }

    function renderUi() {
      if (!pagesData.length) return;
      const a = analyzeDocument();
      lastAnalysis = a;

      // Scanned PDF banner
      if (a.scannedPages.length) {
        ocrWrap.hidden = false;
        ocrWrap.innerHTML = `
          <div class="sum-ocr-banner">
            <div>
              <strong>Scanned / image-only pages detected (${a.scannedPages.length} of ${a.pageCount}):</strong>
              Page(s) ${a.scannedPages.slice(0, 12).join(", ")}${a.scannedPages.length > 12 ? "..." : ""} have almost no selectable text. Run on-device OCR to read text from them locally.
              <div class="sum-progress-wrap" id="sumOcrProgWrap" hidden><div class="sum-progress-bar" id="sumOcrProgBar"></div></div>
              <div id="sumOcrProgTxt" style="font-size:0.74rem;color:var(--text-muted);margin-top:4px" hidden></div>
            </div>
            <div class="sum-ocr-actions">
              <select id="sumOcrLang" class="ctrl-select" style="min-width:120px" ${ocrBusy ? "disabled" : ""}>
                <option value="eng">English</option>
                <option value="hin">Hindi (हिन्दी)</option>
                <option value="mar">Marathi (मराठी)</option>
                <option value="eng+hin">English + Hindi</option>
                <option value="eng+mar">English + Marathi</option>
              </select>
              <button type="button" class="btn-choose" id="sumOcrBtn" style="padding:7px 14px;font-size:0.8rem" ${ocrBusy ? "disabled" : ""}>
                ${ocrBusy ? "Reading OCR..." : "🔍 Run Local OCR"}
              </button>
            </div>
          </div>`;
        const ocrBtn = ocrWrap.querySelector("#sumOcrBtn");
        if (ocrBtn) ocrBtn.addEventListener("click", runLocalOcr);
      } else {
        ocrWrap.hidden = true;
        ocrWrap.innerHTML = "";
      }

      // Stats cards
      statsWrap.hidden = false;
      statsWrap.innerHTML = `
        <div class="sum-stats-grid">
          <div class="sum-stat-card"><div class="sum-stat-val">${a.pageCount}</div><div class="sum-stat-lbl">Pages</div></div>
          <div class="sum-stat-card"><div class="sum-stat-val">${a.totalWords.toLocaleString()}</div><div class="sum-stat-lbl">Words</div></div>
          <div class="sum-stat-card"><div class="sum-stat-val">${a.readMin} min</div><div class="sum-stat-lbl">Read Time</div></div>
          <div class="sum-stat-card"><div class="sum-stat-val">${a.factCount}</div><div class="sum-stat-lbl">Key Facts</div></div>
        </div>`;

      tabsEl.hidden = false;
      tabsEl.querySelectorAll("[data-sum-tab]").forEach((b) => {
        b.classList.toggle("active", b.dataset.sumTab === activeTab);
      });

      const metaBits = [];
      if (meta.Title) metaBits.push(`<strong>Title:</strong> ${esc(meta.Title)}`);
      if (meta.Author) metaBits.push(`<strong>Author:</strong> ${esc(meta.Author)}`);
      if (meta.Subject) metaBits.push(`<strong>Subject:</strong> ${esc(meta.Subject)}`);
      const metaHtml = metaBits.length ? `<div class="sum-meta-line">${metaBits.join(" &bull; ")}</div>` : "";

      if (activeTab === "overview") {
        if (!a.totalWords) {
          panel.innerHTML = `<div class="sum-empty"><strong>No selectable text found in this PDF.</strong><br/>This looks like a scanned or photo-based PDF. Click <strong>🔍 Run Local OCR</strong> in the yellow bar above to read and summarize it directly inside your browser!</div>`;
          return;
        }
        panel.innerHTML = `
          ${metaHtml}
          <div class="sum-section-title">Executive Overview</div>
          <div class="sum-overview-box">${esc(a.overview || "Summary generated below.")}</div>
          <div class="sum-section-title">Key Points from Document (${a.keyPoints.length})</div>
          <ul class="sum-points-list">
            ${a.keyPoints.map((kp) => `<li><span class="sum-pg-badge">p.${kp.page}</span><span>${esc(kp.text)}</span></li>`).join("")}
          </ul>
          ${a.topKeywords.length ? `
            <div class="sum-section-title">Top Keywords &amp; Topics</div>
            <div class="sum-kw-wrap">
              ${a.topKeywords.map((kw) => `<span class="sum-kw-chip">${esc(kw.word)}<span>${kw.count}</span></span>`).join("")}
            </div>` : ""}
        `;
      } else if (activeTab === "pages") {
        panel.innerHTML = a.pageSummaries.map((ps) => `
          <div class="sum-page-card">
            <div class="sum-page-head">
              <strong>Page ${ps.num}${ps.ocrDone ? " (OCR)" : ""}</strong>
              <span>${ps.words.toLocaleString()} words</span>
            </div>
            ${ps.bullets.length
              ? `<ul class="sum-page-bullets">${ps.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`
              : `<p style="font-size:0.8rem;color:var(--text-muted)">No embedded text on this page.</p>`}
            <details class="sum-page-raw">
              <summary>View full text of Page ${ps.num}</summary>
              <pre>${esc(ps.text || "(Empty / image-only page)")}</pre>
            </details>
          </div>
        `).join("");
      } else if (activeTab === "facts") {
        const maxKw = a.topKeywords[0]?.count || 1;
        const factBox = (title, items) => items.length
          ? `<div class="sum-fact-box"><h4>${esc(title)} (${items.length})</h4><ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`
          : "";
        const boxesHtml = [
          factBox("Dates Mentioned", a.facts.dates),
          factBox("Amounts & Currency", a.facts.amounts),
          factBox("Percentages", a.facts.percents),
          factBox("Email Addresses", a.facts.emails),
          factBox("Phone Numbers", a.facts.phones),
          factBox("Links / URLs", a.facts.urls)
        ].filter(Boolean).join("");
        const kvHtml = a.facts.kvPairs.length
          ? `<div class="sum-section-title">Structured Details Found (Label: Value)</div>
             <div class="sum-facts-grid">${a.facts.kvPairs.map((kv) => `<div class="sum-fact-box" style="padding:8px 10px"><div style="font-size:0.72rem;color:var(--text-muted);font-weight:700">${esc(kv.k)} <span class="sum-pg-badge">p.${kv.page}</span></div><div style="font-size:0.82rem;color:var(--text);font-weight:600;margin-top:2px">${esc(kv.v)}</div></div>`).join("")}</div>`
          : "";
        const kwBars = a.topKeywords.length
          ? `<div class="sum-section-title">Keyword Frequency</div>
             ${a.topKeywords.slice(0, 12).map((kw) => `<div class="sum-kw-bar-row"><span class="sum-kw-bar-lbl">${esc(kw.word)}</span><div class="sum-kw-bar-track"><div class="sum-kw-bar-fill" style="width:${Math.max(6, Math.round((kw.count / maxKw) * 100))}%"></div></div><span style="min-width:26px;text-align:right;font-weight:700;color:var(--primary)">${kw.count}</span></div>`).join("")}`
          : "";
        panel.innerHTML = (boxesHtml || kvHtml || kwBars)
          ? `${kvHtml}${boxesHtml ? `<div class="sum-section-title">Extracted Entities &amp; Numbers</div><div class="sum-facts-grid">${boxesHtml}</div>` : ""}${kwBars}`
          : `<div class="sum-empty">No dates, amounts, emails, or structured key-value lines were found in this document.</div>`;
      } else if (activeTab === "ai") {
        const savedKey = getSavedGeminiKey();
        panel.innerHTML = `
          <div class="sum-ai-box">
            <div class="sum-ai-note">
              <strong>Optional Gemini AI Summary (Bring Your Own Free Key):</strong>
              Get a real ChatGPT/Gemini-style rewritten summary using your own free key from
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a>.
              Your key stays only inside your browser (<code>localStorage</code>). When you click <strong>Generate AI Summary</strong>, extracted text is sent directly from your browser to Google Gemini API. Leave empty to stay 100% local.
            </div>
            <div class="sum-ai-key-row">
              <input type="password" id="sumAiKey" class="ctrl-input" placeholder="Paste your Gemini API Key (AIza...)" value="${esc(savedKey)}" autocomplete="off" />
              <button type="button" class="btn-secondary" id="sumAiToggleKey" style="padding:7px 11px;font-size:0.78rem">Show</button>
              <button type="button" class="btn-secondary" id="sumAiClearKey" style="padding:7px 11px;font-size:0.78rem">Clear Key</button>
            </div>
            <div class="sum-ai-grid">
              <div class="field-group" style="margin:0">
                <label>Summary Language</label>
                <select id="sumAiLang" class="ctrl-select">
                  ${["English","Hindi (हिन्दी)","Marathi (मराठी)","Hinglish","Gujarati","Bengali","Tamil","Telugu","Urdu","Spanish","French","Arabic"].map((l) => `<option value="${esc(l)}" ${aiLang === l ? "selected" : ""}>${esc(l)}</option>`).join("")}
                </select>
              </div>
              <div class="field-group" style="margin:0">
                <label>Summary Style</label>
                <select id="sumAiStyle" class="ctrl-select">
                  <option value="complete" ${aiStyle === "complete" ? "selected" : ""}>Complete Summary + Highlights</option>
                  <option value="short" ${aiStyle === "short" ? "selected" : ""}>Short Executive (Quick Read)</option>
                  <option value="study" ${aiStyle === "study" ? "selected" : ""}>Study Notes &amp; Key Q&amp;A</option>
                  <option value="detailed" ${aiStyle === "detailed" ? "selected" : ""}>Detailed Section Breakdown</option>
                </select>
              </div>
              <div class="field-group" style="margin:0">
                <label>Gemini Model</label>
                <select id="sumAiModel" class="ctrl-select">
                  <option value="gemini-3.8-flash" ${aiModel === "gemini-3.8-flash" ? "selected" : ""}>gemini-3.8-flash (Recommended)</option>
                  <option value="gemini-3.5-flash-lite" ${aiModel === "gemini-3.5-flash-lite" ? "selected" : ""}>gemini-3.5-flash-lite (Lighter)</option>
                  <option value="gemini-2.5-flash" ${aiModel === "gemini-2.5-flash" ? "selected" : ""}>gemini-2.5-flash (Fallback)</option>
                </select>
              </div>
            </div>
            <div class="field-group" style="margin:0">
              <label>Optional Custom Question</label>
              <input type="text" id="sumAiQ" class="ctrl-input" placeholder="e.g. Explain the main story, list all deadlines, or extract total invoice amount..." value="${esc(aiQuestion)}" />
            </div>
            <div class="sum-ai-actions">
              <span class="sum-ai-badge">${savedKey ? "✓ Key saved locally in browser" : "No key saved yet"}</span>
              <button type="button" class="btn-primary-green" id="sumAiRunBtn" ${aiBusy ? "disabled" : ""}>
                ${aiBusy ? "⏳ Generating AI Summary..." : "✨ Generate AI Summary"}
              </button>
            </div>
            ${aiError ? `<div class="sum-ai-error">${esc(aiError)}</div>` : ""}
          </div>
          ${aiText ? `
            <div class="sum-section-title" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
              <span>AI Summary Result</span>
              <span class="sum-ai-badge">${esc(aiModelUsed || aiModel)} &bull; ${esc(aiLang)}</span>
            </div>
            ${aiSampleNote ? `<div style="font-size:0.74rem;color:var(--text-muted);margin-bottom:8px">ℹ️ ${esc(aiSampleNote)}</div>` : ""}
            <div class="sum-ai-output">${safeMarkdownToHtml(aiText)}</div>
          ` : (!aiBusy ? `<div class="sum-empty" style="padding:18px 12px">Paste your free Gemini API key above and click <strong>✨ Generate AI Summary</strong> to get a natural, rewritten summary of <strong>${esc(file?.name || "this PDF")}</strong>.</div>` : "")}
        `;

        const keyInput = panel.querySelector("#sumAiKey");
        const toggleBtn = panel.querySelector("#sumAiToggleKey");
        const clearBtn = panel.querySelector("#sumAiClearKey");
        const langSel = panel.querySelector("#sumAiLang");
        const styleSel = panel.querySelector("#sumAiStyle");
        const modelSel = panel.querySelector("#sumAiModel");
        const qInput = panel.querySelector("#sumAiQ");
        const runBtn = panel.querySelector("#sumAiRunBtn");

        if (keyInput) keyInput.addEventListener("input", () => setSavedGeminiKey(keyInput.value.trim()));
        if (toggleBtn && keyInput) {
          toggleBtn.addEventListener("click", () => {
            const isPwd = keyInput.type === "password";
            keyInput.type = isPwd ? "text" : "password";
            toggleBtn.textContent = isPwd ? "Hide" : "Show";
          });
        }
        if (clearBtn) {
          clearBtn.addEventListener("click", () => {
            setSavedGeminiKey("");
            aiText = "";
            aiError = "";
            renderUi();
            window.showToast("Gemini API key cleared from browser.");
          });
        }
        if (langSel) langSel.addEventListener("change", () => { aiLang = langSel.value; });
        if (styleSel) styleSel.addEventListener("change", () => { aiStyle = styleSel.value; });
        if (modelSel) modelSel.addEventListener("change", () => { aiModel = modelSel.value; });
        if (qInput) qInput.addEventListener("input", () => { aiQuestion = qInput.value; });
        if (runBtn) runBtn.addEventListener("click", () => runGeminiSummary(keyInput ? keyInput.value.trim() : getSavedGeminiKey()));
      } else {
        const q = fullSearch.trim().toLowerCase();
        const combined = a.pageSummaries.map((ps) => `=== Page ${ps.num} (${ps.words} words) ===\n${ps.text || "(No embedded text)"}`).join("\n\n");
        const filteredText = q
          ? combined.split("\n").filter((ln) => ln.startsWith("=== Page") || ln.toLowerCase().includes(q)).join("\n")
          : combined;
        const matchCount = q
          ? combined.split("\n").filter((ln) => !ln.startsWith("=== Page") && ln.toLowerCase().includes(q)).length
          : 0;
        panel.innerHTML = `
          <div class="sum-search-row">
            <input type="text" id="sumFullSearch" class="ctrl-input" placeholder="Search inside extracted PDF text..." value="${esc(fullSearch)}" />
            <span class="ctrl-label" id="sumFullMatchCount" style="margin:0;white-space:nowrap"${q ? "" : " hidden"}>${q ? `${matchCount} line(s)` : ""}</span>
          </div>
          <textarea id="sumFullArea" class="ctrl-textarea" rows="16" readonly>${esc(filteredText)}</textarea>
        `;
        const srch = panel.querySelector("#sumFullSearch");
        const area = panel.querySelector("#sumFullArea");
        const cntEl = panel.querySelector("#sumFullMatchCount");
        if (srch && area) {
          srch.addEventListener("input", () => {
            fullSearch = srch.value;
            const lq = fullSearch.trim().toLowerCase();
            if (!lq) {
              area.value = combined;
              if (cntEl) { cntEl.hidden = true; cntEl.textContent = ""; }
              return;
            }
            const linesArr = combined.split("\n");
            area.value = linesArr.filter((ln) => ln.startsWith("=== Page") || ln.toLowerCase().includes(lq)).join("\n");
            const mc = linesArr.filter((ln) => !ln.startsWith("=== Page") && ln.toLowerCase().includes(lq)).length;
            if (cntEl) { cntEl.hidden = false; cntEl.textContent = `${mc} line(s)`; }
          });
        }
      }
    }

    async function runLocalOcr() {
      if (!pdfBytes || !pagesData.length || ocrBusy) return;
      const targets = pagesData.filter((p) => tokenizeUnicode(p.text).length < 4);
      if (!targets.length) return;
      const lang = ocrWrap.querySelector("#sumOcrLang")?.value || "eng";
      const progWrap = ocrWrap.querySelector("#sumOcrProgWrap");
      const progBar = ocrWrap.querySelector("#sumOcrProgBar");
      const progTxt = ocrWrap.querySelector("#sumOcrProgTxt");
      ocrBusy = true;
      const btn = ocrWrap.querySelector("#sumOcrBtn");
      if (btn) { btn.disabled = true; btn.textContent = "Loading OCR..."; }
      if (progWrap) progWrap.hidden = false;
      if (progTxt) { progTxt.hidden = false; progTxt.textContent = "Loading local OCR engine (first run downloads language data)..."; }
      try {
        await loadExternalScriptOnce("pdffox-tesseract-js", "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js");
        if (!window.Tesseract) throw new Error("OCR engine failed to initialize.");
        const jsDoc = await openPdfJs(pdfBytes);
        for (let idx = 0; idx < targets.length; idx++) {
          const pgObj = targets[idx];
          if (progTxt) progTxt.textContent = `OCR reading Page ${pgObj.num} (${idx + 1}/${targets.length})...`;
          if (progBar) progBar.style.width = `${Math.round(((idx) / targets.length) * 100)}%`;
          const canvas = document.createElement("canvas");
          await renderPdfPage(jsDoc, pgObj.num, 2.0, canvas);
          const res = await window.Tesseract.recognize(canvas, lang, {
            logger: (m) => {
              if (m.status === "recognizing text" && typeof m.progress === "number" && progBar && progTxt) {
                const overall = Math.round(((idx + m.progress) / targets.length) * 100);
                progBar.style.width = overall + "%";
                progTxt.textContent = `OCR reading Page ${pgObj.num} (${idx + 1}/${targets.length}) — ${Math.round(m.progress * 100)}%`;
              }
            }
          });
          const recognized = String(res?.data?.text || "").trim();
          pgObj.text = recognized;
          pgObj.lineObjs = recognized.split(/\n+/).map((t) => ({ text: t.trim(), h: 11 })).filter((x) => x.text);
          pgObj.ocrDone = true;
        }
        ocrBusy = false;
        activeTab = "overview";
        renderUi();
        setStatus(statusEl, `OCR complete on ${targets.length} scanned page(s)! Summary updated.`, "success");
      } catch (err) {
        ocrBusy = false;
        renderUi();
        setStatus(statusEl, err.message || "OCR failed. Try again or check internet for language pack.", "error");
      }
    }

    async function runGeminiSummary(rawKey) {
      if (aiBusy) return;
      const apiKey = (rawKey || "").trim();
      if (!apiKey) {
        aiError = "Please paste your free Google AI Studio Gemini API key first (from aistudio.google.com/apikey).";
        renderUi();
        return;
      }
      if (!lastAnalysis || !lastAnalysis.totalWords) {
        aiError = "No selectable text found in this PDF. If it is a scanned PDF, click Run Local OCR first.";
        renderUi();
        return;
      }
      setSavedGeminiKey(apiKey);
      aiBusy = true;
      aiError = "";
      renderUi();
      setStatus(statusEl, `Calling Gemini API (${aiModel}) directly from your browser...`);

      const sampled = buildAiSampledText(lastAnalysis, 90000);
      aiSampleNote = sampled.note;

      const stylePrompts = {
        complete: "Write a clear, well-structured complete summary using Markdown headings (## Overview, ## Main Story / Key Sections, ## Important Facts & Details, ## Key Takeaways) and concise bullet points.",
        short: "Write a concise executive summary: 1 short paragraph under ## Overview followed by 5-7 sharp bullet points under ## Key Takeaways.",
        study: "Create easy-to-revise study notes using ## Core Concepts, ## Important Facts & Definitions, and ## Quick Q&A (4-6 helpful question-answer pairs).",
        detailed: "Provide a thorough, section-by-section breakdown covering the beginning, middle, and ending/conclusion of the document, preserving important names, dates, numbers, and decisions."
      };

      const prompt = [
        `You are a careful document summarizer. Summarize the PDF text below in ${aiLang}.`,
        stylePrompts[aiStyle] || stylePrompts.complete,
        aiQuestion.trim() ? `Also clearly answer this specific question under ## Answer to Your Question: ${aiQuestion.trim()}` : "",
        `Note: Ignore garbled OCR artifacts, repeated screenplay formatting cues like INT., EXT., CUT TO, CONT'D, and focus on real meaning.`,
        `File name: ${file ? file.name : "Document"} (${lastAnalysis.pageCount} pages, ${lastAnalysis.totalWords} words).`,
        `\n---\n${sampled.text}\n---`
      ].filter(Boolean).join("\n\n");

      const modelsToTry = [aiModel, "gemini-3.5-flash-lite", "gemini-2.5-flash"].filter((m, i, arr) => arr.indexOf(m) === i);
      let succeeded = false;
      let lastErrMsg = "Request failed.";

      try {
        for (let i = 0; i < modelsToTry.length; i++) {
          const mdl = modelsToTry[i];
          const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.35 }
            })
          });
          let data = null;
          try { data = await resp.json(); } catch (_) {}
          if (resp.ok) {
            const parts = data?.candidates?.[0]?.content?.parts || [];
            const txt = parts.map((p) => p.text || "").join("\n").trim();
            if (txt) {
              aiText = txt;
              aiModelUsed = mdl;
              succeeded = true;
              break;
            }
            lastErrMsg = "Gemini returned an empty response (content may have been filtered or blocked).";
            break;
          }
          const apiMsg = data?.error?.message || `HTTP ${resp.status}`;
          if (resp.status === 404 && i < modelsToTry.length - 1) {
            lastErrMsg = apiMsg;
            continue; // Try next fallback model ID automatically
          }
          if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
            lastErrMsg = `Invalid or unauthorized API key (${apiMsg}). Double-check your key from Google AI Studio.`;
          } else if (resp.status === 429) {
            lastErrMsg = `Free-tier rate limit reached (${apiMsg}). Wait 30-60 seconds or switch to gemini-3.5-flash-lite.`;
          } else {
            lastErrMsg = `Gemini API error: ${apiMsg}`;
          }
          break;
        }
        if (succeeded) {
          setStatus(statusEl, `AI Summary generated cleanly with ${aiModelUsed}!`, "success");
        } else {
          aiError = lastErrMsg;
          setStatus(statusEl, lastErrMsg, "error");
        }
      } catch (err) {
        aiError = "Network error calling Gemini API. Check your internet connection and try again.";
        setStatus(statusEl, aiError, "error");
      } finally {
        aiBusy = false;
        renderUi();
      }
    }

    async function createSummaryPdf(a) {
      const { PDFDocument, StandardFonts, rgb } = ensurePdfLib();
      const doc = await PDFDocument.create();
      const reportText = buildPlainTextReport(a);
      const sourceTextOnly = `${file ? file.name : ""} ${meta.Title || ""} ${meta.Author || ""} ${a.fullTextAll || ""}`;
      const hasNonLatin = /[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/.test(sourceTextOnly);

      if (!hasNonLatin) {
        const fReg = await doc.embedFont(StandardFonts.Helvetica);
        const fBold = await doc.embedFont(StandardFonts.HelveticaBold);
        const [pw, ph] = PAGE_SIZES.A4;
        const margin = 44;
        const maxW = pw - margin * 2;
        let pg = doc.addPage([pw, ph]);
        let y = ph - margin;
        const safeWin = (s) => String(s || "").replace(/[•▪◦●]/g, "-").replace(/[—–]/g, "-").replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");

        const addHeader = () => {
          pg.drawRectangle({ x: 0, y: ph - 34, width: pw, height: 34, color: rgb(0.145, 0.388, 0.922) });
          pg.drawText("PDFFoxTools - PDF Summary Report", { x: margin, y: ph - 22, size: 11, font: fBold, color: rgb(1, 1, 1) });
          y = ph - 58;
        };
        const ensureSpace = (need = 16) => {
          if (y - need < margin) {
            pg = doc.addPage([pw, ph]);
            y = ph - margin;
          }
        };
        const drawWrapped = (txt, size, bold, color, indent = 0) => {
          const font = bold ? fBold : fReg;
          const approxChars = Math.max(24, Math.floor((maxW - indent) / (size * 0.51)));
          wrapLines(safeWin(txt), approxChars).forEach((ln) => {
            ensureSpace(size + 5);
            pg.drawText(ln, { x: margin + indent, y, size, font, color });
            y -= size + 5;
          });
        };

        addHeader();
        drawWrapped(`File: ${file ? file.name : "Document"}`, 13, true, rgb(0.06, 0.09, 0.16));
        drawWrapped(`Pages: ${a.pageCount}  |  Words: ${a.totalWords}  |  Read Time: ${a.readMin} min  |  Key Facts: ${a.factCount}`, 9.5, false, rgb(0.39, 0.45, 0.55));
        y -= 6;
        drawWrapped("Executive Overview", 11.5, true, rgb(0.145, 0.388, 0.922));
        drawWrapped(a.overview || "No embedded text found.", 9.8, false, rgb(0.12, 0.16, 0.23));
        y -= 6;
        if (a.topKeywords.length) {
          drawWrapped("Top Keywords", 11.5, true, rgb(0.145, 0.388, 0.922));
          drawWrapped(a.topKeywords.slice(0, 14).map((k) => `${k.word} (${k.count})`).join(", "), 9.5, false, rgb(0.2, 0.25, 0.33));
          y -= 6;
        }
        drawWrapped(`Key Points (${a.keyPoints.length})`, 11.5, true, rgb(0.145, 0.388, 0.922));
        a.keyPoints.forEach((kp) => drawWrapped(`[p.${kp.page}]  ${kp.text}`, 9.5, false, rgb(0.09, 0.12, 0.18), 6));
        if (a.facts.kvPairs.length || a.facts.dates.length || a.facts.amounts.length) {
          y -= 6;
          drawWrapped("Key Facts & Details", 11.5, true, rgb(0.145, 0.388, 0.922));
          a.facts.kvPairs.forEach((kv) => drawWrapped(`• ${kv.k}: ${kv.v} (p.${kv.page})`, 9.2, false, rgb(0.15, 0.2, 0.28), 6));
          if (a.facts.dates.length) drawWrapped(`Dates: ${a.facts.dates.join(", ")}`, 9.2, false, rgb(0.15, 0.2, 0.28), 6);
          if (a.facts.amounts.length) drawWrapped(`Amounts: ${a.facts.amounts.join(", ")}`, 9.2, false, rgb(0.15, 0.2, 0.28), 6);
          if (a.facts.emails.length) drawWrapped(`Emails: ${a.facts.emails.join(", ")}`, 9.2, false, rgb(0.15, 0.2, 0.28), 6);
          if (a.facts.phones.length) drawWrapped(`Phones: ${a.facts.phones.join(", ")}`, 9.2, false, rgb(0.15, 0.2, 0.28), 6);
        }
        y -= 6;
        drawWrapped("Page-by-Page Highlights", 11.5, true, rgb(0.145, 0.388, 0.922));
        a.pageSummaries.forEach((ps) => {
          ensureSpace(22);
          drawWrapped(`Page ${ps.num} (${ps.words} words)`, 10, true, rgb(0.06, 0.09, 0.16));
          (ps.bullets.length ? ps.bullets : ["(No embedded text)"]).forEach((b) => drawWrapped(`• ${b}`, 9.1, false, rgb(0.18, 0.23, 0.3), 8));
          y -= 3;
        });
      } else {
        // Unicode / Hindi / Marathi safe rendering via high-res Canvas -> JPG pages
        const cw = 1190, ch = 1684, pad = 72;
        const makePageCanvas = () => {
          const c = document.createElement("canvas");
          c.width = cw; c.height = ch;
          const x = c.getContext("2d");
          x.fillStyle = "#ffffff";
          x.fillRect(0, 0, cw, ch);
          return { c, x };
        };
        let { c, x } = makePageCanvas();
        const pages = [c];
        x.fillStyle = "#2563eb";
        x.fillRect(0, 0, cw, 74);
        x.fillStyle = "#ffffff";
        x.font = "bold 28px Arial, sans-serif";
        x.fillText("PDFFoxTools — PDF Summary Report", pad, 48);
        let y = 128;
        const lineH = 34;
        const wrapCanvas = (str, font, maxW) => {
          x.font = font;
          const words = String(str || "").split(/\s+/);
          const out = [];
          let cur = "";
          words.forEach((w) => {
            const test = cur ? cur + " " + w : w;
            if (x.measureText(test).width > maxW && cur) { out.push(cur); cur = w; }
            else cur = test;
          });
          if (cur) out.push(cur);
          return out;
        };
        reportText.split("\n").forEach((raw) => {
          const isHead = /^(PDF SUMMARY|EXECUTIVE OVERVIEW|TOP KEYWORDS|KEY POINTS|KEY DETAILS|PAGE-BY-PAGE|--- Page)/.test(raw);
          const font = isHead ? "bold 23px Arial, sans-serif" : "21px Arial, sans-serif";
          const color = isHead ? "#1d4ed8" : "#0f172a";
          const wrapped = raw.trim() ? wrapCanvas(raw, font, cw - pad * 2) : [""];
          wrapped.forEach((ln) => {
            if (y > ch - pad) {
              ({ c, x } = makePageCanvas());
              pages.push(c);
              y = pad + 24;
            }
            x.font = font;
            x.fillStyle = color;
            x.fillText(ln, pad, y);
            y += ln ? lineH : 16;
          });
        });
        for (const cv of pages) {
          const blob = await new Promise((res) => cv.toBlob(res, "image/jpeg", 0.9));
          const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
          const pg = doc.addPage(PAGE_SIZES.A4);
          pg.drawImage(img, { x: 0, y: 0, width: PAGE_SIZES.A4[0], height: PAGE_SIZES.A4[1] });
        }
      }

      downloadBytes(await doc.save({ useObjectStreams: true }), `${baseName(file?.name)}-summary.pdf`);
    }

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) return;
      file = files[0];
      ocrBusy = false;
      aiBusy = false;
      aiText = "";
      aiError = "";
      aiSampleNote = "";
      fullSearch = "";
      const resMount = document.getElementById("resultPanelMount");
      if (resMount) resMount.innerHTML = "";
      try {
        setStatus(statusEl, "Reading & summarizing PDF locally...");
        pdfBytes = await readBytes(file);
        const jsDoc = await openPdfJs(pdfBytes);
        try {
          const md = await jsDoc.getMetadata();
          meta = (md && md.info) || {};
        } catch (_) {
          meta = {};
        }
        pagesData = [];
        for (let i = 1; i <= jsDoc.numPages; i++) {
          const pg = await jsDoc.getPage(i);
          const tc = await pg.getTextContent();
          const lineObjs = extractLineRows(tc);
          const text = lineObjs.map((r) => r.text).join("\n");
          pagesData.push({ num: i, text, lineObjs, ocrDone: false });
        }
        activeTab = "overview";
        renderUi();
        const a = lastAnalysis;
        if (a && a.scannedPages.length === a.pageCount) {
          setStatus(statusEl, "Scanned PDF detected — click Run Local OCR above to extract & summarize text.", "error");
        } else if (a && a.scannedPages.length) {
          setStatus(statusEl, `Summary ready! (${a.scannedPages.length} scanned page(s) available for optional OCR.)`, "success");
        } else {
          setStatus(statusEl, `Complete summary ready from ${jsDoc.numPages} page(s) (${a.totalWords.toLocaleString()} words)!`, "success");
        }
      } catch (err) {
        setStatus(statusEl, err.message || "Could not read this PDF.", "error");
      }
    });

    ctx.body.querySelectorAll("#sumLenGroup [data-len]").forEach((btn) => {
      btn.addEventListener("click", () => {
        summaryMode = btn.dataset.len;
        ctx.body.querySelectorAll("#sumLenGroup [data-len]").forEach((b) => b.classList.toggle("active", b === btn));
        if (pagesData.length) renderUi();
      });
    });

    tabsEl.querySelectorAll("[data-sum-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.sumTab;
        if (pagesData.length) renderUi();
      });
    });

    ctx.body.querySelector("#sumCopyBtn").addEventListener("click", () => {
      if (!lastAnalysis) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      const toCopy = (activeTab === "ai" && aiText) ? aiText : buildPlainTextReport(lastAnalysis);
      navigator.clipboard?.writeText(toCopy);
      window.showToast((activeTab === "ai" && aiText) ? "AI summary copied!" : "Complete summary copied!");
    });

    ctx.body.querySelector("#sumTxtBtn").addEventListener("click", () => {
      if (!lastAnalysis) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      downloadBlob(new Blob([buildPlainTextReport(lastAnalysis)], { type: "text/plain;charset=utf-8" }), `${baseName(file?.name)}-summary.txt`);
      setStatus(statusEl, "Summary TXT ready — click Download below!", "success");
    });

    ctx.body.querySelector("#sumPdfBtn").addEventListener("click", async () => {
      if (!lastAnalysis) { setStatus(statusEl, "Upload a PDF first.", "error"); return; }
      try {
        setStatus(statusEl, "Generating formatted Summary PDF...");
        await createSummaryPdf(lastAnalysis);
        setStatus(statusEl, "Summary PDF ready — click Download below!", "success");
      } catch (err) {
        setStatus(statusEl, err.message || "Could not create Summary PDF.", "error");
      }
    });
  }

  /* =====================================================================
     16. PDF INFO / COMPARE / UNLOCK / FORMS
     ===================================================================== */
  function mountInfoCompare(tool, ctx) {
    if (tool.id === "pdf-info") {
      ctx.body.innerHTML = `<div id="infoOut" class="studio-subtitle">Choose a PDF file above to inspect its details.</div><div class="studio-status" id="infoStatus" style="margin-top:8px"></div>`;
      const st = ctx.body.querySelector("#infoStatus");
      wireFilePicker(tool, ctx, async (files) => {
        if (!files.length) return;
        const f = files[0];
        try {
          setStatus(st, "Inspecting PDF metadata...");
          const bytes = await readBytes(f);
          const { PDFDocument } = ensurePdfLib();
          const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
          const p0 = doc.getPage(0).getSize();
          const cDate = doc.getCreationDate();
          const mDate = doc.getModificationDate();
          const kw = doc.getKeywords() || "—";
          ctx.body.querySelector("#infoOut").innerHTML = `
            <div class="form-grid" style="margin-top:8px">
              <div class="file-chip"><strong>File Name:</strong> <span>${esc(f.name)}</span></div>
              <div class="file-chip"><strong>File Size:</strong> <span>${fmtSize(f.size)}</span></div>
              <div class="file-chip"><strong>Pages:</strong> <span>${doc.getPageCount()}</span></div>
              <div class="file-chip"><strong>Page 1 Size:</strong> <span>${Math.round(p0.width)} × ${Math.round(p0.height)} pt (${(p0.width / 2.8346).toFixed(0)} × ${(p0.height / 2.8346).toFixed(0)} mm)</span></div>
              <div class="file-chip"><strong>Title:</strong> <span>${esc(doc.getTitle() || "—")}</span></div>
              <div class="file-chip"><strong>Author:</strong> <span>${esc(doc.getAuthor() || "—")}</span></div>
              <div class="file-chip"><strong>Subject:</strong> <span>${esc(doc.getSubject() || "—")}</span></div>
              <div class="file-chip"><strong>Keywords:</strong> <span>${esc(kw)}</span></div>
              <div class="file-chip"><strong>Creator:</strong> <span>${esc(doc.getCreator() || "—")}</span></div>
              <div class="file-chip"><strong>Producer:</strong> <span>${esc(doc.getProducer() || "—")}</span></div>
              <div class="file-chip"><strong>Created:</strong> <span>${esc(cDate ? cDate.toISOString().slice(0, 10) : "—")}</span></div>
              <div class="file-chip"><strong>Modified:</strong> <span>${esc(mDate ? mDate.toISOString().slice(0, 10) : "—")}</span></div>
            </div>`;
          setStatus(st, "PDF inspected locally.", "success");
        } catch (err) {
          setStatus(st, err.message || "Could not read PDF info.", "error");
        }
      });
      return;
    }

    if (tool.id === "compare-pdfs") {
      ctx.body.innerHTML = `
        <div class="compare-grid">
          <div class="compare-pane"><div class="thumb-meta" style="margin-bottom:6px">PDF A</div><canvas id="cmpA"></canvas></div>
          <div class="compare-pane"><div class="thumb-meta" style="margin-bottom:6px">PDF B</div><canvas id="cmpB"></canvas></div>
        </div>
        <div class="studio-footer">
          <div class="studio-status" id="cmpStatus">Upload 2 PDF files above to compare side-by-side.</div>
          <div style="display:flex;gap:6px;align-items:center">
            <button type="button" class="tool-btn" id="cmpPrev">◀ Prev</button>
            <span class="ctrl-label" id="cmpLbl">Page 0 / 0</span>
            <button type="button" class="tool-btn" id="cmpNext">Next ▶</button>
          </div>
        </div>`;
      let dA = null, dB = null, pn = 1, maxP = 0;
      const cmpA = ctx.body.querySelector("#cmpA");
      const cmpB = ctx.body.querySelector("#cmpB");
      const cmpLbl = ctx.body.querySelector("#cmpLbl");
      const cmpSt = ctx.body.querySelector("#cmpStatus");
      function clearCanvas(cv, msg) {
        cv.width = 280; cv.height = 160;
        const c = cv.getContext("2d");
        c.fillStyle = "#f8fafc"; c.fillRect(0, 0, cv.width, cv.height);
        c.fillStyle = "#64748b"; c.font = "14px Arial"; c.textAlign = "center";
        c.fillText(msg, 140, 84);
      }
      async function renderBoth() {
        if (!maxP) return;
        pn = Math.max(1, Math.min(maxP, pn));
        if (dA && pn <= dA.numPages) await renderPdfPage(dA, pn, 0.9, cmpA);
        else clearCanvas(cmpA, dA ? "End of PDF A" : "Upload PDF A");
        if (dB && pn <= dB.numPages) await renderPdfPage(dB, pn, 0.9, cmpB);
        else clearCanvas(cmpB, dB ? "End of PDF B" : "Upload PDF B");
        cmpLbl.textContent = `Page ${pn} / ${maxP}`;
        setStatus(cmpSt, `Comparing page ${pn} of ${maxP}.`, "success");
      }
      ctx.body.querySelector("#cmpPrev").addEventListener("click", () => { if (pn > 1) { pn--; renderBoth(); } });
      ctx.body.querySelector("#cmpNext").addEventListener("click", () => { if (pn < maxP) { pn++; renderBoth(); } });
      wireFilePicker(tool, ctx, async (files) => {
        try {
          dA = files[0] ? await openPdfJs(await readBytes(files[0])) : null;
          dB = files[1] ? await openPdfJs(await readBytes(files[1])) : null;
          maxP = Math.max(dA ? dA.numPages : 0, dB ? dB.numPages : 0);
          pn = 1;
          if (!maxP) { cmpLbl.textContent = "Page 0 / 0"; return; }
          await renderBoth();
        } catch (err) {
          setStatus(cmpSt, err.message || "Could not open one of the PDFs.", "error");
        }
      });
      return;
    }

    if (tool.id === "unlock-pdf") {
      ctx.body.innerHTML = `
        <div class="form-grid">
          <div class="field-group"><label>PDF Password</label><input id="ulPwd" type="password" class="ctrl-input" placeholder="Enter current password" /></div>
          <div class="field-group"><label>Output Sharpness (DPI)</label><select id="ulDpi" class="ctrl-select"><option value="150">150 DPI (Balanced)</option><option value="200" selected>200 DPI (Sharp Print)</option><option value="300">300 DPI (Ultra Sharp)</option></select></div>
        </div>
        <p class="studio-subtitle" style="margin-bottom:10px">Note: Unlocking in the browser renders pages cleanly into a new unlocked PDF using your known password.</p>
        <div class="studio-footer"><div class="studio-status" id="ulStatus">Upload a password-protected PDF and enter its known password.</div><button type="button" class="btn-primary-green" id="ulBtn">🔓 Unlock &amp; Create Copy</button></div>`;
      let file = null;
      const statusEl = ctx.body.querySelector("#ulStatus");
      wireFilePicker(tool, ctx, (files) => { file = files[0] || null; });
      ctx.body.querySelector("#ulBtn").addEventListener("click", async () => {
        if (!file) { setStatus(statusEl, "Choose a PDF first.", "error"); return; }
        try {
          const jsDoc = await openPdfJs(await readBytes(file), ctx.body.querySelector("#ulPwd").value);
          const { PDFDocument } = ensurePdfLib();
          const outDoc = await PDFDocument.create();
          const ulDpi = Number(ctx.body.querySelector("#ulDpi")?.value) || 200;
          const ulScale = ulDpi / 72;
          for (let i = 1; i <= jsDoc.numPages; i++) {
            setStatus(statusEl, `Unlocking page ${i} / ${jsDoc.numPages} (${ulDpi} DPI)...`);
            const c = document.createElement("canvas");
            await renderPdfPage(jsDoc, i, ulScale, c);
            const jpg = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
            const img = await outDoc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
            const vp1 = (await jsDoc.getPage(i)).getViewport({ scale: 1 });
            const pg = outDoc.addPage([vp1.width, vp1.height]);
            pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
          }
          downloadBytes(await outDoc.save({ useObjectStreams: true }), `${baseName(file.name)}-unlocked.pdf`);
          setStatus(statusEl, `Unlocked PDF copy saved (${ulDpi} DPI)!`, "success");
        } catch (err) {
          setStatus(statusEl, "Incorrect password or unable to open PDF.", "error");
        }
      });
      return;
    }

    // pdf-forms (supports Text, Checkbox, Dropdown, and RadioGroup)
    ctx.body.innerHTML = `<div id="fmList" class="studio-subtitle">Choose a fillable PDF above to inspect &amp; fill its form fields.</div><div class="studio-footer"><div class="studio-status" id="fmStatus"></div><button type="button" class="btn-primary-green" id="fmSave">⚙️ Create Filled PDF</button></div>`;
    let doc = null, file = null;
    const fmSt = ctx.body.querySelector("#fmStatus");
    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) return;
      file = files[0];
      const box = ctx.body.querySelector("#fmList");
      try {
        const { PDFDocument } = ensurePdfLib();
        doc = await PDFDocument.load(await readBytes(file), { ignoreEncryption: true });
        const fields = doc.getForm().getFields();
        if (!fields.length) {
          box.textContent = "No interactive AcroForm fields found in this PDF. Try Edit PDF to type anywhere instead!";
          setStatus(fmSt, "0 fillable fields detected.");
          return;
        }
        box.innerHTML = `<div class="form-grid">${fields.map((f, i) => {
          const name = esc(f.getName());
          if (typeof f.isChecked === "function") {
            return `<label class="ctrl-label" style="padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--bg-soft)"><input type="checkbox" data-fi="${i}" data-ft="check" ${f.isChecked() ? "checked" : ""} /> ${name}</label>`;
          }
          if (typeof f.getOptions === "function") {
            const opts = f.getOptions() || [];
            const cur = typeof f.getSelected === "function" ? (f.getSelected()[0] || "") : "";
            return `<div class="field-group"><label>${name}</label><select class="ctrl-select" data-fi="${i}" data-ft="select">${opts.map((o) => `<option value="${esc(o)}" ${o === cur ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></div>`;
          }
          return `<div class="field-group"><label>${name}</label><input class="ctrl-input" data-fi="${i}" data-ft="text" value="${esc(typeof f.getText === "function" ? (f.getText() || "") : "")}" /></div>`;
        }).join("")}</div>`;
        setStatus(fmSt, `Loaded ${fields.length} fillable field(s).`, "success");
      } catch (err) {
        doc = null;
        box.textContent = "Could not load form fields from this PDF.";
        setStatus(fmSt, err.message || "Failed to load PDF.", "error");
      }
    });
    ctx.body.querySelector("#fmSave").addEventListener("click", async () => {
      if (!doc) { setStatus(fmSt, "Upload a fillable PDF first.", "error"); return; }
      try {
        const fields = doc.getForm().getFields();
        ctx.body.querySelectorAll("[data-fi]").forEach((inp) => {
          const f = fields[Number(inp.dataset.fi)];
          const ft = inp.dataset.ft;
          if (!f) return;
          if (ft === "check") {
            if (inp.checked && typeof f.check === "function") f.check();
            else if (!inp.checked && typeof f.uncheck === "function") f.uncheck();
          } else if (ft === "select" && typeof f.select === "function") {
            if (inp.value) f.select(inp.value);
          } else if (typeof f.setText === "function") {
            f.setText(inp.value);
          }
        });
        downloadBytes(await doc.save(), `${baseName(file.name)}-filled.pdf`);
        setStatus(fmSt, "Filled PDF ready below!", "success");
      } catch (err) {
        setStatus(fmSt, err.message || "Could not save form values.", "error");
      }
    });
  }

  /* =====================================================================
     17. IMAGE TOOLS (Exact KB, Resizer, WebP, PNG->JPG, Rotate & Flip)
     ===================================================================== */
  function mountImageTool(tool, ctx) {
    let controls = "";
    if (tool.id === "compress-image-kb") {
      controls = `<div class="form-grid"><div class="field-group"><label>Target Size (KB)</label><input id="imKB" type="number" min="5" max="5000" value="50" class="ctrl-input" /></div><div class="field-group"><label>Format</label><select id="imKbFmt" class="ctrl-select"><option value="image/jpeg" selected>JPG (Universal)</option><option value="image/webp">WebP (Sharper at same KB)</option></select></div><div class="field-group"><label>Max Width (px, optional)</label><input id="imMaxW" type="number" min="100" max="4000" placeholder="Keep Original" class="ctrl-input" /></div><div class="field-group"><label>Min Quality Floor: <strong id="imMinQVal">40</strong>%</label><input id="imMinQ" type="range" min="10" max="85" step="5" value="40" /></div></div>`;
    } else if (tool.id === "image-resizer") {
      controls = `<div class="form-grid"><div class="field-group"><label>Width (px)</label><input id="imW" type="number" class="ctrl-input" value="800" /></div><div class="field-group"><label>Height (px)</label><input id="imH" type="number" class="ctrl-input" value="600" /></div><div class="field-group"><label>Format</label><select id="imFmt" class="ctrl-select"><option value="image/jpeg">JPG</option><option value="image/png">PNG (Lossless)</option><option value="image/webp">WebP</option></select></div><div class="field-group"><label>Quality: <strong id="imResQVal">92</strong>%</label><input id="imResQ" type="range" min="40" max="98" step="1" value="92" /></div><div class="field-group" style="justify-content:flex-end"><label class="ctrl-label"><input type="checkbox" id="imLock" checked /> Lock Aspect Ratio</label></div></div>`;
    } else if (tool.id === "image-to-webp" || tool.id === "png-to-jpg") {
      controls = `<div class="form-grid"><div class="field-group"><label>Quality (0.1 - 1.0)</label><input id="imQ" type="number" step="0.02" min="0.1" max="1" value="0.92" class="ctrl-input" /></div>${tool.id === "png-to-jpg" ? `<div class="field-group"><label>Background Color</label><input id="imBg" type="color" value="#ffffff" class="ctrl-color" style="width:100%;height:34px" /></div>` : ""}</div>`;
    } else {
      controls = `<div class="studio-toolbar"><button type="button" class="tool-btn" id="imRotL">↺ Rotate Left</button><button type="button" class="tool-btn" id="imRotR">↻ Rotate Right</button><button type="button" class="tool-btn" id="imFlipH">⇄ Flip Horizontal</button><button type="button" class="tool-btn" id="imFlipV">⇅ Flip Vertical</button></div><div class="form-grid" style="margin-top:8px"><div class="field-group"><label>Output Format</label><select id="imOutFmt" class="ctrl-select"><option value="image/png">PNG (keeps transparency)</option><option value="image/jpeg">JPG</option><option value="image/webp">WebP</option></select></div></div>`;
    }

    ctx.body.innerHTML = `${controls}<div class="canvas-stage"><canvas id="imC" style="max-width:100%;max-height:360px"></canvas></div><div class="studio-footer"><div class="studio-status" id="imStatus">Upload an image above.</div><button type="button" class="btn-primary-green" id="imSave">⚙️ Create Image</button></div>`;
    const canvas = ctx.body.querySelector("#imC");
    const cc = canvas.getContext("2d");
    const statusEl = ctx.body.querySelector("#imStatus");
    let file = null, img = null, rot = 0, flipH = 1, flipV = 1;

    function drawPreview() {
      if (!img) return;
      const swap = Math.abs(rot) % 180 === 90;
      const w = swap ? img.naturalHeight : img.naturalWidth;
      const h = swap ? img.naturalWidth : img.naturalHeight;
      canvas.width = w;
      canvas.height = h;
      cc.save();
      const chosenOutFmt = ctx.body.querySelector("#imOutFmt")?.value;
      if (tool.id === "rotate-flip-image" && (chosenOutFmt === "image/png" || (!chosenOutFmt && file && file.type === "image/png"))) {
        cc.clearRect(0, 0, w, h);
      } else {
        cc.fillStyle = ctx.body.querySelector("#imBg")?.value || "#ffffff";
        cc.fillRect(0, 0, w, h);
      }
      cc.translate(w / 2, h / 2);
      cc.rotate((rot * Math.PI) / 180);
      cc.scale(flipH, flipV);
      cc.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      cc.restore();
    }

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) return;
      file = files[0];
      img = await loadImage(file);
      rot = 0; flipH = 1; flipV = 1;
      if (tool.id === "image-resizer") {
        ctx.body.querySelector("#imW").value = img.naturalWidth;
        ctx.body.querySelector("#imH").value = img.naturalHeight;
      }
      if (tool.id === "rotate-flip-image") {
        const outSel = ctx.body.querySelector("#imOutFmt");
        if (outSel && ["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
          outSel.value = file.type;
        }
      }
      drawPreview();
      setStatus(statusEl, `Loaded ${img.naturalWidth}×${img.naturalHeight} px (${fmtSize(file.size)})`, "success");
    });

    const bgInp = ctx.body.querySelector("#imBg");
    if (bgInp) bgInp.addEventListener("input", drawPreview);
    const minQInp = ctx.body.querySelector("#imMinQ");
    if (minQInp) minQInp.addEventListener("input", () => (ctx.body.querySelector("#imMinQVal").textContent = minQInp.value));
    const resQInp = ctx.body.querySelector("#imResQ");
    if (resQInp) resQInp.addEventListener("input", () => (ctx.body.querySelector("#imResQVal").textContent = resQInp.value));
    const wInp = ctx.body.querySelector("#imW");
    const hInp = ctx.body.querySelector("#imH");
    const lockInp = ctx.body.querySelector("#imLock");
    if (wInp && hInp && lockInp) {
      wInp.addEventListener("input", () => {
        if (img && lockInp.checked) {
          const nw = Math.max(1, Number(wInp.value) || 1);
          hInp.value = Math.max(1, Math.round(nw * (img.naturalHeight / img.naturalWidth)));
        }
      });
      hInp.addEventListener("input", () => {
        if (img && lockInp.checked) {
          const nh = Math.max(1, Number(hInp.value) || 1);
          wInp.value = Math.max(1, Math.round(nh * (img.naturalWidth / img.naturalHeight)));
        }
      });
    }

    const rotL = ctx.body.querySelector("#imRotL");
    if (rotL) {
      rotL.addEventListener("click", () => { rot -= 90; drawPreview(); });
      ctx.body.querySelector("#imRotR").addEventListener("click", () => { rot += 90; drawPreview(); });
      ctx.body.querySelector("#imFlipH").addEventListener("click", () => { flipH *= -1; drawPreview(); });
      ctx.body.querySelector("#imFlipV").addEventListener("click", () => { flipV *= -1; drawPreview(); });
    }

    ctx.body.querySelector("#imSave").addEventListener("click", async () => {
      if (!img) { setStatus(statusEl, "Upload an image first.", "error"); return; }
      if (tool.id === "compress-image-kb") {
        const targetBytes = Math.max(5, Number(ctx.body.querySelector("#imKB").value) || 50) * 1024;
        const fmt = ctx.body.querySelector("#imKbFmt")?.value || "image/jpeg";
        const ext = fmt === "image/webp" ? "webp" : "jpg";
        const maxW = Number(ctx.body.querySelector("#imMaxW").value) || 0;
        const minFloor = Math.max(0.1, Math.min(0.85, (Number(ctx.body.querySelector("#imMinQ")?.value) || 40) / 100));
        let scale = maxW && img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
        let bestBlob = null, bestQ = minFloor, finalW = img.naturalWidth, finalH = img.naturalHeight;
        for (let attempt = 0; attempt < 6; attempt++) {
          const tc = document.createElement("canvas");
          tc.width = Math.max(32, Math.round(img.naturalWidth * scale));
          tc.height = Math.max(32, Math.round(img.naturalHeight * scale));
          const tctx = tc.getContext("2d");
          tctx.fillStyle = "#ffffff";
          tctx.fillRect(0, 0, tc.width, tc.height);
          tctx.imageSmoothingQuality = "high";
          tctx.drawImage(img, 0, 0, tc.width, tc.height);
          let lo = attempt >= 4 ? 0.1 : minFloor, hi = 0.96;
          for (let i = 0; i < 10; i++) {
            const mid = (lo + hi) / 2;
            const b = await new Promise((r) => tc.toBlob(r, fmt, mid));
            if (b.size <= targetBytes) { bestBlob = b; bestQ = mid; finalW = tc.width; finalH = tc.height; lo = mid; } else hi = mid;
          }
          if (bestBlob) break;
          scale *= 0.78;
        }
        if (!bestBlob) bestBlob = await new Promise((r) => canvas.toBlob(r, fmt, 0.25));
        downloadBlob(bestBlob, `${baseName(file.name)}-${Math.round(bestBlob.size / 1024)}kb.${ext}`);
        setStatus(statusEl, `Saved! ${fmtSize(file.size)} → ${fmtSize(bestBlob.size)} (${finalW}×${finalH} px, ~${Math.round(bestQ * 100)}% quality)`, "success");
      } else if (tool.id === "image-resizer") {
        const nw = Math.max(10, Number(ctx.body.querySelector("#imW").value) || img.naturalWidth);
        const nh = Math.max(10, Number(ctx.body.querySelector("#imH").value) || img.naturalHeight);
        const fmt = ctx.body.querySelector("#imFmt").value;
        const ext = fmt === "image/png" ? "png" : fmt === "image/webp" ? "webp" : "jpg";
        const q = Math.max(0.4, Math.min(0.98, (Number(ctx.body.querySelector("#imResQ")?.value) || 92) / 100));
        const tc = document.createElement("canvas");
        tc.width = nw; tc.height = nh;
        const tctx = tc.getContext("2d");
        tctx.imageSmoothingQuality = "high";
        tctx.drawImage(img, 0, 0, nw, nh);
        const b = await new Promise((r) => tc.toBlob(r, fmt, q));
        downloadBlob(b, `${baseName(file.name)}-${nw}x${nh}.${ext}`);
        setStatus(statusEl, `Resized to ${nw}×${nh} (${fmtSize(b.size)}, ${fmt === "image/png" ? "lossless" : Math.round(q * 100) + "%"})!`, "success");
      } else {
        drawPreview();
        const fmt = tool.id === "image-to-webp"
          ? "image/webp"
          : tool.id === "rotate-flip-image"
          ? (ctx.body.querySelector("#imOutFmt")?.value || "image/png")
          : "image/jpeg";
        const ext = fmt === "image/webp" ? "webp" : fmt === "image/png" ? "png" : "jpg";
        const q = Number(ctx.body.querySelector("#imQ")?.value) || 0.92;
        const b = await new Promise((r) => canvas.toBlob(r, fmt, q));
        downloadBlob(b, `${baseName(file.name)}.${ext}`);
        setStatus(statusEl, `Saved (${fmtSize(b.size)})!`, "success");
      }
    });
  }

  /* =====================================================================
     18. PASSPORT PHOTO MAKER & EXAM SIGNATURE RESIZER
     ===================================================================== */
  /* =====================================================================
     17b. SUPER-CLEAR EXAM SIGNATURE RESIZER (Upload or Draw + Auto-Crop + Pass Check)
     ===================================================================== */
  function mountExamSignature(tool, ctx) {
    let file = null, img = null, estBytes = 0;
    let sourceMode = "upload"; // upload | draw
    let drawing = false;
    let inkCol = "#0f172a";

    ctx.body.innerHTML = `
      <div class="sig-steps-bar">
        <div class="sig-step-pill"><span class="sig-step-num">1</span><span><strong>Upload Photo</strong> of signature on white paper (or draw below)</span></div>
        <div class="sig-step-pill"><span class="sig-step-num">2</span><span><strong>Select Exam Preset</strong> (SSC, UPSC, IBPS, NEET, Railway, PAN)</span></div>
        <div class="sig-step-pill"><span class="sig-step-num">3</span><span>Check <strong>Green PASS ✓</strong> &amp; click <strong>Create Signature</strong></span></div>
      </div>

      <div class="crop-toolbar">
        <div class="crop-mode-group">
          <button type="button" class="crop-mode-btn active" data-sg-src="upload">📷 Upload Signature Photo</button>
          <button type="button" class="crop-mode-btn" data-sg-src="draw">✍️ Draw Signature Here</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="crop-chip highlight" id="sgAutoCrop">✨ Auto-Crop White Border</button>
          <button type="button" class="crop-chip" id="sgReset">↺ Reset</button>
        </div>
      </div>

      <div id="sgDrawWrap" hidden style="margin-bottom:12px;padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-soft)">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
          <strong style="font-size:0.86rem">Draw your signature cleanly inside the white box:</strong>
          <div style="display:flex;gap:6px;align-items:center">
            <button type="button" class="tool-btn" data-sg-ink="#0f172a">Black Pen</button>
            <button type="button" class="tool-btn" data-sg-ink="#1d4ed8">Blue Pen</button>
            <button type="button" class="tool-btn" id="sgDrawClear">Clear Pad</button>
            <button type="button" class="btn-primary-green" id="sgUseDrawn" style="padding:6px 14px;font-size:0.82rem">Use This Signature ✓</button>
          </div>
        </div>
        <canvas id="sgPad" width="600" height="190" style="width:100%;max-width:600px;height:180px;background:#ffffff;border:2px dashed #93c5fd;border-radius:8px;touch-action:none;cursor:crosshair;display:block;margin:0 auto"></canvas>
      </div>

      <div class="crop-workspace">
        <div class="crop-stage-card">
          <div class="crop-stage-head">
            <span>Live Exam Output Preview (Exact Cropped &amp; Cleaned Result)</span>
            <strong id="sgDimsTop">140 × 60 px</strong>
          </div>
          <div class="crop-canvas-wrap" style="flex-direction:column;gap:10px">
            <div class="live-preview-placeholder" id="sgPlaceholder">Upload a photo of your signature above OR click <strong>✍️ Draw Signature Here</strong> to begin!</div>
            <canvas id="sgOutCv" style="display:none;max-width:100%;border:2px solid #2563eb;background:#ffffff;border-radius:6px;box-shadow:0 6px 20px rgba(15,23,42,0.14);image-rendering:auto"></canvas>
            <div class="sig-compliance-row" id="sgCompliance" style="display:none"></div>
          </div>
          <p class="studio-subtitle" style="margin-top:8px;font-size:0.78rem">Tip: Take the signature photo in bright daylight on plain white paper using a black or dark blue ball pen.</p>
        </div>

        <aside class="crop-side-panel">
          <div class="field-group" style="margin:0">
            <label>Select Exam / Form Preset</label>
            <select id="sgPreset" class="ctrl-select">
              <option value="140,60,10,20" selected>SSC (CGL / CHSL / GD) — 140×60 px (10–20 KB)</option>
              <option value="300,80,20,300">UPSC (IAS / NDA / CDS) — 300×80 px (20–300 KB)</option>
              <option value="140,60,10,20">IBPS / SBI Bank — 140×60 px (10–20 KB)</option>
              <option value="200,80,4,30">NEET / JEE (NTA) — 200×80 px (4–30 KB)</option>
              <option value="140,60,10,20">Railway (RRB) — 140×60 px (10–20 KB)</option>
              <option value="213,62,10,50">PAN Card (NSDL / UTI) — 213×62 px (10–50 KB)</option>
              <option value="200,70,10,50">Passport / Visa — 200×70 px (10–50 KB)</option>
              <option value="custom">Custom Width, Height &amp; Max KB</option>
            </select>
          </div>
          <div id="sgCustomRow" class="crop-margins-grid" hidden>
            <div class="crop-margin-item"><label>Width (px)</label><input id="sgW" type="number" min="50" max="1200" value="140" /></div>
            <div class="crop-margin-item"><label>Height (px)</label><input id="sgH" type="number" min="25" max="600" value="60" /></div>
            <div class="crop-margin-item"><label>Min KB</label><input id="sgMinKb" type="number" min="1" max="500" value="10" /></div>
            <div class="crop-margin-item"><label>Max KB</label><input id="sgMaxKb" type="number" min="5" max="2000" value="20" /></div>
          </div>
          <div class="field-group" style="margin:0">
            <label>Paper &amp; Ink Cleanup</label>
            <select id="sgClean" class="ctrl-select">
              <option value="clean" selected>Clean White Paper &amp; Sharp Ink (Best)</option>
              <option value="bw">Pure Black &amp; White (Scanned Look)</option>
              <option value="blue">Deep Blue Pen Ink</option>
              <option value="orig">Keep Original Photo Colors</option>
            </select>
          </div>
          <div class="crop-margin-item"><label><span>Zoom</span><strong id="sgZoomV">100%</strong></label><input id="sgZoom" type="range" min="0.6" max="3" step="0.05" value="1" /></div>
          <div class="crop-margin-item"><label><span>Rotate</span><strong id="sgRotV">0°</strong></label><input id="sgRot" type="range" min="-180" max="180" step="1" value="0" /></div>
          <div class="crop-margins-grid">
            <div class="crop-margin-item"><label><span>Left / Right</span></label><input id="sgOffX" type="range" min="-80" max="80" value="0" /></div>
            <div class="crop-margin-item"><label><span>Up / Down</span></label><input id="sgOffY" type="range" min="-60" max="60" value="0" /></div>
          </div>
          <div class="crop-margin-item"><label><span>Ink Darkness (Contrast)</span><strong id="sgCtV">145%</strong></label><input id="sgCt" type="range" min="80" max="260" step="5" value="145" /></div>
          <div class="crop-margin-item"><label><span>Paper Brightness</span><strong id="sgBrV">112%</strong></label><input id="sgBr" type="range" min="80" max="160" step="2" value="112" /></div>
          <div class="field-group" style="margin:0">
            <label>Output Format</label>
            <select id="sgFmt" class="ctrl-select">
              <option value="image/jpeg" selected>JPG (Required by almost all exams)</option>
              <option value="image/png">PNG (Lossless)</option>
            </select>
          </div>
        </aside>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="sgStatus">Step 1: Upload your signature photo above or draw it directly.</div>
        <button type="button" class="btn-primary-green" id="sgSaveBtn">⚙️ Create Signature File</button>
      </div>
    `;

    const el = (id) => ctx.body.querySelector("#" + id);
    const outCv = el("sgOutCv");
    const statusEl = el("sgStatus");
    const pad = el("sgPad");
    const pctx = pad.getContext("2d");
    let cropRect = null; // optional auto-crop box in image px { x, y, w, h }

    function clearPad() {
      pctx.fillStyle = "#ffffff";
      pctx.fillRect(0, 0, pad.width, pad.height);
    }
    clearPad();

    function padPt(e) {
      const r = pad.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (pad.width / r.width), y: (e.clientY - r.top) * (pad.height / r.height) };
    }
    pad.addEventListener("pointerdown", (e) => {
      drawing = true;
      pad.setPointerCapture(e.pointerId);
      const p = padPt(e);
      pctx.strokeStyle = inkCol;
      pctx.lineWidth = 4;
      pctx.lineCap = "round";
      pctx.lineJoin = "round";
      pctx.beginPath();
      pctx.moveTo(p.x, p.y);
    });
    pad.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      const p = padPt(e);
      pctx.lineTo(p.x, p.y);
      pctx.stroke();
    });
    pad.addEventListener("pointerup", () => { drawing = false; });
    pad.addEventListener("pointercancel", () => { drawing = false; });
    ctx.body.querySelectorAll("[data-sg-ink]").forEach((b) => {
      b.addEventListener("click", () => { inkCol = b.dataset.sgInk; window.showToast("Pen color updated"); });
    });
    el("sgDrawClear").addEventListener("click", clearPad);
    el("sgUseDrawn").addEventListener("click", async () => {
      const url = pad.toDataURL("image/png");
      img = await loadImage(url);
      file = { name: "drawn-signature.png" };
      cropRect = null;
      autoCropSignature(true);
      setStatus(statusEl, "Drawn signature ready! Adjust exam preset & click Create Signature File.", "success");
    });

    ctx.body.querySelectorAll("[data-sg-src]").forEach((btn) => {
      btn.addEventListener("click", () => {
        sourceMode = btn.dataset.sgSrc;
        ctx.body.querySelectorAll("[data-sg-src]").forEach((b) => b.classList.toggle("active", b === btn));
        el("sgDrawWrap").hidden = sourceMode !== "draw";
      });
    });

    function getSpec() {
      const p = el("sgPreset").value;
      if (p === "custom") {
        return {
          w: Math.max(50, Number(el("sgW").value) || 140),
          h: Math.max(25, Number(el("sgH").value) || 60),
          minKb: Math.max(1, Number(el("sgMinKb").value) || 4),
          maxKb: Math.max(5, Number(el("sgMaxKb").value) || 20)
        };
      }
      const [w, h, minKb, maxKb] = p.split(",").map(Number);
      return { w, h, minKb, maxKb };
    }

    function autoCropSignature(silent) {
      if (!img) { if (!silent) setStatus(statusEl, "Upload or draw a signature first.", "error"); return; }
      const tmp = document.createElement("canvas");
      const sw = Math.min(800, img.naturalWidth);
      const scale = sw / img.naturalWidth;
      tmp.width = sw; tmp.height = Math.round(img.naturalHeight * scale);
      const tc = tmp.getContext("2d");
      tc.fillStyle = "#ffffff";
      tc.fillRect(0, 0, tmp.width, tmp.height);
      tc.drawImage(img, 0, 0, tmp.width, tmp.height);
      const data = tc.getImageData(0, 0, tmp.width, tmp.height).data;
      let minX = tmp.width, minY = tmp.height, maxX = 0, maxY = 0, found = false;
      for (let y = 0; y < tmp.height; y++) {
        for (let x = 0; x < tmp.width; x++) {
          const i = (y * tmp.width + x) * 4;
          const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (lum < 200) {
            found = true;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (!found) { cropRect = null; if (!silent) setStatus(statusEl, "No dark ink detected to auto-crop.", "error"); render(); return; }
      const padX = Math.max(8, (maxX - minX) * 0.08);
      const padY = Math.max(6, (maxY - minY) * 0.14);
      const rx = Math.max(0, (minX - padX) / scale);
      const ry = Math.max(0, (minY - padY) / scale);
      const rw = Math.min(img.naturalWidth - rx, (maxX - minX + padX * 2) / scale);
      const rh = Math.min(img.naturalHeight - ry, (maxY - minY + padY * 2) / scale);
      cropRect = { x: rx, y: ry, w: Math.max(20, rw), h: Math.max(15, rh) };
      render();
      if (!silent) setStatus(statusEl, "Auto-cropped blank paper around your signature!", "success");
    }

    async function encodeWithTarget(spec, mime) {
      if (mime === "image/png") {
        return await new Promise((r) => outCv.toBlob(r, "image/png"));
      }
      const maxBytes = spec.maxKb * 1024;
      let blob = await new Promise((r) => outCv.toBlob(r, "image/jpeg", 0.94));
      for (let q = 0.9; q >= 0.15 && blob.size > maxBytes; q -= 0.06) {
        blob = await new Promise((r) => outCv.toBlob(r, "image/jpeg", q));
      }
      return blob;
    }

    let checkTimer = null;
    function render() {
      const spec = getSpec();
      el("sgCustomRow").hidden = el("sgPreset").value !== "custom";
      el("sgDimsTop").textContent = `${spec.w} × ${spec.h} px (${spec.minKb}–${spec.maxKb} KB)`;
      el("sgZoomV").textContent = Math.round(Number(el("sgZoom").value) * 100) + "%";
      el("sgRotV").textContent = el("sgRot").value + "°";
      el("sgCtV").textContent = el("sgCt").value + "%";
      el("sgBrV").textContent = el("sgBr").value + "%";
      if (!img) return;

      outCv.width = spec.w;
      outCv.height = spec.h;
      const cc = outCv.getContext("2d");
      cc.fillStyle = "#ffffff";
      cc.fillRect(0, 0, spec.w, spec.h);

      const srcX = cropRect ? cropRect.x : 0;
      const srcY = cropRect ? cropRect.y : 0;
      const srcW = cropRect ? cropRect.w : img.naturalWidth;
      const srcH = cropRect ? cropRect.h : img.naturalHeight;

      const zoom = Number(el("sgZoom").value) || 1;
      const rot = (Number(el("sgRot").value) || 0) * Math.PI / 180;
      const offX = (Number(el("sgOffX").value) || 0) * (spec.w / 100);
      const offY = (Number(el("sgOffY").value) || 0) * (spec.h / 100);
      const clean = el("sgClean").value;
      const ct = Number(el("sgCt").value) || 145;
      const br = Number(el("sgBr").value) || 112;

      cc.save();
      cc.translate(spec.w / 2 + offX, spec.h / 2 + offY);
      cc.rotate(rot);
      const sc = Math.min((spec.w * 0.92) / srcW, (spec.h * 0.88) / srcH) * zoom;
      const dw = srcW * sc, dh = srcH * sc;
      cc.filter = clean === "orig" ? "none" : `contrast(${ct}%) brightness(${br}%)`;
      cc.drawImage(img, srcX, srcY, srcW, srcH, -dw / 2, -dh / 2, dw, dh);
      cc.restore();

      if (clean === "bw" || clean === "blue") {
        const idata = cc.getImageData(0, 0, spec.w, spec.h);
        const d = idata.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (clean === "bw") {
            const v = lum < 175 ? 0 : 255;
            d[i] = d[i + 1] = d[i + 2] = v;
          } else {
            // Deep blue pen look on crisp white paper
            if (lum < 190) {
              const t = lum / 190;
              d[i] = Math.round(18 + 200 * t * 0.25);
              d[i + 1] = Math.round(52 + 190 * t * 0.35);
              d[i + 2] = Math.round(170 + 75 * t);
            } else {
              d[i] = d[i + 1] = d[i + 2] = 255;
            }
          }
        }
        cc.putImageData(idata, 0, 0);
      }

      // Display scaled up nicely on screen so user can inspect sharp details clearly!
      const displayScale = Math.min(3.2, Math.max(1.6, 380 / spec.w));
      outCv.style.width = `${Math.round(spec.w * displayScale)}px`;
      outCv.style.height = "auto";
      outCv.style.display = "block";
      el("sgPlaceholder").style.display = "none";

      clearTimeout(checkTimer);
      checkTimer = setTimeout(async () => {
        const blob = await encodeWithTarget(spec, el("sgFmt").value);
        estBytes = blob.size;
        const kb = estBytes / 1024;
        const ok = kb >= spec.minKb && kb <= spec.maxKb;
        const msg = kb < spec.minKb
          ? `⚠ File: ${kb.toFixed(1)} KB (Min ${spec.minKb} KB — try PNG)`
          : kb > spec.maxKb
          ? `⚠ File: ${kb.toFixed(1)} KB (Over Max ${spec.maxKb} KB)`
          : `✓ File: ${kb.toFixed(1)} KB (Target ${spec.minKb}–${spec.maxKb} KB)`;
        const comp = el("sgCompliance");
        comp.style.display = "flex";
        comp.innerHTML =
          `<span class="sig-badge-ok">✓ Size: ${spec.w} × ${spec.h} px</span>` +
          `<span class="${ok ? "sig-badge-ok" : "sig-badge-warn"}">${msg}</span>`;
      }, 120);
    }

    el("sgAutoCrop").addEventListener("click", () => autoCropSignature(false));
    el("sgReset").addEventListener("click", () => {
      cropRect = null; el("sgZoom").value = 1; el("sgRot").value = 0; el("sgOffX").value = 0; el("sgOffY").value = 0; el("sgCt").value = 145; el("sgBr").value = 112;
      render();
    });
    ["sgPreset", "sgW", "sgH", "sgMinKb", "sgMaxKb", "sgClean", "sgZoom", "sgRot", "sgOffX", "sgOffY", "sgCt", "sgBr", "sgFmt"].forEach((id) => {
      el(id).addEventListener("input", render);
      el(id).addEventListener("change", render);
    });

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      if (!files.length) return;
      file = files[0];
      img = await loadImage(file);
      cropRect = null;
      autoCropSignature(true);
      setStatus(statusEl, "Signature loaded & auto-cropped! Check the green PASS badge, then click Create.", "success");
    });

    el("sgSaveBtn").addEventListener("click", async () => {
      if (!img) { setStatus(statusEl, "Upload a signature photo or draw one first!", "error"); return; }
      const spec = getSpec();
      const mime = el("sgFmt").value;
      const ext = mime === "image/png" ? "png" : "jpg";
      const blob = await encodeWithTarget(spec, mime);
      downloadBlob(blob, `${baseName(file?.name || "signature")}-${spec.w}x${spec.h}.${ext}`);
      setStatus(statusEl, `Ready! ${spec.w}×${spec.h} px (${fmtSize(blob.size)}) — click Download below!`, "success");
    });
  }

  /* =====================================================================
     15c. IN-PAGE TRANSLATE PDF STUDIO (Side-by-Side Live Gemini AI + Chunked Fallback)
     ===================================================================== */
  function mountTranslatePdf(tool, ctx) {
    let file = null, pdfBytes = null, extractedText = "", pagesText = [], ocrBusy = false, totalPages = 0;

    ctx.body.innerHTML = `
      <div class="sig-steps-bar">
        <div class="sig-step-pill"><span class="sig-step-num">1</span><span><strong>Upload PDF</strong> (or run OCR if scanned) — text extracts locally</span></div>
        <div class="sig-step-pill"><span class="sig-step-num">2</span><span><strong>Pick Language</strong> (Hindi, Marathi, English, Gujarati, Arabic…)</span></div>
        <div class="sig-step-pill"><span class="sig-step-num">3</span><span>Click <strong>Open in Google Translate</strong> (no API key, 100% free!)</span></div>
      </div>

      <div class="form-grid" style="margin-bottom:10px">
        <div class="field-group" style="margin:0">
          <label>Translate Into Language</label>
          <select id="trLang" class="ctrl-select">
            <option value="Hindi (हिन्दी)" data-gt="hi" selected>Hindi (हिन्दी)</option>
            <option value="Marathi (मराठी)" data-gt="mr">Marathi (मराठी)</option>
            <option value="English" data-gt="en">English</option>
            <option value="Gujarati (ગુજરાતી)" data-gt="gu">Gujarati (ગુજરાતી)</option>
            <option value="Bengali (বাংলা)" data-gt="bn">Bengali (বাংলা)</option>
            <option value="Tamil (தமிழ்)" data-gt="ta">Tamil (தமிழ்)</option>
            <option value="Telugu (తెలుగు)" data-gt="te">Telugu (తెలుగు)</option>
            <option value="Punjabi (ਪੰਜਾਬੀ)" data-gt="pa">Punjabi (ਪੰਜਾਬੀ)</option>
            <option value="Urdu (اردو)" data-gt="ur">Urdu (اردو)</option>
            <option value="Spanish (Español)" data-gt="es">Spanish (Español)</option>
            <option value="French (Français)" data-gt="fr">French (Français)</option>
            <option value="German (Deutsch)" data-gt="de">German (Deutsch)</option>
            <option value="Portuguese (Português)" data-gt="pt">Portuguese (Português)</option>
            <option value="Italian (Italiano)" data-gt="it">Italian (Italiano)</option>
            <option value="Arabic (العربية)" data-gt="ar">Arabic (العربية)</option>
            <option value="Russian" data-gt="ru">Russian</option>
            <option value="Japanese" data-gt="ja">Japanese</option>
            <option value="Chinese (Simplified)" data-gt="zh-CN">Chinese (Simplified)</option>
          </select>
        </div>
        <div class="field-group" style="margin:0;justify-content:flex-end">
          <button type="button" class="btn-primary-green" id="trGTransTop" style="width:100%">🌐 Open in Google Translate</button>
        </div>
      </div>

      <div id="trOcrWrap" hidden></div>

      <div class="field-group" style="margin-top:8px">
        <label style="display:flex;justify-content:space-between;align-items:center">
          <span>Extracted PDF Text (editable — you can also paste text directly)</span>
          <span id="trOrigStats" style="color:var(--text-muted);font-weight:600">0 chars</span>
        </label>
        <textarea id="trOrig" class="ctrl-textarea" rows="12" placeholder="Upload a PDF above — or paste any text directly here to translate in Google Translate!"></textarea>
      </div>

      <div class="tr-chunk-row" id="trChunks"></div>

      <div class="studio-footer">
        <div class="studio-status" id="trStatus">Upload a PDF or paste text above — 100% free, no login or API key!</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-secondary" id="trCopy">Copy Text</button>
          <button type="button" class="btn-secondary" id="trTxt">⚙️ Create TXT</button>
          <button type="button" class="btn-primary-green" id="trPdf">⚙️ Create PDF</button>
        </div>
      </div>
    `;

    const el = (id) => ctx.body.querySelector("#" + id);
    const statusEl = el("trStatus");

    function updateChunks() {
      const txt = el("trOrig").value.trim();
      el("trOrigStats").textContent = `${txt.length.toLocaleString()} chars`;
      const box = el("trChunks");
      if (!txt || txt.length <= 1800) { box.innerHTML = ""; return; }
      const chunks = [];
      for (let i = 0; i < txt.length && chunks.length < 12; i += 1800) chunks.push(txt.slice(i, i + 1800));
      box.innerHTML = `<span class="ctrl-label" style="margin:0;align-self:center">Long PDF — Open Part in Google Translate:</span>` +
        chunks.map((_, i) => `<button type="button" class="crop-chip" data-tr-part="${i}">Open Part ${i + 1}</button>`).join("");
      box.querySelectorAll("[data-tr-part]").forEach((b) => {
        b.addEventListener("click", () => {
          const i = Number(b.dataset.trPart);
          const tl = el("trLang").selectedOptions[0]?.dataset.gt || "hi";
          window.open("https://translate.google.com/?sl=auto&tl=" + encodeURIComponent(tl) + "&text=" + encodeURIComponent(chunks[i]), "_blank", "noopener");
        });
      });
    }

    el("trOrig").addEventListener("input", updateChunks);

    wireFilePicker(tool, ctx, async (files) => {
      const rm = document.getElementById("resultPanelMount"); if (rm) rm.innerHTML = "";
      const ocrWrap = el("trOcrWrap");
      if (ocrWrap) { ocrWrap.hidden = true; ocrWrap.innerHTML = ""; }
      if (!files.length) return;
      file = files[0];
      try {
        setStatus(statusEl, "Extracting PDF text locally...");
        pdfBytes = await readBytes(file);
        const jsDoc = await openPdfJs(pdfBytes);
        totalPages = jsDoc.numPages;
        pagesText = [];
        let realChars = 0;
        const emptyPages = [];
        for (let i = 1; i <= jsDoc.numPages; i++) {
          const pg = await jsDoc.getPage(i);
          const tc = await pg.getTextContent();
          const txt = (tc.items || []).map((it) => it.str || "").join(" ").replace(/\s+/g, " ").trim();
          realChars += txt.length;
          if (txt.length < 4) emptyPages.push(i);
          pagesText.push(`--- Page ${i} ---\n${txt}`);
        }

        if (realChars < 10) {
          extractedText = "";
          el("trOrig").value = "";
          el("trOrig").placeholder = `No selectable text found on ${jsDoc.numPages} page(s) — this PDF contains images/scans. Click 'Run Local OCR' above or paste text manually here.`;
          updateChunks();
          if (ocrWrap) {
            ocrWrap.hidden = false;
            ocrWrap.innerHTML = `
              <div class="sum-ocr-banner" style="margin-top:8px">
                <div>
                  <strong>Image / Scanned PDF detected (${jsDoc.numPages} page(s) have no selectable text)!</strong>
                  PDFs saved as images (including Hindi/Unicode summary exports) cannot be read directly without OCR. Click <strong>Run Local OCR</strong> to extract text right inside your browser:
                  <div class="sum-progress-wrap" id="trOcrProgWrap" hidden><div class="sum-progress-bar" id="trOcrProgBar"></div></div>
                  <div id="trOcrProgTxt" style="font-size:0.76rem;color:var(--text-muted);margin-top:4px" hidden></div>
                </div>
                <div class="sum-ocr-actions">
                  <select id="trOcrLang" class="ctrl-select" style="min-width:120px">
                    <option value="eng">English</option>
                    <option value="hin">Hindi (हिन्दी)</option>
                    <option value="mar">Marathi (मराठी)</option>
                    <option value="eng+hin" selected>English + Hindi</option>
                    <option value="eng+mar">English + Marathi</option>
                  </select>
                  <button type="button" class="btn-choose" id="trOcrBtn" style="min-width:0;padding:8px 16px;font-size:0.86rem">🔍 Run Local OCR</button>
                </div>
              </div>`;
            ocrWrap.querySelector("#trOcrBtn")?.addEventListener("click", async () => {
              if (ocrBusy || !pdfBytes) return;
              ocrBusy = true;
              const btn = ocrWrap.querySelector("#trOcrBtn");
              const pWrap = ocrWrap.querySelector("#trOcrProgWrap");
              const pBar = ocrWrap.querySelector("#trOcrProgBar");
              const pTxt = ocrWrap.querySelector("#trOcrProgTxt");
              const lang = ocrWrap.querySelector("#trOcrLang")?.value || "eng+hin";
              if (btn) { btn.disabled = true; btn.textContent = "Reading OCR..."; }
              if (pWrap) pWrap.hidden = false;
              if (pTxt) { pTxt.hidden = false; pTxt.textContent = "Loading local OCR engine (first run downloads language pack)..."; }
              try {
                await loadExternalScriptOnce("pdffox-tesseract-js", "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js");
                if (!window.Tesseract) throw new Error("OCR engine failed to load.");
                const jDoc = await openPdfJs(pdfBytes);
                const outPages = [];
                for (let p = 1; p <= jDoc.numPages; p++) {
                  if (pTxt) pTxt.textContent = `OCR reading Page ${p}/${jDoc.numPages}...`;
                  const cv = document.createElement("canvas");
                  await renderPdfPage(jDoc, p, 2.0, cv);
                  const res = await window.Tesseract.recognize(cv, lang, {
                    logger: (m) => {
                      if (m.status === "recognizing text" && typeof m.progress === "number" && pBar && pTxt) {
                        pBar.style.width = `${Math.round(((p - 1 + m.progress) / jDoc.numPages) * 100)}%`;
                        pTxt.textContent = `OCR reading Page ${p}/${jDoc.numPages} — ${Math.round(m.progress * 100)}%`;
                      }
                    }
                  });
                  outPages.push(`--- Page ${p} ---\n${String(res?.data?.text || "").trim()}`);
                }
                extractedText = outPages.join("\n\n").trim();
                el("trOrig").value = extractedText;
                updateChunks();
                if (pBar) pBar.style.width = "100%";
                if (pTxt) pTxt.textContent = "OCR finished! Now click Open in Google Translate.";
                setStatus(statusEl, `OCR extracted text from ${jDoc.numPages} page(s)! Ready to translate.`, "success");
              } catch (err) {
                setStatus(statusEl, err.message || "OCR failed.", "error");
              } finally {
                ocrBusy = false;
                if (btn) { btn.disabled = false; btn.textContent = "🔍 Run Local OCR"; }
              }
            });
          }
          setStatus(statusEl, `Image-only PDF (${jsDoc.numPages} pages, 0 selectable text). Click 'Run Local OCR' above!`, "error");
          return;
        }

        extractedText = pagesText.join("\n\n").trim();
        el("trOrig").value = extractedText;
        updateChunks();
        const warn = emptyPages.length ? ` (${emptyPages.length} page(s) appear to be images)` : "";
        setStatus(statusEl, `Extracted ${realChars.toLocaleString()} chars from ${jsDoc.numPages} page(s)${warn}. Click Open in Google Translate!`, "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });

    el("trGTransTop").addEventListener("click", () => {
      const txt = el("trOrig").value.trim();
      if (!txt) { setStatus(statusEl, "Upload a PDF or paste text first.", "error"); return; }
      const tl = el("trLang").selectedOptions[0]?.dataset.gt || "hi";
      window.open("https://translate.google.com/?sl=auto&tl=" + encodeURIComponent(tl) + "&text=" + encodeURIComponent(txt.slice(0, 1800)), "_blank", "noopener");
      setStatus(statusEl, "Opened in Google Translate!", "success");
    });

    el("trCopy").addEventListener("click", () => {
      const val = el("trOrig").value;
      if (!val) return;
      navigator.clipboard?.writeText(val);
      window.showToast("Copied to clipboard!");
    });
    el("trTxt").addEventListener("click", () => {
      const val = el("trOrig").value.trim();
      if (!val) { setStatus(statusEl, "Nothing to download yet.", "error"); return; }
      downloadBlob(new Blob([val], { type: "text/plain;charset=utf-8" }), `${baseName(file?.name || "extracted")}-text.txt`);
    });
    el("trPdf").addEventListener("click", async () => {
      const val = el("trOrig").value.trim();
      if (!val) { setStatus(statusEl, "Extract or paste text first.", "error"); return; }
      try {
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.create();
        const cw = 1190, ch = 1684, pad = 72, lineH = 36;
        const makePg = () => {
          const cv = document.createElement("canvas");
          cv.width = cw; cv.height = ch;
          const x = cv.getContext("2d");
          x.fillStyle = "#ffffff"; x.fillRect(0, 0, cw, ch);
          return { cv, x };
        };
        let { cv, x } = makePg();
        const pages = [cv];
        x.fillStyle = "#2563eb"; x.fillRect(0, 0, cw, 68);
        x.fillStyle = "#ffffff"; x.font = "bold 26px Inter, 'Noto Sans Devanagari', Arial, sans-serif";
        x.fillText(`PDFFoxTools — Extracted PDF Text`, pad, 44);
        let y = 122;
        const font = "23px Inter, 'Noto Sans Devanagari', Arial, sans-serif";
        val.split("\n").forEach((raw) => {
          x.font = font;
          const words = raw.trim() ? raw.split(/\s+/) : [];
          const wrapped = [];
          if (!words.length) wrapped.push("");
          else {
            let cur = "";
            words.forEach((w) => {
              const t = cur ? cur + " " + w : w;
              if (x.measureText(t).width > cw - pad * 2 && cur) { wrapped.push(cur); cur = w; }
              else cur = t;
            });
            if (cur) wrapped.push(cur);
          }
          wrapped.forEach((ln) => {
            if (y > ch - pad) { ({ cv, x } = makePg()); pages.push(cv); y = pad + 26; }
            x.font = font;
            x.fillStyle = /^---\s*Page/.test(ln) ? "#1d4ed8" : "#0f172a";
            x.fillText(ln, pad, y);
            y += ln ? lineH : 18;
          });
        });
        for (const pcv of pages) {
          const blob = await new Promise((r) => pcv.toBlob(r, "image/jpeg", 0.92));
          const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
          const pg = doc.addPage(PAGE_SIZES.A4);
          pg.drawImage(img, { x: 0, y: 0, width: PAGE_SIZES.A4[0], height: PAGE_SIZES.A4[1] });
        }
        downloadBytes(await doc.save({ useObjectStreams: true }), `${baseName(file?.name || "document")}-text.pdf`);
        setStatus(statusEl, "PDF ready — click Download below!", "success");
      } catch (err) { setStatus(statusEl, err.message, "error"); }
    });
  }

  function mountPassportStudio(tool, ctx) {
    if (tool.id === "exam-signature-resizer") {
      ctx.body.innerHTML = `
        <div class="form-grid">
          <div class="field-group"><label>Exam Preset</label><select id="exPreset" class="ctrl-select"><option value="140,60,20">SSC / Railway (140×60px, 20KB)</option><option value="300,80,30">UPSC (300×80px, 30KB)</option><option value="140,60,18">IBPS / Bank (140×60px, 18KB)</option><option value="200,80,30">NEET / JEE (200×80px, 30KB)</option></select></div>
          <div class="field-group"><label>Clean Contrast</label><select id="exClean" class="ctrl-select"><option value="yes">Brighten paper &amp; sharpen ink</option><option value="no">Keep original</option></select></div>
        </div>
        <div class="canvas-stage"><canvas id="exC" style="border:1px solid #cbd5e1;background:#fff"></canvas></div>
        <div class="studio-footer"><div class="studio-status" id="exStatus">Upload signature photo above.</div><button type="button" class="btn-primary-green" id="exSave">⚙️ Create Signature JPG</button></div>
      `;
      let file = null, img = null;
      const c = ctx.body.querySelector("#exC");
      const statusEl = ctx.body.querySelector("#exStatus");

      function render() {
        if (!img) return;
        const [w, h] = ctx.body.querySelector("#exPreset").value.split(",").map(Number);
        c.width = w; c.height = h;
        const cc = c.getContext("2d");
        cc.fillStyle = "#ffffff";
        cc.fillRect(0, 0, w, h);
        cc.filter = ctx.body.querySelector("#exClean").value === "yes" ? "contrast(1.5) brightness(1.12)" : "none";
        const sc = Math.min(w / img.naturalWidth, h / img.naturalHeight);
        const dw = img.naturalWidth * sc, dh = img.naturalHeight * sc;
        cc.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      }
      ctx.body.querySelector("#exPreset").addEventListener("change", render);
      ctx.body.querySelector("#exClean").addEventListener("change", render);
      wireFilePicker(tool, ctx, async (files) => {
        if (!files.length) return;
        file = files[0]; img = await loadImage(file); render();
        setStatus(statusEl, "Preview ready!", "success");
      });
      ctx.body.querySelector("#exSave").addEventListener("click", async () => {
        if (!img) return;
        const [, , kb] = ctx.body.querySelector("#exPreset").value.split(",").map(Number);
        const target = kb * 1024;
        let blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
        for (let q = 0.85; q >= 0.15 && blob.size > target; q -= 0.08) {
          blob = await new Promise((r) => c.toBlob(r, "image/jpeg", q));
        }
        downloadBlob(blob, `${baseName(file.name)}-signature.jpg`);
        setStatus(statusEl, `Saved ${c.width}×${c.height} px (${fmtSize(blob.size)})!`, "success");
      });
      return;
    }

    // Advanced Passport Photo Maker Studio
    ctx.body.innerHTML = `
      <div class="pp-layout">
        <div class="pp-controls">
          <div class="pp-section">
            <div class="pp-section-title">1. Size &amp; Print Sheet</div>
            <div class="form-grid" style="margin-bottom:6px">
              <div class="field-group">
                <label>Country / ID Preset</label>
                <select id="ppSize" class="ctrl-select">
                  <option value="35,45">India / UK / Schengen (35×45 mm)</option>
                  <option value="51,51">US Visa (2×2 in / 51×51 mm)</option>
                  <option value="50,70">Canada Visa (50×70 mm)</option>
                  <option value="35,45">Australia / Japan (35×45 mm)</option>
                  <option value="33,48">China Visa (33×48 mm)</option>
                  <option value="25,35">PAN Card (25×35 mm)</option>
                  <option value="20,25">Stamp Size (20×25 mm)</option>
                  <option value="35,35">Square ID (35×35 mm)</option>
                  <option value="custom">Custom (mm)</option>
                </select>
              </div>
              <div class="field-group">
                <label>Print Sheet</label>
                <select id="ppSheet" class="ctrl-select">
                  <option value="6x4,8">4×6 in (8 photos)</option>
                  <option value="6x4,6">4×6 in (6 photos)</option>
                  <option value="6x4,12">4×6 in (12 photos)</option>
                  <option value="5x7,12">5×7 in (12 photos)</option>
                  <option value="A4,20">A4 (20 photos)</option>
                  <option value="A4,30">A4 (30 photos)</option>
                  <option value="A4,36">A4 (36 photos)</option>
                  <option value="single,1">Single Photo</option>
                </select>
              </div>
            </div>
            <div class="form-grid" id="ppCustomSizeRow" style="display:none;margin-bottom:0">
              <div class="field-group"><label>Width (mm)</label><input id="ppCustW" type="number" min="15" max="150" value="35" class="ctrl-input" /></div>
              <div class="field-group"><label>Height (mm)</label><input id="ppCustH" type="number" min="15" max="150" value="45" class="ctrl-input" /></div>
            </div>
          </div>

          <div class="pp-section">
            <div class="pp-section-title">2. Framing &amp; Transform</div>
            <div class="form-grid" style="margin-bottom:6px">
              <div class="field-group"><label>Zoom (<span id="ppZoomVal">1.10</span>x)</label><input id="ppZoom" type="range" min="0.8" max="3" step="0.02" value="1.1" /></div>
              <div class="field-group"><label>Rotate (<span id="ppRotVal">0</span>°)</label><input id="ppRot" type="range" min="-180" max="180" step="1" value="0" /></div>
              <div class="field-group"><label>Pan Left / Right</label><input id="ppOffX" type="range" min="-80" max="80" value="0" /></div>
              <div class="field-group"><label>Pan Up / Down</label><input id="ppOffY" type="range" min="-80" max="80" value="0" /></div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="tool-btn" id="ppRotL">↺ -90°</button>
              <button type="button" class="tool-btn" id="ppRotR">↻ +90°</button>
              <button type="button" class="tool-btn" id="ppFlip">⇄ Flip H</button>
              <button type="button" class="tool-btn" id="ppReset">Reset All</button>
            </div>
          </div>

          <div class="pp-section">
            <div class="pp-section-title">3. Background &amp; Lighting</div>
            <div class="pp-swatch-row" style="margin-bottom:8px">
              <button type="button" class="pp-swatch active" data-bg="#ffffff" style="background:#ffffff" title="White"></button>
              <button type="button" class="pp-swatch" data-bg="#dbeafe" style="background:#dbeafe" title="Light Blue"></button>
              <button type="button" class="pp-swatch" data-bg="#bae6fd" style="background:#bae6fd" title="Sky Blue"></button>
              <button type="button" class="pp-swatch" data-bg="#e5e7eb" style="background:#e5e7eb" title="Soft Grey"></button>
              <button type="button" class="pp-swatch" data-bg="#fef3c7" style="background:#fef3c7" title="Cream"></button>
              <input type="color" id="ppBgColor" class="ctrl-color" value="#ffffff" title="Custom Background" />
              <label class="ctrl-label" style="margin-left:6px"><input type="checkbox" id="ppBgReplace" /> Replace plain light bg</label>
            </div>
            <div class="form-grid" style="margin-bottom:0">
              <div class="field-group"><label>BG Tolerance</label><input id="ppBgTol" type="range" min="10" max="110" value="42" /></div>
              <div class="field-group"><label>Brightness (<span id="ppBriVal">100</span>%)</label><input id="ppBri" type="range" min="60" max="150" value="100" /></div>
              <div class="field-group"><label>Contrast (<span id="ppConVal">100</span>%)</label><input id="ppCon" type="range" min="60" max="160" value="100" /></div>
              <div class="field-group"><label>Saturation (<span id="ppSatVal">100</span>%)</label><input id="ppSat" type="range" min="0" max="160" value="100" /></div>
            </div>
          </div>

          <div class="pp-section">
            <div class="pp-section-title">4. Name/Date Stamp, Border &amp; Export</div>
            <div class="form-grid" style="margin-bottom:6px">
              <div class="field-group"><label>Name on Photo (optional)</label><input id="ppName" class="ctrl-input" placeholder="e.g. AMIT SHARMA" /></div>
              <div class="field-group"><label>Date on Photo (optional)</label><input id="ppDate" class="ctrl-input" placeholder="e.g. 24-12-2026" /></div>
              <div class="field-group"><label>Border (px)</label><input id="ppBorderW" type="number" min="0" max="12" value="2" class="ctrl-input" /></div>
              <div class="field-group"><label>Border Color</label><input id="ppBorderCol" type="color" value="#64748b" class="ctrl-color" style="width:100%;height:34px" /></div>
              <div class="field-group"><label>Print DPI</label><select id="ppDpi" class="ctrl-select"><option value="150">150 DPI (Fast)</option><option value="300" selected>300 DPI (Studio Print)</option></select></div>
              <div class="field-group"><label>Max KB (optional JPG)</label><input id="ppMaxKb" type="number" min="10" max="5000" placeholder="Auto" class="ctrl-input" /></div>
            </div>
            <label class="ctrl-label"><input type="checkbox" id="ppCutLines" checked /> Show dashed scissor cut guides</label>
          </div>
        </div>

        <div class="pp-preview-sticky">
          <div class="live-preview-label">Live Preview (Drag photo to adjust • Scroll wheel to zoom)</div>
          <div class="live-preview-placeholder" id="ppEmpty">Upload a portrait photo above to customize your passport photo sheet.</div>
          <canvas id="ppC" style="display:none;max-width:100%;max-height:460px;background:#fff;box-shadow:0 4px 16px rgba(0,0,0,0.14);border-radius:4px;cursor:grab;touch-action:none"></canvas>
          <div class="pp-quick-bar" id="ppQuickBar" style="display:none">
            <button type="button" class="tool-btn" id="ppQZoomOut" title="Zoom Out">− Zoom</button>
            <input type="range" id="ppQZoomRange" min="0.8" max="3" step="0.02" value="1.1" aria-label="Quick Zoom" />
            <button type="button" class="tool-btn" id="ppQZoomIn" title="Zoom In">+ Zoom</button>
            <span class="ctrl-label" id="ppQZoomPct">110%</span>
            <button type="button" class="tool-btn" id="ppQReset" title="Reset framing">Reset</button>
          </div>
          <div class="pp-preview-meta" id="ppMeta"></div>
        </div>
      </div>

      <div class="studio-footer">
        <div class="studio-status" id="ppStatus">Upload a portrait photo above.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-secondary" id="ppPng">Create PNG</button>
          <button type="button" class="btn-secondary" id="ppJpg">Create JPG</button>
          <button type="button" class="btn-primary-green" id="ppPdf">🖨 Create Print PDF</button>
        </div>
      </div>
    `;

    const c = ctx.body.querySelector("#ppC");
    const cc = c.getContext("2d");
    const emptyEl = ctx.body.querySelector("#ppEmpty");
    const metaEl = ctx.body.querySelector("#ppMeta");
    const statusEl = ctx.body.querySelector("#ppStatus");
    let file = null, img = null, flipX = 1;

    function getDimsMm() {
      const val = ctx.body.querySelector("#ppSize").value;
      if (val === "custom") {
        return [
          Math.max(15, Number(ctx.body.querySelector("#ppCustW").value) || 35),
          Math.max(15, Number(ctx.body.querySelector("#ppCustH").value) || 45)
        ];
      }
      return val.split(",").map(Number);
    }

    function applyBgReplace(canvasCtx, w, h, hexColor, tol) {
      const idata = canvasCtx.getImageData(0, 0, w, h);
      const d = idata.data;
      // Sample average corner color (top-left + top-right) as plain background seed
      const s1 = 0;
      const s2 = (w - 1) * 4;
      const br = (d[s1] + d[s2]) / 2;
      const bg = (d[s1 + 1] + d[s2 + 1]) / 2;
      const bb = (d[s1 + 2] + d[s2 + 2]) / 2;
      const nr = parseInt(hexColor.slice(1, 3), 16);
      const ng = parseInt(hexColor.slice(3, 5), 16);
      const nb = parseInt(hexColor.slice(5, 7), 16);
      const tolSq = tol * tol * 3;
      for (let i = 0; i < d.length; i += 4) {
        const dr = d[i] - br, dg = d[i + 1] - bg, db = d[i + 2] - bb;
        if (dr * dr + dg * dg + db * db <= tolSq) {
          d[i] = nr; d[i + 1] = ng; d[i + 2] = nb;
        }
      }
      canvasCtx.putImageData(idata, 0, 0);
    }

    function render(forExport = false) {
      if (!img) return;
      const isCustom = ctx.body.querySelector("#ppSize").value === "custom";
      ctx.body.querySelector("#ppCustomSizeRow").style.display = isCustom ? "grid" : "none";

      const [mmW, mmH] = getDimsMm();
      const [sheet, countStr] = ctx.body.querySelector("#ppSheet").value.split(",");
      const count = Number(countStr);
      const zoom = Number(ctx.body.querySelector("#ppZoom").value) || 1;
      const rot = Number(ctx.body.querySelector("#ppRot").value) || 0;
      const offX = Number(ctx.body.querySelector("#ppOffX").value) || 0;
      const offY = Number(ctx.body.querySelector("#ppOffY").value) || 0;
      const bgColor = ctx.body.querySelector("#ppBgColor").value || "#ffffff";
      const bgReplace = ctx.body.querySelector("#ppBgReplace").checked;
      const bgTol = Number(ctx.body.querySelector("#ppBgTol").value) || 42;
      const bri = Number(ctx.body.querySelector("#ppBri").value) || 100;
      const con = Number(ctx.body.querySelector("#ppCon").value) || 100;
      const sat = Number(ctx.body.querySelector("#ppSat").value) || 100;
      const borderW = Math.max(0, Number(ctx.body.querySelector("#ppBorderW").value) || 0);
      const borderCol = ctx.body.querySelector("#ppBorderCol").value || "#64748b";
      const nameTxt = ctx.body.querySelector("#ppName").value.trim();
      const dateTxt = ctx.body.querySelector("#ppDate").value.trim();
      const cutLines = ctx.body.querySelector("#ppCutLines").checked;
      const dpi = forExport ? (Number(ctx.body.querySelector("#ppDpi").value) || 300) : 150;

      ctx.body.querySelector("#ppZoomVal").textContent = zoom.toFixed(2);
      const qRange = ctx.body.querySelector("#ppQZoomRange");
      const qPct = ctx.body.querySelector("#ppQZoomPct");
      if (qRange) qRange.value = zoom;
      if (qPct) qPct.textContent = Math.round(zoom * 100) + "%";
      const qBar = ctx.body.querySelector("#ppQuickBar");
      if (qBar && !forExport) qBar.style.display = "flex";
      ctx.body.querySelector("#ppRotVal").textContent = rot;
      ctx.body.querySelector("#ppBriVal").textContent = bri;
      ctx.body.querySelector("#ppConVal").textContent = con;
      ctx.body.querySelector("#ppSatVal").textContent = sat;

      const pxPerMm = dpi / 25.4;
      const pw = Math.round(mmW * pxPerMm);
      const ph = Math.round(mmH * pxPerMm);

      // Build single passport tile
      const tile = document.createElement("canvas");
      tile.width = pw; tile.height = ph;
      const tc = tile.getContext("2d");
      tc.fillStyle = bgColor;
      tc.fillRect(0, 0, pw, ph);

      tc.save();
      tc.filter = `brightness(${bri}%) contrast(${con}%) saturate(${sat}%)`;
      tc.translate(pw / 2 + offX * (pxPerMm * 0.35), ph / 2 + offY * (pxPerMm * 0.35));
      tc.rotate((rot * Math.PI) / 180);
      tc.scale(flipX, 1);
      const cover = Math.max(pw / img.naturalWidth, ph / img.naturalHeight) * zoom;
      const dw = img.naturalWidth * cover, dh = img.naturalHeight * cover;
      tc.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      tc.restore();

      if (bgReplace) applyBgReplace(tc, pw, ph, bgColor, bgTol);

      // Optional Indian Exam Name & Date strip
      if (nameTxt || dateTxt) {
        const stripH = Math.round(ph * (nameTxt && dateTxt ? 0.17 : 0.11));
        tc.fillStyle = "#ffffff";
        tc.fillRect(0, ph - stripH, pw, stripH);
        tc.fillStyle = "#0f172a";
        tc.textAlign = "center";
        const fSize = Math.max(10, Math.round(pw * 0.075));
        tc.font = `bold ${fSize}px Arial, sans-serif`;
        if (nameTxt && dateTxt) {
          tc.fillText(nameTxt.toUpperCase(), pw / 2, ph - stripH * 0.56);
          tc.font = `600 ${Math.round(fSize * 0.85)}px Arial, sans-serif`;
          tc.fillText(dateTxt, pw / 2, ph - stripH * 0.18);
        } else {
          tc.fillText((nameTxt || dateTxt).toUpperCase(), pw / 2, ph - stripH * 0.34);
        }
      }

      if (borderW > 0) {
        tc.strokeStyle = borderCol;
        tc.lineWidth = borderW * (dpi / 150);
        tc.strokeRect(tc.lineWidth / 2, tc.lineWidth / 2, pw - tc.lineWidth, ph - tc.lineWidth);
      }

      const targetCanvas = forExport ? document.createElement("canvas") : c;
      const tCtx = targetCanvas.getContext("2d");

      if (sheet === "single") {
        targetCanvas.width = pw; targetCanvas.height = ph;
        tCtx.drawImage(tile, 0, 0);
      } else {
        // EXACT Auto-Fit Grid Solver: tries both Landscape & Portrait sheet orientations
        // and picks the (cols, rows) layout that fits ALL `count` copies at the LARGEST crisp scale!
        const baseW = sheet === "A4" ? 210 : sheet === "5x7" ? 178 : 152;
        const baseH = sheet === "A4" ? 297 : sheet === "5x7" ? 127 : 102;
        const gap = Math.round(2 * pxPerMm);
        const candidates = [
          { swMm: Math.max(baseW, baseH), shMm: Math.min(baseW, baseH) }, // Landscape
          { swMm: Math.min(baseW, baseH), shMm: Math.max(baseW, baseH) }  // Portrait
        ];

        let best = null;
        for (const cand of candidates) {
          const swC = Math.round(cand.swMm * pxPerMm);
          const shC = Math.round(cand.shMm * pxPerMm);
          for (let cols = 1; cols <= count; cols++) {
            const rows = Math.ceil(count / cols);
            const availW = swC - gap * (cols + 1);
            const availH = shC - gap * (rows + 1);
            if (availW <= 10 || availH <= 10) continue;
            const scale = Math.min(1, availW / (cols * pw), availH / (rows * ph));
            if (!best || scale > best.scale + 1e-4) {
              best = { swMm: cand.swMm, shMm: cand.shMm, sw: swC, sh: shC, cols, rows, scale };
            }
          }
        }

        const drawW = Math.floor(pw * best.scale);
        const drawH = Math.floor(ph * best.scale);
        targetCanvas.width = best.sw;
        targetCanvas.height = best.sh;
        tCtx.fillStyle = "#ffffff";
        tCtx.fillRect(0, 0, best.sw, best.sh);

        const totalW = best.cols * drawW + (best.cols - 1) * gap;
        const totalH = best.rows * drawH + (best.rows - 1) * gap;
        const startX = Math.floor((best.sw - totalW) / 2);
        const startY = Math.floor((best.sh - totalH) / 2);

        let drawn = 0;
        for (let r = 0; r < best.rows && drawn < count; r++) {
          for (let col = 0; col < best.cols && drawn < count; col++) {
            const dx = startX + col * (drawW + gap);
            const dy = startY + r * (drawH + gap);
            tCtx.drawImage(tile, dx, dy, drawW, drawH);
            if (cutLines) {
              tCtx.save();
              tCtx.strokeStyle = "#94a3b8";
              tCtx.lineWidth = Math.max(1, dpi / 180);
              tCtx.setLineDash([6, 4]);
              tCtx.strokeRect(dx - 1, dy - 1, drawW + 2, drawH + 2);
              tCtx.restore();
            }
            drawn++;
          }
        }

        if (!forExport) {
          emptyEl.style.display = "none";
          c.style.display = "inline-block";
          const fitPct = Math.round(best.scale * 100);
          metaEl.textContent = `${mmW}×${mmH} mm • ${drawn}/${count} photos (${best.cols}×${best.rows} auto-fit ${fitPct}%) on ${sheet} • ${dpi} DPI`;
        }
        return targetCanvas;
      }

      if (!forExport) {
        emptyEl.style.display = "none";
        c.style.display = "inline-block";
        metaEl.textContent = `${mmW}×${mmH} mm • 1 Photo • ${dpi} DPI export ready`;
      }
      return targetCanvas;
    }

    ctx.body.querySelectorAll(".pp-swatch").forEach((sw) => {
      sw.addEventListener("click", () => {
        ctx.body.querySelectorAll(".pp-swatch").forEach((s) => s.classList.toggle("active", s === sw));
        ctx.body.querySelector("#ppBgColor").value = sw.dataset.bg;
        render(false);
      });
    });

    ["ppSize","ppCustW","ppCustH","ppSheet","ppZoom","ppRot","ppOffX","ppOffY","ppBgColor","ppBgReplace","ppBgTol","ppBri","ppCon","ppSat","ppName","ppDate","ppBorderW","ppBorderCol","ppDpi","ppCutLines"]
      .forEach((id) => {
        const el = ctx.body.querySelector("#" + id);
        if (el) el.addEventListener("input", () => render(false));
        if (el) el.addEventListener("change", () => render(false));
      });

    ctx.body.querySelector("#ppRotL").addEventListener("click", () => {
      const el = ctx.body.querySelector("#ppRot");
      el.value = Math.max(-180, Number(el.value) - 90);
      render(false);
    });
    ctx.body.querySelector("#ppRotR").addEventListener("click", () => {
      const el = ctx.body.querySelector("#ppRot");
      el.value = Math.min(180, Number(el.value) + 90);
      render(false);
    });

    // Quick Zoom Bar + Direct Drag-to-Pan & Mouse-Wheel Zoom right on Live Preview canvas!
    const zSlider = ctx.body.querySelector("#ppZoom");
    const qZRange = ctx.body.querySelector("#ppQZoomRange");
    const applyZoom = (val) => {
      const clamped = Math.max(0.8, Math.min(3, val));
      zSlider.value = clamped.toFixed(2);
      if (qZRange) qZRange.value = clamped.toFixed(2);
      render(false);
    };
    ctx.body.querySelector("#ppQZoomIn").addEventListener("click", () => applyZoom((Number(zSlider.value) || 1.1) + 0.1));
    ctx.body.querySelector("#ppQZoomOut").addEventListener("click", () => applyZoom((Number(zSlider.value) || 1.1) - 0.1));
    if (qZRange) qZRange.addEventListener("input", () => applyZoom(Number(qZRange.value)));
    ctx.body.querySelector("#ppQReset").addEventListener("click", () => {
      ctx.body.querySelector("#ppOffX").value = 0;
      ctx.body.querySelector("#ppOffY").value = 0;
      ctx.body.querySelector("#ppRot").value = 0;
      applyZoom(1.1);
    });
    let ppDragging = false, ppStart = { x: 0, y: 0, ox: 0, oy: 0 };
    c.addEventListener("pointerdown", (e) => {
      if (!img) return;
      ppDragging = true;
      c.style.cursor = "grabbing";
      c.setPointerCapture(e.pointerId);
      ppStart = { x: e.clientX, y: e.clientY, ox: Number(ctx.body.querySelector("#ppOffX").value) || 0, oy: Number(ctx.body.querySelector("#ppOffY").value) || 0 };
    });
    c.addEventListener("pointermove", (e) => {
      if (!ppDragging) return;
      const dx = (e.clientX - ppStart.x) * 0.45;
      const dy = (e.clientY - ppStart.y) * 0.45;
      ctx.body.querySelector("#ppOffX").value = Math.max(-80, Math.min(80, Math.round(ppStart.ox + dx)));
      ctx.body.querySelector("#ppOffY").value = Math.max(-80, Math.min(80, Math.round(ppStart.oy + dy)));
      render(false);
    });
    c.addEventListener("pointerup", () => { ppDragging = false; c.style.cursor = "grab"; });
    c.addEventListener("wheel", (e) => {
      if (!img) return;
      e.preventDefault();
      applyZoom((Number(zSlider.value) || 1.1) + (e.deltaY < 0 ? 0.08 : -0.08));
    }, { passive: false });
    ctx.body.querySelector("#ppFlip").addEventListener("click", () => { flipX *= -1; render(false); });
    ctx.body.querySelector("#ppReset").addEventListener("click", () => {
      ctx.body.querySelector("#ppZoom").value = 1.1;
      ctx.body.querySelector("#ppRot").value = 0;
      ctx.body.querySelector("#ppOffX").value = 0;
      ctx.body.querySelector("#ppOffY").value = 0;
      ctx.body.querySelector("#ppBri").value = 100;
      ctx.body.querySelector("#ppCon").value = 100;
      ctx.body.querySelector("#ppSat").value = 100;
      ctx.body.querySelector("#ppBgReplace").checked = false;
      ctx.body.querySelector("#ppBgColor").value = "#ffffff";
      flipX = 1;
      render(false);
    });

    wireFilePicker(tool, ctx, async (files) => {
      if (!files.length) return;
      file = files[0]; img = await loadImage(file); render(false);
      setStatus(statusEl, "Photo loaded! Adjust settings and click Create JPG / PNG / Print PDF.", "success");
    });

    ctx.body.querySelector("#ppPng").addEventListener("click", async () => {
      if (!img) { setStatus(statusEl, "Upload a portrait photo first.", "error"); return; }
      const exp = render(true);
      const blob = await new Promise((r) => exp.toBlob(r, "image/png"));
      downloadBlob(blob, `${baseName(file.name)}-passport.png`);
      setStatus(statusEl, "PNG ready below — click Download!", "success");
    });

    ctx.body.querySelector("#ppJpg").addEventListener("click", async () => {
      if (!img) { setStatus(statusEl, "Upload a portrait photo first.", "error"); return; }
      const exp = render(true);
      const maxKb = Number(ctx.body.querySelector("#ppMaxKb").value) || 0;
      let blob = await new Promise((r) => exp.toBlob(r, "image/jpeg", 0.94));
      if (maxKb > 0) {
        const target = maxKb * 1024;
        for (let q = 0.9; q >= 0.12 && blob.size > target; q -= 0.08) {
          blob = await new Promise((r) => exp.toBlob(r, "image/jpeg", q));
        }
      }
      downloadBlob(blob, `${baseName(file.name)}-passport.jpg`);
      setStatus(statusEl, `JPG ready below (${fmtSize(blob.size)})!`, "success");
    });

    ctx.body.querySelector("#ppPdf").addEventListener("click", async () => {
      if (!img) { setStatus(statusEl, "Upload a portrait photo first.", "error"); return; }
      const exp = render(true);
      const { PDFDocument } = ensurePdfLib();
      const doc = await PDFDocument.create();
      const sheet = ctx.body.querySelector("#ppSheet").value.split(",")[0];
      const isLand = exp.width >= exp.height;
      const pgSize = sheet === "A4"
        ? (isLand ? [841.89, 595.28] : PAGE_SIZES.A4)
        : sheet === "5x7"
        ? (isLand ? [504, 360] : [360, 504])
        : sheet === "6x4"
        ? (isLand ? [432, 288] : [288, 432])
        : [exp.width, exp.height];
      const pg = doc.addPage(pgSize);
      const jpg = await new Promise((r) => exp.toBlob(r, "image/jpeg", 0.94));
      const emb = await doc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
      pg.drawImage(emb, { x: 0, y: 0, width: pgSize[0], height: pgSize[1] });
      downloadBytes(await doc.save(), `${baseName(file.name)}-passport-sheet.pdf`);
      setStatus(statusEl, "Print PDF ready below — click Download!", "success");
    });
  }

  /* ---- Additional Tools Studio (Overlay / PagesPerSheet / Halve / Search / View / Print / Collage / Card / XML) ---- */
  function mountExtraTool(tool, ctx) {
    const id = tool.id;
    if (id === "search-pdf") {
      ctx.body.innerHTML = `
        <div class="form-grid"><div class="field-group"><label>Search Keyword</label><input id="srKw" class="ctrl-input" placeholder="Type word to find..." /></div></div>
        <div id="srOut" class="live-preview-placeholder">Upload a PDF and enter a keyword to search every page.</div>
        <div class="studio-footer"><div class="studio-status" id="srStatus"></div><button type="button" class="btn-primary-green" id="srBtn">🔍 Search PDF</button></div>`;
      let file = null;
      wireFilePicker(tool, ctx, (files) => { file = files[0] || null; });
      ctx.body.querySelector("#srBtn").addEventListener("click", async () => {
        const st = ctx.body.querySelector("#srStatus");
        if (!file) { setStatus(st, "Upload a PDF file first.", "error"); return; }
        const kw = ctx.body.querySelector("#srKw").value.trim().toLowerCase();
        if (!kw) { setStatus(st, "Enter a keyword to search.", "error"); return; }
        try {
          const doc = await openPdfJs(await readBytes(file));
          const hits = [];
          for (let i = 1; i <= doc.numPages; i++) {
            const tc = await (await doc.getPage(i)).getTextContent();
            const txt = tc.items.map((x) => x.str).join(" ");
            const idx = txt.toLowerCase().indexOf(kw);
            if (idx >= 0) hits.push(`<div><strong>Page ${i}:</strong> ...${esc(txt.slice(Math.max(0, idx - 35), idx + kw.length + 55))}...</div>`);
          }
          ctx.body.querySelector("#srOut").innerHTML = hits.length ? hits.join("<hr style='margin:6px 0;border:none;border-top:1px solid var(--border)'>") : `No matches found for "${esc(kw)}".`;
          setStatus(st, `${hits.length} page(s) matched.`, "success");
        } catch (err) {
          setStatus(st, err.message || "Search failed.", "error");
        }
      });
      return;
    }

    if (id === "view-pdf" || id === "print-pdf") {
      ctx.body.innerHTML = `
        <div class="studio-controls-row">
          <button type="button" class="tool-btn" id="vpPrev">◀ Prev</button>
          <span class="ctrl-label" id="vpLbl">Page 1 / 1</span>
          <button type="button" class="tool-btn" id="vpNext">Next ▶</button>
        </div>
        <div class="canvas-stage"><canvas id="vpC"></canvas></div>
        <div class="studio-footer"><div class="studio-status" id="vpStatus">Upload a PDF to view.</div><button type="button" class="btn-primary-green" id="vpPrintBtn">🖨 Print PDF</button></div>`;
      let doc = null, pn = 1, file = null;
      const show = async (n) => {
        if (!doc) return;
        pn = Math.max(1, Math.min(doc.numPages, n));
        await renderPdfPage(doc, pn, 1.35, ctx.body.querySelector("#vpC"));
        ctx.body.querySelector("#vpLbl").textContent = `Page ${pn} / ${doc.numPages}`;
      };
      ctx.body.querySelector("#vpPrev").addEventListener("click", () => show(pn - 1));
      ctx.body.querySelector("#vpNext").addEventListener("click", () => show(pn + 1));
      ctx.body.querySelector("#vpPrintBtn").addEventListener("click", () => {
        const st = ctx.body.querySelector("#vpStatus");
        if (!file) { setStatus(st, "Upload a PDF first.", "error"); return; }
        const url = URL.createObjectURL(file);
        const w = window.open(url, "_blank");
        if (!w) {
          URL.revokeObjectURL(url);
          setStatus(st, "Popup blocked — allow popups for this site to print.", "error");
          return;
        }
        setTimeout(() => { try { w.print(); } catch (_) {} }, 600);
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      });
      wireFilePicker(tool, ctx, async (files) => {
        const st = ctx.body.querySelector("#vpStatus");
        if (!files.length) return;
        try {
          file = files[0]; doc = await openPdfJs(await readBytes(file)); show(1);
          setStatus(st, `Loaded ${doc.numPages} page(s).`, "success");
        } catch (err) {
          setStatus(st, err.message || "Could not open PDF.", "error");
        }
      });
      return;
    }

    if (id === "photo-collage") {
      ctx.body.innerHTML = `
        <div class="pp-layout">
          <div class="pp-controls">
            <div class="pp-section">
              <div class="pp-section-title">1. Layout &amp; Paper Size</div>
              <div class="form-grid" style="margin-bottom:0">
                <div class="field-group"><label>Template Layout</label>
                  <select id="clLayout" class="ctrl-select">
                    <option value="grid" selected>Grid (Auto Rows)</option>
                    <option value="hero">Hero + Grid (1 Big + Rest)</option>
                    <option value="polaroid">Polaroid Frames</option>
                    <option value="strip-h">Horizontal Strip</option>
                    <option value="strip-v">Vertical Strip</option>
                  </select>
                </div>
                <div class="field-group"><label>Columns</label>
                  <select id="clCols" class="ctrl-select"><option value="2" selected>2 Columns</option><option value="3">3 Columns</option><option value="4">4 Columns</option><option value="5">5 Columns</option></select>
                </div>
                <div class="field-group"><label>Aspect / Size</label>
                  <select id="clRatio" class="ctrl-select">
                    <option value="1200,1200" selected>Square (1:1)</option>
                    <option value="1200,1500">Portrait (4:5)</option>
                    <option value="1600,900">Landscape (16:9)</option>
                    <option value="1400,1050">Classic (4:3)</option>
                    <option value="1240,1754">A4 Print Sheet</option>
                  </select>
                </div>
                <div class="field-group"><label>Photo Fit</label>
                  <select id="clFit" class="ctrl-select"><option value="cover" selected>Fill Cell (Cover)</option><option value="contain">Show Full Photo (Contain)</option></select>
                </div>
              </div>
            </div>

            <div class="pp-section">
              <div class="pp-section-title">2. Spacing, Border &amp; Colors</div>
              <div class="form-grid" style="margin-bottom:6px">
                <div class="field-group"><label>Gap (<span id="clGapV">14</span> px)</label><input id="clGap" type="range" min="0" max="48" value="14" /></div>
                <div class="field-group"><label>Padding (<span id="clPadV">20</span> px)</label><input id="clPad" type="range" min="0" max="64" value="20" /></div>
                <div class="field-group"><label>Rounded Corners (<span id="clRadV">10</span> px)</label><input id="clRad" type="range" min="0" max="40" value="10" /></div>
                <div class="field-group"><label>Border (<span id="clBwV">2</span> px)</label><input id="clBw" type="range" min="0" max="14" value="2" /></div>
              </div>
              <div class="pp-swatch-row">
                <button type="button" class="pp-swatch active" data-cbg="#ffffff" style="background:#ffffff" title="White"></button>
                <button type="button" class="pp-swatch" data-cbg="#0f172a" style="background:#0f172a" title="Dark"></button>
                <button type="button" class="pp-swatch" data-cbg="#fef3c7" style="background:#fef3c7" title="Cream"></button>
                <button type="button" class="pp-swatch" data-cbg="#dbeafe" style="background:#dbeafe" title="Sky"></button>
                <button type="button" class="pp-swatch" data-cbg="#fce7f3" style="background:#fce7f3" title="Blush"></button>
                <input id="clBg" type="color" value="#ffffff" class="ctrl-color" title="BG Color" />
                <label class="ctrl-label" style="margin-left:6px">Border <input id="clBCol" type="color" value="#e2e8f0" class="ctrl-color" /></label>
                <label class="ctrl-label"><input type="checkbox" id="clShadow" checked /> Shadow</label>
              </div>
            </div>

            <div class="pp-section">
              <div class="pp-section-title">3. Filters &amp; Caption Text</div>
              <div class="form-grid" style="margin-bottom:0">
                <div class="field-group"><label>Collage Title (optional)</label><input id="clTitle" class="ctrl-input" placeholder="e.g. Summer Memories" /></div>
                <div class="field-group"><label>Title Color</label><input id="clTCol" type="color" value="#0f172a" class="ctrl-color" style="width:100%;height:34px" /></div>
                <div class="field-group"><label>Brightness (<span id="clBriV">100</span>%)</label><input id="clBri" type="range" min="60" max="150" value="100" /></div>
                <div class="field-group"><label>Contrast (<span id="clConV">100</span>%)</label><input id="clCon" type="range" min="60" max="150" value="100" /></div>
                <div class="field-group"><label>Saturation (<span id="clSatV">100</span>%)</label><input id="clSat" type="range" min="0" max="160" value="100" /></div>
              </div>
            </div>
          </div>

          <div class="pp-preview-sticky">
            <div class="live-preview-label">Live Preview</div>
            <div class="live-preview-placeholder" id="clEmpty">Select 2 or more photos above to design your collage.</div>
            <canvas id="clC" style="display:none;max-width:100%;max-height:460px;border-radius:6px;box-shadow:0 4px 16px rgba(0,0,0,0.14)"></canvas>
            <div class="pp-preview-meta" id="clMeta"></div>
          </div>
        </div>

        <div class="studio-footer">
          <div class="studio-status" id="clStatus">Select multiple photos above.</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn-secondary" id="clPng">Create PNG</button>
            <button type="button" class="btn-secondary" id="clJpg">Create JPG</button>
            <button type="button" class="btn-primary-green" id="clPdf">⚙️ Create PDF</button>
          </div>
        </div>`;

      const c = ctx.body.querySelector("#clC");
      const clEmpty = ctx.body.querySelector("#clEmpty");
      const clMeta = ctx.body.querySelector("#clMeta");
      let files = [];

      function roundRectPath(cc, x, y, w, h, r) {
        const rr = Math.min(r, w / 2, h / 2);
        cc.beginPath();
        cc.moveTo(x + rr, y);
        cc.arcTo(x + w, y, x + w, y + h, rr);
        cc.arcTo(x + w, y + h, x, y + h, rr);
        cc.arcTo(x, y + h, x, y, rr);
        cc.arcTo(x, y, x + w, y, rr);
        cc.closePath();
      }

      async function drawPhotoCell(cc, im, x, y, w, h, opts) {
        const isPolaroid = opts.layout === "polaroid";
        const padBottom = isPolaroid ? Math.round(h * 0.16) : 0;
        const padSide = isPolaroid ? Math.round(w * 0.04) : 0;
        cc.save();
        if (opts.shadow) {
          cc.shadowColor = "rgba(15, 23, 42, 0.22)";
          cc.shadowBlur = 12;
          cc.shadowOffsetY = 4;
        }
        roundRectPath(cc, x, y, w, h, opts.rad);
        cc.fillStyle = isPolaroid ? "#ffffff" : opts.bCol;
        cc.fill();
        cc.restore();

        const ix = x + padSide, iy = y + padSide, iw = Math.max(10, w - padSide * 2), ih = Math.max(10, h - padSide - padBottom);
        cc.save();
        roundRectPath(cc, ix, iy, iw, ih, Math.max(0, opts.rad - 2));
        cc.clip();
        cc.fillStyle = "#f8fafc";
        cc.fillRect(ix, iy, iw, ih);
        cc.filter = `brightness(${opts.bri}%) contrast(${opts.con}%) saturate(${opts.sat}%)`;
        const sc = opts.fit === "contain"
          ? Math.min(iw / im.naturalWidth, ih / im.naturalHeight)
          : Math.max(iw / im.naturalWidth, ih / im.naturalHeight);
        const dw = im.naturalWidth * sc, dh = im.naturalHeight * sc;
        cc.drawImage(im, ix + (iw - dw) / 2, iy + (ih - dh) / 2, dw, dh);
        cc.restore();

        if (opts.bw > 0) {
          cc.save();
          roundRectPath(cc, x, y, w, h, opts.rad);
          cc.strokeStyle = opts.bCol;
          cc.lineWidth = opts.bw;
          cc.stroke();
          cc.restore();
        }
      }

      const draw = async () => {
        if (!files.length) {
          c.style.display = "none";
          clEmpty.style.display = "block";
          clMeta.textContent = "";
          return;
        }
        const [cw, ch] = ctx.body.querySelector("#clRatio").value.split(",").map(Number);
        const layout = ctx.body.querySelector("#clLayout").value;
        const colsOpt = Number(ctx.body.querySelector("#clCols").value) || 2;
        const gap = Number(ctx.body.querySelector("#clGap").value) || 0;
        const pad = Number(ctx.body.querySelector("#clPad").value) || 0;
        const rad = Number(ctx.body.querySelector("#clRad").value) || 0;
        const bw = Number(ctx.body.querySelector("#clBw").value) || 0;
        const bg = ctx.body.querySelector("#clBg").value;
        const bCol = ctx.body.querySelector("#clBCol").value;
        const shadow = ctx.body.querySelector("#clShadow").checked;
        const fit = ctx.body.querySelector("#clFit").value;
        const title = ctx.body.querySelector("#clTitle").value.trim();
        const tCol = ctx.body.querySelector("#clTCol").value;
        const bri = Number(ctx.body.querySelector("#clBri").value) || 100;
        const con = Number(ctx.body.querySelector("#clCon").value) || 100;
        const sat = Number(ctx.body.querySelector("#clSat").value) || 100;

        ctx.body.querySelector("#clGapV").textContent = gap;
        ctx.body.querySelector("#clPadV").textContent = pad;
        ctx.body.querySelector("#clRadV").textContent = rad;
        ctx.body.querySelector("#clBwV").textContent = bw;
        ctx.body.querySelector("#clBriV").textContent = bri;
        ctx.body.querySelector("#clConV").textContent = con;
        ctx.body.querySelector("#clSatV").textContent = sat;

        const titleH = title ? 72 : 0;
        c.width = cw;
        c.height = ch;
        const cc = c.getContext("2d");
        cc.fillStyle = bg;
        cc.fillRect(0, 0, cw, ch);

        if (title) {
          cc.fillStyle = tCol;
          cc.font = "800 38px Arial, sans-serif";
          cc.textAlign = "center";
          cc.fillText(title, cw / 2, pad + 44);
        }

        const imgs = await Promise.all(files.map((f) => loadImage(f)));
        const opts = { layout, rad, bw, bCol, shadow, fit, bri, con, sat };
        const areaX = pad, areaY = pad + titleH, areaW = cw - pad * 2, areaH = ch - pad * 2 - titleH;

        if (layout === "hero" && imgs.length >= 2) {
          const heroH = Math.floor(areaH * 0.6) - gap / 2;
          await drawPhotoCell(cc, imgs[0], areaX, areaY, areaW, heroH, opts);
          const rest = imgs.slice(1);
          const sw = (areaW - gap * (rest.length - 1)) / rest.length;
          const sy = areaY + heroH + gap;
          const sh = areaH - heroH - gap;
          for (let i = 0; i < rest.length; i++) {
            await drawPhotoCell(cc, rest[i], areaX + i * (sw + gap), sy, sw, sh, opts);
          }
        } else {
          const cols = layout === "strip-h" ? imgs.length : layout === "strip-v" ? 1 : Math.min(colsOpt, imgs.length);
          const rows = Math.ceil(imgs.length / cols);
          const tw = (areaW - gap * (cols - 1)) / cols;
          const th = (areaH - gap * (rows - 1)) / rows;
          for (let i = 0; i < imgs.length; i++) {
            const r = Math.floor(i / cols), col = i % cols;
            await drawPhotoCell(cc, imgs[i], areaX + col * (tw + gap), areaY + r * (th + gap), tw, th, opts);
          }
        }

        clEmpty.style.display = "none";
        c.style.display = "inline-block";
        clMeta.textContent = `${imgs.length} photos • ${cw}×${ch} px • ${layout}`;
        setStatus(ctx.body.querySelector("#clStatus"), "Collage preview updated!", "success");
      };

      ctx.body.querySelectorAll("[data-cbg]").forEach((sw) => {
        sw.addEventListener("click", () => {
          ctx.body.querySelectorAll("[data-cbg]").forEach((s) => s.classList.toggle("active", s === sw));
          ctx.body.querySelector("#clBg").value = sw.dataset.cbg;
          draw();
        });
      });

      ["clLayout","clCols","clRatio","clFit","clGap","clPad","clRad","clBw","clBg","clBCol","clShadow","clTitle","clTCol","clBri","clCon","clSat"]
        .forEach((k) => {
          const el = ctx.body.querySelector("#" + k);
          if (el) el.addEventListener("input", draw);
          if (el) el.addEventListener("change", draw);
        });

      wireFilePicker(tool, ctx, (fl) => { files = fl; draw(); });
      ctx.body.querySelector("#clPng").addEventListener("click", async () => {
        if (!files.length) return;
        downloadBlob(await new Promise((r) => c.toBlob(r, "image/png")), "pdffox-collage.png");
      });
      ctx.body.querySelector("#clJpg").addEventListener("click", async () => {
        if (!files.length) return;
        downloadBlob(await new Promise((r) => c.toBlob(r, "image/jpeg", 0.94)), "pdffox-collage.jpg");
      });
      ctx.body.querySelector("#clPdf").addEventListener("click", async () => {
        if (!files.length) return;
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.create();
        const pg = doc.addPage([c.width, c.height]);
        const emb = await doc.embedJpg(new Uint8Array(await (await new Promise((r) => c.toBlob(r, "image/jpeg", 0.94))).arrayBuffer()));
        pg.drawImage(emb, { x: 0, y: 0, width: c.width, height: c.height });
        downloadBytes(await doc.save(), "pdffox-collage.pdf");
      });
      return;
    }

    if (id === "create-card") {
      ctx.body.innerHTML = `
        <div class="pp-layout">
          <div class="pp-controls">
            <div class="form-grid">
              <div class="field-group"><label>Card Size</label><select id="cdSize" class="ctrl-select"><option value="700,480">Greeting Card</option><option value="700,400">Business Card</option><option value="600,600">Square Card</option><option value="840,595">A5 Landscape</option></select></div>
              <div class="field-group"><label>Box / Line Frame Style</label>
                <select id="cdFrame" class="ctrl-select">
                  <option value="solid" selected>Solid Box Frame</option>
                  <option value="double">Double Line Box</option>
                  <option value="dashed">Dashed Border Box</option>
                  <option value="ruled">Ruled Lines Card + Box</option>
                  <option value="corners">Corner Brackets Frame</option>
                  <option value="minimal">Clean Minimal (No Box)</option>
                </select>
              </div>
              <div class="field-group"><label>Font Style</label><select id="cdFont" class="ctrl-select"><option value="Georgia, serif">Classic Serif</option><option value="Arial, sans-serif">Clean Sans</option><option value="'Courier New', monospace">Typewriter Mono</option></select></div>
              <div class="field-group"><label>Border Thickness (<span id="cdBwV">10</span> px)</label><input id="cdBw" type="range" min="2" max="24" value="10" /></div>
              <div class="field-group"><label>Card Title</label><input id="cdTitle" class="ctrl-input" value="Happy Birthday!" /></div>
              <div class="field-group"><label>Sub-header / Date</label><input id="cdSub" class="ctrl-input" placeholder="e.g. 25 Dec 2026" /></div>
              <div class="field-group"><label>Message</label><textarea id="cdMsg" class="ctrl-textarea" rows="3">Wishing you joy, health & success.</textarea></div>
              <div class="field-group"><label>From</label><input id="cdFrom" class="ctrl-input" value="PDFFoxTools" /></div>
              <div class="field-group"><label>Accent / Border Color</label><input id="cdCol" type="color" value="#ea580c" class="ctrl-color" style="width:100%;height:34px" /></div>
              <div class="field-group"><label>Background Color</label><input id="cdBg" type="color" value="#fffaf5" class="ctrl-color" style="width:100%;height:34px" /></div>
            </div>
          </div>
          <div class="pp-preview-sticky">
            <div class="live-preview-label">Live Preview</div>
            <canvas id="cdC" style="max-width:100%;border-radius:6px;box-shadow:0 4px 14px rgba(0,0,0,0.12)"></canvas>
          </div>
        </div>
        <div class="studio-footer">
          <div class="studio-status">Live preview updates automatically.</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn-secondary" id="cdJpg">Create JPG</button>
            <button type="button" class="btn-primary-green" id="cdBtn">⚙️ Create Card PDF</button>
          </div>
        </div>`;
      const c = ctx.body.querySelector("#cdC");
      const drawCard = () => {
        const [w, h] = ctx.body.querySelector("#cdSize").value.split(",").map(Number);
        const frame = ctx.body.querySelector("#cdFrame").value;
        const fontFam = ctx.body.querySelector("#cdFont").value;
        const bw = Number(ctx.body.querySelector("#cdBw").value) || 10;
        ctx.body.querySelector("#cdBwV").textContent = bw;
        const sub = ctx.body.querySelector("#cdSub").value.trim();
        c.width = w; c.height = h;
        const cc = c.getContext("2d");
        const col = ctx.body.querySelector("#cdCol").value;
        cc.fillStyle = ctx.body.querySelector("#cdBg").value;
        cc.fillRect(0, 0, w, h);

        cc.save();
        cc.strokeStyle = col;
        if (frame === "solid") {
          cc.lineWidth = bw;
          cc.strokeRect(20, 20, w - 40, h - 40);
        } else if (frame === "double") {
          cc.lineWidth = Math.max(3, bw * 0.65);
          cc.strokeRect(18, 18, w - 36, h - 36);
          cc.lineWidth = Math.max(1.5, bw * 0.25);
          cc.strokeRect(30, 30, w - 60, h - 60);
        } else if (frame === "dashed") {
          cc.lineWidth = Math.max(2, bw * 0.6);
          cc.setLineDash([16, 10]);
          cc.strokeRect(22, 22, w - 44, h - 44);
        } else if (frame === "ruled") {
          cc.lineWidth = Math.max(3, bw * 0.6);
          cc.strokeRect(20, 20, w - 40, h - 40);
          cc.globalAlpha = 0.28;
          cc.lineWidth = 1.5;
          for (let ry = Math.round(h * 0.45); ry <= h - 64; ry += 32) {
            cc.beginPath(); cc.moveTo(46, ry); cc.lineTo(w - 46, ry); cc.stroke();
          }
        } else if (frame === "corners") {
          cc.lineWidth = Math.max(3, bw * 0.75);
          const L = 46;
          [[22,22,1,1],[w-22,22,-1,1],[22,h-22,1,-1],[w-22,h-22,-1,-1]].forEach(([x,y,dx,dy]) => {
            cc.beginPath(); cc.moveTo(x + dx*L, y); cc.lineTo(x, y); cc.lineTo(x, y + dy*L); cc.stroke();
          });
        }
        cc.restore();

        cc.textAlign = "center";
        if (sub) {
          cc.fillStyle = "#64748b";
          cc.font = `700 15px ${fontFam}`;
          cc.fillText(sub, w / 2, h * 0.2);
        }
        cc.fillStyle = col;
        cc.font = `800 42px ${fontFam}`;
        cc.fillText(ctx.body.querySelector("#cdTitle").value, w / 2, h * 0.36);
        cc.fillStyle = "#1e293b";
        cc.font = `500 21px ${fontFam}`;
        const msgLines = wrapLines(ctx.body.querySelector("#cdMsg").value, 42);
        msgLines.slice(0, 3).forEach((ln, idx) => cc.fillText(ln, w / 2, h * 0.52 + idx * 32));
        cc.fillStyle = "#475569";
        cc.font = `700 19px ${fontFam}`;
        cc.fillText("— " + ctx.body.querySelector("#cdFrom").value, w / 2, h * 0.82);
      };
      ["cdSize","cdFrame","cdFont","cdBw","cdTitle","cdSub","cdMsg","cdFrom","cdCol","cdBg"].forEach((k) => {
        const el = ctx.body.querySelector("#" + k);
        if (el) { el.addEventListener("input", drawCard); el.addEventListener("change", drawCard); }
      });
      drawCard();
      ctx.body.querySelector("#cdJpg").addEventListener("click", async () => {
        downloadBlob(await new Promise((r) => c.toBlob(r, "image/jpeg", 0.94)), "pdffox-card.jpg");
      });
      ctx.body.querySelector("#cdBtn").addEventListener("click", async () => {
        const { PDFDocument } = ensurePdfLib();
        const doc = await PDFDocument.create();
        const pg = doc.addPage([c.width, c.height]);
        const emb = await doc.embedJpg(new Uint8Array(await (await new Promise((r) => c.toBlob(r, "image/jpeg", 0.94))).arrayBuffer()));
        pg.drawImage(emb, { x: 0, y: 0, width: c.width, height: c.height });
        downloadBytes(await doc.save(), "pdffox-card.pdf");
      });
      return;
    }

    if (id === "validate-e-invoice" || id === "xml-to-pdf") {
      ctx.body.innerHTML = `
        <div class="field-group"><label>XML E-Invoice Content</label><textarea id="xmArea" class="ctrl-textarea" rows="8" placeholder="Upload or paste XML invoice here..."></textarea></div>
        ${paperStyleControlsHtml("xm", { style: "boxed", color: "#2563eb", headerFill: "#dbeafe", spacing: 18, headerBox: true, showSign: id === "xml-to-pdf" })}
        <div id="xmOut" class="studio-status" style="margin-top:8px"></div>
        <div id="xmReportBox" style="margin-top:8px"></div>
        <div class="studio-footer">
          <div></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${id === "validate-e-invoice" ? `<button type="button" class="btn-secondary" id="xmRepPdf" style="display:none">Download Boxed Report PDF</button>` : ""}
            <button type="button" class="btn-primary-green" id="xmBtn">${id === "xml-to-pdf" ? "⚙️ Create Invoice PDF" : "✓ Validate XML"}</button>
          </div>
        </div>`;
      bindPaperStyleSwatches(ctx.body);
      const area = ctx.body.querySelector("#xmArea");
      const out = ctx.body.querySelector("#xmOut");
      const repBox = ctx.body.querySelector("#xmReportBox");
      const repPdfBtn = ctx.body.querySelector("#xmRepPdf");
      let lastReportRows = [];
      wireFilePicker(tool, ctx, async (files) => { if (files[0]) area.value = await files[0].text(); });

      async function renderXmlStylePdf(title, rowsList, filename) {
        const { PDFDocument, StandardFonts, rgb } = ensurePdfLib();
        const doc = await PDFDocument.create();
        const fReg = await doc.embedFont(StandardFonts.Helvetica);
        const fBold = await doc.embedFont(StandardFonts.HelveticaBold);
        const opts = readPaperStyle(ctx.body, "xm");
        const pgSize = PAGE_SIZES[opts.pageSize] || PAGE_SIZES.A4;
        const sanitize = (str) => String(str || "").replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
        let pageIdx = 0;
        let pg = doc.addPage(pgSize);
        let box = drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, pageIdx, 0, sanitize);
        let y = box.contentTop;
        rowsList.forEach((raw) => {
          wrapLines(sanitize(raw), Math.max(24, Math.floor(box.contentWidth / (opts.fontSize * 0.54)))).forEach((ln) => {
            if (y < box.contentBottom) {
              pageIdx++;
              pg = doc.addPage(pgSize);
              box = drawPaperPageStyle(pg, opts, rgb, title, fBold, fReg, pageIdx, 0, sanitize);
              y = box.contentTop;
            }
            const isHdr = ln.startsWith("LINE ITEMS:") || ln.startsWith("Total:") || ln.startsWith("STATUS:");
            pg.drawText(ln, { x: box.contentLeft, y, size: opts.fontSize, font: isHdr ? fBold : fReg, color: isHdr ? box.borderRgb : box.textRgb });
            y -= opts.spacing;
          });
        });
        downloadBytes(await doc.save({ useObjectStreams: true }), filename);
      }

      if (repPdfBtn) {
        repPdfBtn.addEventListener("click", () => renderXmlStylePdf("E-INVOICE VALIDATION REPORT", lastReportRows, "einvoice-validation-report.pdf"));
      }

      ctx.body.querySelector("#xmBtn").addEventListener("click", async () => {
        const xmlDoc = new DOMParser().parseFromString(area.value, "application/xml");
        const err = xmlDoc.querySelector("parsererror");
        if (err) { setStatus(out, "Invalid XML syntax!", "error"); if (repBox) repBox.innerHTML = ""; if (repPdfBtn) repPdfBtn.style.display = "none"; return; }
        if (id === "validate-e-invoice") {
          const core = ["InvoiceNumber", "IssueDate", "Seller", "Buyer", "Subtotal", "TaxAmount", "Total"];
          const rowsHtml = core.map((tag) => {
            const val = (xmlDoc.querySelector(tag)?.textContent || "").trim();
            return `<tr><td><strong>${esc(tag)}</strong></td><td>${val ? "✅ PASS" : "⚠️ MISSING"}</td><td>${esc(val || "—")}</td></tr>`;
          }).join("");
          lastReportRows = core.map((tag) => {
            const val = (xmlDoc.querySelector(tag)?.textContent || "").trim();
            return `${tag}: ${val ? "PASS (" + val + ")" : "MISSING"}`;
          });
          const missing = core.filter((tag) => !(xmlDoc.querySelector(tag)?.textContent || "").trim());
          repBox.innerHTML = `<table class="invoice-table"><thead><tr><th>Field</th><th>Status</th><th>Value</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
          if (repPdfBtn) repPdfBtn.style.display = "inline-flex";
          setStatus(out, missing.length ? `Valid XML, missing fields: ${missing.join(", ")}` : "Valid E-Invoice XML — all core tags present!", "success");
          return;
        }
        const getVal = (tag) => (xmlDoc.querySelector(tag)?.textContent || "").trim();
        const invLines = [];
        xmlDoc.querySelectorAll("Line, InvoiceLine, Item").forEach((node) => {
          const desc = (node.querySelector("Description, Name")?.textContent || "").trim();
          const qty = (node.querySelector("Qty, Quantity, InvoicedQuantity")?.textContent || "").trim();
          const rate = (node.querySelector("Rate, Price, PriceAmount")?.textContent || "").trim();
          const amt = (node.querySelector("Amount, LineExtensionAmount")?.textContent || "").trim();
          if (desc || qty || amt) invLines.push(`${desc || "Item"}  |  Qty: ${qty || "-"}  |  Rate: ${rate || "-"}  |  Amount: ${amt || "-"}`);
        });
        const summary = [
          getVal("InvoiceNumber, ID") ? `Invoice #: ${getVal("InvoiceNumber, ID")}` : "",
          getVal("IssueDate, Date") ? `Date: ${getVal("IssueDate, Date")}` : "",
          getVal("Seller") ? `Seller: ${getVal("Seller")}` : "",
          getVal("SellerTaxID") ? `Tax ID: ${getVal("SellerTaxID")}` : "",
          getVal("Buyer") ? `Buyer: ${getVal("Buyer")}` : "",
          getVal("Currency") ? `Currency: ${getVal("Currency")}` : "",
          getVal("Subtotal") ? `Subtotal: ${getVal("Subtotal")}` : "",
          getVal("TaxAmount") ? `Tax: ${getVal("TaxAmount")}` : "",
          getVal("Total") ? `Total: ${getVal("Total")}` : ""
        ].filter(Boolean);
        const bodyRows = summary.length
          ? summary.concat(invLines.length ? ["", "LINE ITEMS:", ...invLines] : [])
          : wrapLines(area.value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), 80);
        await renderXmlStylePdf("XML E-INVOICE", bodyRows, "xml-invoice.pdf");
        setStatus(out, "XML invoice converted to PDF!", "success");
      });
      return;
    }

    // pdf-overlay / pages-per-sheet / halve-pdf-pages
    const extraOpt = id === "pages-per-sheet"
      ? `<div class="form-grid"><div class="field-group"><label>Pages per Sheet</label><select id="ppsCount" class="ctrl-select"><option value="2">2 Pages / Sheet</option><option value="4" selected>4 Pages / Sheet</option><option value="6">6 Pages / Sheet</option></select></div></div>`
      : id === "pdf-overlay"
      ? `<div class="form-grid"><div class="field-group"><label>Overlay Opacity</label><input id="ovOp" type="range" min="0.1" max="1" step="0.05" value="0.85" /></div></div>`
      : "";
    ctx.body.innerHTML = `${extraOpt}${livePreviewMarkup("exPrev", id === "pdf-overlay" ? "Upload 2 PDFs (1st = base, 2nd = overlay)." : "Upload PDF file(s) above to preview page 1.")}<div class="studio-footer"><div class="studio-status" id="ex2Status">Ready.</div><button type="button" class="btn-primary-green" id="ex2Btn">⚙️ Create PDF</button></div>`;
    let files = [];
    const st = ctx.body.querySelector("#ex2Status");
    wireFilePicker(tool, ctx, (fl) => { files = fl; updatePdfLivePreview("exPrev", ctx, fl[0] || null); });
    ctx.body.querySelector("#ex2Btn").addEventListener("click", async () => {
      if (!files.length) { setStatus(st, "Upload a PDF first.", "error"); return; }
      if (id === "pdf-overlay" && files.length < 2) { setStatus(st, "Please upload 2 PDFs (base PDF + overlay PDF).", "error"); return; }
      try {
        setStatus(st, "Processing PDF...");
        const { PDFDocument } = ensurePdfLib();
        const src = await PDFDocument.load(await readBytes(files[0]), { ignoreEncryption: true });
        const dst = await PDFDocument.create();
        if (id === "pdf-overlay") {
          // Render overlay page 1 to a transparent PNG (white background knocked out) so opacity actually works!
          const op = Math.max(0.05, Math.min(1, Number(ctx.body.querySelector("#ovOp")?.value) || 0.85));
          const ovJs = await openPdfJs(await readBytes(files[1]));
          const ovC = document.createElement("canvas");
          await renderPdfPage(ovJs, 1, 2.5, ovC);
          const ovCtx = ovC.getContext("2d");
          const idata = ovCtx.getImageData(0, 0, ovC.width, ovC.height);
          const d = idata.data;
          for (let p = 0; p < d.length; p += 4) {
            if (d[p] > 244 && d[p + 1] > 244 && d[p + 2] > 244) d[p + 3] = 0;
          }
          ovCtx.putImageData(idata, 0, 0);
          const ovPng = await dst.embedPng(ovC.toDataURL("image/png"));
          const baseE = await dst.embedPdf(src, src.getPageIndices());
          baseE.forEach((bp) => {
            const pg = dst.addPage([bp.width, bp.height]);
            pg.drawPage(bp, { x: 0, y: 0, width: bp.width, height: bp.height });
            pg.drawImage(ovPng, { x: 0, y: 0, width: bp.width, height: bp.height, opacity: op });
          });
        } else if (id === "halve-pdf-pages") {
          const emb = await dst.embedPdf(src, src.getPageIndices());
          emb.forEach((ep) => {
            const hw = ep.width / 2;
            const p1 = dst.addPage([hw, ep.height]);
            p1.drawPage(ep, { x: 0, y: 0, width: ep.width, height: ep.height });
            const p2 = dst.addPage([hw, ep.height]);
            p2.drawPage(ep, { x: -hw, y: 0, width: ep.width, height: ep.height });
          });
        } else {
          const n = Number(ctx.body.querySelector("#ppsCount")?.value) || 4;
          const cols = 2;
          const rows = Math.ceil(n / cols);
          const emb = await dst.embedPdf(src, src.getPageIndices());
          const [pw, ph] = n === 2 ? [841.89, 595.28] : PAGE_SIZES.A4;
          for (let i = 0; i < emb.length; i += n) {
            const pg = dst.addPage([pw, ph]);
            const cw = (pw - 8 * (cols + 1)) / cols;
            const ch = (ph - 8 * (rows + 1)) / rows;
            for (let k = 0; k < n && i + k < emb.length; k++) {
              const ep = emb[i + k];
              const sc = Math.min(cw / ep.width, ch / ep.height);
              const x = 8 + (k % cols) * (cw + 8) + (cw - ep.width * sc) / 2;
              const y = ph - 8 - (Math.floor(k / cols) + 1) * ch - Math.floor(k / cols) * 8 + (ch - ep.height * sc) / 2;
              pg.drawPage(ep, { x, y, width: ep.width * sc, height: ep.height * sc });
            }
          }
        }
        downloadBytes(await dst.save(), `${baseName(files[0].name)}-${id}.pdf`);
        setStatus(st, "Done! Click Download below.", "success");
      } catch (err) {
        setStatus(st, err.message || "Failed to process PDF.", "error");
      }
    });
  }

  /* ---- Router Dispatch ---- */
  window.PDFFOX_STUDIOS = {
    mount(tool, ctx) {
      const id = tool.id;
      if (id === "edit-pdf" || id === "annotate-pdf") return mountEditPdf(tool, ctx);
      if (id === "crop-pdf") return mountCropPdf(tool, ctx);
      if (id === "resize-pdf-pages") return mountResizePdf(tool, ctx);
      if (id === "edit-pdf-metadata") return mountMetadataPdf(tool, ctx);
      if (id === "insert-blank-page") return mountInsertBlankPage(tool, ctx);
      if (id === "flatten-pdf") return mountFlattenPdf(tool, ctx);
      if (id === "pdf-forms") return mountFillForms(tool, ctx);
      if (id === "duplicate-pdf-pages") return mountDuplicatePdf(tool, ctx);
      if (id === "reverse-pdf-order") return mountReversePdf(tool, ctx);
      if (id === "create-booklet") return mountBookletPdf(tool, ctx);
      if (id === "alternate-mix-pdfs") return mountAlternateMix(tool, ctx);
      if (id === "grayscale-pdf") return mountGrayscalePdf(tool, ctx);
      if (id === "invert-pdf-colors") return mountInvertColorsPdf(tool, ctx);
      if (id === "repair-pdf") return mountRepairPdf(tool, ctx);
      if (id === "merge-pdf") return mountMerge(tool, ctx);
      if (id === "split-pdf" || id === "split-every-page") return mountSplit(tool, ctx);
      if (["remove-pdf-pages", "extract-pdf-pages", "rearrange-pdf-pages", "organize-pdf", "assemble-pdf"].includes(id)) return mountPageOrganizer(tool, ctx);
      if (["add-watermark", "add-page-numbers", "add-header-footer"].includes(id)) return mountOverlayTextTool(tool, ctx);
      if (["compress-pdf", "web-optimize-pdf", "protect-pdf"].includes(id)) return mountRasterPdf(tool, ctx);
      if (id === "sign-pdf") return mountSignPdf(tool, ctx);
      if (id === "redact-pdf") return mountRedact(tool, ctx);
      if (["create-invoice", "create-invoice-simple", "create-e-invoice"].includes(id)) return mountInvoice(tool, ctx);
      if (["create-pdf", "write-pdf", "txt-to-pdf", "markdown-to-pdf", "html-to-pdf", "csv-to-pdf", "json-to-pdf", "rtf-to-pdf", "eml-to-pdf", "notebook-paper-pdf"].includes(id)) return mountDocCreator(tool, ctx);
      if (id === "qr-code-pdf") return mountQrPdf(tool, ctx);
      if (["images-to-pdf", "jpg-to-pdf", "png-to-pdf", "webp-to-pdf", "svg-to-pdf", "scan-to-pdf"].includes(id)) return mountImagesToPdf(tool, ctx);
      if (["pdf-to-jpg", "pdf-to-png", "pdf-to-images-zip", "pdf-snapshot", "extract-pdf-images"].includes(id)) return mountPdfToImages(tool, ctx);
      if (id === "ai-summarizer") return mountPdfSummarizer(tool, ctx);
      if (id === "translate-pdf") return mountTranslatePdf(tool, ctx);
      if (id === "pdf-to-word") return mountPdfToWord(tool, ctx);
      if (id === "pdf-to-excel") return mountPdfToExcel(tool, ctx);
      if (id === "pdf-to-ppt") return mountPdfToPpt(tool, ctx);
      if (id === "pdf-ocr") return mountPdfOcr(tool, ctx);
      if (id === "word-to-pdf") return mountWordToPdf(tool, ctx);
      if (id === "excel-to-pdf") return mountExcelToPdf(tool, ctx);
      if (["pdf-info", "compare-pdfs", "unlock-pdf"].includes(id)) return mountInfoCompare(tool, ctx);
      if (["compress-image-kb", "image-resizer", "image-to-webp", "png-to-jpg", "rotate-flip-image"].includes(id)) return mountImageTool(tool, ctx);
      if (id === "exam-signature-resizer") return mountExamSignature(tool, ctx);
      if (id === "passport-photo-maker") return mountPassportStudio(tool, ctx);
      if (["pdf-overlay", "pages-per-sheet", "halve-pdf-pages", "search-pdf", "view-pdf", "print-pdf", "photo-collage", "create-card", "xml-to-pdf", "validate-e-invoice"].includes(id)) return mountExtraTool(tool, ctx);
      return mountSimplePdfOp(tool, ctx);
    }
  };
})();
