import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { MatchError } from "../services/match.js";

export const idParam = z.object({ id: z.coerce.number().int().positive() });
export const oneLine = z.string().trim().min(1).max(180).regex(/^[^\r\n]*$/, "One line only");
/** A console line typed by a person: no line breaks or other control characters (tab is fine). */
export const commandLine = z.string().trim().min(1).max(1000).regex(/^[^\u0000-\u0008\u000a-\u001f\u007f\u0085\u2028\u2029]*$/, "One line only");
export const serverIds = z.array(z.number().int().positive()).max(200);
export const credentials = z.object({
  username: z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_.\-]+$/),
  password: z.string().min(10).max(256),
});

/** Username of the signed-in caller. Only valid behind a role guard. */
export const user = (req: FastifyRequest): string => req.user!.username;

export const handleMatchError = (reply: FastifyReply, e: unknown) => {
  if (e instanceof MatchError) return reply.code(e.statusCode).send({ error: e.message });
  throw e;
};
