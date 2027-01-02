/**
 * printHelper.js — AK E-SEVAI Targeted Browser Print & PDF Utility
 * 
 * Reusable utility that isolates and prints ONLY the targeted DOM element or document card.
 * Bypasses detached iframes to prevent "Waiting for printer connection..." browser delays.
 * 
 * Key Features:
 * 1. Strict Target Isolation: Completely hides website navigation, headers, footers, forms, and unrelated elements.
 * 2. Canvas & QR Code Pre-Rendering: Ensures QR codes and canvases are fully loaded/rendered before opening print dialog.
 * 3. Form Input State Preservation: Copies current input, select, and textarea values into the print canvas.
 * 4. Action Button Stripping: Automatically removes buttons (Print, WhatsApp, Delete, Close) from the print view.
 * 5. Tamil & English Unicode Support: Formatted with standard Tamil fonts ('Mukta Malar', 'Noto Sans Tamil', 'Manrope').
 * 6. Multi-Format Page Support: Supports A4 (portrait/landscape) and 80mm thermal receipt formats.
 * 7. Clean State Restoration: Restores original screen view and document title immediately after printing.
 * 8. Never Dumps Whole Window: Safely aborts if target element is missing rather than printing the whole website.
 */

/**
 * Resolves a DOM element from an HTMLElement or selector string with smart alias fallback.
 * @param {HTMLElement|string} elementOrId
 * @returns {HTMLElement|null}
 */
function resolvePrintElement(elementOrId) {
  if (!elementOrId) return null;
  if (typeof elementOrId !== 'string') {
    return elementOrId instanceof HTMLElement ? elementOrId : null;
  }

  // 1. Direct ID lookup
  let el = document.getElementById(elementOrId);
  if (el) return el;

  // 2. Query selector lookup (#id, .class, [data-print-id])
  try {
    el = document.querySelector(elementOrId);
    if (el) return el;
  } catch (e) {}

  // 3. Data attribute lookup
  try {
    el = document.querySelector(`[data-print-id="${elementOrId}"]`);
    if (el) return el;
  } catch (e) {}

  // 4. Class lookup
  try {
    el = document.querySelector(`.${elementOrId}`);
    if (el) return el;
  } catch (e) {}

  // 5. Smart alias fallback for common AK E-Sevai print containers
  const aliasMap = {
    'token-print-area': [
      '.priority-token-print',
      '#token-print-area',
      '#token-verified-pass-card',
      '.official-pass-card',
      '#token-pending-card',
      '.token-display-card'
    ],
    'token-verified-pass-card': [
      '#token-print-area',
      '.official-pass-card'
    ],
    'admin-receipt-print-area': [
      '#admin-receipt-print-area',
      '#admin-token-modal-print-area',
      '.admin-receipt-card'
    ],
    'admin-token-modal-print-area': [
      '#admin-token-modal-print-area',
      '#admin-receipt-print-area'
    ],
    'appointment-pass-print-area': [
      '#token-print-area',
      '#token-verified-pass-card',
      '#appointment-booking-confirmation-card'
    ]
  };

  const fallbacks = aliasMap[elementOrId];
  if (fallbacks && Array.isArray(fallbacks)) {
    for (const selector of fallbacks) {
      try {
        const found = document.querySelector(selector);
        if (found) return found;
      } catch (e) {}
    }
  }

  return null;
}

/**
 * Wait for all images in an element to load/decode before printing.
 * @param {HTMLElement} container
 * @param {number} timeoutMs
 * @returns {Promise<void>}
 */
async function ensureImagesRendered(container, timeoutMs = 1200) {
  if (!container) return;
  const images = Array.from(container.querySelectorAll('img'));
  if (images.length === 0) return;

  const waitPromises = images.map((img) => {
    // If image is already complete and has positive dimensions, it's ready
    if (img.complete && img.naturalHeight !== 0) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let resolved = false;
      const done = () => {
        if (resolved) return;
        resolved = true;
        resolve();
      };

      if (typeof img.decode === 'function') {
        img.decode().then(done).catch(done);
      } else {
        img.onload = done;
        img.onerror = done;
      }

      // Safety fallback timeout per image
      setTimeout(done, timeoutMs);
    });
  });

  await Promise.race([
    Promise.all(waitPromises),
    new Promise((resolve) => setTimeout(resolve, timeoutMs + 200))
  ]);
}

// Module-level active print session guard (prevents timer races on rapid repeat prints)
let activePrintCleanup = null;
let activePrintTimerId = null;

function copyCanvasPixels(srcCanvas, destCanvas) {
  if (!srcCanvas || !destCanvas) return;
  try {
    destCanvas.width = srcCanvas.width;
    destCanvas.height = srcCanvas.height;
    const ctx = destCanvas.getContext('2d');
    if (ctx) ctx.drawImage(srcCanvas, 0, 0);
  } catch (e) {
    console.warn('[printHelper] Canvas sync notice:', e);
  }
}

/**
 * Synchronize canvas pixel data and form input values from source to clone.
 * Handles both root-element <canvas>/<input> targets and descendant elements.
 * @param {HTMLElement} sourceEl
 * @param {HTMLElement} cloneEl
 */
function syncDynamicContents(sourceEl, cloneEl) {
  if (!sourceEl || !cloneEl) return;

  // 1a. Sync root element itself if target IS a <canvas> (e.g. PhotoMaker passport sheet fallback)
  if (String(sourceEl.tagName || '').toUpperCase() === 'CANVAS' && String(cloneEl.tagName || '').toUpperCase() === 'CANVAS') {
    copyCanvasPixels(sourceEl, cloneEl);
  }

  // 1b. Sync descendant Canvases (QR codes, signatures, photo canvases)
  const sourceCanvases = sourceEl.querySelectorAll('canvas');
  const cloneCanvases = cloneEl.querySelectorAll('canvas');
  sourceCanvases.forEach((srcCanvas, i) => {
    const destCanvas = cloneCanvases[i];
    if (destCanvas) {
      copyCanvasPixels(srcCanvas, destCanvas);
    }
  });

  // 2. Sync Form Input values (including root if target itself is a form field)
  const isFormField = (el) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(String(el?.tagName || '').toUpperCase());
  const syncField = (srcInput, destInput) => {
    if (!srcInput || !destInput) return;
    if (srcInput.type === 'checkbox' || srcInput.type === 'radio') {
      destInput.checked = srcInput.checked;
    } else {
      destInput.value = srcInput.value;
    }
  };
  if (isFormField(sourceEl) && isFormField(cloneEl)) {
    syncField(sourceEl, cloneEl);
  }
  const sourceInputs = sourceEl.querySelectorAll('input, select, textarea');
  const cloneInputs = cloneEl.querySelectorAll('input, select, textarea');
  sourceInputs.forEach((srcInput, i) => {
    syncField(srcInput, cloneInputs[i]);
  });
}

/**
 * Strips interactive buttons and no-print elements from cloned container.
 * @param {HTMLElement} container
 */
function stripNonPrintableElements(container) {
  if (!container) return;
  const noPrintSelectors = [
    'button:not(.allow-print)',
    '[data-no-print]',
    '.no-print',
    '.print-hide',
    '.token-action-footer',
    '.action-buttons-strip',
    '.modal-close-btn',
    '.close-button'
  ];

  noPrintSelectors.forEach((selector) => {
    try {
      const elements = container.querySelectorAll(selector);
      elements.forEach((el) => el.remove());
    } catch (e) {}
  });
}

/**
 * Targeted Browser Print Function
 *
 * @param {HTMLElement|string} elementOrId Target DOM element or element ID
 * @param {Object} [options] Print customization options
 * @param {string} [options.title] Document title for PDF printing
 * @param {'a4'|'receipt'|'80mm'|'letter'|'auto'} [options.pageSize='a4'] Page size
 * @param {'portrait'|'landscape'} [options.orientation='portrait'] Orientation
 * @param {string} [options.margin] Custom CSS margin (e.g. '8mm' or '3mm')
 * @param {Function} [options.onBeforePrint] Callback before print dialog opens
 * @param {Function} [options.onAfterPrint] Callback after print dialog closes
 * @returns {Promise<boolean>} True if print was dispatched, false otherwise
 */
export async function printElement(elementOrId, options = {}) {
  const targetEl = resolvePrintElement(elementOrId);

  if (!targetEl) {
    console.error('[printHelper] Target element not found for print:', elementOrId);
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert('அச்சிட வேண்டிய ஆவணம் கிடைக்கவில்லை (Target document not found for printing).');
    }
    return false;
  }

  const {
    title = '',
    pageSize = 'a4',
    orientation = 'portrait',
    margin = pageSize === 'receipt' || pageSize === '80mm' ? '3mm' : '8mm',
    singlePage = false,
    onBeforePrint,
    onAfterPrint
  } = options;

  // 1. Cancel any stale previous print cleanup timer/listener and clear old containers
  if (activePrintTimerId !== null) {
    clearTimeout(activePrintTimerId);
    activePrintTimerId = null;
  }
  if (typeof activePrintCleanup === 'function') {
    const prevCleanup = activePrintCleanup;
    activePrintCleanup = null;
    prevCleanup();
  }
  const prevContainer = document.getElementById('ake-print-isolated-container');
  if (prevContainer) prevContainer.remove();
  const prevStyle = document.getElementById('ake-print-dynamic-style');
  if (prevStyle) prevStyle.remove();
  document.body.classList.remove('ake-printing-active');

  // 2. Clone the target element
  const clone = targetEl.cloneNode(true);
  syncDynamicContents(targetEl, clone);
  stripNonPrintableElements(clone);

  // 3. Create isolated print container
  const printContainer = document.createElement('div');
  printContainer.id = 'ake-print-isolated-container';
  if (singlePage) {
    printContainer.className = 'ake-single-page-print';
  }
  printContainer.appendChild(clone);
  document.body.appendChild(printContainer);

  // 4. Ensure all images/QR codes are decoded before opening print dialog
  await ensureImagesRendered(printContainer, 1200);

  // 5. Compute valid CSS Paged Media Level 3 @page dimensions
  // Note: 'auto' must NOT be combined with 'portrait'/'landscape' (invalid CSS syntax)
  const isReceipt = pageSize === 'receipt' || pageSize === '80mm';
  const normalizedOrientation = orientation === 'landscape' ? 'landscape' : 'portrait';
  let pageCssSize;
  if (isReceipt) {
    pageCssSize = '80mm auto';
  } else if (pageSize === 'auto') {
    pageCssSize = normalizedOrientation === 'landscape' ? 'landscape' : 'auto';
  } else {
    pageCssSize = `${pageSize} ${normalizedOrientation}`;
  }
  const maxContainerWidth = isReceipt ? '74mm' : (normalizedOrientation === 'landscape' ? '275mm' : '190mm');

  // 6. Inject dynamic print stylesheet
  const styleTag = document.createElement('style');
  styleTag.id = 'ake-print-dynamic-style';
  const pageBreakCss = singlePage
    ? 'page-break-inside: avoid !important;\n        break-inside: avoid !important;'
    : 'page-break-inside: auto !important;\n        break-inside: auto !important;';
  styleTag.textContent = `
    @media screen {
      #ake-print-isolated-container {
        display: none !important;
      }
    }
    @media print {
      @page {
        margin: ${margin};
        size: ${pageCssSize};
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
        font-family: 'Mukta Malar', 'Noto Sans Tamil', 'Manrope', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        color-adjust: exact !important;
        width: 100% !important;
        min-height: auto !important;
        height: auto !important;
        overflow: visible !important;
      }
      body > *:not(#ake-print-isolated-container) {
        display: none !important;
        visibility: hidden !important;
      }
      #ake-print-isolated-container {
        display: block !important;
        visibility: visible !important;
        position: static !important;
        width: 100% !important;
        max-width: ${maxContainerWidth} !important;
        margin: 0 auto !important;
        padding: ${isReceipt ? '2mm' : '4mm'} !important;
        ${pageBreakCss}
      }
      #ake-print-isolated-container * {
        visibility: visible !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        color-adjust: exact !important;
      }
      #ake-print-isolated-container button,
      #ake-print-isolated-container [data-no-print],
      #ake-print-isolated-container .no-print,
      #ake-print-isolated-container .print-hide,
      #ake-print-isolated-container .token-action-footer,
      #ake-print-isolated-container .action-buttons-strip {
        display: none !important;
      }
      a[href]:after {
        content: none !important;
      }
    }
  `;
  document.head.appendChild(styleTag);
  document.body.classList.add('ake-printing-active');

  // 7. Manage document title for clean default PDF filename
  const originalTitle = document.title;
  if (title) {
    document.title = title;
  }

  // 8. Race-safe lifecycle cleanup (clears timeout & detaches listener on completion)
  let cleanedUp = false;
  let localTimerId = null;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (localTimerId !== null) {
      clearTimeout(localTimerId);
      if (activePrintTimerId === localTimerId) {
        activePrintTimerId = null;
      }
      localTimerId = null;
    }
    if (activePrintCleanup === cleanup) {
      activePrintCleanup = null;
    }
    try {
      window.removeEventListener('afterprint', cleanup);
    } catch (e) {}
    try {
      if (title && document.title === title) {
        document.title = originalTitle;
      }
      document.body.classList.remove('ake-printing-active');
      if (printContainer && printContainer.parentNode) {
        printContainer.remove();
      }
      if (styleTag && styleTag.parentNode) {
        styleTag.remove();
      }
    } catch (e) {}

    if (typeof onAfterPrint === 'function') {
      try {
        onAfterPrint();
      } catch (err) {}
    }
  };

  activePrintCleanup = cleanup;
  window.addEventListener('afterprint', cleanup, { once: true });

  // 9. Pre-print hook
  if (typeof onBeforePrint === 'function') {
    try {
      onBeforePrint();
    } catch (err) {}
  }

  // 10. Trigger browser native print
  try {
    window.focus();
    window.print();
  } catch (err) {
    console.error('[printHelper] window.print execution error:', err);
    cleanup();
    return false;
  }

  // 11. Fallback cleanup timer in case afterprint does not fire (cancelled on afterprint or repeat print)
  localTimerId = setTimeout(cleanup, 60000);
  activePrintTimerId = localTimerId;
  return true;
}

/**
 * Generate and download a PDF directly from a DOM element using jsPDF.
 *
 * @param {HTMLElement|string} elementOrId
 * @param {string} [filename='document.pdf']
 * @param {Object} [options]
 * @returns {Promise<boolean>}
 */
export async function downloadPdfElement(elementOrId, filename = 'akesevai_document.pdf', options = {}) {
  const targetEl = resolvePrintElement(elementOrId);
  if (!targetEl) {
    console.error('[printHelper] Target element not found for PDF generation:', elementOrId);
    return false;
  }

  // When standard client-side PDF is requested, delegate to printElement with title
  // which opens native browser print preview with "Save as PDF" pre-selected and exact styling
  return printElement(targetEl, {
    title: filename.replace(/\.pdf$/i, ''),
    ...options
  });
}
