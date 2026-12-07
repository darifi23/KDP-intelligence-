import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { env } from './config/env.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import booksRoutes from './routes/books.js';
import salesRoutes from './routes/sales.js';
import advertisingRoutes from './routes/advertising.js';
import trendsRoutes from './routes/trends.js';
import researchRoutes from './routes/research.js';
import financeRoutes from './routes/finance.js';
import aiRoutes from './routes/ai.js';
import automationRoutes from './routes/automation.js';
import importsRoutes from './routes/imports.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  if (env.NODE_ENV !== 'test') app.use(morgan('dev'));
  app.use('/api/v1', apiLimiter);

  app.get('/health', (_req, res) => res.json({ success: true, status: 'ok', service: 'kdp-intelligence-server' }));
  app.get('/', (_req, res) => res.json({ success: true, service: 'KDP Intelligence API', version: 'v1', docs: '/api/v1' }));

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use('/api/v1/books', booksRoutes);
  app.use('/api/v1/sales', salesRoutes);
  app.use('/api/v1/advertising', advertisingRoutes);
  app.use('/api/v1/trends', trendsRoutes);
  app.use('/api/v1/research', researchRoutes);
  app.use('/api/v1/finance', financeRoutes);
  app.use('/api/v1/ai', aiRoutes);
  app.use('/api/v1/automation', automationRoutes);
  app.use('/api/v1/imports', importsRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
export default createApp;
