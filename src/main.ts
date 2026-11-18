import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureApp, setupSwagger } from './app-setup.js';
import { env } from './config/env.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    instrument: ObserveInstrument,
  });

  configureApp(app);
  setupSwagger(app);

  await app.listen(env.PORT);
}
await bootstrap();
