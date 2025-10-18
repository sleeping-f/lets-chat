import express from 'express'
import cors from 'cors'
import mysql from 'mysql2/promise'
import crypto from 'crypto'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
app.use(cors())
app.use(express.json())

// configure with your local MySQL credentials or use environment variables
const dbConfig = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASS || '',
    database: process.env.DB_NAME || 'lets_chat',
    port: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 3306
}

let pool
async function initDb() {
    console.log('initDb: creating MySQL pool with host=%s db=%s', dbConfig.host, dbConfig.database)
    pool = mysql.createPool({
        host: dbConfig.host,
        user: dbConfig.user,
        password: dbConfig.password,
        database: dbConfig.database,
        port: dbConfig.port,
        // fail faster on unreachable DB hosts in constrained hosting environments
        connectTimeout: 10000,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
    })
    // ensure tables exist (log each step so long-running DB ops are visible)
    if (process.env.SKIP_MIGRATE === '1' || process.env.SKIP_MIGRATE === 'true') {
        console.log('initDb: SKIP_MIGRATE set, skipping CREATE TABLE steps')
        return
    }
    try {
        console.log('initDb: creating users table if not exists')
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id VARCHAR(32) PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                password VARCHAR(128),
                active TINYINT DEFAULT 1,
                last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `)
        try {
            await pool.query('ALTER TABLE users ADD COLUMN password VARCHAR(128) NULL')
        } catch (alterErr) {
            if (alterErr?.code !== 'ER_DUP_FIELDNAME') {
                throw alterErr
            }
        }
        console.log('initDb: creating messages table if not exists')
        await pool.query(`
            CREATE TABLE IF NOT EXISTS messages (
                id INT AUTO_INCREMENT PRIMARY KEY,
                user_id VARCHAR(32),
                recipient_id VARCHAR(32),
                name VARCHAR(100),
                message TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_recipient (recipient_id),
                INDEX idx_user (user_id)
            )
        `)
        console.log('initDb: tables ensured')
    } catch (err) {
        console.error('initDb: error creating tables', err)
        throw err
    }
}

// health endpoint for reverse proxy and quick checks
app.get('/health', async (req, res) => {
    try {
        if (!pool) return res.status(503).json({ ok: false, reason: 'db pool not initialized' })
        // quick lightweight DB check
        await pool.query('SELECT 1')
        return res.json({ ok: true })
    } catch (err) {
        console.error('health check failed', err && err.message)
        return res.status(500).json({ ok: false, error: err && err.message })
    }
})

// helpers
function sanitizeId(candidate) {
    if (candidate === undefined || candidate === null) return null
    const text = candidate.toString().toLowerCase()
    const trimmed = text.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    if (!trimmed) return null
    return trimmed.slice(0, 32)
}

function extractNameBase(name) {
    if (name === undefined || name === null) return ''
    const raw = name.toString().trim()
    if (!raw) return ''
    if (raw.includes('@')) {
        return raw.split('@')[0]
    }
    return raw
}

function makeEasyId(name) {
    // easy-to-remember id: cleaned name + random 4-digit number
    const base = sanitizeId(extractNameBase(name)) || 'user'
    const digits = Math.floor(1000 + Math.random() * 9000)
    return sanitizeId(`${base}-${digits}`) || `user-${digits}`
}

// routes
app.get('/api/users', async (req, res) => {
    const q = req.query.q || ''
    try {
        if (q) {
            const [rows] = await pool.query('SELECT id, name, active, last_seen FROM users WHERE name LIKE ? OR id LIKE ? ORDER BY last_seen DESC', [`%${q}%`, `%${q}%`])
            res.json(rows)
        } else {
            const [rows] = await pool.query('SELECT id, name, active, last_seen FROM users ORDER BY last_seen DESC')
            res.json(rows)
        }
    } catch (err) {
        console.error(err)
        res.status(500).json({ error: 'db error' })
    }
})

app.post('/api/users', async (req, res) => {
    const { name } = req.body
    if (!name) return res.status(400).json({ error: 'name required' })
    const requestedId = sanitizeId(req.body.id)
    if (typeof req.body.id === 'string' && req.body.id.trim() !== '' && (!requestedId || requestedId.length < 4)) {
        return res.status(400).json({ error: 'id_invalid' })
    }
    const id = requestedId || makeEasyId(name)
    const password = req.body.password ? req.body.password.toString() : null
    const hashedPassword = password ? crypto.createHash('sha256').update(password).digest('hex') : null
    try {
        await pool.query(
            'INSERT INTO users (id, name, password, active) VALUES (?, ?, ?, 1) ON DUPLICATE KEY UPDATE name = VALUES(name), active=1, last_seen=CURRENT_TIMESTAMP, password = COALESCE(VALUES(password), password)',
            [id, name, hashedPassword]
        )
        res.json({ id, name, passwordSet: !!hashedPassword })
    } catch (err) {
        console.error(err)
        if (err?.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'id_taken' })
        }
        res.status(500).json({ error: 'db error' })
    }
})

app.post('/api/users/ping', async (req, res) => {
    const { id } = req.body
    if (!id) return res.status(400).json({ error: 'id required' })
    try {
        await pool.query('UPDATE users SET active=1, last_seen=CURRENT_TIMESTAMP WHERE id=?', [id])
        res.json({ ok: true })
    } catch (err) {
        console.error(err)
        res.status(500).json({ error: 'db error' })
    }
})

app.post('/api/messages', async (req, res) => {
    const { user_id, name, message } = req.body
    if (!message) return res.status(400).json({ error: 'message required' })
    try {
        // allow recipient_id for private messages
        const recipient_id = req.body.recipient_id || null
        const [result] = await pool.query('INSERT INTO messages (user_id, recipient_id, name, message) VALUES (?, ?, ?, ?)', [user_id || null, recipient_id, name || 'anon', message])
        res.json({ id: result.insertId, message, recipient_id })
    } catch (err) {
        console.error(err)
        res.status(500).json({ error: 'db error' })
    }
})

app.get('/api/messages', async (req, res) => {
    try {
        const { userId, peerId } = req.query
        if (userId && peerId) {
            // fetch messages between userId and peerId (private)
            const [rows] = await pool.query(
                `SELECT * FROM messages WHERE (user_id = ? AND recipient_id = ?) OR (user_id = ? AND recipient_id = ?) ORDER BY created_at DESC LIMIT 500`,
                [userId, peerId, peerId, userId]
            )
            return res.json(rows.reverse())
        }
        // global public messages (recipient_id IS NULL)
        const [rows] = await pool.query('SELECT * FROM messages WHERE recipient_id IS NULL ORDER BY created_at DESC LIMIT 200')
        res.json(rows.reverse())
    } catch (err) {
        console.error(err)
        res.status(500).json({ error: 'db error' })
    }
})

// serve static for convenience if needed
app.use('/static', express.static(path.join(__dirname, '..', 'dist')))

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 4000
// guard: do not allow HTTP PORT to equal DB port (common misconfiguration)
if (PORT === dbConfig.port) {
    console.error(`Refusing to start: HTTP PORT (${PORT}) is the same as DB port (${dbConfig.port}). Please set PORT to a different value (e.g. 4000).`)
    process.exit(1)
}
console.log('Starting backend with NODE_VERSION=%s PORT=%s DB_HOST=%s DB_PORT=%s DB_NAME=%s', process.version, PORT, dbConfig.host, dbConfig.port, dbConfig.database)
initDb().then(() => {
    app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`))
}).catch(err => {
    console.error('Failed to initialize DB', err)
    // don't keep a silent crash; exit so that process manager can restart or show failure
    process.exit(1)
})
