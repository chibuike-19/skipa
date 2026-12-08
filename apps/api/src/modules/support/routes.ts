// Help and support routes (PRD 9.2): the help chat, shopper tickets, the store inbox and FAQs,
// and the super admin's view of every ticket and the platform FAQs.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { TicketCategory, TicketStatus } from '@skipa/domain/support';

import {
  requireDevice,
  requirePermission,
  requireSession,
  type StaffIdentity,
} from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { FaqInput, SupportService, TicketActor } from './service.ts';

const shopper = (request: FastifyRequest) => ({
  deviceId: request.auth.deviceId,
  shopperId: request.auth.shopperId,
  appVersion: request.auth.client?.version,
});
const staff = (request: FastifyRequest) => request.auth.user as StaffIdentity;
const ticketParam = (request: FastifyRequest) => (request.params as { ticketId: string }).ticketId;
const faqParam = (request: FastifyRequest) => (request.params as { faqId: string }).faqId;
const organisationOf = (user: StaffIdentity) => {
  if (user.organisationId === null) throw new AppError('AUTH-005', { message: 'no organisation' });
  return user.organisationId;
};

export function supportRoutes(support: SupportService) {
  return (app: FastifyInstance): Promise<void> => {
    const device = requireDevice();
    const replier = requirePermission('support.reply');
    /** Ticket conversations: the shopper's device or account, or staff who may reply. */
    const either = async (request: FastifyRequest) => {
      if (request.auth.user) await replier(request);
      else await device(request);
    };
    const actor = (request: FastifyRequest): TicketActor =>
      request.auth.user
        ? { kind: 'staff', user: request.auth.user }
        : { kind: 'shopper', caller: shopper(request) };
    const subject = (r: FastifyRequest) =>
      r.auth.user
        ? `user:${r.auth.user.id}`
        : r.auth.deviceId !== undefined
          ? `device:${r.auth.deviceId}`
          : `shopper:${r.auth.shopperId ?? 'none'}`;
    const store = (permission: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['store'] }),
      requirePermission(permission),
    ];
    const admin = (permission: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['admin'] }),
      requirePermission(permission),
    ];

    // Help chat (HP-01–05, HP-15).
    addRoute(app, 'listSuggestedFaqs', { preHandler: device }, (request) =>
      support.suggested(
        shopper(request),
        request.query as { screen?: string; branchId?: string; orderId?: string },
      ),
    );
    addRoute(
      app,
      'matchFaq',
      {
        preHandler: device,
        // AD §6.2: FAQ match 30/min per device.
        config: {
          rateLimit: {
            max: 30,
            timeWindow: 60_000,
            keyGenerator: (r: FastifyRequest) => `faq:${subject(r)}`,
          },
        },
      },
      (request) =>
        support.match(shopper(request), request.body as Parameters<SupportService['match']>[1]),
    );

    addRoute(
      app,
      'sendHelpFeedback',
      {
        preHandler: device,
        config: {
          rateLimit: {
            max: 30,
            timeWindow: 60_000,
            keyGenerator: (r: FastifyRequest) => `faq-feedback:${subject(r)}`,
          },
        },
      },
      async (request, reply) => {
        const { questionId } = request.params as { questionId: string };
        await support.questionFeedback(
          shopper(request),
          questionId,
          (request.body as { helped: boolean }).helped,
        );
        return reply.code(204).send();
      },
    );

    // Shopper tickets (HP-07–09, HP-14, SH-27).
    addRoute(
      app,
      'createTicket',
      { preHandler: device, config: { idempotency: { subject } } },
      async (request, reply) => {
        const ticket = await support.create(
          shopper(request),
          request.body as Parameters<SupportService['create']>[1] & { category: TicketCategory },
        );
        reply.code(201);
        return ticket;
      },
    );
    addRoute(app, 'listMyTickets', { preHandler: device }, (request) =>
      support.listMine(shopper(request), request.query as { cursor?: string; limit?: number }),
    );
    addRoute(app, 'listTicketMessages', { preHandler: either }, (request) =>
      support.messages(actor(request), ticketParam(request)),
    );
    addRoute(
      app,
      'postTicketMessage',
      { preHandler: either, config: { idempotency: { subject } } },
      async (request, reply) => {
        const message = await support.postMessage(
          actor(request),
          ticketParam(request),
          request.body as { body: string; clientMessageId: string; internalNote?: boolean },
        );
        reply.code(201);
        return message;
      },
    );
    addRoute(app, 'rateSupport', { preHandler: device }, async (request, reply) => {
      await support.rate(
        shopper(request),
        ticketParam(request),
        (request.body as { score: number }).score,
      );
      return reply.code(204).send();
    });

    // Store inbox (HP-08, HP-10–13).
    addRoute(app, 'listInbox', { preHandler: store('support.reply') }, (request) =>
      support.inbox(
        staff(request),
        request.query as { branchId?: string; status?: string; late?: boolean; cursor?: string },
      ),
    );
    addRoute(app, 'getInboxTicket', { preHandler: store('support.reply') }, (request) =>
      support.inboxTicket(staff(request), ticketParam(request)),
    );
    addRoute(app, 'updateTicket', { preHandler: store('support.reply') }, (request) =>
      support.setStatus(
        staff(request),
        ticketParam(request),
        (request.body as { status: TicketStatus }).status,
      ),
    );
    addRoute(app, 'escalateTicket', { preHandler: store('support.escalate') }, (request) =>
      support.escalate(staff(request), ticketParam(request), request.body ?? {}),
    );

    // Store FAQs (HP-02): every store role reads; head office edits.
    addRoute(app, 'listUnmatchedQuestions', { preHandler: store('support.reply') }, (request) =>
      support.unmatched(staff(request), request.query as { from?: string; branchId?: string }),
    );
    addRoute(
      app,
      'testFaqMatch',
      {
        preHandler: store('support.reply'),
        config: {
          rateLimit: {
            max: 30,
            timeWindow: 60_000,
            keyGenerator: (r: FastifyRequest) => `faq-test:${r.auth.user?.id ?? r.ip}`,
          },
        },
      },
      (request) => support.testMatch(staff(request), request.body as { query: string }),
    );
    addRoute(app, 'listStoreFaqs', { preHandler: store('support.reply') }, (request) =>
      support.listFaqs(organisationOf(staff(request))),
    );
    addRoute(
      app,
      'createStoreFaq',
      { preHandler: store('faqs.update') },
      async (request, reply) => {
        const user = staff(request);
        const faq = await support.saveFaq(
          user,
          organisationOf(user),
          null,
          request.body as FaqInput,
        );
        reply.code(201);
        return faq;
      },
    );
    addRoute(app, 'updateStoreFaq', { preHandler: store('faqs.update') }, (request) => {
      const user = staff(request);
      return support.saveFaq(
        user,
        organisationOf(user),
        faqParam(request),
        request.body as FaqInput,
      );
    });
    addRoute(
      app,
      'deleteStoreFaq',
      { preHandler: store('faqs.update') },
      async (request, reply) => {
        const user = staff(request);
        await support.deleteFaq(user, organisationOf(user), faqParam(request));
        return reply.code(204).send();
      },
    );

    // Super admin.
    addRoute(app, 'listAllTickets', { preHandler: admin('admin.read') }, (request) =>
      support.listAll(request.query as { escalated?: boolean; cursor?: string }),
    );
    addRoute(app, 'getSupportSummary', { preHandler: admin('admin.read') }, () =>
      support.adminSummary(),
    );
    addRoute(app, 'getAdminTicket', { preHandler: admin('admin.read') }, (request) =>
      support.adminTicket((request.params as { ticketId: string }).ticketId),
    );
    addRoute(app, 'listPlatformFaqs', { preHandler: admin('admin.read') }, () =>
      support.listFaqs(null),
    );
    addRoute(
      app,
      'createPlatformFaq',
      { preHandler: admin('admin.config') },
      async (request, reply) => {
        const faq = await support.saveFaq(staff(request), null, null, request.body as FaqInput);
        reply.code(201);
        return faq;
      },
    );
    addRoute(app, 'updatePlatformFaq', { preHandler: admin('admin.config') }, (request) =>
      support.saveFaq(staff(request), null, faqParam(request), request.body as FaqInput),
    );
    return Promise.resolve();
  };
}
