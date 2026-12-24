import { Router } from "express";
import { z } from "zod";
import { db } from "../db";
import { requireAuth } from "../auth";
import { AppSpecSchema } from "../../shared/appSpec";
import {
  createRecord,
  deleteRecord,
  findEntity,
  generateApp,
  getApp,
  listApps,
  listRecords,
  reviseApp,
  saveSpec,
  updateRecord,
  ValidationError,
} from "../modules/apps";
import { h, long, ws } from "./util";
import { appDashboard } from "../modules/dashboard";
import { reqLocale, tr } from "../locale";

export const apps = Router();
apps.use(requireAuth);

const businessContext = (workspaceId: string) =>
  (db().prepare("SELECT business_description FROM workspaces WHERE id = ?").get(workspaceId) as { business_description: string }).business_description;

apps.get("/apps", h((req, res) => res.json(listApps(ws(req)))));

apps.post(
  "/apps/generate",
  long("app", async (req, res) => {
    const { prompt } = z.object({ prompt: z.string().min(3).max(6000) }).parse(req.body);
    res.json(await generateApp(ws(req), prompt, businessContext(ws(req))));
  }, (sent) => ({ title: sent.prompt }), (app: { id: string }) => `/apps/${app.id}`)
);

apps.get(
  "/apps/:id",
  h((req, res) => {
    const app = getApp(ws(req), req.params.id);
    if (!app) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(app);
  })
);

apps.post(
  "/apps/:id/revise",
  long("app", async (req, res) => {
    const { instruction } = z.object({ instruction: z.string().min(2).max(6000) }).parse(req.body);
    res.json(await reviseApp(ws(req), req.params.id, instruction));
  }, (sent, req) => ({ title: sent.instruction, href: `/apps/${req.params.id}` }))
);

apps.put(
  "/apps/:id/spec",
  h((req, res) => {
    if (!getApp(ws(req), req.params.id)) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(saveSpec(ws(req), req.params.id, AppSpecSchema.parse(req.body)));
  })
);

apps.get(
  "/apps/:id/versions",
  h((req, res) => {
    if (!getApp(ws(req), req.params.id)) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(db().prepare("SELECT id, prompt, created_at FROM app_versions WHERE app_id = ? ORDER BY id DESC LIMIT 50").all(req.params.id));
  })
);

apps.post(
  "/apps/:id/versions/:vid/restore",
  h((req, res) => {
    if (!getApp(ws(req), req.params.id)) return res.status(404).json({ error: tr(req, "err.notFound") });
    const v = db().prepare("SELECT spec FROM app_versions WHERE id = ? AND app_id = ?").get(Number(req.params.vid), req.params.id) as
      | { spec: string }
      | undefined;
    if (!v) return res.status(404).json({ error: tr(req, "err.versionNotFound") });
    res.json(saveSpec(ws(req), req.params.id, JSON.parse(v.spec), tr(req, "activity.versionRestored", { n: req.params.vid })));
  })
);

apps.patch(
  "/apps/:id",
  h((req, res) => {
    const { published } = z.object({ published: z.boolean() }).parse(req.body);
    db().prepare("UPDATE apps SET published = ? WHERE id = ? AND workspace_id = ?").run(published ? 1 : 0, req.params.id, ws(req));
    res.json(getApp(ws(req), req.params.id));
  })
);

apps.delete(
  "/apps/:id",
  h((req, res) => {
    db().prepare("DELETE FROM apps WHERE id = ? AND workspace_id = ?").run(req.params.id, ws(req));
    res.json({ ok: true });
  })
);

apps.get(
  "/apps/:id/dashboard",
  h((req, res) => {
    const app = getApp(ws(req), req.params.id);
    if (!app) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.json(appDashboard(app.id, app.spec));
  })
);

apps.get(
  "/apps/:id/records",
  h((req, res) => {
    const app = getApp(ws(req), req.params.id);
    if (!app) return res.status(404).json({ error: tr(req, "err.notFound") });
    const entity = findEntity(app.spec, String(req.query.entity ?? ""));
    if (!entity) return res.status(400).json({ error: tr(req, "err.entityNotFound") });
    res.json(listRecords(app.id, entity.key, { search: req.query.search ? String(req.query.search) : undefined }));
  })
);

apps.post(
  "/apps/:id/records",
  h((req, res) => {
    const { entity, data } = z.object({ entity: z.string(), data: z.record(z.string(), z.unknown()) }).parse(req.body);
    const app = getApp(ws(req), req.params.id);
    if (!app) return res.status(404).json({ error: tr(req, "err.notFound") });
    const e = findEntity(app.spec, entity);
    if (!e) return res.status(400).json({ error: tr(req, "err.entityNotFound") });
    res.json(createRecord(ws(req), app.id, e, data, req.auth!.via === "api_key" ? "api" : "user"));
  })
);

/** Bulk import (e.g. from CSV parsed in the browser). Returns per-row errors. */
apps.post(
  "/apps/:id/import",
  h((req, res) => {
    const { entity, rows } = z.object({ entity: z.string(), rows: z.array(z.record(z.string(), z.unknown())).max(5000) }).parse(req.body);
    const app = getApp(ws(req), req.params.id);
    if (!app) return res.status(404).json({ error: tr(req, "err.notFound") });
    const e = findEntity(app.spec, entity);
    if (!e) return res.status(400).json({ error: tr(req, "err.entityNotFound") });
    let created = 0;
    const errors: { row: number; errors: string[] }[] = [];
    rows.forEach((row, i) => {
      try {
        createRecord(ws(req), app.id, e, row, "import");
        created++;
      } catch (err) {
        errors.push({ row: i + 1, errors: err instanceof ValidationError ? err.errors : [String(err)] });
      }
    });
    res.json({ created, errors: errors.slice(0, 50), failed: errors.length });
  })
);

apps.patch(
  "/records/:id",
  h((req, res) => {
    const data = z.record(z.string(), z.unknown()).parse(req.body);
    // 7D.13-S: an API key's edit makes the record outside text again for the agents (records.updated_by).
    res.json(updateRecord(ws(req), req.params.id, data, "user", req.auth!.via === "api_key" ? "api" : "user"));
  })
);

apps.delete(
  "/records/:id",
  h((req, res) => {
    deleteRecord(ws(req), req.params.id);
    res.json({ ok: true });
  })
);
