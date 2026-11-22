import type { Context } from 'hono';
import type { z } from 'zod';
import { badRequest } from './errors';

/**
 * Lee y valida JSON. Zod 4 no lanza en safeParse; centralizamos el error con
 * una forma estable para el cliente.
 */
export async function readJson<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<z.infer<T>> {
  let payload: unknown;
  try {
    payload = await c.req.json();
  } catch {
    throw badRequest('El cuerpo de la petición no es JSON válido.', 'invalid_json');
  }

  const result = schema.safeParse(payload);
  if (!result.success) {
    throw badRequest('Datos de entrada inválidos.', 'validation_error', {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  return result.data;
}
