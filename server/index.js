import { integrations } from './oauth.js';
import { auth } from './auth.js';
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, process.env.DIST_DIR || 'dist');
const PORT = Number(process.env.PORT ?? 4173);
const dbPath = process.env.DB_PATH ?? join(root, 'data', 'tareas.db');
const database = openDb(dbPath);

const MB = 1024 * 1024;
const IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2',
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const json = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk); // se sigue leyendo para poder responder 413
  }
  if (size > limit) throw new HttpError(413, `Supera el máximo de ${limit / MB} MB.`);
  return Buffer.concat(chunks);
}

async function readJson(req) {
  // Exigir JSON obliga a un preflight CORS: otra web no puede escribir en esta API.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'Se esperaba JSON.');
  const buffer = await readBody(req, req.url.split('?')[0] === '/api/login' ? 4096 : 2 * MB);
  try {
    const data = JSON.parse(buffer);
    if (data && typeof data === 'object') return data;
  } catch { /* cae al error de abajo */ }
  throw new HttpError(400, 'JSON inválido.');
}

const text = (value, max, what) => {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `Falta ${what}.`);
  if (value.trim().length > max) throw new HttpError(400, `Para ${what} se admiten hasta ${max} caracteres.`);
  return value.trim();
};

async function readTask(req, { partial }) {
  const raw = await readJson(req);
  const { statuses, projects } = database.forUser(req.user).state();
  const out = {};
  if (raw.title !== undefined || !partial) out.title = text(raw.title, 200, 'el título');
  if (raw.body !== undefined) {
    if (typeof raw.body !== 'string') throw new HttpError(400, 'Descripción inválida.');
    out.body = raw.body;
  }
  if (raw.projectId !== undefined || !partial) {
    if (!projects.some((p) => p.id === raw.projectId)) throw new HttpError(400, 'Ese proyecto no existe.');
    out.projectId = raw.projectId;
  }
  if (raw.status !== undefined) {
    if (!statuses.some((s) => s.code === raw.status)) throw new HttpError(400, 'Estado inválido.');
    out.status = raw.status;
  }
  if (raw.position !== undefined) {
    if (!Number.isFinite(raw.position)) throw new HttpError(400, 'Posición inválida.');
    out.position = raw.position;
  }
  if (raw.colorId !== undefined) throw new HttpError(400, 'El color es automático.');
  if (raw.urgent !== undefined) {
    if (typeof raw.urgent !== 'boolean') throw new HttpError(400, 'Prioridad inválida.');
    out.urgent = raw.urgent;
  }
  if (raw.assignTo !== undefined) {
    if (!partial || raw.assignment !== undefined) throw new HttpError(400, 'Asignación inválida.');
    out.assignTo = text(raw.assignTo, 40, 'el responsable');
  }
  if (raw.assignment !== undefined) {
    if (!partial || !['claim','release'].includes(raw.assignment)) throw new HttpError(400, 'Acción inválida.');
    out.assignment = raw.assignment;
  }
  return out;
}

async function readProjectName(req, exceptId) {
  const name = text((await readJson(req)).name, 60, 'el nombre del proyecto');
  const same = (a, b) => a.toLocaleLowerCase('es') === b.toLocaleLowerCase('es');
  if (database.forUser(req.user).state().projects.some((p) => p.id !== exceptId && same(p.name, name))) {
    throw new HttpError(409, `Ya existe un proyecto llamado “${name}”.`);
  }
  return name;
}

async function api(req, res, path) {
  const store=database.forUser(req.user);
  if(path==='/api/candidates'&&req.method==='GET'){
    const params=new URL(req.url,'http://localhost').searchParams;
    return json(res,200,store.candidates(Number(params.get('project')),params.get('q')||''));
  }
  if(path==='/api/participants'){
    if(req.method==='GET')return json(res,200,store.participants());
    if(req.method==='POST'){
      const {id,action,username}=await readJson(req);
      if(!Number.isSafeInteger(id))throw new HttpError(400,'Proyecto inválido.');
      if(action==='invite')store.invite(id,text(username,40,'el usuario'));
      else if(action==='remove')store.remove(id,text(username,40,'el usuario'));
      else if(['accept','decline'].includes(action))store.respond(id,action==='accept');
      else throw new HttpError(400,'Acción inválida.');
      json(res,200,{ok:true});mcp.notify();return;
    }
  }
  if(req.method!=='GET')res.on('finish',()=>{if(res.statusCode<300)mcp.notify()});

  const timer = path.match(/^\/api\/tasks\/(\d+)\/timer$/);
  if (timer && req.method === 'PUT') {
    const { running } = await readJson(req);
    if (typeof running !== 'boolean') throw new HttpError(400, 'Se esperaba running: true o false.');
    const tasks = store.setTimer(Number(timer[1]), running);
    if (!tasks) throw new HttpError(404, 'Esa tarea ya no existe.');
    return json(res, 200, { tasks });
  }
  const id = Number(path.match(/\/(\d+)$/)?.[1]);
  switch (`${req.method} ${path.replace(/\/\d+$/, '/:id')}`) {
    case 'GET /api/state':
      return json(res, 200, store.state());

    case 'POST /api/tasks':
      return json(res, 201, store.createTask(await readTask(req, { partial: false })));
    case 'PATCH /api/tasks/:id': {
      const task = store.updateTask(id, await readTask(req, { partial: true }));
      if (!task) throw new HttpError(404, 'Esa tarea ya no existe.');
      return json(res, 200, task);
    }
    case 'DELETE /api/tasks/:id':
      store.deleteTask(id);
      return json(res, 200, { ok: true });

    case 'POST /api/projects':
      return json(res, 201, store.createProject(await readProjectName(req)));
    case 'PATCH /api/projects/:id': {
      const name = await readProjectName(req, id);
      if (!store.renameProject(id, name)) throw new HttpError(404, 'Ese proyecto ya no existe.');
      return json(res, 200, { id, name });
    }
    case 'DELETE /api/projects/:id': {
      const { tasks, projects } = store.state();
      if (tasks.some((t) => t.projectId === id)) throw new HttpError(409, 'El proyecto todavía tiene tareas.');
      if (projects.length === 1) throw new HttpError(409, 'Tiene que quedar al menos un proyecto.');
      store.deleteProject(id);
      return json(res, 200, { ok: true });
    }
    case 'PUT /api/active-project': {
      const { projectId } = await readJson(req);
      if (projectId !== null && !store.state().projects.some((p) => p.id === projectId)) {
        throw new HttpError(400, 'Ese proyecto no existe.');
      }
      store.setActiveProject(projectId);
      return json(res, 200, { ok: true });
    }

    case 'PUT /api/theme': {
      const { theme } = await readJson(req);
      if (!['system', 'light', 'dark'].includes(theme)) throw new HttpError(400, 'Tema inválido.');
      store.setTheme(theme);
      return json(res, 200, { ok: true });
    }

    case 'POST /api/attachments': {
      const mime = req.headers['content-type'];
      if (!IMAGES.has(mime)) throw new HttpError(415, 'Solo se pueden adjuntar imágenes PNG, JPG, GIF, WebP o AVIF.');
      const data = await readBody(req, 10 * MB);
      if (!data.length) throw new HttpError(400, 'La imagen está vacía.');
      let name = 'imagen';
      try { name = decodeURIComponent(req.headers['x-file-name'] ?? name).slice(0, 255); } catch { /* ilegible */ }
      return json(res, 201, { url: `/api/attachments/${store.addAttachment(name, mime, data)}` });
    }
    case 'GET /api/attachments/:id': {
      const file = store.attachment(id);
      if (!file) throw new HttpError(404, 'Imagen no encontrada.');
      res.writeHead(200, { 'content-type': file.mimeType, 'cache-control': 'private, no-store' });
      return res.end(file.data);
    }
    default:
      throw new HttpError(404, 'Ruta no encontrada.');
  }
}

function serveStatic(res, path) {
  let file = normalize(join(dist, path));
  if (!file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) file = join(dist, 'index.html');
  if (!existsSync(file)) throw new HttpError(500, 'Falta compilar el frontend: npm install && npm run build');
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  // El tema va en el HTML para que la página no destelle en claro al cargar.
  if (extname(file) === '.html') res.end(readFileSync(file, 'utf8').replace('<html ', `<html data-theme="${'system'}" `));
  else createReadStream(file).pipe(res);
}

const authorize = auth(dbPath,readJson,json);
const mcp = integrations(dbPath,process.env.APP_ORIGIN || 'http://127.0.0.1:'+PORT,database,readJson,json);
const server = createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  try {
    // Evita DNS rebinding: solo se atiende a nombres locales.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) throw new HttpError(403, 'Host no permitido.');
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (process.env.APP_ORIGIN && req.headers['x-forwarded-proto'] === 'http') {
      res.writeHead(308, {location: process.env.APP_ORIGIN + '/'});
      return res.end();
    }
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Frame-Options','DENY');
    if (['/authorize','/register','/token','/revoke','/mcp'].includes(path) || path.startsWith('/.well-known/')) {
      return mcp.app(req,res);
    }
    if (path.startsWith('/api/')) {
      if(path==='/api/events' && req.method==='GET'){
        if(await authorize(req,res,path))mcp.subscribe(req,res);
        return;
      }
      if (path === '/api/integrations') {
        if(await authorize(req,res,path)) await mcp.manage(req,res);
        return;
      }
      if(['/api/users','/api/registration','/api/login'].includes(path)&&req.method!=='GET')res.on('finish',()=>{if(res.statusCode<300)mcp.notify()});
      if (await authorize(req,res,path)) await api(req, res, path);
    }
    else serveStatic(res, path);
  } catch (e) {
    if(e.message?.includes('UNIQUE constraint failed: project.name'))return json(res,409,{error:'Nombre de proyecto no disponible.'});
    const status = e.status ?? (e instanceof URIError ? 400 : 500);
    if (status === 500) console.error(e);
    if (res.headersSent) res.destroy();
    else json(res, status, { error: e.status ? e.message : 'Algo falló en el servidor.' });
  }
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${PORT} está ocupado. Definí otro con la variable PORT.` : e);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => console.log(`Tareas en http://localhost:${PORT}`));

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { database.close(); process.exit(0); });
