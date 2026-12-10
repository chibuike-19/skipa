// Part of the API contract (Zod source of api/openapi.v1.yaml). Changes need a PR labelled
// contract-change, approved by the frontend agent; breaking changes also need the lead.

import { z } from 'zod';

import { defineOperation } from '../openapi/operation.ts';
import { RealtimeEventSchema, StreamTicketSchema } from '../schemas/components.ts';

export const realtimeOperations = [
  defineOperation('post', '/v1/stream/tickets', {
    operationId: 'createStreamTicket',
    tags: ['Realtime'],
    summary: 'A one-minute ticket for a guest device to open the event stream',
    description:
      'PRD: SH-18, SD-01. Auth: device. EventSource cannot send headers, so a guest swaps its device token for a ticket and opens GET /v1/stream?ticket=…. The ticket is short-lived so it is harmless in a URL; signed-in shoppers and staff use their cookie instead.',
    'x-prd': ['SH-18', 'SD-01'],
    security: [
      {
        deviceToken: [],
      },
    ],
    parameters: [
      {
        $ref: '#/components/parameters/RequestId',
      },
    ],
    responses: {
      '201': {
        description: 'Created',
        headers: {
          'X-Request-Id': {
            $ref: '#/components/headers/RequestId',
          },
        },
        content: {
          'application/json': {
            schema: StreamTicketSchema,
          },
        },
      },
      '401': {
        $ref: '#/components/responses/E401',
      },
      '429': {
        $ref: '#/components/responses/E429',
      },
      '500': {
        $ref: '#/components/responses/E500',
      },
    },
  }),
  defineOperation('get', '/v1/stream', {
    operationId: 'stream',
    tags: ['Realtime'],
    summary: 'Server-sent events for the caller’s channels (order, ticket, branch, platform)',
    description: 'PRD: SD-01, EX-10, SA-02. Auth: device (header or `ticket`), shopper or staff.',
    'x-prd': ['SD-01', 'EX-10', 'SA-02'],
    security: [
      {
        deviceToken: [],
      },
      {
        bearer: [],
      },
      {
        cookie: [],
      },
    ],
    parameters: [
      {
        $ref: '#/components/parameters/RequestId',
      },
      {
        name: 'channels',
        in: 'query',
        required: false,
        schema: z.string(),
        description: 'Comma list, e.g. order:<id>,branch:<id>',
      },
      {
        name: 'ticket',
        in: 'query',
        required: false,
        schema: z.string(),
        description:
          'From POST /v1/stream/tickets, for guests: EventSource cannot send X-Skipa-Device. Valid for one minute.',
      },
      {
        name: 'lastEventId',
        in: 'query',
        required: false,
        schema: z.string(),
        description: 'Resume',
      },
    ],
    responses: {
      '200': {
        description: 'OK',
        headers: {
          'X-Request-Id': {
            $ref: '#/components/headers/RequestId',
          },
        },
        content: {
          'text/event-stream': {
            schema: z.string(),
            'x-event-schema': RealtimeEventSchema,
          },
        },
      },
      '400': {
        $ref: '#/components/responses/E400',
      },
      '401': {
        $ref: '#/components/responses/E401',
      },
      '403': {
        $ref: '#/components/responses/E403',
      },
      '429': {
        $ref: '#/components/responses/E429',
      },
      '500': {
        $ref: '#/components/responses/E500',
      },
    },
  }),
];
