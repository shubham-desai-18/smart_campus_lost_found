const express = require('express');
const session = require('express-session');
const path = require('path');

require('dotenv').config();

require('./config/db');
const authRoutes = require('./routes/authRoutes');
const metaRoutes = require('./routes/metaRoutes');
const itemRoutes = require('./routes/itemRoutes');
const claimRoutes = require('./routes/claimRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();

// Read JSON data (allow image uploads up to ~4mb base64 payload)
app.use(express.json({ limit: '5mb' }));

// Session configuration
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 1000 * 60 * 60 * 24
    }
}));

// Serve website files
app.use(express.static(path.join(__dirname, 'public')));

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/claims', claimRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);

// Home route
app.get('/', (req, res) => {
    if (req.session.user) {
        return res.redirect('/dashboard.html');
    }
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Test database
app.get('/test-db', (req, res) => {
    const db = require('./config/db');
    db.query('SHOW TABLES', (err, result) => {
        if (err) {
            return res.status(500).send(err.message);
        }
        res.json(result);
    });
});

// JSON 404 for unknown API endpoints
app.use('/api', (req, res) => {
    res.status(404).json({ message: 'API endpoint not found' });
});

// Error handler (including payload too large / bad JSON)
app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ message: 'Uploaded file is too large. Max image size is 2 MB.' });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({ message: 'Invalid JSON payload' });
    }
    console.error('Unhandled server error:', err.message);
    res.status(500).json({ message: 'Server error' });
});

const PORT = Number(process.env.PORT) || 3000;

// Start server
app.listen(PORT, (err) => {
    if (err) {
        console.error('Failed to start server:', err.message);
        process.exit(1);
    }

    console.log(`Server running at http://localhost:${PORT}`);
});
