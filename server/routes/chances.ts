import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { tr } from "../locale";
import { chances, later, wrote } from "../modules/chances";
import { h, ownerOnly, ws } from "./util";

/** Where money waits (modules/chances.ts): the owner's, with their customers' names and numbers. */
export const chancesRoutes = Router();

chancesRoutes.get("/chances", requireAuth, ownerOnly, h((req, res) => res.json(chances(ws(req)))));
chancesRoutes.post("/chances/later", requireAuth, ownerOnly, h((req, res) => {
  later(ws(req), z.object({ id: z.string().min(1).max(200) }).parse(req.body).id);
  res.json(chances(ws(req)));
}));
/** The message was opened on the owner's phone. The list on the page stays as it is until they leave it. */
chancesRoutes.post("/chances/wrote", requireAuth, ownerOnly, h((req, res) => {
  const x = z.object({ id: z.string().min(1).max(200), phone: z.string().min(5).max(30) }).parse(req.body);
  wrote(ws(req), x.id, x.phone) ? res.json({ ok: true }) : res.status(404).json({ error: tr(req, "err.notFound") });
}));
