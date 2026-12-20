import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const id = z.number().int().positive();
const fields = {
  title: z.string().trim().min(1).max(200),
  body: z
    .string()
    .max(200000)
    .optional()
    .describe(
      "Descripción completa en Markdown, incluidas las listas de casillas.",
    ),
  projectId: id,
  colorId: id.optional(),
  status: z.enum(["pending", "in_progress", "done"]).optional(),
};
export async function serveTools(req, res, scopes, current, store, db, notify) {
  const server = new McpServer({ name: "work-stuff", version: "1.0.0" });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.once("close", () => server.close().catch(() => {}));
  function tool(name, description, permission, inputSchema, run) {
    if (!scopes.includes(permission)) return;
    server.registerTool(
      name,
      {
        description,
        inputSchema,
        annotations: {
          readOnlyHint: permission === "read",
          destructiveHint:
            ["delete", "write"].includes(permission) && name !== "create_task",
          openWorldHint: false,
          idempotentHint: name !== "create_task",
        },
      },
      (args) => {
        try {
          if (!current()) throw Error("Acceso vencido o revocado.");
          const result = run(args);
          if (permission !== "read") notify();
          return { content: [{ type: "text", text: JSON.stringify(result) }] };
        } catch (e) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: e.code ? "No se pudo completar la operación." : e.message,
              },
            ],
          };
        }
      },
    );
  }
  function task(key) {
    const t = store.state().tasks.find((t) => t.id === key);
    if (!t) throw Error("Tarea inexistente.");
    return t;
  }
  function save(key, patch) {
    const state = store.state();
    if (
      patch.projectId &&
      !state.projects.some((p) => p.id === patch.projectId)
    )
      throw Error("Proyecto inexistente.");
    if (patch.colorId && !state.colors.some((c) => c.id === patch.colorId))
      throw Error("Color inexistente.");
    if (
      key &&
      patch.status &&
      patch.status !== "in_progress" &&
      task(key).timerStartedAt &&
      !scopes.includes("timers")
    )
      throw Error("Se requiere permiso para detener el cronómetro.");
    return key ? store.updateTask(key, patch) : store.createTask(patch);
  }
  tool("list_projects", "Proyectos y colores disponibles", "read", {}, () => {
    const { projects, colors } = store.state();
    return { projects, colors };
  });
  const filters = {
    projectId: id.optional(),
    status: fields.status,
    offset: z.number().int().nonnegative().default(0),
    limit: id.max(100).default(50),
  };
  function list({ projectId, status, query, offset, limit }) {
    const rows = store
      .state()
      .tasks.filter(
        (t) =>
          (!projectId || t.projectId === projectId) &&
          (!status || status === t.status) &&
          (!query ||
            (t.title + " " + t.body)
              .toLowerCase()
              .includes(query.toLowerCase())),
      );
    return {
      total: rows.length,
      tasks: rows.slice(offset, offset + limit).map(({ body, ...t }) => t),
    };
  }
  tool(
    "list_tasks",
    "Listar tareas por proyecto o estado",
    "read",
    filters,
    list,
  );
  tool(
    "search_tasks",
    "Buscar en títulos y descripciones",
    "read",
    { ...filters, query: z.string().min(1) },
    list,
  );
  tool("get_task", "Leer una tarea completa", "read", { id }, (a) =>
    task(a.id),
  );
  tool("create_task", "Crear una tarea en un proyecto", "write", fields, (a) =>
    save(null, a),
  );
  tool(
    "update_task",
    "Editar solo los campos indicados. Leer previamente el Markdown antes de reemplazarlo.",
    "write",
    { ...fields, id, title: fields.title.optional(), projectId: id.optional() },
    ({ id, ...patch }) => {
      task(id);
      return save(id, patch);
    },
  );
  tool(
    "complete_task",
    "Completar una tarea y detener su cronómetro",
    "write",
    { id },
    (a) => save(a.id, { status: "done" }),
  );
  for (const running of [true, false])
    tool(
      running ? "start_timer" : "stop_timer",
      running
        ? "Iniciar cronómetro en tarea en progreso"
        : "Detener cronómetro",
      "timers",
      { id },
      (a) => {
        if (running && task(a.id).status !== "in_progress")
          throw Error("La tarea debe estar en progreso.");
        task(a.id);
        return store.setTimer(a.id, running)[0];
      },
    );
  tool(
    "delete_task",
    "Eliminar permanentemente la tarea y sus tiempos",
    "delete",
    { id },
    (a) => {
      task(a.id);
      store.deleteTask(a.id);
      return { ok: true };
    },
  );
  tool(
    "get_time_report",
    "Tiempo por proyecto en intervalo ISO con zona horaria, fin exclusivo. El total global cuenta solapamientos una sola vez.",
    "read",
    {
      from: z.iso.datetime({ offset: true }),
      to: z.iso.datetime({ offset: true }),
      projectId: id.optional(),
    },
    ({ from, to, projectId }) => {
      const start = Date.parse(from),
        end = Math.min(Date.now(), Date.parse(to));
      if (Date.parse(to) <= start) throw Error("Período inválido.");
      const groups = new Map();
      for (const row of db
        .prepare(
          "SELECT project_id,started_at,ended_at FROM time_entry JOIN task ON task.id=task_id JOIN membership m ON m.project=task.project_id WHERE m.person=? AND m.state!='invited' ORDER BY started_at",
        )
        .iterate(store.user)) {
        if (projectId && projectId !== row.project_id) continue;
        const a = Math.max(start, Date.parse(row.started_at)),
          b = Math.min(end, row.ended_at ? Date.parse(row.ended_at) : end);
        if (b <= a) continue;
        for (const key of [0, row.project_id]) {
          const g = groups.get(key) || { ms: 0, last: a };
          g.ms += Math.max(0, b - Math.max(a, g.last));
          g.last = Math.max(g.last, b);
          groups.set(key, g);
        }
      }
      return {
        totalMs: groups.get(0)?.ms || 0,
        projects: store
          .state()
          .projects.filter((p) => groups.has(p.id))
          .map((p) => ({ ...p, ms: groups.get(p.id).ms })),
      };
    },
  );
  await server.connect(transport);
  await transport.handleRequest(req, res);
}
