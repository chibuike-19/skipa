// Part of the API contract (Zod source of api/openapi.v1.yaml). Changes need a PR labelled
// contract-change, approved by the frontend agent; breaking changes also need the lead.

import { z } from 'zod';

import { defineOperation } from '../openapi/operation.ts';
import {
  CheckerSignalSchema,
  ExitCheckSchema,
  ExitLogSummarySchema,
  ExitMismatchResolveSchema,
  PageExitCheckSchema,
} from '../schemas/components.ts';

export const storeExitOperations = [
  defineOperation('get', '/v1/store/exit-checks/summary', {
    operationId: 'getExitLogSummary',
    tags: ['Store · Exit'],
    summary: 'Figures for the exit log over a period, in total and per checker',
    description:
      'PRD: EX-06, EX-08, SD-05. Auth: store_manager or head_office_admin (branch-scoped). Counts every check that listExitChecks would page through for the same branch and period.',
    'x-prd': ['EX-06', 'EX-08', 'SD-05'],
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
        schema: z.uuid(),
      },
      {
        name: 'from',
        in: 'query',
        required: false,
        schema: z.string(),
      },
      {
        name: 'to',
        in: 'query',
        required: false,
        schema: z.string(),
      },
      {
        name: 'checkerId',
        in: 'query',
        required: false,
        schema: z.uuid(),
        description: 'Adds fastestFlagged for this checker; the figures always cover everyone.',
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
            schema: ExitLogSummarySchema,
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
  defineOperation('post', '/v1/store/exit-checks/{checkId}/resolve', {
    operationId: 'resolveExitMismatch',
    tags: ['Store · Exit'],
    summary: 'Mark an exit mismatch resolved, with what was done',
    description:
      'PRD: EX-06, SD-05. Auth: store_manager (their branches) or head_office_admin. Only a check whose result is mismatch, once; closes its EXIT-006 alert under Needs action. Logged in the audit log.',
    'x-prd': ['EX-06', 'SD-05'],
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
        name: 'checkId',
        in: 'path',
        required: true,
        schema: z.uuid(),
      },
    ],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: ExitMismatchResolveSchema,
        },
      },
    },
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
            schema: ExitCheckSchema,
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
  defineOperation('get', '/v1/store/exit-checks', {
    operationId: 'listExitChecks',
    tags: ['Store · Exit'],
    summary: 'Exit check log',
    description: 'PRD: EX-06, SD-05. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['EX-06', 'SD-05'],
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
      },
      {
        name: 'from',
        in: 'query',
        required: false,
        schema: z.string(),
      },
      {
        name: 'to',
        in: 'query',
        required: false,
        schema: z.string(),
      },
      {
        name: 'result',
        in: 'query',
        required: false,
        schema: z.string(),
        description: 'A check result, or open for checks not finished yet.',
      },
      {
        name: 'q',
        in: 'query',
        required: false,
        schema: z.string().max(100),
        description: 'Part of the receipt number or the checker’s name, any case.',
      },
      {
        name: 'checkerId',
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
            schema: PageExitCheckSchema,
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
  defineOperation('get', '/v1/store/exit-checks/signals', {
    operationId: 'listCheckerSignals',
    tags: ['Store · Exit'],
    summary: 'Unusual checker patterns (signals only)',
    description: 'PRD: EX-08. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['EX-08'],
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
            schema: z.array(CheckerSignalSchema),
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
