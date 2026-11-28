// POST /v1/webhooks/resend and /v1/webhooks/sms/{provider} (brief §10). The signature or shared
// secret is checked on the raw body before anything else; a bad one gets 401 and changes nothing.
import { timingSafeEqual } from 'node:crypto';

import type { FastifyInstance, FastifyRequest } from 'fastify';

import { verifySvix } from '../../integrations/email/svix.ts';
import {
  parseDeliveryReport,
  type SmsProviderName,
} from '../../integrations/sms/delivery-reports.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import { resendEventSchema, type DeliveryReports } from './reports.ts';

const SMS_PROVIDERS: readonly SmsProviderName[] = ['africastalking', 'termii'];

function header(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return typeof value === 'string' ? value : undefined;
}

function sameSecret(given: string | undefined, expected: string): boolean {
  if (given === undefined) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface WebhookSecrets {
  resend?: string | undefined;
  sms?: string | undefined;
}

export function deliveryWebhookRoutes(reports: DeliveryReports, secrets: WebhookSecrets) {
  return (app: FastifyInstance): Promise<void> => {
    // Raw bodies: signatures are over the exact bytes received.
    app.removeAllContentTypeParsers();
    app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: 65_536 }, (_req, body, done) => {
      done(null, body);
    });
    const raw = (request: FastifyRequest) =>
      Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    const config = {
      rateLimit: { max: 600, timeWindow: 60_000, keyGenerator: (r: FastifyRequest) => r.ip },
    };

    addRoute(app, 'emailEvents', { config }, async (request, reply) => {
      const body = raw(request);
      const result =
        secrets.resend === undefined
          ? 'not_configured'
          : verifySvix(
              secrets.resend,
              {
                id: header(request, 'svix-id'),
                timestamp: header(request, 'svix-timestamp'),
                signature: header(request, 'svix-signature'),
              },
              body,
            );
      if (result !== 'ok') {
        request.log.warn(
          { event: 'webhook.rejected', source: 'resend', reason: result },
          'webhook rejected',
        );
        throw new AppError('AUTH-001', { message: 'invalid webhook signature' });
      }
      let event;
      try {
        event = resendEventSchema.parse(JSON.parse(body.toString('utf8')));
      } catch {
        throw new AppError('SYS-400', { message: 'unexpected Resend event body' });
      }
      const outcome = await reports.email(event);
      request.log.info(
        { event: 'webhook.received', source: 'resend', type: event.type, outcome },
        'webhook',
      );
      return reply.code(200).send();
    });

    addRoute(app, 'smsDeliveryReport', { config }, async (request, reply) => {
      const { provider } = request.params as { provider: string };
      if (!SMS_PROVIDERS.includes(provider as SmsProviderName))
        throw new AppError('SYS-404', { message: 'unknown SMS provider' });
      const { secret } = request.query as { secret?: string };
      if (secrets.sms === undefined || !sameSecret(secret, secrets.sms)) {
        request.log.warn(
          { event: 'webhook.rejected', source: provider, reason: 'bad_secret' },
          'webhook rejected',
        );
        throw new AppError('AUTH-001', { message: 'invalid webhook secret' });
      }
      const report = parseDeliveryReport(
        provider as SmsProviderName,
        header(request, 'content-type'),
        raw(request),
      );
      if (!report) throw new AppError('SYS-400', { message: 'unexpected delivery report body' });
      const outcome = await reports.sms(provider as SmsProviderName, report);
      request.log.info(
        { event: 'webhook.received', source: provider, status: report.status, outcome },
        'webhook',
      );
      return reply.code(200).send();
    });
    return Promise.resolve();
  };
}
