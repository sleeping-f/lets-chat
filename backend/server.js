import express from 'express'
import cors from 'cors'
import mysql from 'mysql2/promise'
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
    database: process.env.DB_NAME || 'lets_chat'
}

let pool
async function initDb() {
    pool = mysql.createPool({
        host: dbConfig.host,
        user: dbConfig.user,
        password: dbConfig.password,
        database: dbConfig.database,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
    })
    // ensure tables exist
    await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(32) PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      active TINYINT DEFAULT 1,
      last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `)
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
}

// helpers
function makeEasyId(name) {
    // easy-to-remember id: name + random 3 chars
    const clean = (name || 'anon').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const suffix = Math.random().toString(36).slice(2, 5)
    return `${clean}-${suffix}`
}

// routes
app.get('/api/users', async (req, res) => {
    const q = req.query.q || ''
    try {
        if (q) {
            const [rows] = await pool.query('SELECT * FROM users WHERE name LIKE ? OR id LIKE ? ORDER BY last_seen DESC', [`%${q}%`, `%${q}%`])
            res.json(rows)
        } else {
            const [rows] = await pool.query('SELECT * FROM users ORDER BY last_seen DESC')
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
    const id = makeEasyId(name)
    try {
        await pool.query('INSERT INTO users (id, name, active) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE name = VALUES(name), active=1, last_seen=CURRENT_TIMESTAMP', [id, name])
        res.json({ id, name })
    } catch (err) {
        console.error(err)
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

const PORT = process.env.PORT || 4000
initDb().then(() => {
    app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`))
}).catch(err => {
    console.error('Failed to initialize DB', err)
    process.exit(1)
})
