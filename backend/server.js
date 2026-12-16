/* global require, process */
const express = require("express");
const cors = require("cors");
const pool = require("./db");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const argon2 = require("argon2");
// Herramientas de Node para generar el código privado y calcular su hash.
const { randomBytes, createHash } = require("node:crypto");

const app = express();
const PORT = 3000;

// Permite que React envíe la cookie de sesión.
app.use(cors({
  origin: "http://localhost:5173",
  credentials: true,
}));


// Permite recibir cuerpos de solicitudes en formato JSON.
app.use(express.json());

// Comprueba que la clave de firma esté configurada.
if (!process.env.SESSION_SECRET) {
  throw new Error("Falta SESSION_SECRET en el archivo .env.");
}

// Guarda las sesiones en PostgreSQL.
app.use(session({
  store: new PgSession({
    pool,
    tableName: "sesiones",
    createTableIfMissing: true,
  }),
  name: "estudio_norte.sid",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: false, // Configuración para nuestras pruebas locales por HTTP.
    maxAge: 8 * 60 * 60 * 1000, // Elegimos una duración de 8 horas.
  },
}));

// Permite continuar solamente si hay una sesión de administrador.
function requerirAdministrador(req, res, next) {
  if (!req.session?.administrador) {
    return res.status(401).json({
      mensaje: "Iniciá sesión para acceder.",
    });
  }

  next();
}

// Coordina el guardado de reservas y bloqueos para un mismo horario.
async function guardarEnHorario(fecha, horario, consulta, valores) {
  let cliente;
  let descartarConexion = false;

  try {
    cliente = await pool.connect();

    // Todas las consultas de esta operación usan la misma conexión.
    await cliente.query("BEGIN ISOLATION LEVEL READ COMMITTED");

    // Si otra solicitud está trabajando con este horario, espera.
    // El bloqueo se libera al terminar la transacción.
    await cliente.query(
      `
        SELECT pg_advisory_xact_lock(
          hashtext($1::text || ' ' || $2::text)::bigint
        )
      `,
      [fecha, horario]
    );

    // Revisa la hora después de obtener el bloqueo.
    const validacion = await cliente.query(
      `
        SELECT ($1::date + $2::time) >
          (clock_timestamp() AT TIME ZONE
            'America/Argentina/Buenos_Aires') AS futuro
      `,
      [fecha, horario]
    );

    if (!validacion.rows[0].futuro) {
      await cliente.query("ROLLBACK");

      return {
        estado: 400,
        datos: { mensaje: "Elegí una fecha y un horario futuros." },
      };
    }

    // Comprueba las dos tablas antes de guardar.
    const ocupacion = await cliente.query(
      `
        SELECT EXISTS (
          SELECT 1 FROM reservas
          WHERE fecha = $1::date AND horario = $2::time

          UNION ALL

          SELECT 1 FROM bloqueos
          WHERE fecha = $1::date AND horario = $2::time
        ) AS ocupado
      `,
      [fecha, horario]
    );

    if (ocupacion.rows[0].ocupado) {
      await cliente.query("ROLLBACK");

      return {
        estado: 409,
        datos: {
          mensaje: "Ese horario ya está reservado o bloqueado.",
        },
      };
    }

    // Ejecuta el INSERT que recibió desde la ruta.
    const resultado = await cliente.query(consulta, valores);

    await cliente.query("COMMIT");

    return {
      estado: 201,
      datos: resultado.rows[0],
    };
  } catch (error) {
    // Deshace la operación si alguna consulta falla.
    if (cliente) {
      try {
        await cliente.query("ROLLBACK");
      } catch {
        // Una conexión que falló al recuperarse se retira del pool.
        descartarConexion = true;
      }
    }

    if (error.code === "23505") {
      return {
        estado: 409,
        datos: { mensaje: "Ese horario ya está ocupado." },
      };
    }

    if (error.code === "22007" || error.code === "22008") {
      return {
        estado: 400,
        datos: { mensaje: "La fecha ingresada no es válida." },
      };
    }

    console.error("Error al guardar el horario:", error.message);

    return {
      estado: 500,
      datos: { mensaje: "No se pudo guardar la operación." },
    };
  } finally {
    // Devuelve la conexión al pool o la descarta si quedó dañada.
    if (cliente) {
      cliente.release(descartarConexion);
    }
  }
}

// Ruta para comprobar que el servidor responde.
app.get("/api/estado", (req, res) => {
  res.json({
    mensaje: "Servidor de Estudio Norte funcionando",
  });
});

// Consulta PostgreSQL para comprobar la conexión.
app.get("/api/base-de-datos", async (req, res) => {
  try {
    const resultado = await pool.query(
      "SELECT current_database() AS base"
    );

    res.json(resultado.rows[0]);
  } catch (error) {
    console.error("Error de conexión:", error.message);

    res.status(500).json({
      mensaje: "No se pudo conectar con PostgreSQL",
    });
  }
});

// Consulta las reservas guardadas y las devuelve como JSON.
app.get("/api/reservas", requerirAdministrador, async (req, res) => {
  try {
    const resultado = await pool.query(`
      SELECT
        id,
        servicio,
        TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha,
        TO_CHAR(horario, 'HH24:MI') AS horario,
        nombre,
        telefono
      FROM reservas
      ORDER BY fecha, horario
    `);

    res.json(resultado.rows);
  } catch (error) {
    console.error("Error al consultar reservas:", error.message);

    res.status(500).json({
      mensaje: "No se pudieron obtener las reservas",
    });
  }
});

// Recibe los datos del frontend y guarda una reserva.
app.post("/api/reservas", async (req, res) => {
  const { servicio, fecha, horario, nombre, telefono } = req.body ?? {};

  // Comprueba que todos los campos sean textos con contenido.
  const campos = [servicio, fecha, horario, nombre, telefono];

  if (campos.some((campo) => typeof campo !== "string" || !campo.trim())) {
    return res.status(400).json({
      mensaje: "Completá todos los datos de la reserva.",
    });
  }

  // Comprueba los servicios y horarios que ofrecemos.
  const servicios = ["corte", "barba", "corte-y-barba"];
  const horarios = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30"];

  if (
    !servicios.includes(servicio) ||
    !horarios.includes(horario) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(fecha) ||
    nombre.trim().length > 100 ||
    telefono.trim().length > 30
  ) {
    return res.status(400).json({
      mensaje: "Revisá el servicio, la fecha y los datos ingresados.",
    });
  }

    // Usa el control compartido con los bloqueos.
    // Genera un código privado aleatorio para esta reserva.
  const token = randomBytes(32).toString("hex");

  // Calcula el hash que guardaremos en PostgreSQL.
  const tokenHash = createHash("sha256")
    .update(token)
    .digest("hex");

  const resultado = await guardarEnHorario(
    fecha,
    horario,
    `
      INSERT INTO reservas (
        servicio, fecha, horario, nombre, telefono, token_hash
      )
      VALUES ($1, $2::date, $3::time, $4, $5, $6)
      RETURNING
        id,
        servicio,
        TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha,
        TO_CHAR(horario, 'HH24:MI') AS horario,
        nombre,
        telefono
    `,
    [
      servicio,
      fecha,
      horario,
      nombre.trim(),
      telefono.trim(),
      tokenHash,
    ]
  );

  // Entrega el código privado al cliente cuando se crea el turno.
  if (resultado.estado === 201) {
    res.set("Cache-Control", "no-store");

    return res.status(201).json({
      ...resultado.datos,
      token,
    });
  }

  res.status(resultado.estado).json(resultado.datos);
});

// Devuelve los horarios ocupados para la fecha consultada.
app.get("/api/horarios-ocupados", async (req, res) => {
  const { fecha } = req.query;

  // Verifica que recibamos una fecha con formato YYYY-MM-DD.
  if (typeof fecha !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    return res.status(400).json({
      mensaje: "Ingresá una fecha válida.",
    });
  }

  try {
    const resultado = await pool.query(
      `
        SELECT TO_CHAR(horario, 'HH24:MI') AS horario
        FROM reservas
        WHERE fecha = $1::date

        UNION

        SELECT TO_CHAR(horario, 'HH24:MI') AS horario
        FROM bloqueos
        WHERE fecha = $1::date

        ORDER BY horario
      `,
      [fecha]
    );

    // Convierte las filas en una lista como ["09:00", "10:30"].
    const horariosOcupados = resultado.rows.map(
      (turno) => turno.horario
    );

    res.json(horariosOcupados);
  } catch (error) {
    if (error.code === "22007" || error.code === "22008") {
      return res.status(400).json({
        mensaje: "La fecha ingresada no existe.",
      });
    }

    console.error("Error al consultar horarios:", error.message);

    res.status(500).json({
      mensaje: "No se pudieron consultar los horarios ocupados.",
    });
  }
});

// Elimina una reserva usando su identificador.
// Cancela una reserva solamente si el código privado coincide.
app.delete("/api/reservas/:id", async (req, res) => {
  res.set("Cache-Control", "no-store");

  const id = Number(req.params.id);
  const { token } = req.body ?? {};

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    return res.status(400).json({
      mensaje: "El identificador de la reserva no es válido.",
    });
  }

  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({
      mensaje: "Necesitás el enlace privado para cancelar este turno.",
    });
  }

  const tokenHash = createHash("sha256")
    .update(token)
    .digest("hex");

  try {
    // Comprueba el identificador y el hash en la misma operación.
    const resultado = await pool.query(
      `
        DELETE FROM reservas
        WHERE id = $1 AND token_hash = $2
        RETURNING id
      `,
      [id, tokenHash]
    );

    if (resultado.rows.length === 0) {
      return res.status(404).json({
        mensaje: "La reserva no existe o el código privado no es válido.",
      });
    }

    res.json({
      mensaje: "Reserva cancelada correctamente.",
      id: resultado.rows[0].id,
    });
  } catch (error) {
    console.error("Error al cancelar la reserva:", error.message);

    res.status(500).json({
      mensaje: "No se pudo cancelar la reserva.",
    });
  }
});

// Consulta los bloqueos guardados en PostgreSQL.
app.get("/api/bloqueos", requerirAdministrador, async (req, res) => {
  try {
    const resultado = await pool.query(`
      SELECT
        id,
        TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha,
        TO_CHAR(horario, 'HH24:MI') AS horario
      FROM bloqueos
      ORDER BY fecha, horario
    `);

    res.json(resultado.rows);
  } catch (error) {
    console.error("Error al consultar bloqueos:", error.message);

    res.status(500).json({
      mensaje: "No se pudieron obtener los bloqueos.",
    });
  }
});

// Guarda un bloqueo comprobando también las reservas existentes.
app.post("/api/bloqueos", requerirAdministrador, async (req, res) => {
  const { fecha, horario } = req.body ?? {};

  const horarios = [
    "09:00", "09:30", "10:00",
    "10:30", "11:00", "11:30",
  ];

  if (
    typeof fecha !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(fecha) ||
    !horarios.includes(horario)
  ) {
    return res.status(400).json({
      mensaje: "Elegí una fecha y un horario válidos.",
    });
  }

  const resultado = await guardarEnHorario(
    fecha,
    horario,
    `
      INSERT INTO bloqueos (fecha, horario)
      VALUES ($1::date, $2::time)
      RETURNING
        id,
        TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha,
        TO_CHAR(horario, 'HH24:MI') AS horario
    `,
    [fecha, horario]
  );

  res.status(resultado.estado).json(resultado.datos);
});

// Elimina un bloqueo de PostgreSQL.
app.delete("/api/bloqueos/:id", requerirAdministrador, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    return res.status(400).json({
      mensaje: "El identificador del bloqueo no es válido.",
    });
  }

  try {
    await pool.query(
      "DELETE FROM bloqueos WHERE id = $1",
      [id]
    );

    // También responde correctamente si el bloqueo ya fue eliminado.
    res.json({ mensaje: "Horario desbloqueado.", id });
  } catch (error) {
    console.error("Error al desbloquear:", error.message);

    res.status(500).json({
      mensaje: "No se pudo quitar el bloqueo.",
    });
  }
});

// Verifica las credenciales e inicia la sesión del administrador.
app.post("/api/login", async (req, res) => {
  const { email, password } = req.body ?? {};

  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !email.trim() ||
    !password ||
    email.trim().length > 254 ||
    password.length > 1024
  ) {
    return res.status(400).json({
      mensaje: "Ingresá un email y una contraseña válidos.",
    });
  }

  try {
    // Busca el administrador por su email.
    const resultado = await pool.query(
      `
        SELECT id, email, password_hash
        FROM administradores
        WHERE email = $1
      `,
      [email.trim().toLowerCase()]
    );

    const administrador = resultado.rows[0];

    if (!administrador) {
      return res.status(401).json({
        mensaje: "Email o contraseña incorrectos.",
      });
    }

    // Compara la contraseña ingresada con el hash guardado.
    const passwordCorrecta = await argon2.verify(
      administrador.password_hash,
      password
    );

    if (!passwordCorrecta) {
      return res.status(401).json({
        mensaje: "Email o contraseña incorrectos.",
      });
    }

    // Genera un nuevo identificador de sesión al iniciar sesión.
    await new Promise((resolve, reject) => {
      req.session.regenerate((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    // Guarda solamente los datos necesarios del administrador.
    req.session.administrador = {
      id: administrador.id,
      email: administrador.email,
    };

    // Espera a que la sesión quede guardada en PostgreSQL.
    await new Promise((resolve, reject) => {
      req.session.save((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    res.json({
      mensaje: "Sesión iniciada.",
      administrador: req.session.administrador,
    });
  } catch (error) {
    console.error("Error al iniciar sesión:", error.message);

    res.status(500).json({
      mensaje: "No se pudo iniciar sesión.",
    });
  }
});

// Elimina la sesión guardada y la cookie del navegador.
app.post("/api/logout", (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      console.error("Error al cerrar sesión:", error.message);

      return res.status(500).json({
        mensaje: "No se pudo cerrar sesión.",
      });
    }

    res.clearCookie("estudio_norte.sid", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: false, // Configuración local por HTTP.
    });

    res.json({
      mensaje: "Sesión cerrada.",
    });
  });
});

// Permite que React consulte si el navegador tiene una sesión activa.
app.get("/api/sesion", (req, res) => {
  // Evita reutilizar una respuesta anterior guardada en caché.
  res.set("Cache-Control", "no-store");

  res.json({
    administrador: req.session?.administrador ?? null,
  });
});

// Consulta una reserva mediante el código privado enviado por React.
app.post("/api/reservas/consultar", async (req, res) => {
  res.set("Cache-Control", "no-store");

  const { token } = req.body ?? {};

  // Los códigos generados tienen 64 caracteres hexadecimales.
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({
      mensaje: "El enlace de la reserva no es válido.",
    });
  }

  // Calcula el mismo hash que guardamos al crear el turno.
  const tokenHash = createHash("sha256")
    .update(token)
    .digest("hex");

  try {
    const resultado = await pool.query(
      `
        SELECT
          id,
          servicio,
          TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha,
          TO_CHAR(horario, 'HH24:MI') AS horario,
          nombre,
          telefono
        FROM reservas
        WHERE token_hash = $1
      `,
      [tokenHash]
    );

    if (resultado.rows.length === 0) {
      return res.status(404).json({
        mensaje: "La reserva no existe o el enlace ya no está disponible.",
      });
    }

    res.json(resultado.rows[0]);
  } catch (error) {
    console.error("Error al consultar la reserva:", error.message);

    res.status(500).json({
      mensaje: "No se pudo consultar la reserva.",
    });
  }
});

// Inicia el servidor.
app.listen(PORT, () => {
  console.log(`Servidor disponible en http://localhost:${PORT}`);
});