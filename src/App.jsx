import "./App.css";
import { Activity, useEffect, useState } from "react";
import Agenda from "./components/Agenda";
import FormularioReserva from "./components/FormularioReserva";
import TurnoConfirmado from "./components/TurnoConfirmado";
import TurnoCancelado from "./components/TurnoCancelado";
import Login from "./components/Login";

const horarios = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"];

function App() {
  const [mostrarAgenda, setMostrarAgenda] = useState(false);
  // Guarda las reservas que consultamos al backend para la agenda.
  const [reservasAgenda, setReservasAgenda] = useState([]);
  const [reservaCancelada, setReservaCancelada] = useState(false);
  // Controlan el acceso y la pantalla de login.
  const [administrador, setAdministrador] = useState(null);
  const [mostrarLogin, setMostrarLogin] = useState(false);
  // Controla la consulta del turno desde su enlace.
const [consultaTurno, setConsultaTurno] = useState({
  cargando: false,
  error: "",
});
  // Indica si todavía estamos comprobando la sesión.
const [comprobandoSesion, setComprobandoSesion] = useState(true);

  // El turno se obtiene al reservar o al abrir su enlace privado.
const [reserva, setReserva] = useState(null);

  // Los bloqueos se cargan desde PostgreSQL al abrir la agenda.
  const [bloqueos, setBloqueos] = useState([]);

  // Recupera la sesión del administrador al iniciar la aplicación.
useEffect(() => {
  const controlador = new AbortController();

  async function recuperarSesion() {
    try {
      const respuesta = await fetch(
        "http://localhost:3000/api/sesion",
        {
          credentials: "include",
          signal: controlador.signal,
        }
      );

      if (!respuesta.ok) {
        throw new Error("No se pudo consultar la sesión.");
      }

      const datos = await respuesta.json();

      if (!controlador.signal.aborted) {
        setAdministrador(datos.administrador);
      }
    } catch (error) {
      if (!controlador.signal.aborted) {
        console.error("Error al recuperar la sesión:", error);
      }
    } finally {
      // Termina la espera tanto si la consulta funciona como si falla.
      if (!controlador.signal.aborted) {
        setComprobandoSesion(false);
      }
    }
  }

  recuperarSesion();

  return () => controlador.abort();
}, []);

// Lee el código del enlace al abrir la página.
useEffect(() => {
  const parametros = new URLSearchParams(window.location.hash.slice(1));
  const token = parametros.get("reserva");

  if (token === null) {
    return;
  }

  const controlador = new AbortController();

  async function recuperarTurno() {
    setConsultaTurno({ cargando: true, error: "" });

    try {
      const respuesta = await fetch(
        "http://localhost:3000/api/reservas/consultar",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
          signal: controlador.signal,
        }
      );

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo recuperar el turno.");
      }

      if (controlador.signal.aborted) {
        return;
      }

      // Conserva el código para mostrar el enlace y usarlo al cancelar.
      setReserva({ ...datos, token });
      setReservaCancelada(false);
      setConsultaTurno({ cargando: false, error: "" });
    } catch (error) {
      if (!controlador.signal.aborted) {
        setConsultaTurno({
          cargando: false,
          error: error.message,
        });
      }
    }
  }

  recuperarTurno();

  return () => controlador.abort();
}, []);

  // Guarda un único bloqueo en PostgreSQL.
  async function bloquearHorario(fecha, horario) {
    try {
      const respuesta = await fetch("http://localhost:3000/api/bloqueos", {
        method: "POST",
        credentials: "include", // Envía la cookie del administrador.
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fecha, horario }),
      });

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo guardar el bloqueo.");
      }

      // Agrega el bloqueo con el id generado por PostgreSQL.
      setBloqueos((anteriores) => [...anteriores, datos]);
      return true;
    } catch (error) {
      alert(error.message);
      return false;
    }
  }

  // Quita un bloqueo de PostgreSQL y después actualiza React.
  async function desbloquearHorario(id) {
    try {
      const respuesta = await fetch(
        `http://localhost:3000/api/bloqueos/${id}`,
        {
          method: "DELETE",
          credentials: "include", // Envía la cookie del administrador.
        },
      );

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo quitar el bloqueo.");
      }

      setBloqueos((anteriores) =>
        anteriores.filter((bloqueo) => bloqueo.id !== id),
      );

      return true;
    } catch (error) {
      alert(error.message);
      return false;
    }
  }

  // Envía la reserva a Express para guardarla en PostgreSQL.
  async function guardarReserva(nuevaReserva) {
    try {
      const respuesta = await fetch("http://localhost:3000/api/reservas", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(nuevaReserva),
      });

      const datos = await respuesta.json();

      if (!respuesta.ok) {
        throw new Error(datos.mensaje || "No se pudo guardar la reserva.");
      }

      // Usa la reserva que devuelve PostgreSQL, incluido su id.
      setReserva(datos);
      setReservaCancelada(false);

      return true;
    } catch (error) {
      console.error("Error al guardar la reserva:", error);
      alert(error.message);
      return false;
    }
  }

async function cancelarReserva() {
  if (!reserva) {
    return;
  }

  if (!reserva.token) {
    alert("Abrí el enlace privado del turno para poder cancelarlo.");
    return;
  }

  const { id, token } = reserva;

  try {
    const respuesta = await fetch(
      `http://localhost:3000/api/reservas/${id}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },

        // Envía el código privado para autorizar la cancelación.
        body: JSON.stringify({ token }),
      }
    );

    const datos = await respuesta.json();

    // Un código incorrecto también puede producir un 404.
    if (!respuesta.ok) {
      throw new Error(datos.mensaje || "No se pudo cancelar el turno.");
    }

    setReservasAgenda((anteriores) =>
      anteriores.filter((turno) => turno.id !== id)
    );

    // Quita el enlace del turno que acabamos de cancelar.
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search
    );

    setReserva(null);
    setReservaCancelada(true);
  } catch (error) {
    console.error("Error al cancelar el turno:", error);
    alert(error.message);
  }
}

  function volverAReservar() {
  // Quita el código del turno anterior de la dirección.
  window.history.replaceState(
    null,
    "",
    window.location.pathname + window.location.search
  );

  setReserva(null);
  setReservaCancelada(false);
}

  // Consulta las reservas al backend antes de abrir la agenda.
  // Consulta reservas y bloqueos antes de abrir la agenda.
  // Carga la agenda enviando la cookie de sesión al backend.
  async function cargarAgenda() {
    try {
      const [respuestaReservas, respuestaBloqueos] = await Promise.all([
        fetch("http://localhost:3000/api/reservas", {
          credentials: "include",
        }),
        fetch("http://localhost:3000/api/bloqueos", {
          credentials: "include",
        }),
      ]);

      // Vuelve al login si el backend informa que la sesión venció.
      if (
        respuestaReservas.status === 401 ||
        respuestaBloqueos.status === 401
      ) {
        setAdministrador(null);
        setReservasAgenda([]);
        setBloqueos([]);
        setMostrarAgenda(false);
        setMostrarLogin(true);
        return;
      }

      if (!respuestaReservas.ok || !respuestaBloqueos.ok) {
        throw new Error("No se pudieron cargar los datos de la agenda.");
      }

      const [datosReservas, datosBloqueos] = await Promise.all([
        respuestaReservas.json(),
        respuestaBloqueos.json(),
      ]);

      setReservasAgenda(datosReservas);
      setBloqueos(datosBloqueos);
      setMostrarLogin(false);
      setMostrarAgenda(true);
    } catch (error) {
      console.error("Error al cargar la agenda:", error);
      alert(error.message);
    }
  }

  // Decide si mostrar el login o consultar la agenda.
  function verAgenda() {
    if (comprobandoSesion) {
    return;
  }
    if (!administrador) {
      setMostrarLogin(true);
      return;
    }

    cargarAgenda();
  }

  // Login llama a esta función después de autenticar al administrador.
  async function alIniciarSesion(datosAdministrador) {
    setAdministrador(datosAdministrador);
    await cargarAgenda();
  }

  // Consulta al backend y muestra su respuesta.
  async function probarConexion() {
    try {
      const respuesta = await fetch("http://localhost:3000/api/estado");

      if (!respuesta.ok) {
        throw new Error("El servidor respondió con un error.");
      }

      const datos = await respuesta.json();

      alert(datos.mensaje);
    } catch (error) {
      console.error("Error al consultar el backend:", error);
      alert("No se pudo conectar con el servidor.");
    }
  }

  // Cierra la sesión en el backend y limpia los datos de administración.
async function cerrarSesion() {
  try {
    const respuesta = await fetch("http://localhost:3000/api/logout", {
      method: "POST",
      credentials: "include",
    });

    if (!respuesta.ok) {
      throw new Error("No se pudo cerrar sesión.");
    }

    setAdministrador(null);
    setReservasAgenda([]);
    setBloqueos([]);
    setMostrarAgenda(false);
    setMostrarLogin(false);
  } catch (error) {
    alert(error.message);
  }
}

// Espera a comprobar la sesión antes de mostrar las pantallas.
if (comprobandoSesion) {
  return <p role="status">Cargando aplicación...</p>;
}

if (consultaTurno.cargando) {
  return <p role="status">Buscando tu turno...</p>;
}

if (consultaTurno.error) {
  return (
    <main>
      <h1>No pudimos recuperar tu turno</h1>

      <p role="alert">{consultaTurno.error}</p>

      <button type="button" onClick={() => window.location.reload()}>
        Reintentar
      </button>

      <button
        type="button"
        onClick={() => {
          // Limpia el enlace y permite empezar otra reserva.
          window.history.replaceState(
            null,
            "",
            window.location.pathname + window.location.search
          );

          setConsultaTurno({ cargando: false, error: "" });
          setReserva(null);
          setReservaCancelada(false);
        }}
      >
        Ir a reservas
      </button>
    </main>
  );
}

  return (
  <>
    {/* Mantiene el formulario mientras mostramos login o agenda. */}
    <Activity
      mode={mostrarAgenda || mostrarLogin ? "hidden" : "visible"}
    >
      {reservaCancelada ? (
        <TurnoCancelado volverAReservar={volverAReservar} />
      ) : reserva ? (
        <TurnoConfirmado
          reserva={reserva}
          cancelarReserva={cancelarReserva}
          volverAReservar={volverAReservar}
          verAgenda={verAgenda}
        />
      ) : (
        <FormularioReserva
          probarConexion={probarConexion}
          bloqueos={bloqueos}
          horarios={horarios}
          guardarReserva={guardarReserva}
          verAgenda={verAgenda}
        />
      )}
    </Activity>

    {/* Muestra el acceso antes de entrar a la agenda. */}
    {mostrarLogin && (
      <Login
        alIniciarSesion={alIniciarSesion}
        volver={() => setMostrarLogin(false)}
      />
    )}

    {/* Muestra la agenda después del login y de cargar sus datos. */}
    {mostrarAgenda && !mostrarLogin && administrador && (
      <Agenda
        cerrarSesion={cerrarSesion}
        reservas={reservasAgenda}
        bloqueos={bloqueos}
        horarios={horarios}
        bloquearHorario={bloquearHorario}
        desbloquearHorario={desbloquearHorario}
        volver={() => setMostrarAgenda(false)}
      />
    )}
  </>
);
}

export default App;
