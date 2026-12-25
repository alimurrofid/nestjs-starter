import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { createValidationPipe } from './common/pipes/validation.pipe.js';
import {
  collectRouteMetadata,
  defaultOperationId,
  enrichOpenApiDocument,
} from './common/swagger/enrich-openapi.js';
import {
  ErrorResponse,
  PaginationMeta,
} from './common/swagger/openapi.models.js';
import { corsOrigins, env, isProduction } from './config/env.js';

export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api');
  (
    app as unknown as { useBodyParser(type: string, options: object): void }
  ).useBodyParser('json', { limit: '1mb' });
  app.use(cookieParser());
  app.use(
    helmet(
      isProduction
        ? undefined
        : {
            contentSecurityPolicy: {
              directives: {
                ...helmet.contentSecurityPolicy.getDefaultDirectives(),
                'upgrade-insecure-requests': null,
              },
            },
            hsts: false,
          },
    ),
  );
  app.use(
    '/api/auth',
    (_request: Request, response: Response, next: NextFunction) => {
      response.setHeader(
        'Cache-Control',
        'no-store, no-cache, must-revalidate, proxy-revalidate',
      );
      response.setHeader('Pragma', 'no-cache');
      response.setHeader('Expires', '0');
      next();
    },
  );
  app.useGlobalPipes(createValidationPipe());

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Accept',
      'X-Requested-With',
      'X-CSRF-Token',
      'X-Request-ID',
    ],
    exposedHeaders: ['X-Request-ID', 'Retry-After'],
  });

  if (env.TRUST_PROXY) {
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
  }
  app.enableShutdownHooks();
}

export function buildOpenApiDocument(app: INestApplication) {
  const routeMeta = collectRouteMetadata(app);
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Starter API')
      .setVersion('1.0.0')
      .setOpenAPIVersion('3.1.0')
      .addServer('/api')
      .setDescription(
        'Starter backend HTTP contract with standardized success and error envelopes.',
      )
      .addCookieAuth(
        'access_token',
        {
          type: 'apiKey',
          in: 'cookie',
          name: 'access_token',
        },
        'access_token',
      )
      .addCookieAuth(
        'refresh_token',
        {
          type: 'apiKey',
          in: 'cookie',
          name: 'refresh_token',
        },
        'refresh_token',
      )
      .addApiKey({ type: 'apiKey', in: 'header', name: 'X-CSRF-Token' }, 'csrf')
      .build(),
    {
      extraModels: [ErrorResponse, PaginationMeta],
      operationIdFactory: defaultOperationId,
    },
  );
  return enrichOpenApiDocument(document, routeMeta);
}

export function setupSwagger(app: INestApplication): void {
  if (isProduction) {
    return;
  }
  SwaggerModule.setup('api/docs', app, buildOpenApiDocument(app), {
    swaggerOptions: {
      persistAuthorization: true,
    },
  });
}
