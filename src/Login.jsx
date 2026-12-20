import { Integrations } from "./Integrations.jsx";
import { useEffect, useState } from "react";
import App from "./App.jsx";

const activation = new URLSearchParams(location.hash.slice(1)).get("activar");
if (activation) history.replaceState(null, "", location.pathname);

export default function Login() {
  const [session, setSession] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/session")
      .then((r) => r.json())
      .then(setSession)
      .catch(() => setError("No se pudo conectar. Recargá la página."));
  }, []);
  if (!session) return <p role="status">{error}</p>;
  const consent = new URLSearchParams(location.search).get("consent");
  if (session.authenticated && consent)
    return (
      <Integrations consent={consent} close={() => location.replace("/")} />
    );
  if (session.authenticated) return <App />;
  const setup = session.setup;
  async function submit(e) {
    e.preventDefault();
    const { username, password, repeat } = Object.fromEntries(
      new FormData(e.currentTarget),
    );
    if (setup && repeat !== password)
      return setError("Las contraseñas no coinciden.");
    setBusy(true);
    try {
      const result = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, activation }),
      });
      if (!result.ok) return setError((await result.json()).error);
      location.reload();
    } catch {
      setError("No se pudo conectar. Volvé a intentar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="access">
      <form onSubmit={submit}>
        <h1>{setup ? "Crear contraseña" : "Iniciar sesión"}</h1>
        {setup && !activation ? (
          <p>Abrí el enlace privado de activación para configurar tu cuenta.</p>
        ) : (
          <>
            <label>
              Usuario
              <input
                name="username"
                autoComplete="username"
                defaultValue="alexis"
                required
              />
            </label>
            <label>
              {setup ? "Nueva contraseña" : "Contraseña"}
              <input
                name="password"
                autoFocus
                type="password"
                minLength={12}
                maxLength={128}
                autoComplete={setup ? "new-password" : "current-password"}
                required
              />
            </label>
            {setup && (
              <>
                <small>Usá entre 12 y 128 caracteres.</small>
                <label>
                  Repetir contraseña
                  <input
                    name="repeat"
                    type="password"
                    autoComplete="new-password"
                    required
                  />
                </label>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button disabled={busy}>
              {setup ? "Crear contraseña y entrar" : "Entrar"}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
