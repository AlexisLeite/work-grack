import { DatabaseSync } from "node:sqlite";
import { randomBytes, createHash } from "node:crypto";
import express from "express";
import { mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import {
  InvalidGrantError,
  InvalidClientMetadataError,
  InvalidScopeError,
  InvalidTargetError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { serveTools } from "./tools.js";

const random = () => randomBytes(32).toString("base64url");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const permissions = ["read", "write", "timers", "delete"];
const hour = 3600000;
export function integrations(path, origin, store, readJson, json) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS oauth_client(id TEXT PRIMARY KEY, info TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS oauth_grant(id INTEGER PRIMARY KEY AUTOINCREMENT,client TEXT,name TEXT,recipient TEXT,scope TEXT,duration TEXT,session TEXT,expires INTEGER,access TEXT UNIQUE,refresh TEXT UNIQUE,until_ms INTEGER,last_used INTEGER,person INTEGER NOT NULL);`);
  const listeners = new Set();
  function subscribe(req, res) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    });
    res.write(": ready\n\n");
    listeners.add(res);
    const timer = setInterval(() => {
      if (
        !db
          .prepare("SELECT 1 FROM session WHERE hash=? AND expires>?")
          .get(req.sessionHash, Date.now())
      )
        return res.end();
      res.write(": ping\n\n");
    }, 25000);
    res.on("close", () => {
      clearInterval(timer);
      listeners.delete(res);
    });
  }
  const notify = () => {
    for (const stream of listeners) stream.write("data: changed\n\n");
  };
  const pending = new Map(),
    codes = new Map();
  const clean = () => {
    for (const map of [pending, codes])
      for (const [k, v] of map) if (v.deadline <= Date.now()) map.delete(k);
    db.prepare(
      "DELETE FROM oauth_grant WHERE expires<=? OR (session IS NOT NULL AND NOT EXISTS(SELECT 1 FROM session s WHERE s.hash=oauth_grant.session AND s.expires>?))",
    ).run(Date.now(), Date.now());
  };
  const resource = origin + "/mcp";
  function target(url) {
    if (url && url.href !== resource)
      throw new InvalidTargetError("Invalid resource");
  }
  function codeFor(client, key) {
    const row = codes.get(key);
    if (!row || row.client !== client.client_id || row.deadline <= Date.now())
      throw new InvalidGrantError();
    return row;
  }
  function issue(id, scope) {
    const access = random(),
      refresh = random();
    const row = db
      .prepare(
        "UPDATE oauth_grant SET access=?,refresh=?,until_ms=min(expires,?) WHERE id=? RETURNING until_ms",
      )
      .get(hash(access), hash(refresh), Date.now() + hour, id);
    if (!row) throw new InvalidGrantError();
    return {
      access_token: access,
      refresh_token: refresh,
      expires_in: Math.ceil((row.until_ms - Date.now()) / 1000),
      scope,
      token_type: "Bearer",
    };
  }
  const provider = {
    clientsStore: {
      getClient(id) {
        return JSON.parse(
          db.prepare("SELECT info FROM oauth_client WHERE id=?").get(id)
            ?.info || "null",
        );
      },
      registerClient(info) {
        for (const uri of info.redirect_uris) {
          const u = new URL(uri);
          if (
            u.hash ||
            u.username ||
            u.password ||
            uri.includes("#") ||
            !(
              u.protocol === "https:" ||
              (u.protocol === "http:" &&
                ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))
            )
          )
            throw new InvalidClientMetadataError("HTTPS or loopback required");
        }
        db.prepare("INSERT INTO oauth_client VALUES(?,?)").run(
          info.client_id,
          JSON.stringify(info),
        );
        return info;
      },
    },
    async authorize(client, p, res) {
      clean();
      target(p.resource);
      const scopes = p.scopes?.length ? p.scopes : permissions;
      if (
        scopes.some((x) => !permissions.includes(x)) ||
        !scopes.includes("read")
      )
        throw new InvalidScopeError("read required");
      const id = random();
      pending.set(id, {
        ...p,
        scopes,
        client: client.client_id,
        name: client.client_name?.slice(0, 100) || "Cliente MCP",
        recipient: new URL(p.redirectUri).origin,
        deadline: Date.now() + 600000,
      });
      res.redirect("/?consent=" + id);
    },
    async challengeForAuthorizationCode(client, key) {
      return codeFor(client, key).codeChallenge;
    },
    async exchangeAuthorizationCode(client, key, verifier, redirect, url) {
      target(url);
      clean();
      const r = codeFor(client, key);
      if (redirect !== r.redirectUri) throw new InvalidGrantError();
      codes.delete(key);
      if (
        r.session &&
        !db
          .prepare("SELECT 1 FROM session WHERE hash=? AND expires>?")
          .get(r.session, Date.now())
      )
        throw new InvalidGrantError();
      const id = db
        .prepare(
          "INSERT INTO oauth_grant(client,name,recipient,scope,duration,session,expires,person) VALUES(?,?,?,?,?,?,?,?)",
        )
        .run(
          r.client,
          r.name,
          r.recipient,
          r.scope,
          r.duration,
          r.session,
          r.expires,r.person,
        ).lastInsertRowid;
      return issue(id, r.scope);
    },
    async exchangeRefreshToken(client, key, scopes, url) {
      target(url);
      clean();
      const r = db
        .prepare("SELECT * FROM oauth_grant WHERE refresh=? AND client=?")
        .get(hash(key), client.client_id);
      if (!r) throw new InvalidGrantError();
      if (
        scopes?.length &&
        scopes.slice().sort().join(" ") !== r.scope.split(" ").sort().join(" ")
      )
        throw new InvalidScopeError();
      return issue(r.id, r.scope);
    },
    async revokeToken(client, { token }) {
      db.prepare(
        "DELETE FROM oauth_grant WHERE client=? AND (access=? OR refresh=?)",
      ).run(client.client_id, hash(token), hash(token));
    },
  };
  const app = express();
  app.disable("x-powered-by");
  app.use(
    mcpAuthRouter({
      provider,
      issuerUrl: new URL(origin),
      resourceServerUrl: new URL(resource),
      resourceName: "Work Stuff",
      scopesSupported: permissions,
    }),
  );
  app.all("/mcp", async (req, res) => {
    if (req.headers.origin && req.headers.origin !== origin)
      return res.sendStatus(403);
    clean();
    const token = req.headers.authorization?.match(/^Bearer ([\w-]+)$/i)?.[1];
    const current = () =>
      token &&
      db
        .prepare(
          "SELECT * FROM oauth_grant WHERE access=? AND until_ms>? AND (session IS NULL OR EXISTS(SELECT 1 FROM session s WHERE s.hash=oauth_grant.session AND s.expires>?))",
        )
        .get(hash(token), Date.now(), Date.now());
    const grant = current();
    if (!grant)
      return res
        .set(
          "WWW-Authenticate",
          'Bearer resource_metadata="' +
            origin +
            '/.well-known/oauth-protected-resource/mcp"',
        )
        .sendStatus(401);
    if (req.method !== "POST") return res.set("Allow", "POST").sendStatus(405);
    db.prepare("UPDATE oauth_grant SET last_used=? WHERE id=?").run(
      Date.now(),
      grant.id,
    );
    await serveTools(
      req,
      res,
      grant.scope.split(" "),
      current,
      store.forUser(grant.person),
      db,
      notify,
    );
  });
  app.use((err, req, res, next) => {
    if (!res.headersSent) res.sendStatus(500);
  });
  async function manage(req, res) {
    clean();
    const url = new URL(req.url, origin);
    if (req.method === "GET" && !url.searchParams.has("consent"))
      return json(
        res,
        200,
        db
          .prepare(
            "SELECT id,name,recipient,scope,duration,last_used FROM oauth_grant WHERE person=? ORDER BY id DESC",
          )
          .all(req.user),
      );
    if (req.method === "DELETE") {
      db.prepare("DELETE FROM oauth_grant WHERE person=? AND id=?").run(req.user,
        url.searchParams.get("id"),
      );
      return json(res, 200, { ok: true });
    }
    const data = req.method === "POST" ? await readJson(req) : {};
    const id = url.searchParams.get("consent");
    const r = pending.get(id);
    if (!r || r.deadline <= Date.now())
      return json(res, 400, {
        error: "Solicitud vencida. Volvé a conectar desde el agente.",
      });
    if (req.method === "GET")
      return json(res, 200, {
        username:req.username,name: r.name,
        recipient: r.recipient,
        scopes: r.scopes,
      });
    if (req.method !== "POST")
      return json(res, 405, { error: "Método inválido" });
    const dest = new URL(r.redirectUri);
    if (r.state != null) dest.searchParams.set("state", r.state);
    pending.delete(id);
    if (!data.approve) dest.searchParams.set("error", "access_denied");
    else {
      const duration = data.duration;
      if (
        !["session", "month", "always"].includes(duration) ||
        !Array.isArray(data.scopes) ||
        !data.scopes.includes("read") ||
        data.scopes.some((x) => !r.scopes.includes(x))
      )
        return json(res, 400, { error: "Permisos inválidos" });
      const key = random();
      codes.set(key, {
        ...r,person:req.user,
        deadline: Date.now() + 60000,
        scope: [...new Set(data.scopes)].join(" "),
        duration,
        session: duration === "session" ? req.sessionHash : null,
        expires:
          duration === "month"
            ? Date.now() + 720 * hour
            : Number.MAX_SAFE_INTEGER,
      });
      dest.searchParams.set("code", key);
    }
    return json(res, 200, { redirect: dest.href });
  }
  return { app, manage, subscribe,notify };
}
