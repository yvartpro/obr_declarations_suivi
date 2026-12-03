import dotenv from 'dotenv';

const nodeEnv = process.env.NODE_ENV || 'development';

// Les valeurs du fichier spécifique à l'environnement sont chargées en premier ;
// dotenv ne les écrase pas avec le fichier générique.
dotenv.config({ path: `.env.${nodeEnv}` });
dotenv.config();

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    throw new Error(`Variable d'environnement manquante : ${name}`);
  }
  return value;
}

function boolean(name, fallback = false) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).toLowerCase());
}

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT || 3000),
  trustProxy: Number(process.env.TRUST_PROXY || 0),
  db: {
    host: required('DB_HOST', '127.0.0.1'),
    port: Number(process.env.DB_PORT || 3306),
    name: required('DB_NAME', 'obr_tracking'),
    user: required('DB_USER', 'obr_app'),
    password: process.env.DB_PASSWORD ?? '',
    logging: boolean('DB_LOGGING', false),
    ssl: boolean('DB_SSL', false)
  },
  session: {
    cookieName: process.env.SESSION_COOKIE_NAME || 'obr_sid',
    ttlHours: Number(process.env.SESSION_TTL_HOURS || 12),
    cookieSecret: required('COOKIE_SECRET')
  },
  admin: {
    name: process.env.ADMIN_NAME || 'Administrateur',
    email: process.env.ADMIN_EMAIL || 'admin@cabinet.local',
    password: process.env.ADMIN_PASSWORD || ''
  }
});
