// Registers a route from its contract operation (packages/contracts): method, path, request
// validation and response serialisation all come from the same Zod objects that generate
// api/openapi.v1.yaml, so a route cannot drift from the contract.
import { operations } from '@skipa/contracts/operations';
import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  preHandlerAsyncHookHandler,
  RouteShorthandOptions,
} from 'fastify';
import { z, type ZodType } from 'zod';

type Operation = (typeof operations)[number];

const byId = new Map(operations.map((op) => [op.spec.operationId, op]));

export function operation(operationId: string): Operation {
  const op = byId.get(operationId);
  if (!op) throw new Error(`unknown operation ${operationId}`);
  return op;
}

interface Parameter {
  name: string;
  in: 'path' | 'query' | 'header';
  required?: boolean;
  schema: ZodType;
}

function isParameter(value: unknown): value is Parameter {
  return typeof value === 'object' && value !== null && 'name' in value && 'schema' in value;
}

function jsonSchemaOf(content: unknown): ZodType | undefined {
  const schema = (content as { 'application/json'?: { schema?: unknown } } | undefined)?.[
    'application/json'
  ]?.schema;
  return schema instanceof z.ZodType ? schema : undefined;
}

/**
 * Query strings are text; the contract types some parameters as numbers or booleans. Convert
 * those before validating ("5" → 5, "true" → true), leaving anything else to fail validation.
 */
function fromQueryString(schema: ZodType): ZodType {
  const inner = schema instanceof z.ZodOptional ? (schema.unwrap() as ZodType) : schema;
  if (inner instanceof z.ZodNumber)
    return z.preprocess(
      (v) => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v),
      schema,
    );
  if (inner instanceof z.ZodBoolean)
    return z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), schema);
  return schema;
}

/** Fastify schema for an operation: params, querystring, body and 2xx responses. */
export function routeSchema(op: Operation) {
  const parameters = op.spec.parameters.filter(isParameter);
  const group = (where: Parameter['in']) => {
    const list = parameters.filter((p) => p.in === where);
    if (list.length === 0) return undefined;
    return z.object(
      Object.fromEntries(
        list.map((p) => {
          const schema = where === 'query' ? fromQueryString(p.schema) : p.schema;
          return [p.name, p.required === true ? schema : schema.optional()];
        }),
      ),
    );
  };
  const requestBody = op.spec.requestBody as { content?: unknown; required?: boolean } | undefined;
  const json = jsonSchemaOf(requestBody?.content);
  // An optional body (a removal's reason) may be left out altogether.
  const body = json && requestBody?.required === false ? json.nullish() : json;
  const response: Record<number, ZodType> = {};
  for (const [status, value] of Object.entries(op.spec.responses)) {
    const code = Number(status);
    if (code < 200 || code >= 300) continue;
    const content = (value as { content?: unknown }).content;
    const schema = jsonSchemaOf(content);
    if (schema) response[code] = schema;
    // No body (204, webhook 200s). Other media types (PDF) are sent as bytes, unserialised.
    else if (content === undefined) response[code] = z.null().optional();
  }
  const params = group('path');
  const querystring = group('query');
  return {
    ...(params && { params }),
    ...(querystring && { querystring }),
    ...(body && { body }),
    response,
  };
}

/** Fastify URL from an OpenAPI path: /v1/x/{id} → /v1/x/:id. */
export function fastifyPath(path: string): string {
  return path.replace(/\{([^}]+)\}/g, ':$1');
}

export interface RouteOptions {
  preHandler?: preHandlerAsyncHookHandler | preHandlerAsyncHookHandler[];
  config?: RouteShorthandOptions['config'];
}

/**
 * Adds the contract operation `operationId`. The handler gets validated input; types come from
 * the caller (`request.body as X`) because the operation list is not typed per operation.
 */
export function addRoute(
  app: FastifyInstance,
  operationId: string,
  options: RouteOptions,
  handler: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>,
) {
  const op = operation(operationId);
  app.route({
    method: op.method.toUpperCase(),
    url: fastifyPath(op.path),
    schema: routeSchema(op),
    ...(options.preHandler && { preHandler: options.preHandler }),
    ...(options.config && { config: options.config }),
    handler,
  });
}
