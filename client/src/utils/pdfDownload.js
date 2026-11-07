import api from '../lib/api';

/**
 * Detects whether the page is running inside an Android/iOS WebView (e.g. wrapper APK).
 */
export const isWebView = () => {
  if (typeof window === 'undefined') return false;
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  return /; wv\)/.test(ua) || !!window.ReactNativeWebView;
};

/**
 * Sanitizes a filename and ensures it ends with .pdf.
 */
export const safePdfName = (name, fallback = 'document.pdf') => {
  let clean = (name || fallback).trim().replace(/[\\/:*?"<>|]/g, '-');
  if (!clean.toLowerCase().endsWith('.pdf')) {
    clean += '.pdf';
  }
  return clean;
};

/**
 * Saves or downloads a jsPDF instance.
 * - Outside a WebView: calls doc.save(filename).
 * - Inside a WebView: uploads base64 to /sales/pdf-temp, obtains a one-time token,
 *   and sets window.location.href to trigger native download via the browser engine.
 *
 * @param {object} doc - jsPDF instance
 * @param {string} name - Output filename
 * @returns {Promise<boolean>}
 */
export const savePdf = async (doc, name) => {
  const filename = safePdfName(name);

  if (!isWebView()) {
    doc.save(filename);
    return true;
  }

  // Extract pure base64 without the "data:application/pdf;base64," prefix
  let base64 = '';
  if (doc && typeof doc.output === 'function') {
    base64 = doc.output('datauristring').split(',')[1];
  } else if (typeof doc === 'string') {
    base64 = doc.replace(/^data:[^;]+;base64,/, '');
  }

  if (!base64) {
    throw new Error('PDF data could not be generated.');
  }

  const res = await api.post('/sales/pdf-temp', {
    filename,
    base64,
  });

  const token = res.data?.token || res.data?.data?.token;
  if (!token) {
    throw new Error('Download token could not be obtained from server.');
  }

  const rawBase =
    import.meta.env.VITE_API_URL ||
    import.meta.env.VITE_API_BASE_URL ||
    api.defaults.baseURL ||
    '/api';
  const cleanBase = rawBase.replace(/\/+$/, '');
  window.location.href = `${cleanBase}/downloads/${token}`;
  return true;
};
