import { randomBytes, createHmac, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const derive = promisify(scrypt);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const lifetime = 30 * 86400;

export function auth(path, readJson, json) {
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE IF NOT EXISTS session(hash TEXT PRIMARY KEY, expires INTEGER NOT NULL, person INTEGER NOT NULL)');
  const account = db.prepare('SELECT * FROM person WHERE username=?');
  const keyPath=path+'.registration-key';
  if(!existsSync(keyPath))writeFileSync(keyPath,randomBytes(32),{mode:0o600,flag:'wx'});
  const secret=readFileSync(keyPath);
  const sign=nonce=>createHmac('sha256',secret).update(nonce).digest('base64url');
  const attempts = new Map();
  return async (req, res, route) => {
    const token = req.headers.cookie?.match(
      /(?:^|;\s*)work_session=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    const now = Date.now();
    const session = token && db.prepare('SELECT person,username,role FROM session JOIN person ON person.id=session.person WHERE session.hash=? AND expires>?').get(digest(token),now);
    const valid = !!session;
    const setup = !db.prepare('SELECT 1 FROM person LIMIT 1').get();
    const fail = (status, error) => {
      json(res, status, { error });
      return false;
    };
    if (req.method === "GET" && route === "/api/session") {
      json(res, 200, { authenticated: valid, setup, username:session?.username,role:session?.role });
      return false;
    }
    if (
      !["GET", "HEAD"].includes(req.method) &&
      req.headers.origin !==
        (process.env.APP_ORIGIN || "http://" + req.headers.host)
    )
      return fail(403, "Origen inválido.");
    const cookie = (value, age) =>
      res.setHeader(
        "Set-Cookie",
        "work_session=" +
          value +
          "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
          age +
          (process.env.APP_ORIGIN?.startsWith("https:") ? "; Secure" : ""),
      );
    if(route==='/api/users'||route==='/api/registration'){
      if(session?.role!=='owner')return fail(403,'Acceso reservado al propietario.');
      const admin=session.username==='alexis';
      db.prepare('DELETE FROM registration WHERE expires<=?').run(now);
      if(route==='/api/users'&&req.method==='GET'){
        const links=admin?db.prepare('SELECT token AS id,nonce,expires FROM registration ORDER BY expires DESC').all().map(({id,nonce,expires})=>{
          const key=nonce&&sign(nonce);
          return {id,expires,key:key&&digest(key)===id?key:null};
        }):[];
        json(res,200,{users:db.prepare('SELECT id,username,role FROM person ORDER BY username').all(),links,admin});return false;
      }
      if(!admin)return fail(403,'Solo alexis puede administrar roles y enlaces.');
      if(route==='/api/users'&&req.method==='PATCH'){
        const {id,role}=await readJson(req);
        if(!Number.isSafeInteger(id)||!['owner','user'].includes(role)||id===session.person)return fail(400,'Cambio de rol inválido.');
        if(!db.prepare('UPDATE person SET role=? WHERE id=?').run(role,id).changes)return fail(404,'Usuario inexistente.');
        json(res,200,{ok:true});return false;
      }
      if(route==='/api/registration'&&req.method==='DELETE'){
        db.prepare('DELETE FROM registration WHERE token=?').run(new URL(req.url,'http://localhost').searchParams.get('id'));
        json(res,200,{ok:true});return false;
      }
      if(route==='/api/registration'&&req.method==='POST'){
        const {replace}=await readJson(req);
        const nonce=randomBytes(32).toString('hex'),key=sign(nonce);
        if(replace){
          if(!db.prepare('UPDATE registration SET token=?,nonce=?,expires=? WHERE token=?').run(digest(key),nonce,now+86400000,replace).changes)return fail(404,'Enlace no disponible.');
        }else db.prepare('INSERT INTO registration(token,expires,nonce) VALUES(?,?,?)').run(digest(key),now+86400000,nonce);
        json(res,201,{key});return false;
      }
      return fail(405,'Método inválido.');
    }
    if (req.method === "POST" && route === "/api/logout") {
      if (token)
        db.prepare("DELETE FROM session WHERE hash=?").run(digest(token));
      cookie("", 0);
      json(res, 200, { ok: true });
      return false;
    }
    if (req.method === "POST" && route === "/api/login") {
      const ip = req.headers["cf-connecting-ip"] || req.socket.remoteAddress;
      for (const [key, entry] of attempts)
        if (entry.until <= now) attempts.delete(key);
      const entry = attempts.get(ip) || { count: 0, until: now + 60000 };
      attempts.set(ip, entry);
      if (++entry.count > 10)
        return fail(429, "Esperá un minuto antes de volver a intentar.");
      const { username, password, activation, registration } = await readJson(req);
      if (
        typeof username!=='string'|| !/^[a-zA-Z0-9_.-]{3,40}$/.test(username) ||
        typeof password !== "string" ||
        password.length < 12 ||
        password.length > 128
      )
        return fail(401, "Usuario o contraseña inválidos.");
      let user=account.get(username);
      if(setup || registration){
        if(setup){
          if(username!=='alexis'||!process.env.ACTIVATION_FILE||typeof activation!=='string'||digest(activation)!==digest(readFileSync(process.env.ACTIVATION_FILE,'utf8').trim()))return fail(403,'Usá el enlace privado de activación.');
        } else if(typeof registration!=='string'||!db.prepare('SELECT 1 FROM registration WHERE token=? AND expires>?').get(digest(registration),now))return fail(403,'El enlace ya se usó o venció.');
        const salt=randomBytes(16).toString('hex');
        const hash=await derive(password,salt,64);
        db.exec('BEGIN IMMEDIATE');
        try{
          if(!setup&&!db.prepare('DELETE FROM registration WHERE token=? AND expires>?').run(digest(registration),Date.now()).changes){db.exec('ROLLBACK');return fail(403,'El enlace ya se usó o venció.')}
          if(!db.prepare('INSERT OR IGNORE INTO person(username,salt,hash,role) VALUES(?,?,?,?)').run(username,salt,hash,setup?'owner':'user').changes){db.exec('ROLLBACK');return fail(409,'Ese nombre de usuario ya existe.')}
          db.exec('COMMIT');
        }catch(e){db.exec('ROLLBACK');throw e}
        user=account.get(username);
      } else if (
        !user || !timingSafeEqual(user.hash, await derive(password, user.salt, 64))
      )
        return fail(401, "Usuario o contraseña inválidos.");
      attempts.delete(ip);
      const id = randomBytes(32).toString("hex");
      db.prepare("DELETE FROM session WHERE expires<=? OR hash=?").run(
        now,
        digest(token || ""),
      );
      db.prepare("INSERT INTO session VALUES(?,?,?)").run(
        digest(id),
        now + lifetime * 1000,user.id,
      );
      cookie(id, lifetime);
      json(res, 200, { ok: true });
      return false;
    }
    if (valid) {req.sessionHash=digest(token);req.user=session.person;req.username=session.username;}
    return valid || fail(401, "Iniciá sesión.");
  };
}
