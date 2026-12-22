const db = require('../config/db');

// GET /api/meta/categories
exports.getCategories = async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            'SELECT category_id, category_name FROM categories ORDER BY category_name ASC'
        );
        res.json({ categories: rows });
    } catch (err) {
        console.error('Categories error:', err.message);
        res.status(500).json({ message: 'Database error loading categories' });
    }
};

// GET /api/meta/locations
exports.getLocations = async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            'SELECT location_id, location_name FROM locations ORDER BY location_name ASC'
        );
        res.json({ locations: rows });
    } catch (err) {
        console.error('Locations error:', err.message);
        res.status(500).json({ message: 'Database error loading locations' });
    }
};

// GET /api/meta/stats
exports.getStats = async (req, res) => {
    try {
        const p = db.promise();
        const userId = req.session.user.user_id;
        const isAdmin = req.session.user.role === 'ADMIN';

        const [[itemStats]] = await p.query(
            `SELECT
                SUM(item_type = 'LOST' AND status IN ('OPEN', 'MATCHED', 'CLAIM_PENDING')) AS active_lost,
                SUM(item_type = 'FOUND' AND status IN ('OPEN', 'MATCHED', 'CLAIM_PENDING')) AS active_found,
                SUM(status = 'RETURNED') AS returned_items,
                SUM(status = 'MATCHED') AS matched_items,
                COUNT(*) AS total_items
             FROM items`
        );

        const [[myStats]] = await p.query(
            `SELECT
                (SELECT COUNT(*) FROM items WHERE user_id = ?) AS my_reports,
                (SELECT COUNT(*) FROM claims WHERE claimant_id = ?) AS my_claims,
                (SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0) AS unread_notifications`,
            [userId, userId, userId]
        );

        const [[claimStats]] = await p.query(
            isAdmin
                ? `SELECT COUNT(*) AS pending_claims FROM claims WHERE status = 'PENDING'`
                : `SELECT COUNT(*) AS pending_claims
                   FROM claims cl
                   JOIN items i ON cl.item_id = i.item_id
                   WHERE i.user_id = ? AND cl.status = 'PENDING'`,
            isAdmin ? [] : [userId]
        );

        res.json({
            active_lost: Number(itemStats.active_lost || 0),
            active_found: Number(itemStats.active_found || 0),
            returned_items: Number(itemStats.returned_items || 0),
            matched_items: Number(itemStats.matched_items || 0),
            total_items: Number(itemStats.total_items || 0),
            my_reports: Number(myStats.my_reports || 0),
            my_claims: Number(myStats.my_claims || 0),
            unread_notifications: Number(myStats.unread_notifications || 0),
            pending_claims: Number(claimStats.pending_claims || 0)
        });
    } catch (err) {
        console.error('Stats error:', err.message);
        res.status(500).json({ message: 'Database error loading stats' });
    }
};

// GET /api/admin/overview
exports.adminOverview = async (req, res) => {
    try {
        const p = db.promise();
        const [[users]] = await p.query('SELECT COUNT(*) AS total_users, SUM(role = "ADMIN") AS total_admins FROM users');
        const [[items]] = await p.query(
            `SELECT
                COUNT(*) AS total_items,
                SUM(item_type = 'LOST') AS lost_count,
                SUM(item_type = 'FOUND') AS found_count,
                SUM(status = 'OPEN') AS open_count,
                SUM(status = 'MATCHED') AS matched_count,
                SUM(status = 'CLAIM_PENDING') AS claim_pending_count,
                SUM(status = 'RETURNED') AS returned_count,
                SUM(status = 'CLOSED') AS closed_count
             FROM items`
        );
        const [[claims]] = await p.query(
            `SELECT
                COUNT(*) AS total_claims,
                SUM(status = 'PENDING') AS pending_count,
                SUM(status = 'APPROVED') AS approved_count,
                SUM(status = 'REJECTED') AS rejected_count
             FROM claims`
        );
        res.json({ users, items, claims });
    } catch (err) {
        console.error('Admin overview error:', err.message);
        res.status(500).json({ message: 'Database error loading overview' });
    }
};

// GET /api/admin/users
exports.listUsers = async (req, res) => {
    try {
        const [rows] = await db.promise().query(
            `SELECT
                u.user_id, u.name, u.email, u.role, u.created_at,
                (SELECT COUNT(*) FROM items i WHERE i.user_id = u.user_id) AS items_count,
                (SELECT COUNT(*) FROM claims cl WHERE cl.claimant_id = u.user_id) AS claims_count
             FROM users u
             ORDER BY u.created_at DESC`
        );
        res.json({ users: rows });
    } catch (err) {
        console.error('Admin list users error:', err.message);
        res.status(500).json({ message: 'Database error loading users' });
    }
};

// PATCH /api/admin/users/:id/role
exports.updateUserRole = async (req, res) => {
    try {
        const targetId = Number(req.params.id);
        const role = req.body.role;
        if (Number.isNaN(targetId) || !['STUDENT', 'ADMIN'].includes(role)) {
            return res.status(400).json({ message: 'Invalid user ID or role' });
        }
        if (targetId === req.session.user.user_id && role !== 'ADMIN') {
            return res.status(400).json({ message: 'You cannot remove your own admin access' });
        }
        await db.promise().query('UPDATE users SET role = ? WHERE user_id = ?', [role, targetId]);
        res.json({ message: 'User role updated' });
    } catch (err) {
        console.error('Update role error:', err.message);
        res.status(500).json({ message: 'Database error updating role' });
    }
};

// POST /api/admin/categories
exports.addCategory = async (req, res) => {
    try {
        const name = (req.body.category_name || '').trim();
        if (!name) return res.status(400).json({ message: 'Category name is required' });
        const [result] = await db.promise().query(
            'INSERT INTO categories (category_name) VALUES (?)',
            [name.slice(0, 100)]
        );
        res.status(201).json({ message: 'Category added', category_id: result.insertId, category_name: name });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'Category already exists' });
        }
        console.error('Add category error:', err.message);
        res.status(500).json({ message: 'Database error adding category' });
    }
};

// POST /api/admin/locations
exports.addLocation = async (req, res) => {
    try {
        const name = (req.body.location_name || '').trim();
        if (!name) return res.status(400).json({ message: 'Location name is required' });
        const [result] = await db.promise().query(
            'INSERT INTO locations (location_name) VALUES (?)',
            [name.slice(0, 100)]
        );
        res.status(201).json({ message: 'Location added', location_id: result.insertId, location_name: name });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ message: 'Location already exists' });
        }
        console.error('Add location error:', err.message);
        res.status(500).json({ message: 'Database error adding location' });
    }
};
