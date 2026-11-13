const Settings = require('../models/Settings');

const VAIS_BUCKET_BASE_URL = 'https://apibucket.vais.co.in/api/v1/user';

/**
 * Retrieves the VaisBucket API key from environment variables or database settings.
 * @returns {Promise<string>}
 */
const getVaisBucketApiKey = async () => {
  if (process.env.VAIS_BUCKET_API_KEY && process.env.VAIS_BUCKET_API_KEY.trim()) {
    return process.env.VAIS_BUCKET_API_KEY.trim();
  }

  try {
    const settings = await Settings.findOne().select('vaisBucketApiKey').lean();
    if (settings?.vaisBucketApiKey && settings.vaisBucketApiKey.trim()) {
      return settings.vaisBucketApiKey.trim();
    }
  } catch (err) {
    // Ignore settings fetch error and fall through
  }

  return '';
};

/**
 * Uploads a file buffer to VaisBucket cloud storage.
 *
 * @param {Object} params
 * @param {Buffer} params.buffer File buffer
 * @param {string} params.originalname File name
 * @param {string} params.mimetype File MIME type
 * @param {string} [params.folderId] Optional destination folder ID
 * @param {string} [params.visibility] 'public' (default) or 'private'
 * @returns {Promise<Object>} Uploaded file metadata
 */
const uploadToVaisBucket = async ({
  buffer,
  originalname,
  mimetype,
  folderId = null,
  visibility = 'public',
}) => {
  const apiKey = await getVaisBucketApiKey();
  if (!apiKey) {
    throw new Error(
      'VaisBucket API Key is not configured. Please set VAIS_BUCKET_API_KEY in .env or Settings.'
    );
  }

  const formData = new FormData();
  const fileBlob = new Blob([buffer], { type: mimetype || 'application/octet-stream' });
  formData.append('file', fileBlob, originalname || 'attachment');
  formData.append('visibility', visibility || 'public');
  if (folderId) {
    formData.append('folderId', folderId);
  }

  const response = await fetch(`${VAIS_BUCKET_BASE_URL}/files/upload`, {
    method: 'POST',
    headers: {
      'X-API-Key': apiKey,
    },
    body: formData,
  });

  const json = await response.json().catch(() => null);

  if (!response.ok || !json?.success) {
    const errMsg = json?.message || `VaisBucket upload failed with status ${response.status}`;
    throw new Error(errMsg);
  }

  return json.data;
};

/**
 * Deletes a file from VaisBucket by file ID.
 *
 * @param {string} fileId
 * @returns {Promise<boolean>}
 */
const deleteFromVaisBucket = async (fileId) => {
  if (!fileId) return false;

  const apiKey = await getVaisBucketApiKey();
  if (!apiKey) return false;

  try {
    const response = await fetch(`${VAIS_BUCKET_BASE_URL}/files/${fileId}`, {
      method: 'DELETE',
      headers: {
        'X-API-Key': apiKey,
      },
    });
    return response.ok;
  } catch (err) {
    console.warn(`[VaisBucket] Failed to delete file ${fileId}:`, err.message);
    return false;
  }
};

module.exports = {
  getVaisBucketApiKey,
  uploadToVaisBucket,
  deleteFromVaisBucket,
};

