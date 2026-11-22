import { Pool } from 'pg';
import { directDatabaseUrl } from './load-env';

const email = process.argv[2];
if (!email) {
  console.error('Uso: npm run email:last -- correo@ejemplo.com');
  process.exit(1);
}

const pool = new Pool({ connectionString: directDatabaseUrl(), max: 1 });
try {
  const result = await pool.query<{
    subject: string;
    text: string;
    status: string;
    created_at: Date;
  }>(
    `select subject, text, status, created_at
     from email_outbox
     where to_email = $1
     order by created_at desc
     limit 1`,
    [email.toLowerCase()],
  );
  const row = result.rows[0];
  if (!row) {
    console.error('No hay correos para ese destinatario.');
    process.exitCode = 1;
  } else {
    const code = /Código:\s*(\d{6})/.exec(row.text)?.[1] ?? '(sin código)';
    console.log({
      to: email,
      subject: row.subject,
      status: row.status,
      code,
      createdAt: row.created_at.toISOString(),
    });
  }
} finally {
  await pool.end();
}
