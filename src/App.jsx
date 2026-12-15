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
  // Indica si todavía estamos comprobando la sesión.
const [comprobandoSesion, setComprobandoSesion] = useState(true);
  const [reservas, setReservas] = useState(() => {
    try {
      const contenido = localStorage.getItem("reserva");
      const datos = contenido ? JSON.parse(contenido) : null;

      if (!datos) {
        return [];
      }

      if (Array.isArray(datos)) {
        return datos;
      }

      // Conserva la reserva guardada con la versión anterior.
      return [{ ...datos, id: "reserva-anterior" }];
    } catch {
      return [];
    }
  });

  const [reserva, setReserva] = useState(
    () => reservas[reservas.length - 1] ?? null,
  );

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
      setReservas((anteriores) => [...anteriores, datos]);
      setReserva(datos);
      setReservaCancelada(false);

      return true;
    } catch (error) {
      console.error("Error al guardar la reserva:", error);
      alert(error.message);
      return false;
    }
  }

  // Solicita al backend que elimine el turno de PostgreSQL.
  async function cancelarReserva() {
    if (!reserva) {
      return;
    }

    const id = reserva.id;

    try {
      const respuesta = await fetch(
        `http://localhost:3000/api/reservas/${id}`,
        {
          method: "DELETE",
        },
      );

      const datos = await respuesta.json();

      // Si ya no existe, también podemos mostrarla como cancelada.
      if (!respuesta.ok && respuesta.status !== 404) {
        throw new Error(datos.mensaje || "No se pudo cancelar el turno.");
      }

      // Actualiza las listas de React después de la respuesta del servidor.
      setReservas((anteriores) =>
        anteriores.filter((turno) => turno.id !== id),
      );

      setReservasAgenda((anteriores) =>
        anteriores.filter((turno) => turno.id !== id),
      );

      setReserva(null);
      setReservaCancelada(true);
    } catch (error) {
      console.error("Error al cancelar el turno:", error);
      alert(error.message);
    }
  }

  function volverAReservar() {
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
