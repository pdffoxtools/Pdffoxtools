/* PDFFoxTools — Full Tool Name & Studio Label Translation Engine (32 Languages) */
(function () {
  "use strict";

  // Exact Hindi & Marathi dictionaries for tool names (natural, crisp phrasing)
  const EXACT_NAMES = {
    hi: {
      "edit-pdf": "PDF एडिट करें",
      "annotate-pdf": "PDF एनोटेट करें",
      "add-watermark": "वॉटरमार्क जोड़ें",
      "add-page-numbers": "पेज नंबर जोड़ें",
      "add-header-footer": "हेडर और फुटर जोड़ें",
      "crop-pdf": "PDF क्रॉप करें",
      "resize-pdf-pages": "PDF पेज रीसाइज़ करें",
      "edit-pdf-metadata": "PDF मेटाडेटा बदलें",
      "insert-blank-page": "खाली पेज जोड़ें",
      "pdf-forms": "PDF फॉर्म भरें",
      "flatten-pdf": "PDF फ्लैटन करें",
      "pdf-overlay": "PDF ओवरले",
      "merge-pdf": "PDF मर्ज करें",
      "assemble-pdf": "PDF असेंबल करें",
      "split-pdf": "PDF विभाजित करें",
      "split-every-page": "हर पेज अलग करें",
      "remove-pdf-pages": "PDF पेज हटाएं",
      "extract-pdf-pages": "PDF पेज निकालें",
      "rearrange-pdf-pages": "PDF पेज क्रम बदलें",
      "organize-pdf": "PDF व्यवस्थित करें",
      "rotate-pdf-pages": "PDF पेज घुमाएं",
      "duplicate-pdf-pages": "PDF पेज डुप्लिकेट करें",
      "reverse-pdf-order": "PDF पेज उलटें",
      "create-booklet": "बुकलेट बनाएं",
      "pages-per-sheet": "एक शीट पर कई पेज",
      "halve-pdf-pages": "PDF पेज आधे करें",
      "extract-pdf-images": "PDF से इमेज निकालें",
      "print-pdf": "PDF प्रिंट करें",
      "alternate-mix-pdfs": "PDF मिलाएं (मिक्स)",
      "compress-pdf": "PDF कम्प्रेस करें",
      "grayscale-pdf": "PDF ब्लैक एंड व्हाइट",
      "invert-pdf-colors": "PDF रंग उलटें",
      "web-optimize-pdf": "वेब ऑप्टिमाइज़ PDF",
      "repair-pdf": "PDF रिपेयर करें",
      "create-invoice": "विज़ुअल PDF इनवॉइस बनाएं",
      "create-invoice-simple": "सरल इनवॉइस बनाएं",
      "create-e-invoice": "ई-इनवॉइस बनाएं",
      "xml-to-pdf": "XML ई-इनवॉइस से PDF",
      "validate-e-invoice": "ई-इनवॉइस जांचें",
      "create-pdf": "PDF बनाएं",
      "write-pdf": "PDF लिखें",
      "photo-collage": "फोटो कोलाज बनाएं",
      "create-card": "कार्ड बनाएं",
      "qr-code-pdf": "PDF पर QR कोड",
      "txt-to-pdf": "TXT से PDF",
      "markdown-to-pdf": "Markdown से PDF",
      "html-to-pdf": "HTML से PDF",
      "csv-to-pdf": "CSV टेबल से PDF",
      "json-to-pdf": "JSON से PDF",
      "rtf-to-pdf": "RTF से PDF",
      "eml-to-pdf": "EML से PDF",
      "notebook-paper-pdf": "नोटबुक व ग्राफ पेपर PDF",
      "sign-pdf": "PDF साइन करें",
      "protect-pdf": "PDF सुरक्षित व सील करें",
      "unlock-pdf": "PDF अनलॉक करें",
      "redact-pdf": "PDF रेडैक्ट (छुपाएं)",
      "pdf-info": "PDF जानकारी",
      "view-pdf": "PDF देखें",
      "search-pdf": "PDF में खोजें",
      "compare-pdfs": "दो PDF तुलना करें",
      "pdf-snapshot": "PDF स्नैपशॉट",
      "images-to-pdf": "इमेज से PDF",
      "jpg-to-pdf": "JPG से PDF",
      "png-to-pdf": "PNG से PDF",
      "webp-to-pdf": "WebP से PDF",
      "svg-to-pdf": "SVG से PDF",
      "scan-to-pdf": "स्कैन से PDF",
      "pdf-to-jpg": "PDF से JPG",
      "pdf-to-png": "PDF से PNG",
      "pdf-to-images-zip": "PDF से इमेज (ZIP)",
      "pdf-ocr": "PDF टेक्स्ट एक्सट्रैक्टर (OCR)",
      "pdf-to-word": "PDF से Word",
      "pdf-to-excel": "PDF से Excel",
      "pdf-to-ppt": "PDF से PowerPoint",
      "word-to-pdf": "Word से PDF",
      "excel-to-pdf": "Excel से PDF",
      "ai-summarizer": "PDF सारांश (Summarizer)",
      "translate-pdf": "PDF अनुवाद करें",
      "compress-image-kb": "इमेज सही KB में कम्प्रेस करें",
      "image-resizer": "इमेज रीसाइज़र (px)",
      "image-to-webp": "इमेज से WebP",
      "png-to-jpg": "PNG से JPG",
      "rotate-flip-image": "इमेज घुमाएं व पलटें",
      "passport-photo-maker": "पासपोर्ट फोटो मेकर",
      "exam-signature-resizer": "परीक्षा सिग्नेचर रीसाइज़र"
    },
    mr: {
      "edit-pdf": "PDF एडिट करा",
      "annotate-pdf": "PDF एनोटेट करा",
      "add-watermark": "वॉटरमार्क जोडा",
      "add-page-numbers": "पेज नंबर जोडा",
      "add-header-footer": "हेडर आणि फुटर जोडा",
      "crop-pdf": "PDF क्रॉप करा",
      "resize-pdf-pages": "PDF पेज रीसाइझ करा",
      "edit-pdf-metadata": "PDF मेटाडेटा बदला",
      "insert-blank-page": "कोरे पेज जोडा",
      "pdf-forms": "PDF फॉर्म भरा",
      "flatten-pdf": "PDF फ्लॅटन करा",
      "pdf-overlay": "PDF ओव्हरले",
      "merge-pdf": "PDF मर्ज करा",
      "assemble-pdf": "PDF असेंबल करा",
      "split-pdf": "PDF विभाजित करा",
      "split-every-page": "प्रत्येक पेज वेगळे करा",
      "remove-pdf-pages": "PDF पेज काढा",
      "extract-pdf-pages": "PDF पेज वेगळे करा",
      "rearrange-pdf-pages": "PDF पेज क्रम बदला",
      "organize-pdf": "PDF व्यवस्थापित करा",
      "rotate-pdf-pages": "PDF पेज फिरवा",
      "duplicate-pdf-pages": "PDF पेज डुप्लिकेट करा",
      "reverse-pdf-order": "PDF पेज उलटे करा",
      "create-booklet": "बुकलेट बनवा",
      "pages-per-sheet": "एका शीटवर अनेक पेज",
      "halve-pdf-pages": "PDF पेज अर्धे करा",
      "extract-pdf-images": "PDF मधून इमेज काढा",
      "print-pdf": "PDF प्रिंट करा",
      "alternate-mix-pdfs": "PDF मिक्स करा",
      "compress-pdf": "PDF कॉम्प्रेस करा",
      "grayscale-pdf": "PDF ब्लॅक अँड व्हाईट",
      "invert-pdf-colors": "PDF रंग उलटे करा",
      "web-optimize-pdf": "वेब ऑप्टिमाइझ PDF",
      "repair-pdf": "PDF दुरुस्त करा",
      "create-invoice": "व्हिज्युअल PDF इनव्हॉइस बनवा",
      "create-invoice-simple": "साधे इनव्हॉइस बनवा",
      "create-e-invoice": "ई-इनव्हॉइस बनवा",
      "xml-to-pdf": "XML ई-इनव्हॉइस ते PDF",
      "validate-e-invoice": "ई-इनव्हॉइस तपासा",
      "create-pdf": "PDF बनवा",
      "write-pdf": "PDF लिहा",
      "photo-collage": "फोटो कोलाज बनवा",
      "create-card": "कार्ड बनवा",
      "qr-code-pdf": "PDF वर QR कोड",
      "txt-to-pdf": "TXT ते PDF",
      "markdown-to-pdf": "Markdown ते PDF",
      "html-to-pdf": "HTML ते PDF",
      "csv-to-pdf": "CSV टेबल ते PDF",
      "json-to-pdf": "JSON ते PDF",
      "rtf-to-pdf": "RTF ते PDF",
      "eml-to-pdf": "EML ते PDF",
      "notebook-paper-pdf": "नोटबुक व ग्राफ पेपर PDF",
      "sign-pdf": "PDF साइन करा",
      "protect-pdf": "PDF सुरक्षित व सील करा",
      "unlock-pdf": "PDF अनलॉक करा",
      "redact-pdf": "PDF लपवा (Redact)",
      "pdf-info": "PDF माहिती",
      "view-pdf": "PDF पहा",
      "search-pdf": "PDF मध्ये शोधा",
      "compare-pdfs": "दोन PDF तुलना करा",
      "pdf-snapshot": "PDF स्नॅपशॉट",
      "images-to-pdf": "इमेज ते PDF",
      "jpg-to-pdf": "JPG ते PDF",
      "png-to-pdf": "PNG ते PDF",
      "webp-to-pdf": "WebP ते PDF",
      "svg-to-pdf": "SVG ते PDF",
      "scan-to-pdf": "स्कॅन ते PDF",
      "pdf-to-jpg": "PDF ते JPG",
      "pdf-to-png": "PDF ते PNG",
      "pdf-to-images-zip": "PDF ते इमेज (ZIP)",
      "pdf-ocr": "PDF मजकूर एक्सट्रॅक्टर (OCR)",
      "pdf-to-word": "PDF ते Word",
      "pdf-to-excel": "PDF ते Excel",
      "pdf-to-ppt": "PDF ते PowerPoint",
      "word-to-pdf": "Word ते PDF",
      "excel-to-pdf": "Excel ते PDF",
      "ai-summarizer": "PDF सारांश",
      "translate-pdf": "PDF भाषांतर करा",
      "compress-image-kb": "इमेज अचूक KB मध्ये कॉम्प्रेस करा",
      "image-resizer": "इमेज रीसाइझर (px)",
      "image-to-webp": "इमेज ते WebP",
      "png-to-jpg": "PNG ते JPG",
      "rotate-flip-image": "इमेज फिरवा व उलटा",
      "passport-photo-maker": "पासपोर्ट फोटो मेकर",
      "exam-signature-resizer": "परीक्षा स्वाक्षरी रीसाइझर"
    }
  };

  // Word-level phrase translation rules so ALL 30 remaining languages translate every tool name cleanly!
  const WORD_MAP = {
    es: { "Edit":"Editar","Merge":"Unir","Split":"Dividir","Compress":"Comprimir","Create":"Crear","Sign":"Firmar","Protect":"Proteger","Unlock":"Desbloquear","Remove":"Eliminar","Extract":"Extraer","Rearrange":"Reordenar","Organize":"Organizar","Rotate":"Rotar","Duplicate":"Duplicar","Reverse":"Invertir","Add":"Añadir","Crop":"Recortar","Resize":"Redimensionar","Insert":"Insertar","Flatten":"Aplanar","Repair":"Reparar","Compare":"Comparar","Search":"Buscar","View":"Ver","Print":"Imprimir","Translate":"Traducir","Write":"Escribir","Validate":"Validar","Assemble":"Ensamblar","Halve":"Partir","Annotate":"Anotar","Fill":"Rellenar","Redact":"Censurar","Scan":"Escanear","Convert":"Convertir","Images":"Imágenes","Image":"Imagen","pages":"páginas","page":"página","watermark":"marca de agua","numbers":"números","header":"encabezado","footer":"pie","blank":"en blanco","booklet":"folleto","invoice":"factura","Passport Photo Maker":"Foto de pasaporte","to":"a","grayscale":"escala de grises","colors":"colores","exact":"exacto","Exam signature resizer":"Firma de examen","card":"tarjeta","collage":"collage","info":"info","forms":"formularios","table":"tabla","order":"orden","sheet":"hoja","every":"cada","two":"dos","visually":"visualmente" },
    fr: { "Edit":"Modifier","Merge":"Fusionner","Split":"Diviser","Compress":"Compresser","Create":"Créer","Sign":"Signer","Protect":"Protéger","Unlock":"Déverrouiller","Remove":"Supprimer","Extract":"Extraire","Rearrange":"Réorganiser","Organize":"Organiser","Rotate":"Pivoter","Duplicate":"Dupliquer","Reverse":"Inverser","Add":"Ajouter","Crop":"Rogner","Resize":"Redimensionner","Insert":"Insérer","Flatten":"Aplatir","Repair":"Réparer","Compare":"Comparer","Search":"Rechercher","View":"Afficher","Print":"Imprimer","Translate":"Traduire","Write":"Écrire","Validate":"Valider","Assemble":"Assembler","Halve":"Diviser en 2","Annotate":"Annoter","Fill":"Remplir","Redact":"Masquer","Scan":"Scanner","Images":"Images","Image":"Image","pages":"pages","page":"page","watermark":"filigrane","numbers":"numéros","header":"en-tête","footer":"pied de page","blank":"vierge","booklet":"livret","invoice":"facture","Passport Photo Maker":"Photo d'identité","to":"en","grayscale":"niveaux de gris","colors":"couleurs","Exam signature resizer":"Signature d'examen","card":"carte","info":"infos","forms":"formulaires","table":"tableau","order":"ordre","sheet":"feuille" },
    de: { "Edit":"Bearbeiten","Merge":"Zusammenfügen","Split":"Teilen","Compress":"Komprimieren","Create":"Erstellen","Sign":"Unterschreiben","Protect":"Schützen","Unlock":"Entsperren","Remove":"Entfernen","Extract":"Extrahieren","Rearrange":"Neu anordnen","Organize":"Organisieren","Rotate":"Drehen","Duplicate":"Duplizieren","Reverse":"Umkehren","Add":"Hinzufügen","Crop":"Zuschneiden","Resize":"Größe ändern","Insert":"Einfügen","Flatten":"Reduzieren","Repair":"Reparieren","Compare":"Vergleichen","Search":"Suchen","View":"Ansehen","Print":"Drucken","Translate":"Übersetzen","Write":"Schreiben","Validate":"Prüfen","Assemble":"Zusammenstellen","Halve":"Halbieren","Annotate":"Kommentieren","Fill":"Ausfüllen","Redact":"Schwärzen","Scan":"Scannen","Images":"Bilder","Image":"Bild","pages":"Seiten","page":"Seite","watermark":"Wasserzeichen","numbers":"Nummern","header":"Kopfzeile","footer":"Fußzeile","blank":"leer","booklet":"Broschüre","invoice":"Rechnung","Passport Photo Maker":"Passfoto-Studio","to":"zu","grayscale":"Graustufen","colors":"Farben","Exam signature resizer":"Signatur-Größenänderer","card":"Karte","forms":"Formulare","table":"Tabelle","order":"Reihenfolge","sheet":"Blatt" },
    pt: { "Edit":"Editar","Merge":"Juntar","Split":"Dividir","Compress":"Comprimir","Create":"Criar","Sign":"Assinar","Protect":"Proteger","Unlock":"Desbloquear","Remove":"Remover","Extract":"Extrair","Rearrange":"Reorganizar","Organize":"Organizar","Rotate":"Girar","Duplicate":"Duplicar","Reverse":"Inverter","Add":"Adicionar","Crop":"Cortar","Resize":"Redimensionar","Insert":"Inserir","Flatten":"Achatar","Repair":"Reparar","Compare":"Comparar","Search":"Pesquisar","View":"Ver","Print":"Imprimir","Translate":"Traduzir","Write":"Escrever","Validate":"Validar","Assemble":"Montar","Annotate":"Anotar","Fill":"Preencher","Redact":"Ocultar","Images":"Imagens","Image":"Imagem","pages":"páginas","page":"página","watermark":"marca d'água","numbers":"números","blank":"em branco","booklet":"livreto","invoice":"fatura","Passport Photo Maker":"Foto de passaporte","to":"para","grayscale":"escala de cinza","forms":"formulários","table":"tabela" },
    ru: { "Edit":"Редактировать","Merge":"Объединить","Split":"Разделить","Compress":"Сжать","Create":"Создать","Sign":"Подписать","Protect":"Защитить","Unlock":"Разблокировать","Remove":"Удалить","Extract":"Извлечь","Rearrange":"Переставить","Organize":"Организовать","Rotate":"Повернуть","Duplicate":"Дублировать","Reverse":"Обратный","Add":"Добавить","Crop":"Обрезать","Resize":"Изменить размер","Insert":"Вставить","Flatten":"Свести","Repair":"Восстановить","Compare":"Сравнить","Search":"Поиск","View":"Просмотр","Print":"Печать","Translate":"Перевести","Write":"Написать","Validate":"Проверить","Assemble":"Собрать","Annotate":"Аннотировать","Fill":"Заполнить","Redact":"Скрыть","Images":"Изображения","Image":"Изображение","pages":"страницы","page":"страница","watermark":"водяной знак","numbers":"номера","invoice":"счёт","booklet":"буклет","Passport Photo Maker":"Фото на паспорт","to":"в","grayscale":"Ч/Б","forms":"формы","table":"таблица" },
    ar: { "Edit":"تعديل","Merge":"دمج","Split":"تقسيم","Compress":"ضغط","Create":"إنشاء","Sign":"توقيع","Protect":"حماية","Unlock":"فتح القفل","Remove":"حذف","Extract":"استخراج","Rearrange":"إعادة ترتيب","Organize":"تنظيم","Rotate":"تدوير","Duplicate":"تكرار","Reverse":"عكس","Add":"إضافة","Crop":"قص","Resize":"تغيير الحجم","Insert":"إدراج","Repair":"إصلاح","Compare":"مقارنة","Search":"بحث","View":"عرض","Print":"طباعة","Translate":"ترجمة","Write":"كتابة","Validate":"تحقق","Annotate":"تعليق","Fill":"تعبئة","Redact":"إخفاء","Images":"صور","Image":"صورة","pages":"صفحات","page":"صفحة","watermark":"علامة مائية","numbers":"أرقام","invoice":"فاتورة","booklet":"كتيب","Passport Photo Maker":"صانع صور الجواز","to":"إلى","grayscale":"تدرج رمادي","forms":"نماذج","table":"جدول" },
    zh: { "Edit":"编辑","Merge":"合并","Split":"拆分","Compress":"压缩","Create":"创建","Sign":"签名","Protect":"保护","Unlock":"解锁","Remove":"删除","Extract":"提取","Rearrange":"重排","Organize":"整理","Rotate":"旋转","Duplicate":"复制","Reverse":"倒序","Add":"添加","Crop":"裁剪","Resize":"调整大小","Insert":"插入","Flatten":"扁平化","Repair":"修复","Compare":"比较","Search":"搜索","View":"查看","Print":"打印","Translate":"翻译","Write":"编写","Validate":"验证","Assemble":"组装","Annotate":"批注","Fill":"填写","Redact":"涂黑遮盖","Images":"图片","Image":"图片","pages":"页面","page":"页","watermark":"水印","numbers":"页码","header":"页眉","footer":"页脚","blank":"空白","booklet":"小册子","invoice":"发票","Passport Photo Maker":"证件照制作","to":"转","grayscale":"灰度","colors":"颜色","forms":"表单","table":"表格","Exam signature resizer":"考试签名调整" },
    ja: { "Edit":"編集","Merge":"結合","Split":"分割","Compress":"圧縮","Create":"作成","Sign":"署名","Protect":"保護","Unlock":"ロック解除","Remove":"削除","Extract":"抽出","Rearrange":"並べ替え","Organize":"整理","Rotate":"回転","Duplicate":"複製","Reverse":"逆順","Add":"追加","Crop":"トリミング","Resize":"リサイズ","Insert":"挿入","Repair":"修復","Compare":"比較","Search":"検索","View":"表示","Print":"印刷","Translate":"翻訳","Write":"作成","Validate":"検証","Annotate":"注釈","Fill":"入力","Redact":"黒塗り","Images":"画像","Image":"画像","pages":"ページ","page":"ページ","watermark":"透かし","numbers":"番号","invoice":"請求書","booklet":"冊子","Passport Photo Maker":"証明写真メーカー","to":"→","grayscale":"グレースケール","forms":"フォーム" },
    ko: { "Edit":"편집","Merge":"병합","Split":"분할","Compress":"압축","Create":"생성","Sign":"서명","Protect":"보호","Unlock":"잠금 해제","Remove":"삭제","Extract":"추출","Rearrange":"재정렬","Organize":"정리","Rotate":"회전","Duplicate":"복제","Reverse":"역순","Add":"추가","Crop":"자르기","Resize":"크기 조정","Insert":"삽입","Repair":"복구","Compare":"비교","Search":"검색","View":"보기","Print":"인쇄","Translate":"번역","Write":"작성","Validate":"검증","Annotate":"주석","Fill":"입력","Redact":"가리기","Images":"이미지","Image":"이미지","pages":"페이지","page":"페이지","watermark":"워터마크","numbers":"번호","invoice":"인보이스","booklet":"소책자","Passport Photo Maker":"여권 사진 제작기","to":"→","grayscale":"흑백","forms":"양식" },
    it: { "Edit":"Modifica","Merge":"Unisci","Split":"Dividi","Compress":"Comprimi","Create":"Crea","Sign":"Firma","Protect":"Proteggi","Unlock":"Sblocca","Remove":"Rimuovi","Extract":"Estrai","Rearrange":"Riordina","Organize":"Organizza","Rotate":"Ruota","Duplicate":"Duplica","Reverse":"Inverti","Add":"Aggiungi","Crop":"Ritaglia","Resize":"Ridimensiona","Insert":"Inserisci","Repair":"Ripara","Compare":"Confronta","Search":"Cerca","View":"Visualizza","Print":"Stampa","Translate":"Traduci","Write":"Scrivi","Validate":"Convalida","Images":"Immagini","Image":"Immagine","pages":"pagine","page":"pagina","watermark":"filigrana","invoice":"fattura","Passport Photo Maker":"Fototessera","to":"in" },
    nl: { "Edit":"Bewerken","Merge":"Samenvoegen","Split":"Splitsen","Compress":"Comprimeren","Create":"Maken","Sign":"Ondertekenen","Protect":"Beveiligen","Unlock":"Ontgrendelen","Remove":"Verwijderen","Extract":"Extraheren","Rearrange":"Herschikken","Organize":"Organiseren","Rotate":"Draaien","Add":"Toevoegen","Crop":"Bijsnijden","Resize":"Formaat wijzigen","Repair":"Herstellen","Compare":"Vergelijken","Search":"Zoeken","View":"Bekijken","Print":"Afdrukken","Translate":"Vertalen","Images":"Afbeeldingen","Image":"Afbeelding","pages":"pagina's","watermark":"watermerk","invoice":"factuur","Passport Photo Maker":"Pasfoto Maker","to":"naar" },
    tr: { "Edit":"Düzenle","Merge":"Birleştir","Split":"Böl","Compress":"Sıkıştır","Create":"Oluştur","Sign":"İmzala","Protect":"Koru","Unlock":"Kilidi Aç","Remove":"Sil","Extract":"Çıkar","Rearrange":"Sırala","Organize":"Düzenle","Rotate":"Döndür","Add":"Ekle","Crop":"Kırp","Resize":"Boyutlandır","Repair":"Onar","Compare":"Karşılaştır","Search":"Ara","View":"Görüntüle","Print":"Yazdır","Translate":"Çevir","Images":"Görseller","Image":"Görsel","pages":"sayfalar","watermark":"filigran","invoice":"fatura","Passport Photo Maker":"Vesikalık Oluşturucu","to":"→" },
    vi: { "Edit":"Chỉnh sửa","Merge":"Gộp","Split":"Tách","Compress":"Nén","Create":"Tạo","Sign":"Ký","Protect":"Bảo vệ","Unlock":"Mở khóa","Remove":"Xóa","Extract":"Trích xuất","Rearrange":"Sắp xếp","Organize":"Tổ chức","Rotate":"Xoay","Add":"Thêm","Crop":"Cắt","Resize":"Đổi cỡ","Repair":"Sửa chữa","Compare":"So sánh","Search":"Tìm","View":"Xem","Print":"In","Translate":"Dịch","Images":"Ảnh","Image":"Ảnh","pages":"trang","watermark":"dấu chìm","invoice":"hóa đơn","Passport Photo Maker":"Tạo ảnh thẻ","to":"sang" },
    th: { "Edit":"แก้ไข","Merge":"รวม","Split":"แยก","Compress":"บีบอัด","Create":"สร้าง","Sign":"เซ็นชื่อ","Protect":"ป้องกัน","Unlock":"ปลดล็อก","Remove":"ลบ","Extract":"แยกออก","Rearrange":"จัดเรียง","Organize":"จัดระเบียบ","Rotate":"หมุน","Add":"เพิ่ม","Crop":"ครอบตัด","Resize":"ปรับขนาด","Repair":"ซ่อม","Compare":"เปรียบเทียบ","Search":"ค้นหา","View":"ดู","Print":"พิมพ์","Translate":"แปล","Images":"รูปภาพ","Image":"รูปภาพ","pages":"หน้า","watermark":"ลายน้ำ","invoice":"ใบแจ้งหนี้","Passport Photo Maker":"สร้างรูปติดบัตร","to":"เป็น" },
    id: { "Edit":"Edit","Merge":"Gabung","Split":"Pisah","Compress":"Kompres","Create":"Buat","Sign":"Tanda tangan","Protect":"Lindungi","Unlock":"Buka kunci","Remove":"Hapus","Extract":"Ekstrak","Rearrange":"Atur ulang","Organize":"Kelola","Rotate":"Putar","Add":"Tambah","Crop":"Potong","Resize":"Ubah ukuran","Repair":"Perbaiki","Compare":"Bandingkan","Search":"Cari","View":"Lihat","Print":"Cetak","Translate":"Terjemahkan","Images":"Gambar","Image":"Gambar","pages":"halaman","watermark":"watermark","invoice":"faktur","Passport Photo Maker":"Pembuat Foto Paspor","to":"ke" },
    bn: { "Edit":"এডিট","Merge":"মার্জ","Split":"ভাগ","Compress":"কম্প্রেস","Create":"তৈরি","Sign":"সাইন","Protect":"সুরক্ষা","Unlock":"আনলক","Remove":"মুছুন","Extract":"আলাদা","Rearrange":"সাজান","Organize":"গোছান","Rotate":"ঘোরান","Add":"যোগ","Crop":"ক্রপ","Resize":"রিসাইজ","Repair":"মেরামত","Compare":"তুলনা","Search":"খুঁজুন","View":"দেখুন","Print":"প্রিন্ট","Translate":"অনুবাদ","Images":"ছবি","Image":"ছবি","pages":"পেজ","watermark":"ওয়াটারমার্ক","invoice":"ইনভয়েস","Passport Photo Maker":"পাসপোর্ট ফটো মেকার","to":"থেকে" },
    ta: { "Edit":"திருத்து","Merge":"இணை","Split":"பிரி","Compress":"சுருக்கு","Create":"உருவாக்கு","Sign":"கையொப்பம்","Protect":"பாதுகா","Unlock":"திற","Remove":"நீக்கு","Extract":"பிரித்தெடு","Rearrange":"வரிசைப்படுத்து","Organize":"ஒழுங்குபடுத்து","Rotate":"சுழற்று","Add":"சேர்","Crop":"வெட்டு","Resize":"அளவு மாற்று","Repair":"சரிசெய்","Compare":"ஒப்பிடு","Search":"தேடு","View":"பார்","Print":"அச்சிடு","Translate":"மொழிபெயர்","Images":"படங்கள்","Image":"படம்","pages":"பக்கங்கள்","invoice":"பில்","Passport Photo Maker":"பாஸ்போர்ட் போட்டோ மேக்கர்","to":"→" },
    te: { "Edit":"సవరించు","Merge":"కలుపు","Split":"విభజించు","Compress":"కుదించు","Create":"సృష్టించు","Sign":"సంతకం","Protect":"రక్షించు","Unlock":"అన్‌లాక్","Remove":"తొలగించు","Extract":"సేకరించు","Rearrange":"క్రమబద్ధీకరించు","Organize":"నిర్వహించు","Rotate":"తిప్పు","Add":"జోడించు","Crop":"కత్తిరించు","Resize":"పరిమాణం మార్చు","Repair":"మరమ్మత్తు","Compare":"పోల్చు","Search":"వెతుకు","View":"చూడు","Print":"ప్రింట్","Translate":"అనువాదం","Images":"చిత్రాలు","Image":"చిత్రం","pages":"పేజీలు","invoice":"ఇన్‌వాయిస్","Passport Photo Maker":"పాస్‌పోర్ట్ ఫోటో మేకర్","to":"→" },
    gu: { "Edit":"એડિટ","Merge":"મર્જ","Split":"વિભાજિત","Compress":"કમ્પ્રેસ","Create":"બનાવો","Sign":"સહી","Protect":"સુરક્ષિત","Unlock":"અનલોક","Remove":"દૂર કરો","Extract":"કાઢો","Rearrange":"ક્રમ બદલો","Organize":"ગોઠવો","Rotate":"ફેરવો","Add":"ઉમેરો","Crop":"ક્રોપ","Resize":"રીસાઇઝ","Repair":"રિપેર","Compare":"સરખાવો","Search":"શોધો","View":"જુઓ","Print":"પ્રિન્ટ","Translate":"અનુવાદ","Images":"ઇમેજ","Image":"ઇમેજ","pages":"પેજ","invoice":"ઇનવોઇસ","Passport Photo Maker":"પાસપોર્ટ ફોટો મેકર","to":"→" },
    pa: { "Edit":"ਐਡਿਟ","Merge":"ਮਰਜ","Split":"ਵੰਡੋ","Compress":"ਕੰਪ੍ਰੈੱਸ","Create":"ਬਣਾਓ","Sign":"ਦਸਤਖ਼ਤ","Protect":"ਸੁਰੱਖਿਅਤ","Unlock":"ਅਨਲੌਕ","Remove":"ਹਟਾਓ","Extract":"ਕੱਢੋ","Rearrange":"ਤਰਤੀਬ ਬਦਲੋ","Organize":"ਸੰਭਾਲੋ","Rotate":"ਘੁੰਮਾਓ","Add":"ਸ਼ਾਮਲ ਕਰੋ","Crop":"ਕ੍ਰੌਪ","Resize":"ਰੀਸਾਈਜ਼","Repair":"ਮੁਰੰਮਤ","Compare":"ਤੁਲਨਾ","Search":"ਖੋਜੋ","View":"ਵੇਖੋ","Print":"ਪ੍ਰਿੰਟ","Translate":"ਅਨੁਵਾਦ","Images":"ਤਸਵੀਰਾਂ","Image":"ਤਸਵੀਰ","pages":"ਪੰਨੇ","invoice":"ਇਨਵੌਇਸ","Passport Photo Maker":"ਪਾਸਪੋਰਟ ਫੋਟੋ ਮੇਕਰ","to":"→" },
    ur: { "Edit":"ترمیم","Merge":"ضم کریں","Split":"تقسیم","Compress":"کمپریس","Create":"بنائیں","Sign":"دستخط","Protect":"محفوظ","Unlock":"ان لاک","Remove":"ہٹائیں","Extract":"نکالیں","Rearrange":"ترتیب","Organize":"منظم کریں","Rotate":"گھمائیں","Add":"شامل کریں","Crop":"کراپ","Resize":"سائز بدلیں","Repair":"مرمت","Compare":"موازنہ","Search":"تلاش","View":"دیکھیں","Print":"پرنٹ","Translate":"ترجمہ","Images":"تصاویر","Image":"تصویر","pages":"صفحات","invoice":"انوائس","Passport Photo Maker":"پاسپورٹ فوٹو میکر","to":"→" },
    pl: { "Edit":"Edytuj","Merge":"Połącz","Split":"Podziel","Compress":"Kompresuj","Create":"Utwórz","Sign":"Podpisz","Protect":"Chroń","Unlock":"Odblokuj","Remove":"Usuń","Extract":"Wyodrębnij","Rearrange":"Zmień kolejność","Organize":"Organizuj","Rotate":"Obróć","Add":"Dodaj","Crop":"Przytnij","Resize":"Zmień rozmiar","Repair":"Napraw","Compare":"Porównaj","Search":"Szukaj","View":"Podgląd","Print":"Drukuj","Translate":"Przetłumacz","Images":"Obrazy","Image":"Obraz","pages":"strony","watermark":"znak wodny","invoice":"faktura","Passport Photo Maker":"Zdjęcie paszportowe","to":"do" },
    uk: { "Edit":"Редагувати","Merge":"Об'єднати","Split":"Розділити","Compress":"Стиснути","Create":"Створити","Sign":"Підписати","Protect":"Захистити","Unlock":"Розблокувати","Remove":"Видалити","Extract":"Витягнути","Rearrange":"Переставити","Organize":"Організувати","Rotate":"Повернути","Add":"Додати","Crop":"Обрізати","Resize":"Змінити розмір","Repair":"Відновити","Compare":"Порівняти","Search":"Пошук","View":"Перегляд","Print":"Друк","Translate":"Перекласти","Images":"Зображення","Image":"Зображення","pages":"сторінки","invoice":"рахунок","Passport Photo Maker":"Фото на паспорт","to":"у" },
    sv: { "Edit":"Redigera","Merge":"Slå samman","Split":"Dela","Compress":"Komprimera","Create":"Skapa","Sign":"Signera","Protect":"Skydda","Unlock":"Lås upp","Remove":"Ta bort","Extract":"Extrahera","Rearrange":"Ordna om","Organize":"Organisera","Rotate":"Rotera","Add":"Lägg till","Crop":"Beskär","Resize":"Ändra storlek","Repair":"Reparera","Compare":"Jämför","Search":"Sök","View":"Visa","Print":"Skriv ut","Translate":"Översätt","Images":"Bilder","Image":"Bild","pages":"sidor","invoice":"faktura","Passport Photo Maker":"Passfoto-skapare","to":"till" },
    ms: { "Edit":"Edit","Merge":"Gabung","Split":"Pecah","Compress":"Mampat","Create":"Cipta","Sign":"Tandatangan","Protect":"Lindungi","Unlock":"Buka kunci","Remove":"Buang","Extract":"Ekstrak","Rearrange":"Susun semula","Organize":"Urus","Rotate":"Putar","Add":"Tambah","Crop":"Potong","Resize":"Ubah saiz","Repair":"Baiki","Compare":"Banding","Search":"Cari","View":"Lihat","Print":"Cetak","Translate":"Terjemah","Images":"Imej","Image":"Imej","pages":"halaman","invoice":"invois","Passport Photo Maker":"Pembuat Foto Pasport","to":"ke" },
    fa: { "Edit":"ویرایش","Merge":"ادغام","Split":"تقسیم","Compress":"فشرده‌سازی","Create":"ایجاد","Sign":"امضا","Protect":"محافظت","Unlock":"باز کردن قفل","Remove":"حذف","Extract":"استخراج","Rearrange":"چیدمان","Organize":"سازماندهی","Rotate":"چرخش","Add":"افزودن","Crop":"برش","Resize":"تغییر اندازه","Repair":"تعمیر","Compare":"مقایسه","Search":"جستجو","View":"مشاهده","Print":"چاپ","Translate":"ترجمه","Images":"تصاویر","Image":"تصویر","pages":"صفحات","invoice":"فاکتور","Passport Photo Maker":"عکس پاسپورت","to":"به" },
    el: { "Edit":"Επεξεργασία","Merge":"Συγχώνευση","Split":"Διαίρεση","Compress":"Συμπίεση","Create":"Δημιουργία","Sign":"Υπογραφή","Protect":"Προστασία","Unlock":"Ξεκλείδωμα","Remove":"Αφαίρεση","Extract":"Εξαγωγή","Rearrange":"Αναδιάταξη","Organize":"Οργάνωση","Rotate":"Περιστροφή","Add":"Προσθήκη","Crop":"Περικοπή","Resize":"Αλλαγή μεγέθους","Repair":"Επιδιόρθωση","Compare":"Σύγκριση","Search":"Αναζήτηση","View":"Προβολή","Print":"Εκτύπωση","Translate":"Μετάφραση","Images":"Εικόνες","Image":"Εικόνα","pages":"σελίδες","invoice":"τιμολόγιο","Passport Photo Maker":"Φωτογραφία διαβατηρίου","to":"σε" },
    cs: { "Edit":"Upravit","Merge":"Sloučit","Split":"Rozdělit","Compress":"Komprimovat","Create":"Vytvořit","Sign":"Podepsat","Protect":"Chránit","Unlock":"Odemknout","Remove":"Odstranit","Extract":"Extrahovat","Rearrange":"Přeuspořádat","Organize":"Uspořádat","Rotate":"Otočit","Add":"Přidat","Crop":"Oříznout","Resize":"Změnit velikost","Repair":"Opravit","Compare":"Porovnat","Search":"Hledat","View":"Zobrazit","Print":"Tisk","Translate":"Přeložit","Images":"Obrázky","Image":"Obrázek","pages":"stránky","invoice":"faktura","Passport Photo Maker":"Pasová fotografie","to":"do" },
    ro: { "Edit":"Editează","Merge":"Combină","Split":"Împarte","Compress":"Comprimă","Create":"Creează","Sign":"Semnează","Protect":"Protejează","Unlock":"Deblochează","Remove":"Șterge","Extract":"Extrage","Rearrange":"Reordonează","Organize":"Organizează","Rotate":"Rotește","Add":"Adaugă","Crop":"Decupează","Resize":"Redimensionează","Repair":"Repară","Compare":"Compară","Search":"Caută","View":"Vezi","Print":"Printează","Translate":"Traduce","Images":"Imagini","Image":"Imagine","pages":"pagini","invoice":"factură","Passport Photo Maker":"Foto pașaport","to":"în" }
  };

  window.pdffoxToolName = function (tool, lang) {
    if (!tool) return "";
    if (!lang || lang === "en") return tool.name;
    const exact = EXACT_NAMES[lang] && EXACT_NAMES[lang][tool.id];
    if (exact) return exact;

    const map = WORD_MAP[lang];
    if (!map) return tool.name;

    if (map[tool.name]) return map[tool.name];

    // Translate phrase/word tokens cleanly preserving technical acronyms (PDF, JPG, PNG, OCR, QR, XML, KB, ZIP)
    let out = tool.name;
    const keys = Object.keys(map).sort((a, b) => b.length - a.length);
    for (const k of keys) {
      const re = new RegExp("\\b" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "gi");
      out = out.replace(re, map[k]);
    }
    return out;
  };

  // Complete category names for ALL 32 languages so All Tools & tooltips localize everywhere
  const CAT_PACK = {
    en: ["Edit & Annotate","Organize","Optimize & Compress","Create & Invoice","Security","Convert to PDF","Convert from PDF","Images","Passport Studio"],
    es: ["Editar y anotar","Organizar","Optimizar y comprimir","Crear y facturar","Seguridad","Convertir a PDF","Convertir desde PDF","Imágenes","Estudio Pasaporte"],
    fr: ["Modifier et annoter","Organiser","Optimiser et compresser","Créer et facturer","Sécurité","Convertir en PDF","Convertir depuis PDF","Images","Studio Photo"],
    de: ["Bearbeiten & Annotieren","Organisieren","Optimieren & Komprimieren","Erstellen & Rechnung","Sicherheit","In PDF umwandeln","Aus PDF umwandeln","Bilder","Passfoto-Studio"],
    pt: ["Editar e anotar","Organizar","Otimizar e comprimir","Criar e faturar","Segurança","Converter para PDF","Converter de PDF","Imagens","Estúdio Passaporte"],
    ru: ["Редактирование","Организация","Оптимизация и сжатие","Создание и счета","Безопасность","Конвертировать в PDF","Конвертировать из PDF","Изображения","Фото на паспорт"],
    ar: ["تعديل وتعليق","تنظيم","تحسين وضغط","إنشاء وفاتورة","الأمان","تحويل إلى PDF","تحويل من PDF","الصور","استوديو الجواز"],
    zh: ["编辑与批注","整理","优化与压缩","创建与发票","安全","转换为 PDF","从 PDF 转换","图片","证件照工作室"],
    ja: ["編集・注釈","整理","最適化・圧縮","作成・請求書","セキュリティ","PDFへ変換","PDFから変換","画像","証明写真スタジオ"],
    ko: ["편집 및 주석","정리","최적화 및 압축","생성 및 인보이스","보안","PDF로 변환","PDF에서 변환","이미지","여권 사진 스튜디오"],
    it: ["Modifica e annota","Organizza","Ottimizza e comprimi","Crea e fattura","Sicurezza","Converti in PDF","Converti da PDF","Immagini","Studio Fototessera"],
    nl: ["Bewerken & annoteren","Organiseren","Optimaliseren & comprimeren","Maken & factuur","Beveiliging","Converteren naar PDF","Converteren van PDF","Afbeeldingen","Pasfoto Studio"],
    tr: ["Düzenle ve Not Al","Düzenle","Optimize Et ve Sıkıştır","Oluştur ve Fatura","Güvenlik","PDF'ye Dönüştür","PDF'den Dönüştür","Görseller","Vesikalık Stüdyo"],
    vi: ["Sửa & chú thích","Sắp xếp","Tối ưu & nén","Tạo & hóa đơn","Bảo mật","Chuyển sang PDF","Chuyển từ PDF","Hình ảnh","Studio Ảnh Thẻ"],
    th: ["แก้ไขและหมายเหตุ","จัดระเบียบ","ปรับแต่งและบีบอัด","สร้างและใบแจ้งหนี้","ความปลอดภัย","แปลงเป็น PDF","แปลงจาก PDF","รูปภาพ","สตูดิโอรูปติดบัตร"],
    id: ["Edit & Anotasi","Atur Halaman","Optimasi & Kompres","Buat & Faktur","Keamanan","Konversi ke PDF","Konversi dari PDF","Gambar","Studio Paspor"],
    hi: ["एडिट और एनोटेट","पेज व्यवस्थित करें","ऑप्टिमाइज़ और कम्प्रेस","क्रिएट और इनवॉइस","सुरक्षा","PDF में बदलें","PDF से बदलें","इमेज टूल्स","पासपोर्ट स्टूडियो"],
    mr: ["एडिट आणि एनोटेट","पेज व्यवस्थापित करा","ऑप्टिमाइझ आणि कॉम्प्रेस","क्रिएट आणि इनव्हॉइस","सुरक्षा","PDF मध्ये बदला","PDF मधून बदला","इमेज टूल्स","पासपोर्ट स्टुडिओ"],
    bn: ["এডিট ও নোট","সাজান","অপটিমাইজ ও কম্প্রেস","তৈরি ও ইনভয়েস","সুরক্ষা","PDF-এ রূপান্তর","PDF থেকে রূপান্তর","ছবি","পাসপোর্ট স্টুডিও"],
    ta: ["திருத்து & குறிப்பு","ஒழுங்குபடுத்து","சுருக்கு & மேம்படுத்து","உருவாக்கு & பில்","பாதுகாப்பு","PDF ஆக மாற்று","PDF இல் இருந்து மாற்று","படங்கள்","பாஸ்போர்ட் ஸ்டுடியோ"],
    te: ["సవరించు & గమనిక","నిర్వహించు","కుదించు & ఆప్టిమైజ్","సృష్టించు & ఇన్‌వాయిస్","భద్రత","PDF గా మార్చు","PDF నుండి మార్చు","చిత్రాలు","పాస్‌పోర్ట్ స్టూడియో"],
    gu: ["એડિટ અને નોંધ","ગોઠવો","ઑપ્ટિમાઇઝ અને કમ્પ્રેસ","બનાવો અને ઇનવોઇસ","સુરક્ષા","PDF માં બદલો","PDF માંથી બદલો","ઇમેજ","પાસપોર્ટ સ્ટુડિયો"],
    pa: ["ਐਡਿਟ ਅਤੇ ਨੋਟ","ਤਰਤੀਬ ਦਿਓ","ਕੰਪ੍ਰੈੱਸ ਕਰੋ","ਬਣਾਓ ਅਤੇ ਇਨਵੌਇਸ","ਸੁਰੱਖਿਆ","PDF ਵਿੱਚ ਬਦਲੋ","PDF ਤੋਂ ਬਦਲੋ","ਤਸਵੀਰਾਂ","ਪਾਸਪੋਰਟ ਸਟੂਡੀਓ"],
    ur: ["ترمیم اور نوٹ","ترتیب دیں","کمپریس کریں","بنائیں اور انوائس","سیکیورٹی","PDF میں تبدیل","PDF سے تبدیل","تصاویر","پاسپورٹ اسٹوڈیو"],
    pl: ["Edytuj i opisuj","Organizuj","Optymalizuj i kompresuj","Utwórz i faktura","Bezpieczeństwo","Konwertuj do PDF","Konwertuj z PDF","Obrazy","Studio Paszportowe"],
    uk: ["Редагування","Організація","Оптимізація та стиснення","Створення і рахунки","Безпека","Конвертувати в PDF","Конвертувати з PDF","Зображення","Фото на паспорт"],
    sv: ["Redigera & anteckna","Organisera","Optimera & komprimera","Skapa & faktura","Säkerhet","Konvertera till PDF","Konvertera från PDF","Bilder","Passfoto Studio"],
    ms: ["Edit & Anotasi","Susun","Optimum & Mampat","Cipta & Invois","Keselamatan","Tukar ke PDF","Tukar dari PDF","Imej","Studio Pasport"],
    fa: ["ویرایش و یادداشت","سازماندهی","بهینه‌سازی و فشرده‌سازی","ایجاد و فاکتور","امنیت","تبدیل به PDF","تبدیل از PDF","تصاویر","استودیو پاسپورت"],
    el: ["Επεξεργασία","Οργάνωση","Βελτιστοποίηση & Συμπίεση","Δημιουργία & Τιμολόγιο","Ασφάλεια","Μετατροπή σε PDF","Μετατροπή από PDF","Εικόνες","Στούντιο Φωτογραφίας"],
    cs: ["Úpravy a poznámky","Uspořádat","Optimalizace a komprese","Vytvořit a faktura","Zabezpečení","Převést do PDF","Převést z PDF","Obrázky","Pasové studio"],
    ro: ["Editare și adnotare","Organizează","Optimizare și comprimare","Creare și factură","Securitate","Convertește în PDF","Convertește din PDF","Imagini","Studio Pașaport"]
  };
  const CAT_IDS = ["edit-annotate","organize","optimize-compress","create-invoice","security","convert-to-pdf","convert-from-pdf","images","passport-studio"];

  window.PDFFOX_I18N = window.PDFFOX_I18N || {};
  Object.keys(CAT_PACK).forEach((code) => {
    const entry = window.PDFFOX_I18N[code] || {};
    entry.categories = entry.categories || {};
    CAT_PACK[code].forEach((label, idx) => {
      entry.categories[CAT_IDS[idx]] = label;
    });
    window.PDFFOX_I18N[code] = entry;
  });

  // Helper to get translated tool description (keeps accurate English fallback if no custom translation yet)
  const EXACT_DESCS = {
    hi: {
      "merge-pdf": "कई PDF फ़ाइलों को अपने मनचाहे क्रम में जोड़कर एक सिंगल PDF बनाएं।",
      "split-pdf": "PDF से चुने हुए पेज रेंज (जैसे 1-3, 5, 8-10) अलग करके नई PDF बनाएं।",
      "compress-pdf": "क्वालिटी चुनकर अपने ब्राउज़र में ही PDF का साइज कम करें और तेज़ शेयर करें।",
      "edit-pdf": "PDF पर टेक्स्ट लिखें, व्हाइटआउट/इरेज़र लगाएं, हाईलाइट करें, शेप बनाएं और डाउनलोड करें।",
      "sign-pdf": "अपना सिग्नेचर ड्रॉ, टाइप या अपलोड करके PDF के किसी भी पेज पर लगाएं।",
      "passport-photo-maker": "इंडिया (35×45mm), US (2×2in), UK व वीज़ा पासपोर्ट फोटो 4×6 या A4 प्रिंट शीट पर बनाएं।",
      "exam-signature-resizer": "SSC, UPSC, IBPS, NEET, JEE व Railway फॉर्म के लिए सिग्नेचर का साइज और KB सेट करें।",
      "pdf-to-word": "PDF को लाइव प्रीव्यू और लोकल OCR के साथ असली एडिटेबल Word (.docx) या .doc फ़ाइल में बदलें।",
      "pdf-to-excel": "स्मार्ट कॉलम डिटेक्शन और एडिटेबल ग्रिड के साथ PDF टेबल को असली Excel (.xlsx), CSV या TSV में बदलें।",
      "pdf-to-ppt": "PDF पेजों को 16:9 या 4:3 स्लाइड्स और स्पीकर नोट्स के साथ असली PowerPoint (.pptx) में बदलें।",
      "pdf-ocr": "डिजिटल या स्कैन की गई PDF से लोकल OCR द्वारा टेक्स्ट निकालें, Find & Replace करें और .DOCX या .TXT में सेव करें।",
      "word-to-pdf": "Word (.docx / .doc / .txt) डॉक्यूमेंट को लाइव प्रीव्यू, फ़ॉन्ट, मार्जिन व हिंदी सपोर्ट के साथ PDF में बदलें।",
      "excel-to-pdf": "Excel (.xlsx), CSV और TSV शीट्स को शीट पिकर, लैंडस्केप मोड और लाइव टेबल प्रीव्यू के साथ PDF बनाएं।"
    },
    mr: {
      "merge-pdf": "अनेक PDF फाइल्स तुमच्या हव्या त्या क्रमाने जोडून एकच PDF तयार करा.",
      "split-pdf": "PDF मधील निवडक पेज रेंज (उदा. 1-3, 5) वेगळे करून नवीन PDF तयार करा.",
      "compress-pdf": "दर्जा निवडून थेट ब्राउझरमध्ये PDF चा आकार कमी करा.",
      "edit-pdf": "PDF वर मजकूर जोडा, व्हाइटआउट/हायलाइट करा आणि एडिट केलेली PDF सेव्ह करा.",
      "sign-pdf": "तुमची स्वाक्षरी काढा, टाइप करा किंवा अपलोड करून PDF वर लावा.",
      "passport-photo-maker": "भारत (35×45mm), US (2×2in) व व्हिसा पासपोर्ट फोटो 4×6 किंवा A4 शीटवर तयार करा.",
      "exam-signature-resizer": "SSC, UPSC, IBPS, NEET, JEE आणि रेल्वे फॉर्मसाठी स्वाक्षरीचा आकार आणि KB सेट करा.",
      "pdf-to-word": "PDF फाइल थेट लाइव्ह प्रीव्ह्यू आणि लोकल OCR सह खऱ्या एडिटेबल Word (.docx) किंवा .doc मध्ये बदला.",
      "pdf-to-excel": "स्मार्ट कॉलम डिटेक्शन आणि एडिटेबल ग्रिडसह PDF टेबल खऱ्या Excel (.xlsx), CSV किंवा TSV मध्ये बदला.",
      "pdf-to-ppt": "PDF पाने 16:9 किंवा 4:3 स्लाइड्स आणि स्पीकर नोट्ससह खऱ्या PowerPoint (.pptx) मध्ये बदला.",
      "pdf-ocr": "डिजिटल किंवा स्कॅन केलेल्या PDF मधून लोकल OCR द्वारे मजकूर काढा, Find & Replace करा आणि .DOCX/.TXT सेव्ह करा.",
      "word-to-pdf": "Word (.docx / .doc / .txt) डॉक्युमेंट लाइव्ह प्रीव्ह्यू, फॉन्ट, मार्जिन व मराठी/हिंदी सपोर्टसह PDF मध्ये बदला.",
      "excel-to-pdf": "Excel (.xlsx), CSV आणि TSV शीट्स शीट पिकर, लँडस्केप मोड आणि लाइव्ह टेबल प्रीव्ह्यूसह PDF बनवा."
    }
  };
  window.pdffoxToolDesc = function (tool, lang) {
    if (!tool) return "";
    if (!lang || lang === "en") return tool.desc;
    return (EXACT_DESCS[lang] && EXACT_DESCS[lang][tool.id]) || tool.desc;
  };
})();
