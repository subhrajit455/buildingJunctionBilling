const crypto = require('crypto');

// In-memory Map: token -> { filename, buffer, expiresAt }
const pdfStore = new Map();

// Periodic cleanup interval for expired tokens (every 1 minute)
const CLEANUP_INTERVAL_MS = 60 * 1000;
const EXPIRY_MS = 5 * 60 * 1000; // 5 minutes

setInterval(() => {
  const now = Date.now();
  for (const [token, data] of pdfStore.entries()) {
    if (data.expiresAt < now) {
      pdfStore.delete(token);
    }
  }
}, CLEANUP_INTERVAL_MS).unref();

/**
 * Stores a base64 PDF buffer with a 5-minute expiry.
 * @param {{ filename: string, base64: string }} param0
 * @returns {string} token
 */
const storePdf = ({ filename, base64 }) => {
  if (!base64) {
    throw new Error('PDF base64 content is required');
  }

  const token = crypto.randomBytes(24).toString('hex');
  const cleanName = (filename || 'invoice.pdf').replace(/[\\/:*?"<>|]/g, '-');
  const buffer = Buffer.from(base64, 'base64');

  pdfStore.set(token, {
    filename: cleanName.endsWith('.pdf') ? cleanName : `${cleanName}.pdf`,
    buffer,
    expiresAt: Date.now() + EXPIRY_MS,
  });

  return token;
};

/**
 * Retrieves the stored PDF buffer if token is valid and not expired.
 * @param {string} token
 * @returns {{ filename: string, buffer: Buffer } | null}
 */
const getPdf = (token) => {
  if (!token) return null;
  const item = pdfStore.get(token);
  if (!item) return null;

  if (item.expiresAt < Date.now()) {
    pdfStore.delete(token);
    return null;
  }

  return item;
};

module.exports = {
  storePdf,
  getPdf,
};
