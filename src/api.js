async function request(method, path, body, headers) {
  let res;
  try {
    res = await fetch(`/api${path}`, { method, body, headers });
  } catch {
    throw new Error('No hay conexión con la app. Revisá que el servidor siga corriendo.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) location.reload();
  if (!res.ok) throw new Error(data.error ?? 'Algo falló en el servidor.');
  return data;
}
const send = (method, path, data) =>
  request(method, path, JSON.stringify(data), { 'content-type': 'application/json' });

export const api = {
  registerLink: replace => send('POST','/registration',{replace}),
  revokeLink: id=>request('DELETE','/registration?id='+encodeURIComponent(id)),
  users: ()=>request('GET','/users'),
  role: (id,role)=>send('PATCH','/users',{id,role}),
  candidates:(project,q)=>request('GET','/candidates?'+new URLSearchParams({project,q})),
  participants: () => request('GET','/participants'),
  membership: data => send('POST','/participants',data),
  state: () => request('GET', '/state'),
  createTask: (data) => send('POST', '/tasks', data),
  updateTask: (id, patch) => send('PATCH', `/tasks/${id}`, patch),
  setTimer: (id, running) => send('PUT', `/tasks/${id}/timer`, { running }),
  deleteTask: (id) => request('DELETE', `/tasks/${id}`),
  createProject: (name) => send('POST', '/projects', { name }),
  renameProject: (id, name) => send('PATCH', `/projects/${id}`, { name }),
  deleteProject: (id) => request('DELETE', `/projects/${id}`),
  setActiveProject: (projectId) => send('PUT', '/active-project', { projectId }),
  setTheme: (theme) => send('PUT', '/theme', { theme }),
  upload: (file) => request('POST', '/attachments', file, {
    'content-type': file.type || 'application/octet-stream',
    'x-file-name': encodeURIComponent(file.name || 'imagen'),
  }),
};
