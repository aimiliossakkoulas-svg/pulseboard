import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Pool } from 'pg';
import 'dotenv/config';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const fallbackStorePath = process.env.STORE_FILE_PATH || path.join(__dirname, 'data', 'store.json');
const schemaFilePath = path.join(__dirname, 'schema.sql');

function hasUnresolvedTemplate(value) {
  return /\$\{\{[^}]+\}\}/.test(String(value || ''));
}

function buildConnectionStringFromParts() {
  const host = process.env.PGHOST;
  const port = process.env.PGPORT;
  const user = process.env.PGUSER;
  const password = process.env.PGPASSWORD;
  const database = process.env.PGDATABASE || process.env.POSTGRES_DB;

  if (!host || !port || !user || !password || !database) {
    return '';
  }

  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

function resolveConnectionString() {
  const explicitUrl = String(process.env.DATABASE_URL || '').trim();
  if (explicitUrl && !hasUnresolvedTemplate(explicitUrl)) {
    return explicitUrl;
  }

  const composed = buildConnectionStringFromParts();
  if (composed) {
    return composed;
  }

  return explicitUrl || 'postgresql://postgres:postgres@localhost:5432/socialdb';
}

function resolveSslConfig() {
  const sslMode = String(process.env.PGSSLMODE || '').toLowerCase();
  if (sslMode === 'require') {
    return { rejectUnauthorized: false };
  }
  return undefined;
}

const pool = new Pool({
  connectionString: resolveConnectionString(),
  ssl: resolveSslConfig()
});

const memoryStore = {
  users: [],
  posts: [],
  sessions: [],
  passwordResetTokens: []
};

let databaseReady = false;
let usingMemoryFallback = false;
let memoryTransaction = Promise.resolve();

async function ensureSchema() {
  try {
    if (!fs.existsSync(schemaFilePath)) {
      console.warn('Schema file not found, skipping PostgreSQL schema bootstrap.');
      return;
    }

    const schemaSql = fs.readFileSync(schemaFilePath, 'utf8');
    if (!schemaSql.trim()) {
      console.warn('Schema file is empty, skipping PostgreSQL schema bootstrap.');
      return;
    }

    await pool.query(schemaSql);
    console.log('PostgreSQL schema bootstrap complete');
  } catch (error) {
    const details = [error?.code, error?.message]
      .filter(Boolean)
      .join(' | ');
    console.warn(`PostgreSQL schema bootstrap failed: ${details || 'unknown error'}`);
  }
}

function loadMemoryStore() {
  try {
    if (!fs.existsSync(fallbackStorePath)) {
      return;
    }

    const raw = fs.readFileSync(fallbackStorePath, 'utf8');
    if (!raw.trim()) {
      return;
    }

    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.users)) {
      memoryStore.users = parsed.users;
    }
    if (Array.isArray(parsed.posts)) {
      memoryStore.posts = parsed.posts;
    }
    if (Array.isArray(parsed.sessions)) {
      memoryStore.sessions = parsed.sessions;
    }
    if (Array.isArray(parsed.passwordResetTokens)) {
      memoryStore.passwordResetTokens = parsed.passwordResetTokens;
    }
  } catch (error) {
    console.warn('Unable to load fallback auth/post store.');
  }
}

function persistMemoryStore() {
  try {
    const directory = path.dirname(fallbackStorePath);
    if (!fs.existsSync(directory)) {
      fs.mkdirSync(directory, { recursive: true });
    }

    let existing = {};
    if (fs.existsSync(fallbackStorePath)) {
      const raw = fs.readFileSync(fallbackStorePath, 'utf8');
      existing = raw.trim() ? JSON.parse(raw) : {};
    }

    fs.writeFileSync(
      fallbackStorePath,
      JSON.stringify(
        {
          ...existing,
          users: memoryStore.users,
          posts: memoryStore.posts,
          sessions: memoryStore.sessions,
          passwordResetTokens: memoryStore.passwordResetTokens
        },
        null,
        2
      ),
      'utf8'
    );
  } catch (error) {
    console.warn('Unable to persist fallback auth/post store.');
  }
}

loadMemoryStore();

async function ensureDatabase() {
  if (databaseReady) {
    return;
  }

  try {
    await pool.query('SELECT NOW()');
    await ensureSchema();
    databaseReady = true;
    console.log('Connected to PostgreSQL');
  } catch (error) {
    usingMemoryFallback = true;
    databaseReady = true;
    const details = [error?.code, error?.cause?.code, error?.message, error?.cause?.message]
      .filter(Boolean)
      .join(' | ');
    console.warn(`PostgreSQL connection details: ${details || 'unknown error'}`);
    console.warn('PostgreSQL unavailable, using in-memory fallback store for auth and posts.');
  }
}

await ensureDatabase();

function createMemoryResult(rows) {
  return { rows, rowCount: rows.length };
}

function isConnectionError(error) {
  const candidates = [error, error?.cause, ...(error?.errors || [])].filter(Boolean);

  return candidates.some((candidate) => {
    const code = candidate?.code || candidate?.cause?.code;
    const message = `${candidate?.message || ''} ${candidate?.cause?.message || ''}`.toLowerCase();

    return (
      code === 'ECONNREFUSED' ||
      code === 'ENOTFOUND' ||
      code === 'EAI_AGAIN' ||
      code === '28P01' ||
      code === '08001' ||
      message.includes('econnrefused') ||
      message.includes('enotfound') ||
      message.includes('getaddrinfo') ||
      message.includes('connect econnrefused') ||
      message.includes('connection terminated') ||
      message.includes('timeout exceeded')
    );
  });
}

function queryMemory(text, params = []) {
  const normalized = text.trim().toUpperCase();

  if (normalized === 'SELECT NOW()') {
    return createMemoryResult([{ now: new Date().toISOString() }]);
  }

  if (normalized.includes('SELECT ID FROM USERS WHERE EMAIL = $1')) {
    const [email] = params;
    const match = memoryStore.users.find((user) => user.email === email);
    return createMemoryResult(match ? [{ id: match.id }] : []);
  }

  if (normalized.includes('SELECT ID FROM USERS WHERE LOWER(EMAIL) = $1')) {
    const [email] = params;
    const match = memoryStore.users.find((user) => user.email.toLowerCase() === email);
    return createMemoryResult(match ? [{ id: match.id }] : []);
  }

  if (normalized.includes('FROM USERS') && normalized.includes('WHERE EMAIL = $1') &&
      normalized.includes('PASSWORD_HASH') && !normalized.includes('AND PASSWORD_HASH = $2')) {
    const [email] = params;
    const match = memoryStore.users.find((user) => user.email.toLowerCase() === email);
    return createMemoryResult(match ? [{ ...match }] : []);
  }

  if (normalized.includes('SELECT ID FROM USERS WHERE ROLE = $1 AND COMPANY_ID = $2')) {
    const [role, companyId] = params;
    const match = memoryStore.users.find((user) => user.role === role && user.company_id === companyId);
    return createMemoryResult(match ? [{ id: match.id }] : []);
  }

  if (normalized.includes('SELECT ID FROM USERS WHERE COMPANY_ID = $1')) {
    const [companyId] = params;
    return createMemoryResult(memoryStore.users.filter((user) => user.company_id === companyId).map((user) => ({ id: user.id })));
  }

  if (normalized.includes('INSERT INTO USERS')) {
    const [name, email, passwordHash, role, companyId, companyName, companyDomain, linkedinCompanyUrl, companyVerified] = params;
    const existing = memoryStore.users.find((user) => user.email === email);
    if (existing) {
      const error = new Error('duplicate user');
      error.code = '23505';
      throw error;
    }

    const user = {
      id: memoryStore.users.length + 1,
      name,
      email,
      role: role || 'Founder',
      password_hash: passwordHash,
      company_id: companyId || null,
      company_name: companyName || null,
      company_domain: companyDomain || null,
      linkedin_company_url: linkedinCompanyUrl || null,
      company_verified: Boolean(companyVerified)
    };
    memoryStore.users.push(user);
    persistMemoryStore();
    return createMemoryResult([{
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      company_id: user.company_id,
      company_name: user.company_name,
      company_domain: user.company_domain,
      linkedin_company_url: user.linkedin_company_url,
      company_verified: user.company_verified
    }]);
  }

  if (normalized.includes('FROM USERS') && normalized.includes('WHERE EMAIL = $1 AND PASSWORD_HASH = $2')) {
    const [email, passwordHash] = params;
    const match = memoryStore.users.find((user) => user.email === email && user.password_hash === passwordHash);
    return createMemoryResult(match ? [{
      id: match.id,
      name: match.name,
      email: match.email,
      role: match.role,
      company_id: match.company_id,
      company_name: match.company_name,
      company_domain: match.company_domain,
      linkedin_company_url: match.linkedin_company_url,
      company_verified: match.company_verified
    }] : []);
  }

  if (normalized.includes('DELETE FROM PASSWORD_RESET_TOKENS WHERE USER_ID = $1 AND TOKEN_HASH = $2')) {
    const [userId, tokenHash] = params;
    const index = memoryStore.passwordResetTokens.findIndex((token) =>
      String(token.user_id) === String(userId) && token.token_hash === tokenHash);
    if (index === -1) return createMemoryResult([]);
    memoryStore.passwordResetTokens.splice(index, 1);
    persistMemoryStore();
    return createMemoryResult([{ user_id: userId }]);
  }

  if (normalized.includes('DELETE FROM PASSWORD_RESET_TOKENS WHERE USER_ID = $1 AND TOKEN_HASH <> $2')) {
    const [userId, tokenHash] = params;
    memoryStore.passwordResetTokens = memoryStore.passwordResetTokens.filter((token) =>
      String(token.user_id) !== String(userId) || token.token_hash === tokenHash);
    persistMemoryStore();
    return createMemoryResult([]);
  }

  if (normalized.includes('DELETE FROM PASSWORD_RESET_TOKENS WHERE TOKEN_HASH = $1')) {
    const [tokenHash] = params;
    memoryStore.passwordResetTokens = memoryStore.passwordResetTokens.filter((token) => token.token_hash !== tokenHash);
    persistMemoryStore();
    return createMemoryResult([]);
  }

  if (normalized.includes('DELETE FROM PASSWORD_RESET_TOKENS WHERE USER_ID = $1')) {
    const [userId] = params;
    memoryStore.passwordResetTokens = memoryStore.passwordResetTokens.filter((token) => String(token.user_id) !== String(userId));
    persistMemoryStore();
    return createMemoryResult([]);
  }

  if (normalized.includes('INSERT INTO PASSWORD_RESET_TOKENS')) {
    const [tokenHash, userId, expiresAt] = params;
    memoryStore.passwordResetTokens.push({ token_hash: tokenHash, user_id: Number(userId), expires_at: expiresAt });
    persistMemoryStore();
    return createMemoryResult([]);
  }

  if (normalized.includes('FROM PASSWORD_RESET_TOKENS WHERE TOKEN_HASH = $1')) {
    const [tokenHash] = params;
    const token = memoryStore.passwordResetTokens.find((entry) =>
      entry.token_hash === tokenHash && new Date(entry.expires_at) > new Date());
    return createMemoryResult(token ? [{ user_id: token.user_id }] : []);
  }

  if (normalized.includes('UPDATE USERS SET PASSWORD_HASH = $1 WHERE ID = $2')) {
    const [passwordHash, userId] = params;
    const user = memoryStore.users.find((entry) => String(entry.id) === String(userId));
    if (user) {
      user.password_hash = passwordHash;
      persistMemoryStore();
    }
    return createMemoryResult(user ? [{ id: user.id }] : []);
  }

  if (normalized.includes('DELETE FROM SESSIONS WHERE USER_ID = $1')) {
    const [userId] = params;
    memoryStore.sessions = memoryStore.sessions.filter((session) => String(session.user_id) !== String(userId));
    persistMemoryStore();
    return createMemoryResult([]);
  }

  if (normalized.includes('SELECT ID, AUTHOR, CONTENT, CREATED_AT FROM POSTS ORDER BY CREATED_AT DESC')) {
    return createMemoryResult(
      memoryStore.posts
        .slice()
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((post) => ({ id: post.id, author: post.author, content: post.content, created_at: post.created_at }))
    );
  }

  if (normalized.includes('INSERT INTO POSTS')) {
    const [author, content] = params;
    const post = {
      id: memoryStore.posts.length + 1,
      author,
      content,
      created_at: new Date().toISOString()
    };
    memoryStore.posts.push(post);
    persistMemoryStore();
    return createMemoryResult([{ id: post.id, author: post.author, content: post.content, created_at: post.created_at }]);
  }

  if (normalized.includes('INSERT INTO SESSIONS')) {
    const [token, userId, expiresAt] = params;
    const session = {
      token,
      user_id: Number(userId),
      expires_at: expiresAt,
      created_at: new Date().toISOString()
    };

    memoryStore.sessions.push(session);
    persistMemoryStore();
    return createMemoryResult([]);
  }

  if (normalized.includes('DELETE FROM SESSIONS WHERE TOKEN = $1')) {
    const [token] = params;
    memoryStore.sessions = memoryStore.sessions.filter((session) => session.token !== token);
    persistMemoryStore();
    return createMemoryResult([]);
  }

  if (normalized.includes('FROM SESSIONS S') && normalized.includes('INNER JOIN USERS U')) {
    const [token] = params;
    const session = memoryStore.sessions.find((entry) => entry.token === token && new Date(entry.expires_at) > new Date());
    if (!session) {
      return createMemoryResult([]);
    }

    const user = memoryStore.users.find((entry) => entry.id === session.user_id);
    if (!user) {
      return createMemoryResult([]);
    }

    return createMemoryResult([
      {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        company_id: user.company_id,
        company_name: user.company_name,
        company_domain: user.company_domain,
        linkedin_company_url: user.linkedin_company_url,
        company_verified: user.company_verified
      }
    ]);
  }

  throw new Error(`Unsupported query in memory fallback: ${text}`);
}

export async function query(text, params) {
  if (usingMemoryFallback) {
    return queryMemory(text, params);
  }

  try {
    return await pool.query(text, params);
  } catch (error) {
    if (isConnectionError(error)) {
      usingMemoryFallback = true;
      return queryMemory(text, params);
    }

    throw error;
  }
}

export async function withTransaction(callback) {
  if (usingMemoryFallback) {
    const operation = memoryTransaction.then(() => callback(queryMemory));
    memoryTransaction = operation.catch(() => {});
    return operation;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback((text, params) => client.query(text, params));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
