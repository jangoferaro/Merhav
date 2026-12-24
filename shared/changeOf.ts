import { z } from "zod";

/**
 * A change to something stored: any of its fields, and nothing about those that were not sent. `partial()` alone does
 * not do that: zod fills the defaults into a partial schema as well, so a change of one field put all the others back
 * to nothing (a new letter for the name took the business's colours, name and uploaded logo with it).
 */
export function changeOf<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const bare = Object.entries(schema.shape).map(([k, v]) => [k, (v instanceof z.ZodDefault ? v.unwrap() : v) as z.ZodType] as const);
  return z.object(Object.fromEntries(bare.map(([k, v]) => [k, v.optional()]))) as unknown as z.ZodType<Partial<z.infer<z.ZodObject<S>>>>;
}
