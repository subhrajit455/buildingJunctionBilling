require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const connectDB = require('./config/db');
const routes = require('./routes');
const { getPdf } = require('./utils/pdfTempStore');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

// Security HTTP headers
app.use(helmet());

// CORS configuration
app.use(
  cors({
    origin: [process.env.CLIENT_URL , 'http://localhost:5173',  'http://localhost:5174'],
    credentials: true,
  })
);

// HTTP request logger
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

// Cookie parsing (uses cookie-parser if installed, otherwise built-in fallback)
try {
  const cookieParser = require('cookie-parser');
  app.use(cookieParser());
} catch {
  app.use((req, res, next) => {
    req.cookies = req.cookies || {};
    if (req.headers.cookie) {
      req.headers.cookie.split(';').forEach((cookie) => {
        const parts = cookie.split('=');
        if (parts.length >= 2) {
          req.cookies[parts[0].trim()] = decodeURIComponent(parts.slice(1).join('=').trim());
        }
      });
    }
    next();
  });
}

// Body parsing (support up to 20mb for base64 PDF uploads)
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));

// Public Download Route (no auth, for Android WebView / direct browser downloads)
app.get('/downloads/:token', (req, res) => {
  const { token } = req.params;
  const pdf = getPdf(token);
  if (!pdf) {
    return res.status(404).send('Download link expired or invalid.');
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
  res.setHeader('Content-Length', pdf.buffer.length);
  return res.end(pdf.buffer);
});

// API Base Routes
app.use('/api', routes);

// Fallback route for root API check
app.get('/', (req, res) => {
  res.json({
    name: 'Building Junction API',
    status: 'online',
    healthCheck: '/api/health',
  });
});

// 404 & Central Error Handling
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();
  const { ensureDefaultExpenseCategories } = require('./services/expenseCategoryService');
  const { startRecurringExpenseScheduler } = require('./services/recurringExpenseScheduler');
  await ensureDefaultExpenseCategories();
  startRecurringExpenseScheduler();
  return app.listen(PORT, () => {
    console.log(`[Server] Running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
    console.log(`[Server] Health check: http://localhost:${PORT}/api/health`);
  });
};

if (require.main === module) {
  startServer().catch((error) => {
    console.error(`[Server startup error] ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = app;

