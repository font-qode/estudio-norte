import { useState } from "react";

export default function TurnoConfirmado({
  reserva,
  cancelarReserva,
  volverAReservar,
  verAgenda,
}) {
  const [mostrarConfirmacion, setMostrarConfirmacion] = useState(false);

  // Muestra el resultado de intentar copiar el enlace.
  const [mensajeCopia, setMensajeCopia] = useState("");

  // Construye el enlace usando el código privado recibido del backend.
  // El fragmento # permite que React lo lea al abrir la página.
  const enlacePrivado = reserva.token
    ? `${window.location.origin}/#reserva=${encodeURIComponent(reserva.token)}`
    : "";

  // Copia el enlace. Si falla, permite copiarlo desde el campo de texto.
  async function copiarEnlace() {
    try {
      await navigator.clipboard.writeText(enlacePrivado);
      setMensajeCopia("Enlace copiado.");
    } catch {
      setMensajeCopia(
        "No se pudo copiar automáticamente. Seleccioná el enlace y copialo."
      );
    }
  }

  return (
    <main>
      <h1>¡Turno confirmado!</h1>

      <button type="button" onClick={verAgenda}>
        Ver agenda del negocio
      </button>

      <p>Gracias, {reserva.nombre}.</p>
      <p>Servicio: {reserva.servicio}</p>
      <p>Fecha: {reserva.fecha}</p>
      <p>Horario: {reserva.horario}</p>
      <p>Teléfono: {reserva.telefono}</p>

      {/* Las reservas nuevas incluyen un código privado. */}
      {enlacePrivado && (
        <section aria-labelledby="titulo-enlace">
          <h2 id="titulo-enlace">Enlace de tu turno</h2>

          <p>
            Guardá este enlace. Quien lo tenga podrá acceder a tu reserva.
          </p>

          <label htmlFor="enlace-reserva">Tu enlace privado</label>

          <input
            id="enlace-reserva"
            type="text"
            value={enlacePrivado}
            readOnly
            onFocus={(event) => event.target.select()}
          />

          <button type="button" onClick={copiarEnlace}>
            Copiar enlace
          </button>

          <p role="status">{mensajeCopia}</p>
        </section>
      )}

      <button
        type="button"
        onClick={() => setMostrarConfirmacion(true)}
      >
        Cancelar turno
      </button>

      {mostrarConfirmacion && (
        <section role="region" aria-labelledby="titulo-cancelacion">
          <h2 id="titulo-cancelacion">¿Querés cancelar tu turno?</h2>

          <p>
            Tu turno del {reserva.fecha} a las {reserva.horario} quedará
            disponible para otra persona.
          </p>

          <button type="button" onClick={cancelarReserva}>
            Sí, cancelar turno
          </button>

          <button
            type="button"
            onClick={() => setMostrarConfirmacion(false)}
          >
            Conservar turno
          </button>
        </section>
      )}

      <button type="button" onClick={volverAReservar}>
        Reservar otro turno
      </button>
    </main>
  );
}