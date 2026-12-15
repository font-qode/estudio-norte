/* global require, process */

const argon2 = require("argon2");
const pool = require("./db");

async function crearAdministrador() {
  try {
    // Lee las credenciales del archivo .env.
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;

    if (!email || !password || !password.trim()) {
      console.error("Completá ADMIN_EMAIL y ADMIN_PASSWORD en .env.");
      process.exitCode = 1;
      return;
    }

    // Genera el hash que guardaremos en PostgreSQL.
    const passwordHash = await argon2.hash(password);

    // Si el email ya existe, conserva el administrador anterior.
    const resultado = await pool.query(
      `
        INSERT INTO administradores (email, password_hash)
        VALUES ($1, $2)
        ON CONFLICT (email) DO NOTHING
        RETURNING id, email
      `,
      [email, passwordHash]
    );

    if (resultado.rows.length === 0) {
      console.log("Ya existe un administrador con ese email.");
      return;
    }

    console.log("Administrador creado:", resultado.rows[0].email);
  } catch (error) {
    console.error("No se pudo crear el administrador:", error.message);
    process.exitCode = 1;
  } finally {
    // Cierra las conexiones para que el script termine.
    await pool.end();
  }
}

crearAdministrador();