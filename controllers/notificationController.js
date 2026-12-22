const db = require('../config/db');

// GET /api/notifications
exports.listNotifications = async (req, res) => {
    try {
        const userId = req.session.user.user_id;
        const p = db.promise();
        const [rows] = await p.query(
            `SELECT notification_id, message, is_read, created_at
             FROM notifications
             WHERE user_id = ?
             ORDER BY created_at DESC, notification_id DESC
             LIMIT 50`,
            [userId]
        );
        const unreadCount = rows.filter((n) => !n.is_read).length;
        res.json({ notifications: rows, unread_count: unreadCount });
    } catch (err) {
        console.error('List notifications error:', err.message);
        res.status(500).json({ message: 'Database error loading notifications' });
    }
};

// PATCH /api/notifications/:id/read
exports.markRead = async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (Number.isNaN(id)) {
            return res.status(400).json({ message: 'Invalid notification ID' });
        }
        await db.promise().query(
            `UPDATE notifications SET is_read = 1 WHERE notification_id = ? AND user_id = ?`,
            [id, req.session.user.user_id]
        );
        res.json({ message: 'Marked as read' });
    } catch (err) {
        console.error('Mark notification read error:', err.message);
        res.status(500).json({ message: 'Database error' });
    }
};

// PATCH /api/notifications/read-all
exports.markAllRead = async (req, res) => {
    try {
        await db.promise().query(
            `UPDATE notifications SET is_read = 1 WHERE user_id = ?`,
            [req.session.user.user_id]
        );
        res.json({ message: 'All notifications marked as read' });
    } catch (err) {
        console.error('Mark all notifications read error:', err.message);
        res.status(500).json({ message: 'Database error' });
    }
};
