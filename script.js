(function () {
  "use strict";

  const els = {
    dropzone: document.querySelector("#dropzone"),
    fileInput: document.querySelector("#fileInput"),
    libraryStatus: document.querySelector("#libraryStatus"),
    thumbnailGrid: document.querySelector("#thumbnailGrid"),
    fileSummary: document.querySelector("#fileSummary"),
    privacyLine: document.querySelector("#privacyLine"),
    selectionText: document.querySelector("#selectionText"),
    statusTitle: document.querySelector("#statusTitle"),
    statusText: document.querySelector("#statusText"),
    outputText: document.querySelector("#outputText"),
    filenameInput: document.querySelector("#filenameInput"),
    primaryAction: document.querySelector("#primaryAction"),
    rotateLeftButton: document.querySelector("#rotateLeftButton"),
    rotateRightButton: document.querySelector("#rotateRightButton"),
    selectAllButton: document.querySelector("#selectAllButton"),
    deselectButton: document.querySelector("#deselectButton"),
    clearButton: document.querySelector("#clearButton"),
    splitControls: document.querySelector("#splitControls"),
    rangeInput: document.querySelector("#rangeInput"),
    formatControls: document.querySelector("#formatControls"),
    imageFormat: document.querySelector("#imageFormat"),
    panelTitle: document.querySelector("#panelTitle"),
    toolButtons: Array.from(document.querySelectorAll(".tool-chip"))
  };

  const state = {
    files: [],
    pages: [],
    selectedPageIds: new Set(),
    activeTool: "merge",
    dragPageId: null,
    rendering: false
  };

  const supportedImageTypes = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"]);
  const toolLabels = {
    merge: "Merge documents",
    split: "Split by range",
    extract: "Extract selected pages",
    delete: "Delete selected pages",
    reorder: "Reorder pages",
    rotate: "Rotate selected pages",
    imagesToPdf: "Images to PDF",
    pdfToImages: "PDF to images"
  };

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
  }

  function uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function setStatus(title, text, isError) {
    els.statusTitle.textContent = title;
    els.statusText.textContent = text;
    els.outputText.textContent = text;
    document.querySelector(".status-dot").style.background = isError ? "var(--danger)" : "var(--sage)";
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 KB";
    const units = ["B", "KB", "MB", "GB"];
    let size = bytes;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
      size /= 1024;
      unit += 1;
    }
    return `${size.toFixed(size >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
  }

  function cloneBytes(bytes) {
    return bytes.slice(0);
  }

  function activePages() {
    return state.pages.filter((page) => !page.deleted);
  }

  function selectedPages() {
    return activePages().filter((page) => state.selectedPageIds.has(page.id));
  }

  function selectedPagesOrAll() {
    const pages = activePages().filter((page) => state.selectedPageIds.has(page.id));
    return pages.length ? pages : activePages();
  }

  function updateLibraryStatus() {
    const names = [];
    if (window.PDFLib) names.push("pdf-lib");
    if (window.pdfjsLib) names.push("PDF.js");
    if (window.JSZip) names.push("JSZip");
    els.libraryStatus.textContent = names.length === 3
      ? "pdf-lib, PDF.js, and JSZip are ready in this page."
      : "Some CDN libraries are still loading. Check your connection if tools do not respond.";
  }

  function updateSummary() {
    const pdfs = state.files.filter((file) => file.kind === "pdf");
    const images = state.files.filter((file) => file.kind === "image");
    const pages = activePages();
    const totalSize = state.files.reduce((sum, file) => sum + file.size, 0);

    if (!state.files.length) {
      els.fileSummary.textContent = "No document loaded";
      els.privacyLine.textContent = "Processing locally in this browser.";
      els.filenameInput.value = "PDF_Forge_output.pdf";
      return;
    }

    if (state.files.length === 1) {
      const file = state.files[0];
      els.fileSummary.textContent = `${file.name} · ${pages.length || file.pageCount || 1} ${pages.length === 1 ? "page" : "pages"} · ${formatBytes(file.size)}`;
      els.filenameInput.value = `${file.name.replace(/\.[^.]+$/, "")}_forged.pdf`;
    } else {
      els.fileSummary.textContent = `${state.files.length} files · ${pages.length} pages/items · ${formatBytes(totalSize)}`;
      els.filenameInput.value = pdfs.length && !images.length ? "PDF_Forge_merged.pdf" : "PDF_Forge_output.pdf";
    }
    els.privacyLine.textContent = "Processing locally in this browser.";
  }

  function renderEmptyState() {
    els.thumbnailGrid.className = "thumb-grid empty";
    els.thumbnailGrid.innerHTML = `
      <div class="empty-state">
        <span class="empty-mark" aria-hidden="true">PDF</span>
        <h3>A quiet bench for busy documents.</h3>
        <p>Open one PDF to edit pages, several PDFs to merge, or a stack of images to forge a new PDF.</p>
      </div>
    `;
  }

  function renderThumbnails() {
    const pages = activePages();
    if (!pages.length) {
      renderEmptyState();
    } else {
      els.thumbnailGrid.className = "thumb-grid";
      els.thumbnailGrid.innerHTML = "";
      const fragment = document.createDocumentFragment();

      pages.forEach((page, index) => {
        const card = document.createElement("article");
        card.className = `page-card${state.selectedPageIds.has(page.id) ? " is-selected" : ""}`;
        card.draggable = true;
        card.dataset.pageId = page.id;

        const preview = page.thumbnail
          ? `<img class="${page.kind === "image" ? "image-preview" : ""}" src="${page.thumbnail}" alt="Preview of page ${index + 1}">`
          : `<span class="thumb-loading">Rendering...</span>`;

        card.innerHTML = `
          <button class="thumb-button" type="button" aria-pressed="${state.selectedPageIds.has(page.id)}" aria-label="Select page ${index + 1}">
            <div class="page-preview">${preview}</div>
          </button>
          <div class="page-footer">
            <span class="page-number">${page.kind === "image" ? "Image" : "Page"} ${index + 1}${page.rotation ? ` · ${page.rotation}°` : ""}</span>
            <div class="page-actions" aria-label="Page actions">
              <button class="icon-button" type="button" data-action="rotate" title="Rotate page">↻</button>
              <button class="icon-button delete" type="button" data-action="delete" title="Delete page">×</button>
            </div>
          </div>
        `;
        fragment.appendChild(card);
      });

      els.thumbnailGrid.appendChild(fragment);
    }

    updateSummary();
    updateActionPanel();
  }

  function updateActionPanel() {
    const selected = state.selectedPageIds.size;
    const count = activePages().length;
    els.panelTitle.textContent = toolLabels[state.activeTool];
    const selectionHint = selected
      ? ""
      : count && ["delete", "extract", "rotate"].includes(state.activeTool)
        ? " · select pages for this action"
        : count
          ? " · this action can use all pages"
          : "";
    els.selectionText.textContent = `${selected} ${selected === 1 ? "page" : "pages"} selected${selectionHint}`;

    els.splitControls.classList.toggle("hidden", state.activeTool !== "split");
    els.formatControls.classList.toggle("hidden", state.activeTool !== "pdfToImages");
    els.rotateLeftButton.classList.toggle("hidden", state.activeTool !== "rotate");
    els.rotateRightButton.classList.toggle("hidden", state.activeTool !== "rotate");

    if (state.activeTool === "delete") {
      els.primaryAction.textContent = "Delete selected";
    } else if (state.activeTool === "extract") {
      els.primaryAction.textContent = "Export selected pages";
    } else if (state.activeTool === "split") {
      els.primaryAction.textContent = "Export ranges";
    } else if (state.activeTool === "pdfToImages") {
      els.primaryAction.textContent = "Export images";
    } else if (state.activeTool === "imagesToPdf") {
      els.primaryAction.textContent = "Export image PDF";
    } else {
      els.primaryAction.textContent = "Export PDF";
    }

    els.primaryAction.disabled = !activePages().length;
  }

  async function fileToBytes(file) {
    return new Uint8Array(await file.arrayBuffer());
  }

  async function loadPdfFile(file) {
    if (!window.PDFLib || !window.pdfjsLib) {
      throw new Error("PDF libraries are not available yet.");
    }

    const bytes = await fileToBytes(file);
    const pdfLibDoc = await window.PDFLib.PDFDocument.load(cloneBytes(bytes), { ignoreEncryption: true });
    const pdfJsDoc = await window.pdfjsLib.getDocument({ data: cloneBytes(bytes) }).promise;
    const fileRecord = {
      id: uid("file"),
      kind: "pdf",
      name: file.name,
      size: file.size,
      bytes,
      pdfLibDoc,
      pdfJsDoc,
      pageCount: pdfJsDoc.numPages
    };

    state.files.push(fileRecord);
    for (let index = 0; index < pdfJsDoc.numPages; index += 1) {
      state.pages.push({
        id: uid("page"),
        kind: "pdf",
        sourceFileId: fileRecord.id,
        sourcePageIndex: index,
        rotation: 0,
        thumbnail: ""
      });
    }
  }

  async function loadImageFile(file) {
    const bytes = await fileToBytes(file);
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not read image."));
      reader.readAsDataURL(file);
    });
    const fileRecord = {
      id: uid("file"),
      kind: "image",
      name: file.name,
      type: file.type,
      size: file.size,
      bytes,
      dataUrl,
      pageCount: 1
    };
    state.files.push(fileRecord);
    state.pages.push({
      id: uid("page"),
      kind: "image",
      sourceFileId: fileRecord.id,
      sourcePageIndex: 0,
      rotation: 0,
      thumbnail: dataUrl
    });
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList);
    const accepted = files.filter((file) => file.type === "application/pdf" || supportedImageTypes.has(file.type) || /\.pdf$/i.test(file.name));
    const rejected = files.length - accepted.length;

    if (!accepted.length) {
      setStatus("Unsupported file", "Please choose PDF, PNG, JPG, JPEG, or WebP files.", true);
      return;
    }

    setStatus("Reading files", "Loading documents into this browser workbench.", false);

    for (const file of accepted) {
      try {
        if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
          await loadPdfFile(file);
        } else {
          await loadImageFile(file);
        }
      } catch (error) {
        setStatus("File skipped", `${file.name}: ${error.message}`, true);
      }
    }

    if (rejected) {
      setStatus("Some files skipped", `${rejected} unsupported ${rejected === 1 ? "file was" : "files were"} ignored.`, true);
    } else {
      setStatus("Ready", "Files are loaded. Select pages, drag to reorder, or export the current workbench.", false);
    }

    renderThumbnails();
    renderPdfThumbnailsProgressively();
  }

  async function renderPdfThumbnailsProgressively() {
    if (state.rendering) return;
    state.rendering = true;
    const pending = activePages().filter((page) => page.kind === "pdf" && !page.thumbnail);

    for (const page of pending) {
      const file = state.files.find((record) => record.id === page.sourceFileId);
      if (!file || page.deleted) continue;
      try {
        const pdfPage = await file.pdfJsDoc.getPage(page.sourcePageIndex + 1);
        const viewport = pdfPage.getViewport({ scale: 0.26, rotation: page.rotation });
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { alpha: false });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await pdfPage.render({ canvasContext: context, viewport }).promise;
        page.thumbnail = canvas.toDataURL("image/jpeg", 0.76);
        renderThumbnails();
      } catch (error) {
        page.thumbnail = "";
        setStatus("Preview issue", `A thumbnail could not be rendered: ${error.message}`, true);
      }
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
    }

    state.rendering = false;
  }

  function selectTool(tool) {
    state.activeTool = tool;
    els.toolButtons.forEach((button) => {
      button.classList.toggle("is-active", button.dataset.tool === tool);
    });
    updateActionPanel();
  }

  function togglePageSelection(pageId) {
    if (state.selectedPageIds.has(pageId)) {
      state.selectedPageIds.delete(pageId);
    } else {
      state.selectedPageIds.add(pageId);
    }
    renderThumbnails();
  }

  function deletePages(pageIds) {
    const ids = new Set(pageIds);
    state.pages.forEach((page) => {
      if (ids.has(page.id)) page.deleted = true;
    });
    ids.forEach((id) => state.selectedPageIds.delete(id));
    renderThumbnails();
    setStatus("Pages removed", "Deleted pages are removed from the export queue. Clear and reload to start over.", false);
  }

  function rotatePages(pageIds, degrees) {
    const ids = new Set(pageIds);
    activePages().forEach((page) => {
      if (ids.has(page.id)) {
        page.rotation = (((page.rotation + degrees) % 360) + 360) % 360;
        if (page.kind === "pdf") page.thumbnail = "";
      }
    });
    renderThumbnails();
    renderPdfThumbnailsProgressively();
    setStatus("Pages rotated", `${ids.size} ${ids.size === 1 ? "page" : "pages"} rotated ${degrees > 0 ? "right" : "left"}.`, false);
  }

  function reorderPage(sourceId, targetId) {
    if (!sourceId || sourceId === targetId) return;
    const pages = activePages();
    const sourceIndex = pages.findIndex((page) => page.id === sourceId);
    const targetIndex = pages.findIndex((page) => page.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;

    const fullSourceIndex = state.pages.findIndex((page) => page.id === sourceId);
    const [moved] = state.pages.splice(fullSourceIndex, 1);
    const freshTargetIndex = state.pages.findIndex((page) => page.id === targetId);
    state.pages.splice(freshTargetIndex + (sourceIndex < targetIndex ? 1 : 0), 0, moved);
    renderThumbnails();
    setStatus("Pages reordered", "The export order now matches the thumbnail order.", false);
  }

  async function buildPdfFromPages(pages) {
    const { PDFDocument, degrees } = window.PDFLib;
    const output = await PDFDocument.create();

    for (const page of pages) {
      const file = state.files.find((record) => record.id === page.sourceFileId);
      if (!file) continue;

      if (page.kind === "pdf") {
        const [copied] = await output.copyPages(file.pdfLibDoc, [page.sourcePageIndex]);
        if (page.rotation) {
          const current = copied.getRotation().angle || 0;
          copied.setRotation(degrees((current + page.rotation) % 360));
        }
        output.addPage(copied);
      } else {
        const image = file.type === "image/png"
          ? await output.embedPng(file.bytes)
          : await output.embedJpg(await normalizeImageToJpegBytes(file));
        const dims = image.scale(1);
        const maxWidth = 612;
        const maxHeight = 792;
        const fit = Math.min(maxWidth / dims.width, maxHeight / dims.height, 1);
        const width = dims.width * fit;
        const height = dims.height * fit;
        const pdfPage = output.addPage([maxWidth, maxHeight]);
        pdfPage.drawImage(image, {
          x: (maxWidth - width) / 2,
          y: (maxHeight - height) / 2,
          width,
          height
        });
      }
    }

    return output.save();
  }

  async function normalizeImageToJpegBytes(file) {
    if (file.type === "image/jpeg" || file.type === "image/jpg") return file.bytes;
    const image = await loadImage(file.dataUrl);
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context.fillStyle = "#fffaf1";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    return new Uint8Array(await blob.arrayBuffer());
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Image could not be loaded."));
      image.src = src;
    });
  }

  function downloadBytes(bytes, filename, mimeType) {
    const blob = new Blob([bytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function outputFilename(extension) {
    const base = els.filenameInput.value.trim() || `PDF_Forge_output.${extension}`;
    return base.replace(/\.[^.]+$/, "") + `.${extension}`;
  }

  async function exportPdf(pages, filename) {
    if (!pages.length) throw new Error("There are no pages to export.");
    const bytes = await buildPdfFromPages(pages);
    downloadBytes(bytes, filename, "application/pdf");
  }

  function parseRanges(input, maxPage) {
    return input.split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
        if (!match) throw new Error(`Invalid range: ${part}`);
        let start = Number(match[1]);
        let end = Number(match[2] || match[1]);
        if (start > end) [start, end] = [end, start];
        if (start < 1 || end > maxPage) throw new Error(`Range ${part} is outside 1-${maxPage}.`);
        const pages = [];
        for (let i = start; i <= end; i += 1) pages.push(i - 1);
        return { label: `${start}-${end}`, indexes: pages };
      });
  }

  async function exportRanges() {
    const pages = activePages();
    const ranges = parseRanges(els.rangeInput.value.trim(), pages.length);
    if (!ranges.length) throw new Error("Add at least one page range.");

    if (ranges.length === 1) {
      await exportPdf(ranges[0].indexes.map((index) => pages[index]), outputFilename("pdf"));
      return;
    }

    const zip = new window.JSZip();
    for (const range of ranges) {
      const bytes = await buildPdfFromPages(range.indexes.map((index) => pages[index]));
      zip.file(`PDF_Forge_pages_${range.label}.pdf`, bytes);
    }
    const zipBytes = await zip.generateAsync({ type: "uint8array" });
    downloadBytes(zipBytes, "PDF_Forge_split_ranges.zip", "application/zip");
  }

  async function renderPageToImage(page, format) {
    const file = state.files.find((record) => record.id === page.sourceFileId);
    if (!file) throw new Error("Source file missing.");

    if (page.kind === "image") {
      return {
        bytes: file.bytes,
        extension: file.type.includes("jpeg") || file.type.includes("jpg") ? "jpg" : file.type.includes("webp") ? "webp" : "png"
      };
    }

    const pdfPage = await file.pdfJsDoc.getPage(page.sourcePageIndex + 1);
    const viewport = pdfPage.getViewport({ scale: 2, rotation: page.rotation });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await pdfPage.render({ canvasContext: canvas.getContext("2d", { alpha: false }), viewport }).promise;

    const mime = format === "jpeg" ? "image/jpeg" : "image/png";
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, 0.92));
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      extension: format === "jpeg" ? "jpg" : "png"
    };
  }

  async function exportImages() {
    const pages = selectedPagesOrAll();
    const format = els.imageFormat.value;

    if (pages.length === 1) {
      const image = await renderPageToImage(pages[0], format);
      downloadBytes(image.bytes, `PDF_Forge_page_1.${image.extension}`, `image/${format}`);
      return;
    }

    const zip = new window.JSZip();
    for (let index = 0; index < pages.length; index += 1) {
      const image = await renderPageToImage(pages[index], format);
      zip.file(`PDF_Forge_page_${String(index + 1).padStart(2, "0")}.${image.extension}`, image.bytes);
    }
    const zipBytes = await zip.generateAsync({ type: "uint8array" });
    downloadBytes(zipBytes, "PDF_Forge_images.zip", "application/zip");
  }

  async function handlePrimaryAction() {
    try {
      if (!activePages().length) return;
      setStatus("Working", "Preparing the output locally in this browser.", false);

      if (state.activeTool === "delete") {
        const pages = selectedPages();
        if (!pages.length) throw new Error("Select at least one page to delete.");
        deletePages(pages.map((page) => page.id));
        return;
      }

      if (state.activeTool === "split") {
        await exportRanges();
        setStatus("Split exported", "The requested page range output is ready.", false);
        return;
      }

      if (state.activeTool === "pdfToImages") {
        await exportImages();
        setStatus("Images exported", "Rendered page images have been downloaded from the browser.", false);
        return;
      }

      if (state.activeTool === "extract" && !selectedPages().length) {
        throw new Error("Select at least one page to extract.");
      }

      const pages = state.activeTool === "extract"
        ? selectedPages()
        : state.activeTool === "imagesToPdf"
          ? activePages().filter((page) => page.kind === "image")
          : activePages();

      if (state.activeTool === "imagesToPdf" && !pages.length) {
        throw new Error("Add image files before using Images to PDF.");
      }

      await exportPdf(pages, outputFilename("pdf"));
      setStatus("Export complete", "Your forged PDF was created locally and downloaded.", false);
    } catch (error) {
      setStatus("Action failed", error.message, true);
    }
  }

  function clearWorkbench() {
    state.files = [];
    state.pages = [];
    state.selectedPageIds.clear();
    state.dragPageId = null;
    els.fileInput.value = "";
    renderThumbnails();
    setStatus("Ready", "All file processing happens in this browser. Nothing is uploaded by this project.", false);
  }

  els.fileInput.addEventListener("change", (event) => handleFiles(event.target.files));

  ["dragenter", "dragover"].forEach((eventName) => {
    els.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      els.dropzone.classList.add("is-dragging");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    els.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      els.dropzone.classList.remove("is-dragging");
    });
  });

  els.dropzone.addEventListener("drop", (event) => handleFiles(event.dataTransfer.files));

  els.toolButtons.forEach((button) => {
    button.addEventListener("click", () => selectTool(button.dataset.tool));
  });

  els.thumbnailGrid.addEventListener("click", (event) => {
    const card = event.target.closest(".page-card");
    if (!card) return;
    const pageId = card.dataset.pageId;
    const action = event.target.closest("[data-action]")?.dataset.action;

    if (action === "delete") {
      deletePages([pageId]);
    } else if (action === "rotate") {
      rotatePages([pageId], 90);
    } else {
      togglePageSelection(pageId);
    }
  });

  els.thumbnailGrid.addEventListener("dragstart", (event) => {
    const card = event.target.closest(".page-card");
    if (!card) return;
    state.dragPageId = card.dataset.pageId;
    card.classList.add("is-dragging");
    event.dataTransfer.effectAllowed = "move";
  });

  els.thumbnailGrid.addEventListener("dragend", (event) => {
    event.target.closest(".page-card")?.classList.remove("is-dragging");
    state.dragPageId = null;
  });

  els.thumbnailGrid.addEventListener("dragover", (event) => {
    if (event.target.closest(".page-card")) event.preventDefault();
  });

  els.thumbnailGrid.addEventListener("drop", (event) => {
    const target = event.target.closest(".page-card");
    if (!target) return;
    event.preventDefault();
    reorderPage(state.dragPageId, target.dataset.pageId);
  });

  els.selectAllButton.addEventListener("click", () => {
    activePages().forEach((page) => state.selectedPageIds.add(page.id));
    renderThumbnails();
  });

  els.deselectButton.addEventListener("click", () => {
    state.selectedPageIds.clear();
    renderThumbnails();
  });

  els.clearButton.addEventListener("click", clearWorkbench);
  els.primaryAction.addEventListener("click", handlePrimaryAction);

  els.rotateLeftButton.addEventListener("click", () => {
    const pages = selectedPages();
    if (!pages.length) {
      setStatus("Select pages", "Choose one or more thumbnails before rotating pages.", true);
      return;
    }
    rotatePages(pages.map((page) => page.id), -90);
  });

  els.rotateRightButton.addEventListener("click", () => {
    const pages = selectedPages();
    if (!pages.length) {
      setStatus("Select pages", "Choose one or more thumbnails before rotating pages.", true);
      return;
    }
    rotatePages(pages.map((page) => page.id), 90);
  });

  updateLibraryStatus();
  renderThumbnails();
  setStatus("Ready", "All file processing happens in this browser. Nothing is uploaded by this project.", false);
})();
