export const brandLogoUrl = '/logo-mark.png';

const readToken = (tokenName) => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim();
  if (!value) throw new Error(`Missing theme token: ${tokenName}`);
  return value;
};

const tokenToRgb = (tokenName) => {
  const value = readToken(tokenName);
  const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(value);
  if (!match) throw new Error(`Theme token ${tokenName} must be a six-digit hex color.`);
  return match.slice(1).map((channel) => parseInt(channel, 16));
};

export const getThemeColor = readToken;

export const getBrandColors = () => ({
  primary: tokenToRgb('--primary'),
  primaryLight: tokenToRgb('--primary-light'),
  text: tokenToRgb('--text'),
  muted: tokenToRgb('--muted'),
  border: tokenToRgb('--border'),
  card: tokenToRgb('--card'),
  surface: tokenToRgb('--surface'),
  success: tokenToRgb('--success-foreground'),
  successSoft: tokenToRgb('--success-soft'),
  danger: tokenToRgb('--danger-foreground'),
  dangerSoft: tokenToRgb('--danger-soft'),
  warning: tokenToRgb('--warning-foreground'),
  warningSoft: tokenToRgb('--warning-soft'),
});

export const getPdfLogoSize = (pdfDoc, logoData, maxHeight = 15.875) => {
  const { width, height } = pdfDoc.getImageProperties(logoData);
  if (!width || !height) throw new Error('Unable to determine the logo dimensions.');
  return {
    width: (maxHeight * width) / height,
    height: maxHeight,
  };
};

export const loadBrandLogoDataUrl = async () => {
  const response = await fetch(brandLogoUrl);
  if (!response.ok) throw new Error('Unable to load the Building Junction logo for PDF export.');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Unable to read the Building Junction logo.'));
    reader.readAsDataURL(blob);
  });
};
