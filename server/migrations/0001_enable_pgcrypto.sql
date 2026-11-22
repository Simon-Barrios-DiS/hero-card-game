-- bcrypt para contraseñas. El hash se calcula en Postgres para no consumir
-- el CPU limitado del Worker (10 ms en el plan gratuito).
CREATE EXTENSION IF NOT EXISTS pgcrypto;
