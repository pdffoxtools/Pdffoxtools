/* PDFFoxTools — Detailed Per-Tool User Manuals, Tips, Features, Troubleshooting & FAQs
 * Helps users understand every tool clearly and provides substantial, helpful documentation
 * on every tool page for great UX and AdSense content-quality compliance.
 */
(function () {
  "use strict";

  const CATEGORY_GUIDES = {
    "edit-annotate": {
      useCases: [
        "Updating scanned applications, certificates, or office forms without installing heavy desktop software.",
        "Adding watermarks, headers, footers, page numbers, or company branding before sharing documents externally.",
        "Trimming uneven scanned margins, resizing mixed-size pages to A4/Letter, and polishing metadata before submission."
      ],
      features: [
        "Real-time visual preview inside the browser workspace before creating the final PDF.",
        "Lossless vector handling wherever possible so text stays sharp when zoomed or printed.",
        "Direct support for standard paper sizes (A4, Letter, Legal, A5, Custom mm/in/pt).",
        "Works smoothly on desktop mice, trackpads, and mobile touchscreens without plugins.",
        "Zero watermarks added by PDFFoxTools and zero account registration required."
      ],
      tips: [
        "Always review every edited page in the preview before downloading and keep a backup of your original PDF.",
        "For official government or bank submissions, double-check required page size (usually A4) and orientation.",
        "If a PDF has fillable form fields you want to lock permanently, flatten it after filling so values stay visible everywhere.",
        "For large multi-hundred-page documents on mobile phones, allow a few seconds while pages render locally in memory."
      ],
      troubleshoot: [
        { q: "Changes look shifted on rotated pages?", a: "PDFFoxTools automatically aligns visual coordinates for 0°, 90°, 180°, and 270° page rotations. Always verify using the Live Preview toggle before clicking Create." },
        { q: "Why didn't a password-protected PDF open?", a: "Use Unlock PDF first with your known password, then open the unlocked copy inside this editor." },
        { q: "My edited PDF is slightly larger than the original?", a: "Embedded overlays, images, or rasterized layers can increase size. Run Compress PDF afterwards if a portal enforces a strict KB/MB limit." }
      ]
    },
    "organize": {
      useCases: [
        "Combining separate chapters, receipts, or ID scans into one clean PDF packet for email or job portals.",
        "Splitting a bulky PDF into individual single-page files, extracting specific pages, or removing blank/duplicate pages.",
        "Interleaving front-and-back duplex scans, reversing upside-down stacks, or imposing printable saddle-stitch booklets."
      ],
      features: [
        "Visual page thumbnail grid with instant live order and split previews.",
        "100% lossless vector page copying — original text sharpness, fonts, and links stay untouched.",
        "Drag-and-drop page reordering plus quick arrow buttons for precise mobile control.",
        "Bulk shortcuts including Select Odd/Even, Reverse Order, Rotate All, Duplicate, and Undo.",
        "Multi-file ZIP output when splitting or extracting pages as separate standalone PDFs."
      ],
      tips: [
        "Use the Zoom slider or magnifying glass icon on thumbnail cards to verify small page numbers before deleting pages.",
        "For duplex scanners that capture back pages upside down or in reverse order, Alternate & Mix PDFs includes one-click Reverse B and rotation.",
        "When printing a Saddle-Stitch booklet, select 'Flip on Short Edge' in your printer settings and test 1 sheet first.",
        "Type comma-separated ranges like 1-3, 5, 8-10 for fast selection on long documents."
      ],
      troubleshoot: [
        { q: "Can I merge PDFs with different page sizes?", a: "Yes. Every page keeps its own original dimensions and rotation. If you want uniform pages afterwards, run Resize PDF pages." },
        { q: "Why is ZIP download used for splitting multiple files?", a: "Browsers block websites from triggering dozens of automatic individual downloads at once, so bundling them inside a clean ZIP ensures every file saves reliably." },
        { q: "I accidentally deleted or moved a page!", a: "Click the Undo button inside the organizer toolbar to immediately revert your last step without re-uploading the PDF." }
      ]
    },
    "optimize-compress": {
      useCases: [
        "Shrinking oversized PDFs to meet strict email attachment caps or online exam/government portal upload limits.",
        "Converting color PDFs to crisp grayscale, pure black-and-white, or ink-saver tone to reduce home printer toner cost.",
        "Switching bright white documents to eye-friendly dark, sepia, amber, or blueprint themes for night reading."
      ],
      features: [
        "Live interactive previews — including Before/After split compare sliders on Grayscale & Invert tools.",
        "Selectable resolution (DPI) and JPEG quality controls so you balance clarity against file size.",
        "Smart structural rebuilding and visual recovery diagnostics inside Repair PDF.",
        "100% local processing with zero file uploads to third-party compression servers."
      ],
      tips: [
        "For sharp text-heavy PDFs, prefer Smart Vector-Safe compression first so text remains crisp and searchable.",
        "For photo-heavy or scanned PDFs, 150 DPI at 75–85% quality usually gives the best size-to-clarity ratio.",
        "Use Ink-Saver or Standard Grayscale before printing study notes or draft invoices to save color ink.",
        "Always check readability of small fine print after heavy compression before sending official documents."
      ],
      troubleshoot: [
        { q: "Why did my already-small text PDF not shrink much?", a: "Clean vector text PDFs are already tightly compressed internally. Converting pages to low-DPI raster images can shrink scanned PDFs dramatically, whereas vector PDFs stay smallest without rasterizing." },
        { q: "Will grayscale or color-inverted PDFs stay text-selectable?", a: "Visual pixel filters (grayscale, threshold B&W, color themes) rasterize pages to preserve exact appearance across every PDF viewer and printer." },
        { q: "A damaged PDF won't open in standard mode?", a: "Open Repair PDF and let it automatically fall back to Visual Recovery mode to rescue readable pages." }
      ]
    },
    "create-invoice": {
      useCases: [
        "Generating clean GST/Tax invoices, simple estimates, receipts, and structured e-invoices without paid billing software.",
        "Converting notes, Markdown drafts, HTML layouts, CSV spreadsheets, JSON data, and printable grid/lined paper straight to PDF.",
        "Designing quick greeting cards, photo collages, and embedding scannable QR codes onto PDF flyers or bills."
      ],
      features: [
        "Multiple visual paper styles including Paper Line Box, Ruled GST Bill, and Clean Minimal layouts.",
        "Live document preview so you verify totals, spacing, and alignment before generating the final PDF.",
        "Built-in browser generation — invoices containing client names, GST numbers, and totals never leave your device.",
        "Support for clean A4/Letter sizing, automatic pagination, and instant PDF/image export."
      ],
      tips: [
        "Double-check invoice numbers, issue dates, GSTIN/tax IDs, and currency symbols before sending bills to clients.",
        "Keep a copy of your exported XML e-invoice file if your accounting workflow requires structured validation.",
        "Use 'Actual Size (100%)' in your printer dialog when printing notebook paper, collages, or cards to preserve accurate margins."
      ],
      troubleshoot: [
        { q: "Can I add Hindi or special symbols inside invoices/notes?", a: "Standard PDF fonts cover Latin/ASCII characters; Unicode/Devanagari creators automatically use high-resolution Canvas rendering so characters appear cleanly without missing boxes." },
        { q: "Totals not matching expectations?", a: "Verify quantity, unit rate, discount, and tax % fields — the preview updates live before you generate the PDF." }
      ]
    },
    "security": {
      useCases: [
        "Signing agreements, consent forms, and office letters electronically using a drawn, typed, or uploaded signature.",
        "Permanently blacking out sensitive numbers (ID numbers, bank details, addresses) before sharing public copies.",
        "Inspecting PDF properties, comparing two revisions side-by-side, viewing PDFs cleanly, and searching keywords locally."
      ],
      features: [
        "Permanent pixel-flattening inside Redact PDF so hidden text underneath cannot be copied or selected.",
        "Multi-method signing: draw with mouse/touch, type stylish signatures, or upload a transparent PNG signature.",
        "Side-by-side visual document comparison and keyword snippet search with zero server exposure."
      ],
      tips: [
        "Always inspect redacted PDFs by zooming in and trying to select the blacked-out area to confirm complete removal.",
        "Use Unlock PDF only on documents you legally own or have permission to open with the known password.",
        "Seal & flatten sensitive finalized agreements so casual viewers cannot easily shift stamps or edit form inputs."
      ],
      troubleshoot: [
        { q: "Is Protect & seal PDF the same as AES password encryption?", a: "Browser-side Protect & seal flattens pages to read-only images with an optional protective seal so casual editing is blocked. For strong AES password locking, use a desktop tool like Adobe Acrobat or LibreOffice." },
        { q: "Why does Unlock PDF ask for a password?", a: "PDFFoxTools unlocks PDFs legally using the password you already know — it does not crack or bypass unknown passwords." }
      ]
    },
    "convert-to-pdf": {
      useCases: [
        "Turning mobile photos of receipts, IDs, bills, and handwritten notes into a neat, shareable multi-page PDF.",
        "Converting JPG, PNG, WebP, SVG vector graphics, RTF text documents, and saved EML emails directly into printable PDFs.",
        "Enhancing skewed or dim document photos with scanner-style contrast/B&W filters inside Scan to PDF."
      ],
      features: [
        "Drag-and-drop multiple images and arrange them cleanly in your preferred page order.",
        "Automatic sizing to fit A4, Letter, or original image dimensions without awkward distortion.",
        "Instant browser-side conversion with zero upload wait times — ideal for personal ID proofs and receipts."
      ],
      tips: [
        "Take document photos straight-on in good daylight against a dark table so text stays sharp and evenly lit.",
        "For high-resolution camera photos, use Compress PDF afterwards if an application portal enforces a small file limit.",
        "SVG vector graphics render cleanly onto crisp PDF pages for logos, diagrams, and print flyers."
      ],
      troubleshoot: [
        { q: "One of my images came out sideways?", a: "Run Rotate & flip image first or rotate the page inside Organize PDF afterwards." },
        { q: "Why didn't an RTF or EML file show embedded attachments?", a: "Browser conversion cleanly extracts readable message headers/body text into a printable PDF without executing unsafe embedded attachments." }
      ]
    },
    "convert-from-pdf": {
      useCases: [
        "Exporting PDF slides, certificates, or brochures as crisp JPG/PNG images (individually or bundled inside a ZIP).",
        "Extracting embedded digital text into real editable Word (.docx), Excel (.xlsx/.csv), PowerPoint speaker notes (.pptx), or plain TXT files.",
        "Generating quick local extractive summaries, key facts, keywords, and preparing text for Google Translate."
      ],
      features: [
        "Adjustable rendering resolution so image exports stay crisp on phones, slides, and printers.",
        "Local-only extraction — private bank statements, reports, and contracts never touch external servers.",
        "Smart scanned-PDF detection with optional on-device Tesseract OCR inside Summarizer & Translate PDF."
      ],
      tips: [
        "Choose PNG for sharp diagrams/text screenshots and JPG for smaller photo-heavy exports.",
        "Digital PDFs extract cleanly; if a PDF contains scanned photos without text, use the built-in Run Local OCR banner where available.",
        "For complex multi-column tables converted to CSV, quickly review column alignment inside Excel or Google Sheets."
      ],
      troubleshoot: [
        { q: "Why did text extraction come back empty?", a: "That PDF is likely image-only (scanned or exported as pictures). Try PDF to JPG/PNG, or use the Run Local OCR button inside PDF Summarizer / Translate PDF." },
        { q: "Does PDF Summarizer send my PDF to an AI server?", a: "No. Everything runs 100% locally in your browser using frequency/structure ranking with zero API keys and zero uploads." }
      ]
    },
    "images": {
      useCases: [
        "Meeting exact KB limits (e.g., 20 KB, 50 KB, 100 KB) required by government, bank, university, and job portals.",
        "Resizing photos to exact pixel dimensions with optional aspect ratio lock for websites, profiles, and thumbnails.",
        "Converting heavy PNGs to lightweight WebP or JPG with custom background fill, and rotating/flipping photos quickly."
      ],
      features: [
        "Live visual canvas preview with instant pixel dimension and file-size readout.",
        "Exact KB target compression loop that balances clarity against your maximum allowed size.",
        "Full transparency preservation when exporting PNG/WebP, or custom background color for PNG to JPG."
      ],
      tips: [
        "Use WebP for websites when smaller file size and sharp quality matter most; use JPG for older exam/government portals.",
        "Keep 'Lock Aspect Ratio' enabled when resizing portraits so faces never look stretched or squished.",
        "If compressing a large 4000px photo down to 20 KB, set a sensible max width (e.g., 600–800px) so the image stays clear."
      ],
      troubleshoot: [
        { q: "Image looks blurry after hitting 20 KB?", a: "Reduce pixel dimensions slightly before lowering quality — a sharp 400×500px photo looks much cleaner at 20 KB than a heavily compressed 3000px image." },
        { q: "Transparent background turned black in JPG?", a: "JPG does not support transparency. Use PNG to JPG and choose White (or any preferred color) as the background fill." }
      ]
    },
    "passport-studio": {
      useCases: [
        "Creating studio-ready passport, visa, PAN card, and stamp-size photo print sheets (4×6, 5×7, A4) right at home.",
        "Resizing, cropping, brightening, and compressing handwritten signatures to exact pixel and KB rules for SSC, UPSC, IBPS, NEET, JEE, and Railway forms.",
        "Saving money at photo labs while keeping sensitive personal ID photos completely private on your own device."
      ],
      features: [
        "Country & official exam presets including India/UK/Schengen (35×45 mm), US (2×2 in), Canada, PAN, SSC, UPSC, IBPS, NEET, and Railway.",
        "Automatic dual-orientation grid solver ensuring maximum crisp photos fit cleanly onto 4×6 or A4 sheets.",
        "Direct drag/zoom framing, background color swatches, optional Name & Date stamp, cut guides, and green size/KB compliance badges."
      ],
      tips: [
        "Take front-facing photos in bright even daylight against a plain white or light wall with no harsh shadows.",
        "When printing passport sheets at a shop or home printer, choose 'Actual Size / 100% Scale' (disable 'Fit to Page') so mm dimensions remain accurate.",
        "Always cross-check the latest official notification on the exam or visa portal for exact pixel, KB, background, and date-stamp requirements."
      ],
      troubleshoot: [
        { q: "Why didn't auto-fit pack as many copies on 4×6?", a: "Choose standard 35×45 mm (fits 8 copies cleanly on 4×6 in landscape). Larger presets like 50×70 mm naturally fit fewer copies per sheet." },
        { q: "Exam portal rejects signature KB size?", a: "Check the live green PASS badge below the preview. Use JPG format and enable 'Clean White Paper & Sharp Ink' to keep strokes crisp inside 10–20 KB." }
      ]
    }
  };

  /* Specific rich guides for flagship & newly upgraded tools */
  const TOOL_SPECIFIC = {
    "merge-pdf": {
      intro: "Merge PDF lets you combine two or more separate PDF files—such as invoices, scanned ID proofs, academic certificates, contracts, or project chapters—into one tidy, sequential document right inside your web browser.",
      steps: [
        "Click the orange Choose files button (or drag and drop multiple PDFs into the dashed blue area).",
        "Use the ↑ and ↓ arrow buttons beside each filename to arrange documents in your exact reading order.",
        "Preview page 1 below to confirm the right files are loaded, and click × beside any file you want to remove.",
        "Click Merge PDFs to combine every page losslessly with zero quality drop.",
        "Review the filename and size in the green result panel, then click Download (or Print / Share / Google Drive)."
      ]
    },
    "split-pdf": {
      intro: "Split PDF helps you break a large PDF document into smaller, focused files without losing vector sharpness. Extract specific ranges, click visual cut markers between pages, split every N pages, or burst every single page into a ZIP.",
      steps: [
        "Upload your PDF and wait a moment while crisp page thumbnails load locally.",
        "Choose a Split Mode: Extract Selected Range, Split at Cut Points, Split Every N Pages, or Split Every Single Page.",
        "Click page thumbnails to include/skip, click the scissors (✂) button to place visual split lines, or rotate sideways pages.",
        "Check the color-coded Part summary bar above the grid to confirm how many output PDFs will be created.",
        "Click Split PDF / Split & Export ZIP, then save your finished file(s) from the green result panel."
      ]
    },
    "split-every-page": {
      intro: "Split Every Page bursts a multi-page PDF into standalone single-page PDF files—perfect for separating individual salary slips, fee receipts, invoices, or student mark sheets—while letting you skip unwanted pages and customize filenames with zero-padded numbering (01, 02, 03).",
      steps: [
        "Upload your multi-page PDF to display every page thumbnail clearly.",
        "Set your custom filename prefix (e.g., invoice-page) and toggle 01, 02… zero-padding for tidy file sorting.",
        "Click any thumbnail you want to skip or use ↺ / ↻ to fix rotated pages before splitting.",
        "Need just one page? Click the ⬇ button directly under that card for an instant single-page PDF.",
        "Click Split & Export ZIP to bundle every selected page cleanly into one downloadable archive."
      ]
    },
    "compress-pdf": {
      intro: "Compress PDF shrinks oversized PDF documents directly inside your browser so they attach easily to emails and pass strict upload limits on job, college, and government portals. Choose lossless optimization for crisp text PDFs or adjustable DPI/quality for heavy scanned files.",
      steps: [
        "Select your PDF file above and inspect its original file size.",
        "Choose a preset: Smart Vector-Safe (best for sharp office/text PDFs), High-Quality Balanced, Print Quality, Compact Size, or Custom.",
        "Optionally switch Color Mode to Grayscale or enter a Target Max Size in KB.",
        "Check the live page preview to verify readability stays crisp.",
        "Click Compress PDF, compare the new file size inside the green result panel, and click Download."
      ]
    },
    "crop-pdf": {
      intro: "Crop PDF lets you visually trim unwanted white borders, scanner shadows, headers, or margins from PDF pages using direct mouse or touch drag-and-drop. With 8 resize handles, rule-of-thirds guides, Auto-Trim White Margins, and Live Cropped Preview, you see the exact output before exporting.",
      steps: [
        "Upload your PDF to load Page 1 onto the interactive crop canvas.",
        "Drag the 8 square handles to resize, drag inside the box to reposition, or drag outside to draw a brand-new crop box—or click ✨ Auto-Trim White Margins.",
        "Fine-tune exact Top, Bottom, Left, and Right values in mm, pt, inch, or %, or pick presets like 12mm Margin, Left Half, 1:1 Square, or A4 Ratio.",
        "Click 👁 Live Cropped Preview to verify the exact trimmed result across pages using Prev/Next.",
        "Choose Apply Scope (All, Current Page Only, Odd, Even, or Range) and Crop Method (Lossless or Hard Crop), then click Create Cropped PDF."
      ]
    },
    "resize-pdf-pages": {
      intro: "Resize PDF Pages standardizes mixed-size or awkwardly scaled PDF documents into clean A4, A3, A5, B5, Letter, Legal, Tabloid, 4×6 Photo, or custom dimensions—with a live sheet preview showing margins, scaling percentage, orientation, and background color.",
      steps: [
        "Upload your PDF to display its current page dimensions and live sheet preview.",
        "Select a target preset size (or choose Custom and enter width/height in mm, in, or pt).",
        "Set Orientation (Auto Match Original, Portrait, or Landscape) and Content Scaling (Fit Inside, Fill Sheet, Stretch, or 100% Original).",
        "Adjust optional Margin/Padding and Background Color while watching the preview update live.",
        "Pick Apply Scope and click Create Resized PDF to export your standardized document."
      ]
    },
    "edit-pdf-metadata": {
      intro: "Edit PDF Metadata lets you inspect and update hidden PDF properties—Title, Author, Subject, Keywords, Creator, Producer, Created/Modified Dates, and Language—or scrub all personal metadata for privacy before sharing files publicly.",
      steps: [
        "Upload your PDF to view Page 1 alongside a live Document Properties comparison card.",
        "Edit any field (Title, Author, Subject, comma-separated Keywords, Dates, Language) and watch Edited tags and #keyword chips update live.",
        "Use Clear All Metadata (Privacy) to wipe identifying fields instantly, or Restore Original to revert.",
        "Click Set Modified Date = Now if you want to stamp today's date.",
        "Click Create Updated PDF and download your clean copy from the green result panel."
      ]
    },
    "insert-blank-page": {
      intro: "Insert Blank Page lets you add plain white, colored, ruled notebook, graph grid, or dot grid spacer pages at the start, end, before/after any page, or automatically between every page—ideal for handwritten notes, print dividers, and duplex layouts.",
      steps: [
        "Upload your PDF to preview all page thumbnails in order.",
        "Choose Where to Insert (After page #, Before page #, Start, End, or Between EVERY page) and click any page card to jump the insert point visually.",
        "Select how many blank pages to add (1–20), Paper Size, Orientation, Page Style (Plain, Ruled Lines, Graph Grid, Dot Grid), and Paper Color.",
        "Verify the green NEW # preview cards and updated total page count live.",
        "Click Create PDF with Blank Pages and download your finished PDF."
      ]
    },
    "pdf-forms": {
      intro: "Fill PDF Forms detects interactive AcroForm fields (text inputs, multiline boxes, checkboxes, dropdowns, radio groups, and lists) locally and shows a live PDF preview that updates as you type so you can complete applications safely offline.",
      steps: [
        "Upload a fillable PDF to scan its interactive fields and render Page 1.",
        "Use the search bar for long forms, fill text/checkbox/dropdown values, or click Fill Date Fields (Today) for quick entry.",
        "Watch the live preview update and check the filled counter badge (X / Y filled).",
        "Optionally check Flatten (lock answers) so completed entries become permanent and non-editable.",
        "Click Create Filled PDF and download your completed form securely."
      ]
    },
    "flatten-pdf": {
      intro: "Flatten PDF inspects interactive form fields and annotations, then locks your document so stamps, signatures, comments, and filled fields cannot be accidentally moved or edited in other PDF viewers.",
      steps: [
        "Upload your PDF to view the layer scanner (field count, annotation count, pages, and size).",
        "Choose Flatten Mode: Deep Flatten (rasterizes pages to lock everything permanently) or Forms Only (lossless vector text).",
        "For Deep Flatten, pick resolution (150/200/300 DPI), JPEG quality, and optional Black & White Grayscale preview.",
        "Navigate pages with Prev/Next to verify the live preview.",
        "Click Create Flattened PDF to download your locked document."
      ]
    },
    "duplicate-pdf-pages": {
      intro: "Duplicate PDF Pages creates extra copies of selected pages, every page, or repeats an entire document multiple times—great for printing multiple copies of flyers, challans, forms, or tickets on one combined PDF.",
      steps: [
        "Upload your PDF to view all original page thumbnails.",
        "Choose Duplicate Mode: Selected Pages, Every Page, or Repeat Whole Document.",
        "Set the number of extra copies (1–10) and placement order (Side-by-Side or Append at End).",
        "Click original cards (or type a page range) and verify the green COPY # preview cards live.",
        "Click Create Duplicated PDF to save your ready-to-print file."
      ]
    },
    "reverse-pdf-order": {
      intro: "Reverse PDF Order flips your PDF sequence visually—reverse the entire document, only a selected page range, within chunks/pairs, or only odd/even pages—with an optional 180° flip for upside-down duplex scans.",
      steps: [
        "Upload your PDF to compare the Original order and New Order live.",
        "Choose a Reverse Mode (All Pages, Selected Range, Chunks/Pairs, Odd Only, or Even Only).",
        "Optionally tick Also Rotate Reversed Pages 180° if your scanned stack was upside down.",
        "Check the numbered New # thumbnails to confirm exact reading sequence.",
        "Click Create Reversed PDF and download your file."
      ]
    },
    "alternate-mix-pdfs": {
      intro: "Alternate & Mix PDFs interleaves pages from two separate PDF files (such as front scans and back scans from a single-sided feeder scanner) with live color-coded A1/B1 preview, Reverse PDF B support, independent rotation, and uneven count handling.",
      steps: [
        "Upload PDF A (Front Scans) and PDF B (Back Scans) using the two color-coded upload slots or drop both files together.",
        "Tick Reverse PDF B if your back pages were scanned from last page to first.",
        "Pick an Interleave Pattern (A1/B1, B1/A1, or custom Take N from A / M from B) and uneven page handling (Append, Blank Spacer, or Stop).",
        "Rotate A or B if needed, or click Swap A ↔ B, while watching the live interleaved preview update.",
        "Click Create Mixed PDF to export your perfectly paired document."
      ]
    },
    "create-booklet": {
      intro: "Create Booklet imposes standard PDF pages into ready-to-print 2-up Saddle-Stitch booklets (4-1, 2-3 fold order), side-by-side spreads, or vertical flipbooks—complete with live Front & Back sheet previews, fold line, margins, gutter gap, RTL binding, and short-edge flip options.",
      steps: [
        "Upload your PDF to inspect Sheet 1 Front & Back inside the Live Spread Preview.",
        "Pick Imposition Layout (Saddle-Stitch Booklet, 2-Up Side-by-Side, or Vertical Flipbook) and Binding Edge (Left or Right/RTL).",
        "Choose Sheet Size (A4, A3, Letter, Legal), Output Sides Filter (Both, Front Only, or Back Only), Gutter, and Outer Margin.",
        "Toggle Dashed Fold Line, Thin Page Borders, or Flip Back Sides 180° to match your printer.",
        "Navigate sheets with Prev/Next to double-check alignment, then click Create Booklet PDF."
      ]
    },
    "grayscale-pdf": {
      intro: "PDF to Grayscale transforms colorful PDF documents into balanced grayscale, crisp pure black-and-white, high-contrast print, ink-saver light, sepia vintage, or soft newspaper gray—with an interactive Before/After split slider so you inspect clarity live.",
      steps: [
        "Upload your PDF to open the live Before (Color) / After (Grayscale) comparison canvas.",
        "Select a Grayscale Style (Standard, Pure B&W Threshold, High-Contrast, Ink-Saver Light, Warm Sepia, or Soft Gray).",
        "Fine-tune Brightness, Contrast, B&W Threshold, DPI, and JPEG Quality sliders.",
        "Drag the split slider under the preview and browse pages using Prev/Next.",
        "Click Create Grayscale PDF to save your ink-friendly file."
      ]
    },
    "invert-pdf-colors": {
      intro: "Invert PDF Colors transforms bright white PDFs into comfortable night-reading dark themes or creative duotone/blueprint color exports. Pick from 12 curated color presets, customize any background and text/ink color, or use Smart Luma mode to invert brightness while preserving natural photo hues.",
      steps: [
        "Upload your PDF to preview Page 1 inside the live Before/After split comparison canvas.",
        "Click any of the 12 color theme swatches (Classic Invert, Night Dark, Midnight Blue, Warm Amber, Forest Green, Sepia Kindle, Deep Purple, Blueprint, Solarized Dark, Ruby Dark, Smart Luma, or Custom Color).",
        "Optionally pick exact Background Color and Text/Ink Color using the color pickers.",
        "Adjust Hue Shift, Saturation, Brightness, Contrast, Effect Intensity, DPI, and Quality sliders.",
        "Drag the split compare slider to inspect sharpness, then click Create Color-Inverted PDF."
      ]
    },
    "repair-pdf": {
      intro: "Repair PDF runs a local health diagnostic on your document (header check, pdf-lib structure parse, pdf.js visual render, metadata, forms/annotations, and size) and rebuilds broken xref tables, streams, or unreadable pages cleanly inside your browser.",
      steps: [
        "Upload the problematic PDF to generate the live Diagnostic Health Report and Page 1 preview.",
        "Choose a Repair Strategy: Smart Rebuild (lossless xref repair), Deep Clean (rebuild + strip broken annotations), or Visual Recovery (rasterize badly damaged pages).",
        "Optionally keep Fix missing/corrupt metadata checked.",
        "Click Repair & Create PDF and follow the live step-by-step repair log.",
        "Download the recovered copy and verify all pages open smoothly."
      ]
    },
    "remove-pdf-pages": {
      intro: "Remove PDF Pages lets you delete unwanted, blank, cover, or confidential pages visually. Mark pages red by clicking or entering a range, inspect tiny details with the zoom modal, undo mistakes instantly, and preview the final output before downloading.",
      steps: [
        "Upload your PDF to render crisp thumbnails for every page.",
        "Click pages to mark them red (Remove) or use quick buttons (Odd, Even, Invert, Select All) or the Range input (e.g., 1, 3-5).",
        "Use the Zoom slider or magnifying glass icon (🔍) to inspect a page closely before removing it.",
        "Click 👁 Preview Final Output to verify only the pages you want remain.",
        "Click 🗑️ Create Cleaned PDF to save your trimmed document."
      ]
    },
    "extract-pdf-pages": {
      intro: "Extract PDF Pages pulls out only the exact pages you need into either one clean combined PDF or separate single-page PDFs inside a ZIP archive—ideal for sharing relevant chapters, receipts, or certificates without sending the whole file.",
      steps: [
        "Upload your PDF to load every page thumbnail.",
        "Click the pages you want to keep (highlighted blue with output numbers #1, #2…) or type a range like 1-3, 5.",
        "Choose Output Format: Single Combined PDF or Separate PDF per Page (ZIP).",
        "Toggle 👁 Preview Final Output to verify the exact extracted sequence.",
        "Click Extract Selected Pages and download your new file."
      ]
    },
    "rearrange-pdf-pages": {
      intro: "Rearrange PDF Pages gives you complete visual control over page sequence. Drag and drop thumbnails with your mouse (or use arrow buttons on mobile), apply quick sorts (Reverse, Odd First, Even First, Reset Order), rotate, duplicate, delete, or add blank pages.",
      steps: [
        "Upload your PDF to load draggable page cards.",
        "Drag and drop cards into your desired order, or use ◀ / ▶ buttons, Reverse, Odd First, or Even First presets.",
        "Rotate sideways pages (↻), duplicate (+), delete (×), or insert a + Blank Page.",
        "Use Undo (↶) anytime to step back, and verify the live New Order summary bar.",
        "Click Create Rearranged PDF to export your neatly ordered document."
      ]
    },
    "organize-pdf": {
      intro: "Organize PDF is an all-in-one visual PDF assembler. Combine pages from multiple PDFs right inside the studio (+ Add PDF), insert blank dividers, drag-and-drop reorder, rotate, duplicate, remove pages, zoom inspect, and undo mistakes effortlessly.",
      steps: [
        "Upload your main PDF to display every page card.",
        "Click + Add PDF to append pages from additional PDF files, or + Blank Page to add dividers.",
        "Drag and drop cards to arrange everything, rotate (↻), duplicate (+), delete (×), or use sorting shortcuts.",
        "Use the Zoom slider and 🔍 icon to verify details and Undo (↶) if needed.",
        "Click Create Organized PDF to download your finished combined document."
      ]
    },
    "exam-signature-resizer": {
      intro: "Exam Signature Resizer prepares crisp, portal-ready signatures for Indian competitive exams and official IDs—including SSC, UPSC, IBPS/SBI Bank, NEET/JEE, Railway (RRB), PAN Card, and Passport forms—with live green compliance checks for both pixel dimensions and KB size.",
      steps: [
        "Upload a clear daylight photo of your signature on plain white paper—or click ✍️ Draw Signature Here to sign directly on screen.",
        "Select your Exam / Form Preset (or pick Custom Width, Height, Min & Max KB).",
        "Click ✨ Auto-Crop White Border if needed, and pick Paper & Ink Cleanup (Clean White Paper, Pure B&W, Deep Blue Pen, or Original).",
        "Fine-tune Zoom, Rotate, Position, Ink Darkness, and Paper Brightness while watching the magnified preview.",
        "Confirm both green badges (✓ Size px and ✓ File KB) pass, then click Create Signature File."
      ]
    },
    "passport-photo-maker": {
      intro: "Passport Photo Maker creates studio-grade passport, visa, PAN card, and stamp-size photo sheets on 4×6, 5×7, or A4 paper right in your browser—with automatic dual-orientation grid fitting (8 crisp 35×45 mm photos fit perfectly on 4×6 in), background swatches, framing zoom/pan, Name & Date stamp, cut guides, and exact DPI/KB export.",
      steps: [
        "Upload a front-facing portrait photo taken in even lighting against a plain wall.",
        "Select your Country / ID size preset (India/UK/Schengen 35×45 mm, US 2×2 in, Canada, PAN, Stamp, Custom) and Print Sheet (4×6, 5×7, A4, or Single).",
        "Drag directly on the photo preview (or use zoom/rotate/pan sliders) to align face and shoulders cleanly.",
        "Adjust background color swatches, brightness/contrast, optional Name & Date stamp, border, and cut guides.",
        "Select 300 DPI for physical printing and export PNG, JPG, or Print PDF (print at 100% Actual Size)."
      ]
    },
    "ai-summarizer": {
      intro: "PDF Summarizer analyzes your document 100% locally inside your browser—zero uploads, zero accounts, zero API keys. It extracts an executive overview, evenly distributed key points from start to end, top keywords, structured dates/amounts/emails/phones, a page-by-page breakdown, searchable full text, and includes built-in local OCR for scanned PDFs.",
      steps: [
        "Upload any PDF document to scan every page locally in browser memory.",
        "If the PDF is image-only or scanned, click 🔍 Run Local OCR inside the yellow banner (supports English, Hindi, and Marathi).",
        "Pick your Summary Detail level: Short, Balanced, Detailed, or All Key Points.",
        "Switch between the 4 tabs: Overview & Summary, Page-by-Page, Key Facts & Keywords, and Full PDF Text (with live search).",
        "Copy the report or click Create TXT / Create Summary PDF to download a clean formatted summary."
      ]
    },
    "translate-pdf": {
      intro: "Translate PDF extracts selectable text locally from your PDF (or runs on-device OCR for scanned/image-only PDFs), lets you choose from 18 popular target languages, and prepares one-click Google Translate links—automatically splitting long documents into convenient parts with zero API keys or logins required.",
      steps: [
        "Upload your PDF above (or paste any text directly into the editable box).",
        "If your PDF contains scanned images with no selectable text, pick a language inside the yellow banner and click 🔍 Run Local OCR.",
        "Choose your target language (Hindi, Marathi, English, Gujarati, Bengali, Tamil, Telugu, Punjabi, Urdu, Arabic, Spanish, French, etc.).",
        "Click 🌐 Open in Google Translate (for PDFs longer than 1,800 characters, click Open Part 1, Open Part 2… sequentially).",
        "Use Copy Text, Create TXT, or Create PDF (Unicode/Devanagari-safe) to save your extracted text locally."
      ]
    },
    "pdf-to-word": {
      intro: "PDF to Word converts PDF documents directly into real editable Word (.DOCX) files, Hybrid layout-preserving .DOCX files (page images plus editable text), or rich formatted .DOC documents inside your browser. Choose your font, size, line spacing, page breaks, and page range with live preview—plus built-in local OCR for scanned PDFs.",
      steps: [
        "Upload any PDF file (digital text PDF or scanned document) into the dashed upload box.",
        "If your PDF is scanned/image-only, click Run Local OCR inside the yellow banner (English, Hindi, or Marathi) or switch to Hybrid Word (.DOCX).",
        "Pick your Output Word Format: Real Editable Word (.DOCX), Hybrid Word (.DOCX), or Rich Formatted Word (.DOC).",
        "Customize Font Family (Calibri, Arial, Times New Roman, Georgia, Verdana), Font Size, Line Spacing, page range, Page Breaks, and Page X labels while inspecting the live preview.",
        "Copy the extracted text if needed, or click 📄 Create Word Document to save your finished file locally."
      ]
    },
    "pdf-to-excel": {
      intro: "PDF to Excel detects rows and columns using smart X-coordinate clustering and converts PDF tables into real multi-sheet Excel workbooks (.XLSX), UTF-8 safe CSV, or TSV files. Preview and edit any cell directly in the browser before downloading, adjust Column Gap Sensitivity live, or split each PDF page into its own worksheet tab.",
      steps: [
        "Upload your PDF containing invoices, statements, attendance lists, or structured tables.",
        "Watch the live editable table grid appear automatically (if image-only, click Run Local OCR in the banner above).",
        "Slide Column Gap Sensitivity (0.8×–3.0×) to snap text columns cleanly together or apart until alignment looks exact.",
        "Choose Output Format (.XLSX recommended, .CSV, or .TSV), Sheet Layout (Combined 1 Sheet or Separate Tab per Page), and Bold Row 1 Header styling.",
        "Click any cell in the preview grid to make quick edits, then click 📊 Create Excel Workbook to download."
      ]
    },
    "pdf-to-ppt": {
      intro: "PDF to PowerPoint transforms PDF pages into a real editable PowerPoint (.PPTX) presentation right inside your browser. Select 16:9 Widescreen, 4:3 Standard, or Match PDF Page Ratio, choose Fit Inside or Fill Slide mode, set crisp 150–250 DPI quality, toggle individual slides on/off, and automatically attach extracted PDF text as PowerPoint Speaker Notes.",
      steps: [
        "Upload your PDF presentation, brochure, or report above to render every slide thumbnail locally.",
        "Pick Slide Aspect Ratio (16:9 Widescreen, 4:3 Standard, or Match PDF Ratio), Slide Fit Mode, DPI resolution, and Slide Background color.",
        "Click any thumbnail card to include or skip that slide, or use Select All / Clear shortcuts.",
        "Keep 'Include PDF text as PowerPoint Speaker Notes' checked if you want presenter notes bundled into each slide.",
        "Click 📽️ Create PowerPoint (.PPTX) and download your presentation directly from the green result panel."
      ]
    },
    "pdf-ocr": {
      intro: "PDF Text Extractor + Local OCR reads embedded digital text instantly and detects scanned image-only PDFs automatically—offering on-device Tesseract OCR (English, Hindi, Marathi) with zero server uploads. Clean up extracted text using Join Broken Hyphenated Lines, Remove Extra Blank Lines, live Find & Replace, stats cards, and export as .DOCX or .TXT.",
      steps: [
        "Upload any digital or scanned PDF above.",
        "For scanned/image-only PDFs, select your document language inside the yellow banner and click Run Local OCR.",
        "Use the cleanup toggles (Join Broken Hyphenated Lines, Remove Extra Blank Lines, Include Page Headers) to tidy formatting.",
        "Edit the text directly in the editor or use Find & Replace All for bulk corrections while checking live word, line, and character counts.",
        "Click Copy Text, Create Word (.DOCX), or Create TXT to save your clean output locally."
      ]
    },
    "word-to-pdf": {
      intro: "Word to PDF converts Microsoft Word (.docx / .doc) and plain text (.txt) files into clean, printable A4, Letter, Legal, or A5 PDF documents completely inside your browser. Customize font size, page margins, and heading accent color with live HTML preview—including full Unicode and Devanagari/Hindi rendering support.",
      steps: [
        "Upload a .docx, .doc, or .txt file into the dashed blue box above.",
        "Review your extracted headings and paragraphs in the live document preview.",
        "Select Paper Size (A4, Letter, Legal, A5), Font Size (10–14 pt), Margin (px), and Heading Color.",
        "Click ⚙️ Create PDF to render crisp paginated pages locally with zero server uploads.",
        "Verify the output file in the green result panel and click Download (or Print / Share)."
      ]
    },
    "excel-to-pdf": {
      intro: "Excel to PDF converts Excel workbooks (.xlsx), CSV, and TSV spreadsheets into crisp, easy-to-read tabular PDF reports right in your browser. Switch between worksheet tabs, preview your table live, pick Landscape or Portrait layout, select A4/Letter/Legal paper, and customize header colors before exporting.",
      steps: [
        "Upload an .xlsx Excel workbook, .csv, or .tsv spreadsheet file above.",
        "If your workbook has multiple sheets, pick the Worksheet Tab you want to preview and export.",
        "Choose Orientation (Landscape is ideal for wide tables), Paper Size (A4, Letter, Legal), and Header Color.",
        "Inspect the live styled table preview to confirm column values look clean.",
        "Click ⚙️ Create Table PDF to generate a paginated PDF report locally and download it below."
      ]
    }
  };

  function getGuide(tool) {
    const cat = CATEGORY_GUIDES[tool.category] || CATEGORY_GUIDES["edit-annotate"];
    const spec = TOOL_SPECIFIC[tool.id] || null;
    const intro = spec
      ? spec.intro
      : `${tool.name} is a fast, free, privacy-first browser utility designed to help you ${tool.desc.charAt(0).toLowerCase() + tool.desc.slice(1).replace(/\.$/, "")}. Because it runs directly inside your browser using client-side JavaScript, you can finish everyday tasks instantly without creating an account, waiting for cloud uploads, or exposing sensitive personal files to remote servers.`;

    const steps = spec
      ? spec.steps
      : [
          `Open ${tool.name} in the Fox Studio workspace above.`,
          tool.noDropzonePrompt
            ? "Enter your content or configure the starting options right inside the studio panel."
            : `Click ${tool.multiple ? "Choose files" : "Choose file"} (or drag and drop your ${tool.accept || "file"} into the dashed upload box).`,
          "Review the live preview carefully to verify layout, text, orientation, and sizing.",
          "Adjust the tool controls, presets, or quality settings to match your exact requirement.",
          "Click the green action button to generate your finished output locally.",
          "Verify the filename and size inside the green result panel, then click Download (or Print / Share / Google Drive)."
        ];

    const faqs = [
      {
        q: `How do I use ${tool.name} online for free?`,
        a: `Simply load your file or input in the ${tool.name} studio above, review the live preview, customize any settings, and click the green action button. Your finished file is generated immediately inside the browser with no signup, no credits, and no watermarks.`
      },
      {
        q: `Are my files safe and private when using ${tool.name}?`,
        a: `Yes. PDFFoxTools uses 100% client-side browser processing. Your PDFs, images, signatures, and invoices stay exclusively on your device's memory and are never uploaded, logged, viewed, or stored on any external server.`
      },
      {
        q: `Does ${tool.name} work on Android, iPhone, and Windows/Mac?`,
        a: `Yes. It works on all modern browsers (Chrome, Edge, Safari, Firefox) across phones, tablets, laptops, and desktops without installing any software or browser extension.`
      },
      {
        q: `Is there any file count limit or watermark added?`,
        a: `PDFFoxTools adds zero watermarks and imposes no daily usage caps. Performance only depends on your own device's RAM and processor, so very large multi-hundred-page files may take slightly longer on older smartphones.`
      },
      ...cat.troubleshoot.slice(0, 2).map((x) => ({ q: x.q, a: x.a }))
    ];

    return {
      intro,
      useCases: cat.useCases,
      steps,
      features: cat.features,
      tips: cat.tips,
      troubleshoot: cat.troubleshoot,
      faqs
    };
  }

  window.PDFFOX_GUIDES = { getGuide, CATEGORY_GUIDES, TOOL_SPECIFIC };
})();
