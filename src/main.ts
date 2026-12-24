import { type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureApp, setupSwagger } from './app-setup.js';
import { env } from './config/env.js';

const ALL_LOG_LEVELS: LogLevel[] = [
  'fatal',
  'error',
  'warn',
  'log',
  'debug',
  'verbose',
];

function enabledLogLevels(): LogLevel[] {
  const index = ALL_LOG_LEVELS.indexOf(env.LOG_LEVEL);
  return index >= 0
    ? ALL_LOG_LEVELS.slice(0, index + 1)
    : ['error', 'warn', 'log'];
}

async function bootstrap() {
  const observeEnabled = Boolean(env.OBSERVE_APP_KEY && env.OBSERVE_APP_SECRET);
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    logger: enabledLogLevels(),
    ...(observeEnabled ? { instrument: ObserveInstrument } : {}),
  });

  configureApp(app);
  setupSwagger(app);

  await app.listen(env.PORT);
}
await bootstrap();
