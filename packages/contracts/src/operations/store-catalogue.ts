// Part of the API contract (Zod source of api/openapi.v1.yaml). Changes need a PR labelled
// contract-change, approved by the frontend agent; breaking changes also need the lead.

import { z } from 'zod';

import { defineOperation } from '../openapi/operation.ts';
import {
  BaselineSchema,
  BranchCategoryToggleSchema,
  CategorySchema,
  CategoryCreateSchema,
  CategoryPatchSchema,
  LossCountSchema,
  PageProductSchema,
  PosFileSchema,
  ProductSchema,
  ProductPatchSchema,
} from '../schemas/components.ts';

export const storeCatalogueOperations = [
  defineOperation('get', '/v1/store/categories', {
    operationId: 'listCategories',
    tags: ['Store · Catalogue'],
    summary: 'Categories with per-branch status and readiness',
    description: 'PRD: CT-01, CT-06. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['CT-01', 'CT-06'],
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
            schema: z.array(CategorySchema),
          },
        },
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
  defineOperation('post', '/v1/store/categories', {
    operationId: 'createCustomCategory',
    tags: ['Store · Catalogue'],
    summary: 'Create a custom category (check level floor computed)',
    description: 'PRD: CT-02, CT-03. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['CT-02', 'CT-03'],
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
    ],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: CategoryCreateSchema,
        },
      },
    },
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
            schema: CategorySchema,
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
  defineOperation('patch', '/v1/store/categories/{categoryId}', {
    operationId: 'updateCategory',
    tags: ['Store · Catalogue'],
    summary: 'Rename, change products or raise check level',
    description:
      'PRD: CT-02, CT-03, CT-09. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['CT-02', 'CT-03', 'CT-09'],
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
        name: 'categoryId',
        in: 'path',
        required: true,
        schema: z.uuid(),
      },
    ],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: CategoryPatchSchema,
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
            schema: CategorySchema,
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
  defineOperation('put', '/v1/store/branches/{branchId}/categories/{categoryId}', {
    operationId: 'toggleBranchCategory',
    tags: ['Store · Catalogue'],
    summary: 'Switch a category on/off at a branch',
    description:
      'PRD: CT-01, CT-08, CT-09. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['CT-01', 'CT-08', 'CT-09'],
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
        in: 'path',
        required: true,
        schema: z.uuid(),
      },
      {
        name: 'categoryId',
        in: 'path',
        required: true,
        schema: z.uuid(),
      },
    ],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: BranchCategoryToggleSchema,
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
            schema: CategorySchema,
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
  defineOperation('get', '/v1/store/products', {
    operationId: 'listProducts',
    tags: ['Store · Catalogue'],
    summary: 'Products with readiness and branch prices',
    description:
      'PRD: CT-04, CT-06, PO-10. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['CT-04', 'CT-06', 'PO-10'],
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
        name: 'categoryId',
        in: 'query',
        required: false,
        schema: z.string(),
      },
      {
        name: 'readiness',
        in: 'query',
        required: false,
        description:
          'One readiness or several, comma-separated (missing_weight,missing_barcode). not_ready means what the product itself lacks: missing_barcode, missing_weight, sold_by_weight, variable_price.',
        schema: z.string(),
      },
      {
        name: 'q',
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
            schema: PageProductSchema,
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
  defineOperation('patch', '/v1/store/products/{productId}', {
    operationId: 'updateProduct',
    tags: ['Store · Catalogue'],
    summary: 'Extra checks, sold through Skipa (till-only), weight',
    description:
      'PRD: CT-04, CT-07, CT-09. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['CT-04', 'CT-07', 'CT-09'],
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
        name: 'productId',
        in: 'path',
        required: true,
        schema: z.uuid(),
      },
    ],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: ProductPatchSchema,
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
            schema: ProductSchema,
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
  defineOperation('post', '/v1/store/products/weights-import', {
    operationId: 'importWeights',
    tags: ['Store · Catalogue'],
    summary: 'Upload a CSV of barcode,weight_grams',
    description: 'PRD: CT-07. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['CT-07'],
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
    ],
    requestBody: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: z.strictObject({
            file: z.string().meta({ contentEncoding: 'binary' }),
            kind: z.string().optional(),
          }),
        },
      },
    },
    responses: {
      '202': {
        description: 'Accepted',
        headers: {
          'X-Request-Id': {
            $ref: '#/components/headers/RequestId',
          },
        },
        content: {
          'application/json': {
            schema: PosFileSchema,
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
  defineOperation('post', '/v1/store/baselines', {
    operationId: 'recordBaseline',
    tags: ['Store · Catalogue'],
    summary: '3-month baseline for a category (pilot plan only)',
    description: 'PRD: CT-08, D-21. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['CT-08', 'D-21'],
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
    ],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: BaselineSchema,
        },
      },
    },
    responses: {
      '201': {
        description: 'Created',
        headers: {
          'X-Request-Id': {
            $ref: '#/components/headers/RequestId',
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
  defineOperation('post', '/v1/store/loss-counts', {
    operationId: 'recordLossCount',
    tags: ['Store · Catalogue'],
    summary: 'Weekly loss per category from stock counts',
    description: 'PRD: SD-07, 2.4. Auth: store_manager or head_office_admin (branch-scoped).',
    'x-prd': ['SD-07', '2.4'],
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
    ],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: LossCountSchema,
        },
      },
    },
    responses: {
      '201': {
        description: 'Created',
        headers: {
          'X-Request-Id': {
            $ref: '#/components/headers/RequestId',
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
  defineOperation('get', '/v1/store/pos-files/{posFileId}', {
    operationId: 'getPosFile',
    tags: ['Store · Catalogue'],
    summary: 'An uploaded file and, once processed, its result',
    description: 'PRD: CT-07. Auth: store_manager or head_office_admin.',
    'x-prd': ['CT-07'],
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
        name: 'posFileId',
        in: 'path',
        required: true,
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
            schema: PosFileSchema,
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
      '429': {
        $ref: '#/components/responses/E429',
      },
      '500': {
        $ref: '#/components/responses/E500',
      },
    },
  }),
];
