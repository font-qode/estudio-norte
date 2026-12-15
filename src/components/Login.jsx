import { useState } from "react";

export default function Login({ alIniciarSesion, volver }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");

  async function iniciarSesion(event) {
    event.preventDefault();

    if (cargando) {
      return;
    }

    setCargando(true);
    setError("");

    try {
      // Envía las credenciales y permite recibir la cookie de sesión.
      const respuesta = await fetch("http://localhost:3000/api/login", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email, password }),
      });

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo iniciar sesión.");
      }

      setPassword("");

      // Comunica a App que el administrador inició sesión.
      alIniciarSesion(datos.administrador);
    } catch (error) {
      setError(error.message);
    } finally {
      setCargando(false);
    }
  }

  return (
    <main>
      <h1>Acceso del administrador</h1>

      <form onSubmit={iniciarSesion}>
        <div>
          <label htmlFor="email-login">Email</label>

          <input
            id="email-login"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={cargando}
            required
          />
        </div>

        <div>
          <label htmlFor="password-login">Contraseña</label>

          <input
            id="password-login"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={cargando}
            required
          />
        </div>

        {error && <p role="alert">{error}</p>}

        <button type="submit" disabled={cargando}>
          {cargando ? "Ingresando..." : "Ingresar"}
        </button>
      </form>

      <button type="button" onClick={volver} disabled={cargando}>
        Volver
      </button>
    </main>
  );
}