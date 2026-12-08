// Part of the API contract (Zod source of api/openapi.v1.yaml). Changes need a PR labelled
// contract-change, approved by the frontend agent; breaking changes also need the lead.

import { z } from 'zod';

import { defineOperation } from '../openapi/operation.ts';
import {
  LiveSnapshotSchema,
  PageAlertSchema,
  LiveShoppersSchema,
  LiveActivitySchema,
} from '../schemas/components.ts';

export const storeLiveOperations = [
  defineOperation('get', '/v1/store/live', {
    operationId: 'getLive',
    tags: ['Store · Live'],
    summary: 'Live view snapshot (then SSE updates)',
    description: 'PRD: SD-01, SD-04. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['SD-01', 'SD-04'],
    security: [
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
        name: 'branchId',
        in: 'query',
        required: false,
        schema: z.string(),
        description: 'Omit for all branches (head office)',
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
          'application/json': {
            schema: LiveSnapshotSchema,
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
  defineOperation('get', '/v1/store/alerts', {
    operationId: 'listStoreAlerts',
    tags: ['Store · Live'],
    summary: 'Needs-action list and alert centre',
    description: 'PRD: SD-01, 9. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['SD-01', '9'],
    security: [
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
        name: 'branchId',
        in: 'query',
        required: false,
        description:
          'One branch: its alerts and store-wide ones (the branch chosen in the top bar).',
        schema: z.uuid(),
      },
      {
        name: 'status',
        in: 'query',
        required: false,
        schema: z.string(),
      },
      {
        name: 'cursor',
        in: 'query',
        required: false,
        schema: z.string(),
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
          'application/json': {
            schema: PageAlertSchema,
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
  defineOperation('post', '/v1/store/alerts/{alertId}/acknowledge', {
    operationId: 'ackStoreAlert',
    tags: ['Store · Live'],
    summary: 'Acknowledge an alert',
    description: 'PRD: 9. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['9'],
    security: [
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
        name: 'alertId',
        in: 'path',
        required: true,
        schema: z.uuid(),
      },
    ],
    responses: {
      '204': {
        description: 'No content',
        headers: {
          'X-Request-Id': {
            $ref: '#/components/headers/RequestId',
          },
        },
      },
      '401': {
        $ref: '#/components/responses/E401',
      },
      '403': {
        $ref: '#/components/responses/E403',
      },
      '404': {
        $ref: '#/components/responses/E404',
      },
      '409': {
        $ref: '#/components/responses/E409',
      },
      '429': {
        $ref: '#/components/responses/E429',
      },
      '500': {
        $ref: '#/components/responses/E500',
      },
    },
  }),
  defineOperation('get', '/v1/store/live/shoppers', {
    operationId: 'listShoppersNow',
    tags: ['Store · Live'],
    summary: 'Shoppers in the store now',
    description: 'PRD: SD-01. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['SD-01'],
    security: [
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
        name: 'branchId',
        in: 'query',
        required: false,
        description: 'Omit for all your branches (head office: every branch).',
        schema: z.uuid(),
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
          'application/json': {
            schema: LiveShoppersSchema,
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
  defineOperation('get', '/v1/store/live/activity', {
    operationId: 'listLiveActivity',
    tags: ['Store · Live'],
    summary: 'Recent activity for the live feed',
    description: 'PRD: SD-01, SD-04. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['SD-01', 'SD-04'],
    security: [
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
        name: 'branchId',
        in: 'query',
        required: false,
        description: 'Omit for all your branches (head office: every branch).',
        schema: z.uuid(),
      },
      {
        name: 'since',
        in: 'query',
        required: false,
        description: 'Default: the start of today (Lagos); at most 7 days back.',
        schema: z.iso.datetime(),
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
          'application/json': {
            schema: LiveActivitySchema,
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
