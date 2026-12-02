-- PH-375: Auditoria de login/logout e ultimo acesso de usuarios
-- Politica LGPD aprovada: retencao de 180 dias para ip_address, user_agent e email_tentado;
-- nunca armazenar senha ou qualquer derivado criptografico.

CREATE TABLE IF NOT EXISTS auth_access_logs (
  id text PRIMARY KEY NOT NULL,
  company_id text REFERENCES companies(id) ON DELETE SET NULL,
  user_id text REFERENCES users(id) ON DELETE SET NULL,
  email_tentado text,
  resultado text NOT NULL CHECK (
    resultado IN ('SUCCESS', 'INVALID_CREDENTIALS', 'INACTIVE_USER', 'UNKNOWN_COMPANY', 'LOGOUT')
  ),
  ip_address text,
  user_agent text,
  correlation_id text,
  timestamp timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_access_logs_company_ts
  ON auth_access_logs (company_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_auth_access_logs_user_ts
  ON auth_access_logs (user_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_auth_access_logs_timestamp
  ON auth_access_logs (timestamp);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
