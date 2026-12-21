const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
export function migrate(db){
 db.exec('BEGIN IMMEDIATE');
 try{
 db.exec(`CREATE TABLE IF NOT EXISTS person(id INTEGER PRIMARY KEY,username TEXT UNIQUE COLLATE NOCASE NOT NULL,salt TEXT NOT NULL,hash BLOB NOT NULL,active INTEGER REFERENCES project(id) ON DELETE SET NULL,theme TEXT DEFAULT 'system');
 CREATE TABLE IF NOT EXISTS membership(project INTEGER REFERENCES project(id) ON DELETE CASCADE,person INTEGER REFERENCES person(id),state TEXT CHECK(state IN ('owner','member','invited')),PRIMARY KEY(project,person));
 CREATE TABLE IF NOT EXISTS registration(token TEXT PRIMARY KEY, expires INTEGER NOT NULL);`);
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account'").get()){
 db.exec(`INSERT INTO person SELECT a.id,'alexis',a.salt,a.hash,w.active_project_id,w.theme FROM account a CROSS JOIN workspace w;
 INSERT INTO membership SELECT project.id,person.id,'owner' FROM project CROSS JOIN person;
 DROP TABLE account;`);
 }
 if(!db.prepare("SELECT 1 FROM pragma_table_info('person') WHERE name='role'").get()){
 db.exec("ALTER TABLE person ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('owner','user')); UPDATE person SET role='owner' WHERE username='alexis'");
 }
 if(!db.prepare("SELECT 1 FROM pragma_table_info('registration') WHERE name='nonce'").get())db.exec('ALTER TABLE registration ADD COLUMN nonce TEXT');
 if(!db.prepare("SELECT 1 FROM pragma_table_info('task') WHERE name='assigned_to'").get()){
 db.exec(`ALTER TABLE task ADD COLUMN assigned_to INTEGER REFERENCES person(id) ON DELETE SET NULL;
 ALTER TABLE task ADD COLUMN urgent INTEGER NOT NULL DEFAULT 0 CHECK(urgent IN (0,1));
 CREATE TRIGGER release_on_departure AFTER DELETE ON membership BEGIN
   UPDATE task SET assigned_to=NULL WHERE project_id=OLD.project AND assigned_to=OLD.person;
 END;`);
 }
 for(const table of ['attachment','session','oauth_grant']){
 const cols=db.prepare('PRAGMA table_info('+table+')').all();
 if(cols.length&&!cols.some(c=>c.name==='person'))db.exec('ALTER TABLE '+table+' ADD COLUMN person INTEGER NOT NULL DEFAULT 1');
 }
 db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
}

export function scoped(db,base,user){
 const role=id=>db.prepare('SELECT state FROM membership WHERE project=? AND person=?').get(id,user)?.state;
 function access(id,owner=false){
 const r=role(id);
 if(r!=='owner'&&(owner||r!=='member'))fail(403,'No tenés acceso al proyecto.');
 }
 function task(id){
 const row=db.prepare('SELECT project_id FROM task WHERE id=?').get(id);
 if(!row)fail(404,'Tarea inexistente.');
 access(row.project_id);
 return row.project_id;
 }
 function attachment(id){
 return db.prepare(`SELECT 1 FROM attachment a WHERE a.id=? AND (a.person=? OR EXISTS(SELECT 1 FROM task_attachment ta JOIN task t ON t.id=ta.task_id JOIN membership m ON m.project=t.project_id WHERE ta.attachment_id=a.id AND m.person=? AND m.state!='invited'))`).get(id,user,user);
 }
 function checkBody(body=''){
 for(const [,id] of body.matchAll(/\/api\/attachments\/(\d{1,15})/g))if(!attachment(Number(id)))fail(403,'Imagen no disponible.');
 }
 return {
 user,
 state(){
 const data=base.state();
 const person=db.prepare('SELECT username,active,theme,role FROM person WHERE id=?').get(user);
 const projects=db.prepare("SELECT p.id,p.name,m.state='owner' AS owned FROM project p JOIN membership m ON p.id=m.project WHERE m.person=? AND m.state!='invited' ORDER BY p.name").all(user);
 const ids=new Set(projects.map(p=>p.id));
 return {...data,projects,username:person.username,role:person.role,theme:person.theme,activeProjectId:ids.has(person.active)?person.active:null,tasks:data.tasks.filter(t=>ids.has(t.projectId))};
 },
 candidates(id,query){
 access(id,true);
 if(!query.trim())return [];
 return db.prepare("SELECT username FROM person u WHERE instr(lower(username),lower(?))>0 AND NOT EXISTS(SELECT 1 FROM membership WHERE project=? AND person=u.id) ORDER BY username LIMIT 12").all(query.trim(),id);
 },
 participants(){
 const rows=db.prepare(`SELECT p.id,p.name,u.username,m.state FROM membership m JOIN project p ON p.id=m.project JOIN person u ON u.id=m.person JOIN membership mine ON mine.project=p.id AND mine.person=? WHERE mine.state!='invited' OR m.person=? OR m.state='owner' ORDER BY p.name,u.username`).all(user,user);
 return rows;
 },
 invite(id,name){
 access(id,true);
 const target=db.prepare('SELECT id FROM person WHERE username=?').get(name);
 if(!target)fail(404,'Ese usuario todavía no está registrado.');
 if(!db.prepare("INSERT OR IGNORE INTO membership VALUES(?,?,'invited')").run(id,target.id).changes)fail(409,'Ya participa o tiene una invitación pendiente.');
 },
 respond(id,accept){
 const sql=accept?"UPDATE membership SET state='member'":"DELETE FROM membership";
 if(!db.prepare(sql+" WHERE project=? AND person=? AND state='invited'").run(id,user).changes)fail(404,'Invitación no disponible.');
 },
 remove(id,name){
 access(id,true);
 if(!db.prepare("DELETE FROM membership WHERE project=? AND person=(SELECT id FROM person WHERE username=?) AND state!='owner'").run(id,name).changes)fail(404,'Participante no disponible.');
 },
 createProject(name){
 const project=base.createProject(name);
 db.prepare("INSERT INTO membership VALUES(?,?,'owner')").run(project.id,user);
 return {...project,owned:true};
 },
 renameProject(id,name){access(id,true);return base.renameProject(id,name)},
 deleteProject(id){access(id,true);return base.deleteProject(id)},
 setActiveProject(id){if(id!==null)access(id);db.prepare('UPDATE person SET active=? WHERE id=?').run(id,user)},
 setTheme(theme){db.prepare('UPDATE person SET theme=? WHERE id=?').run(theme,user)},
 createTask(data){access(data.projectId);checkBody(data.body);return base.createTask(data)},
 updateTask(id,patch){
 const old=task(id);
 if(patch.projectId&&old!==patch.projectId){access(old,true);access(patch.projectId)}
 checkBody(patch.body);
 const {assignment,assignTo,...changes}=patch;
 if (assignTo !== undefined) {
   const member=db.prepare(`SELECT m.person FROM membership m JOIN person p ON p.id=m.person
     WHERE m.project=? AND m.state IN ('owner','member') AND p.username=?`).get(patch.projectId ?? old,assignTo);
   if (!member) fail(400,'El responsable debe participar en el proyecto.');
   changes.assignedTo=member.person;
 } else if (assignment==='claim') changes.assignedTo=user;
 else if (assignment==='release') {
   if(!db.prepare('SELECT 1 FROM task WHERE id=? AND assigned_to=?').get(id,user))fail(409,'La tarea ya no está a tu nombre.');
   changes.assignedTo=null;
 } else if(patch.projectId && old!==patch.projectId) changes.assignedTo=null;
 return base.updateTask(id,changes)
 },
 deleteTask(id){task(id);base.deleteTask(id)},
 setTimer(id,running){task(id);return base.setTimer(id,running)},
 attachment(id){if(attachment(id))return base.attachment(id)},
 addAttachment(name,mime,data){return base.addAttachment(name,mime,data,user)}
 };
}
