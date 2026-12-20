import {backdrop} from './backdrop.js';
import { useEffect, useRef, useState } from "react";
const labels = {
  read: "Consultar tareas, proyectos y tiempos",
  write: "Crear, editar y completar tareas",
  timers: "Gestionar cronómetros",
  delete: "Eliminar tareas y sus tiempos",
};
const durations = {
  session: "Hasta cerrar esta sesión",
  month: "Durante 30 días",
  always: "Hasta revocar el acceso",
};
async function request(query, method = "GET", body) {
  const r = await fetch("/api/integrations" + query, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (r.status === 401) location.reload();
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "No se pudo completar la solicitud.");
  return data;
}
export function Integrations({ consent, close }) {
  const dialog = useRef(null);
  const [data, set] = useState(null);
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const query = consent ? "?consent=" + encodeURIComponent(consent) : "";
  useEffect(() => {
    dialog.current.showModal();
    request(query)
      .then(set)
      .catch((e) => fail(e.message));
  }, [query]);
  async function decide(approve) {
    if (busy) return;
    lock(true);
    const fields = new FormData(dialog.current.querySelector("form"));
    try {
      const result = await request(query, "POST", {
        approve,
        scopes: ["read", ...fields.getAll("scope")],
        duration: fields.get("duration"),
      });
      location.replace(result.redirect);
    } catch (e) {
      fail(e.message);
      lock(false);
    }
  }
  return (
    <dialog onClick={backdrop}
      className="integrations"
      ref={dialog}
      aria-labelledby="integration-title"
      onCancel={(e) => {
        e.preventDefault();
        consent && data ? decide(false) : close();
      }}
    >
      <h2 id="integration-title">
        {consent ? "Autorizar acceso" : "Integraciones MCP"}
      </h2>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Cargando…</p>}
      {data && consent && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            decide(true);
          }}
        >
          <p>
            <bdi>{data.name}</bdi> solicita acceso a la cuenta de{" "}
            <strong>{data.username}</strong>.
          </p>
          <small>Destino de la autorización</small>
          <strong dir="ltr">{data.recipient}</strong>
          {Object.entries(labels)
            .filter(([key]) => data.scopes.includes(key))
            .map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  name="scope"
                  value={key}
                  disabled={key === "read"}
                  defaultChecked={key !== "delete"}
                />
                {label}
              </label>
            ))}
          <label>
            Duración
            <select name="duration" defaultValue="month">
              {Object.entries(durations).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <footer>
            <button type="button" disabled={busy} onClick={() => decide(false)}>
              Cancelar
            </button>
            <button className="approve" disabled={busy}>
              Autorizar
            </button>
          </footer>
        </form>
      )}
      {!consent && (
        <>
          <code>{location.origin}/mcp</code>
          {data?.length === 0 && <p>No hay aplicaciones autorizadas.</p>}
          {data?.map((item) => (
            <section key={item.id}>
              <strong>
                <bdi>{item.name}</bdi>
              </strong>
              <small>{item.recipient}</small>
              <p>
                {item.scope
                  .split(" ")
                  .map((k) => labels[k])
                  .join(" · ")}
              </p>
              <small>
                {durations[item.duration]} ·{" "}
                {item.last_used
                  ? "Último acceso " + new Date(item.last_used).toLocaleString()
                  : "Sin actividad"}
              </small>
              <button
                onClick={async () => {
                  try {
                    await request("?id=" + item.id, "DELETE");
                    set((rows) => rows.filter((x) => x.id !== item.id));
                  } catch (e) {
                    fail(e.message);
                  }
                }}
              >
                Revocar acceso
              </button>
            </section>
          ))}
        </>
      )}
      {(!consent || error) && (
        <footer>
          <button onClick={close}>Cerrar</button>
        </footer>
      )}
    </dialog>
  );
}
