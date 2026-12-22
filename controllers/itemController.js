const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../config/db');

const UPLOADS_DIR = path.join(__dirname, '..', 'public', 'uploads');
const ALLOWED_MIME_EXT = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif'
};
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

function saveBase64Image(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') return { url: null };
    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!match) {
        return { error: 'Invalid image format. Please upload JPG, PNG, WebP, or GIF.' };
    }
    const mime = match[1].toLowerCase();
    const ext = ALLOWED_MIME_EXT[mime];
    if (!ext) {
        return { error: 'Unsupported image type. Use JPG, PNG, WebP, or GIF.' };
    }
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
        return { error: 'Image must be smaller than 2 MB.' };
    }
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), buffer);
    return { url: `/uploads/${filename}` };
}

function sanitizeImageUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('/uploads/')) return trimmed;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return trimmed.slice(0, 255);
        }
    } catch (_) {
        return null;
    }
    return null;
}

// GET /api/items
exports.listItems = async (req, res) => {
    try {
        const { type, category_id, location_id, status, q, mine } = req.query;
        const conditions = [];
        const params = [];

        if (type === 'LOST' || type === 'FOUND') {
            conditions.push('i.item_type = ?');
            params.push(type);
        }
        if (category_id && !Number.isNaN(Number(category_id))) {
            conditions.push('i.category_id = ?');
            params.push(Number(category_id));
        }
        if (location_id && !Number.isNaN(Number(location_id))) {
            conditions.push('i.location_id = ?');
            params.push(Number(location_id));
        }
        const allowedStatuses = ['OPEN', 'MATCHED', 'CLAIM_PENDING', 'RETURNED', 'CLOSED'];
        if (status && allowedStatuses.includes(status)) {
            conditions.push('i.status = ?');
            params.push(status);
        }
        if (q && q.trim()) {
            const like = `%${q.trim()}%`;
            conditions.push('(i.title LIKE ? OR i.description LIKE ? OR c.category_name LIKE ? OR l.location_name LIKE ?)');
            params.push(like, like, like, like);
        }
        if (mine === 'true') {
            if (!req.session.user) {
                return res.status(401).json({ message: 'Please login first' });
            }
            conditions.push('i.user_id = ?');
            params.push(req.session.user.user_id);
        }

        const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const [rows] = await db.promise().query(
            `SELECT
                i.item_id, i.user_id, i.category_id, i.location_id,
                i.item_type, i.title, i.description, i.event_date,
                i.image_url, i.status, i.created_at,
                c.category_name, l.location_name,
                u.name AS reporter_name,
                (SELECT COUNT(*) FROM claims cl WHERE cl.item_id = i.item_id AND cl.status = 'PENDING') AS pending_claims
             FROM items i
             JOIN categories c ON i.category_id = c.category_id
             JOIN locations l ON i.location_id = l.location_id
             JOIN users u ON i.user_id = u.user_id
             ${whereClause}
             ORDER BY i.created_at DESC, i.item_id DESC`,
            params
        );

        res.json({ items: rows });
    } catch (err) {
        console.error('List items error:', err.message);
        res.status(500).json({ message: 'Database error loading items' });
    }
};

// GET /api/items/:id
exports.getItem = async (req, res) => {
    try {
        const itemId = Number(req.params.id);
        if (Number.isNaN(itemId)) {
            return res.status(400).json({ message: 'Invalid item ID' });
        }

        const p = db.promise();
        const [rows] = await p.query(
            `SELECT
                i.item_id, i.user_id, i.category_id, i.location_id,
                i.item_type, i.title, i.description, i.event_date,
                i.image_url, i.status, i.created_at,
                c.category_name, l.location_name,
                u.name AS reporter_name, u.email AS reporter_email
             FROM items i
             JOIN categories c ON i.category_id = c.category_id
             JOIN locations l ON i.location_id = l.location_id
             JOIN users u ON i.user_id = u.user_id
             WHERE i.item_id = ?`,
            [itemId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ message: 'Item not found' });
        }

        const item = rows[0];
        const currentUser = req.session.user || null;
        const isOwner = currentUser && currentUser.user_id === item.user_id;
        const isAdmin = currentUser && currentUser.role === 'ADMIN';

        // Hide reporter email from unrelated users
        if (!isOwner && !isAdmin) {
            delete item.reporter_email;
        }

        // Potential counterpart matches (opposite type, same category, active status)
        const oppositeType = item.item_type === 'LOST' ? 'FOUND' : 'LOST';
        const [matches] = await p.query(
            `SELECT
                i.item_id, i.item_type, i.title, i.event_date, i.status, i.image_url,
                c.category_name, l.location_name,
                (i.location_id = ?) AS same_location
             FROM items i
             JOIN categories c ON i.category_id = c.category_id
             JOIN locations l ON i.location_id = l.location_id
             WHERE i.item_type = ?
               AND i.category_id = ?
               AND i.status IN ('OPEN', 'MATCHED', 'CLAIM_PENDING')
               AND i.item_id <> ?
             ORDER BY same_location DESC, i.created_at DESC
             LIMIT 4`,
            [item.location_id, oppositeType, item.category_id, item.item_id]
        );

        let claims = [];
        let userClaim = null;
        if (currentUser) {
            if (isOwner || isAdmin) {
                const [claimRows] = await p.query(
                    `SELECT
                        cl.claim_id, cl.item_id, cl.claimant_id, cl.proof_description,
                        cl.status, cl.reviewed_by, cl.reviewed_at, cl.created_at,
                        u.name AS claimant_name, u.email AS claimant_email,
                        r.name AS reviewer_name
                     FROM claims cl
                     JOIN users u ON cl.claimant_id = u.user_id
                     LEFT JOIN users r ON cl.reviewed_by = r.user_id
                     WHERE cl.item_id = ?
                     ORDER BY cl.created_at DESC`,
                    [itemId]
                );
                claims = claimRows;
            }
            const [mine] = await p.query(
                `SELECT claim_id, status, proof_description, created_at
                 FROM claims
                 WHERE item_id = ? AND claimant_id = ?
                 ORDER BY created_at DESC
                 LIMIT 1`,
                [itemId, currentUser.user_id]
            );
            userClaim = mine[0] || null;
        }

        res.json({ item, matches, claims, userClaim });
    } catch (err) {
        console.error('Get item error:', err.message);
        res.status(500).json({ message: 'Database error loading item' });
    }
};

// POST /api/items
exports.createItem = async (req, res) => {
    try {
        const userId = req.session.user.user_id;
        const {
            item_type,
            category_id,
            location_id,
            title,
            description,
            event_date,
            image_url,
            image_data
        } = req.body;

        if (!item_type || !['LOST', 'FOUND'].includes(item_type)) {
            return res.status(400).json({ message: 'Please select Lost or Found' });
        }
        if (!category_id || Number.isNaN(Number(category_id))) {
            return res.status(400).json({ message: 'Please select a category' });
        }
        if (!location_id || Number.isNaN(Number(location_id))) {
            return res.status(400).json({ message: 'Please select a location' });
        }
        if (!title || !title.trim()) {
            return res.status(400).json({ message: 'Item title is required' });
        }
        if (!event_date || !/^\d{4}-\d{2}-\d{2}$/.test(event_date)) {
            return res.status(400).json({ message: 'Valid event date is required' });
        }

        let finalImageUrl = null;
        if (image_data) {
            const saved = saveBase64Image(image_data);
            if (saved.error) {
                return res.status(400).json({ message: saved.error });
            }
            finalImageUrl = saved.url;
        } else if (image_url) {
            finalImageUrl = sanitizeImageUrl(image_url);
            if (!finalImageUrl) {
                return res.status(400).json({ message: 'Image URL must start with http:// or https://' });
            }
        }

        const p = db.promise();
        const cleanTitle = title.trim().slice(0, 150);
        const cleanDesc = (description || '').trim();
        const catId = Number(category_id);
        const locId = Number(location_id);

        const [result] = await p.query(
            `INSERT INTO items (user_id, category_id, location_id, item_type, title, description, event_date, image_url, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
            [userId, catId, locId, item_type, cleanTitle, cleanDesc, event_date, finalImageUrl]
        );
        const newItemId = result.insertId;

        // Automatic smart match check: opposite type, same category & location, currently OPEN/MATCHED
        const oppositeType = item_type === 'LOST' ? 'FOUND' : 'LOST';
        const [strongMatches] = await p.query(
            `SELECT item_id, user_id, title
             FROM items
             WHERE item_type = ?
               AND category_id = ?
               AND location_id = ?
               AND status IN ('OPEN', 'MATCHED')
               AND user_id <> ?
             ORDER BY created_at DESC
             LIMIT 5`,
            [oppositeType, catId, locId, userId]
        );

        let matchCount = strongMatches.length;
        if (matchCount > 0) {
            await p.query(
                `UPDATE items SET status = 'MATCHED' WHERE item_id = ?`,
                [newItemId]
            );
            const notifiedUsers = new Set();
            for (const m of strongMatches) {
                await p.query(
                    `UPDATE items SET status = 'MATCHED' WHERE item_id = ? AND status = 'OPEN'`,
                    [m.item_id]
                );
                if (!notifiedUsers.has(m.user_id)) {
                    notifiedUsers.add(m.user_id);
                    const msg = `Possible match for "${m.title}": a ${item_type.toLowerCase()} "${cleanTitle}" was reported at the same location.`;
                    await p.query(
                        `INSERT INTO notifications (user_id, message) VALUES (?, ?)`,
                        [m.user_id, msg.slice(0, 255)]
                    );
                }
            }
            const selfMsg = `We found ${matchCount} potential ${oppositeType.toLowerCase()} match${matchCount > 1 ? 'es' : ''} for "${cleanTitle}"!`;
            await p.query(
                `INSERT INTO notifications (user_id, message) VALUES (?, ?)`,
                [userId, selfMsg.slice(0, 255)]
            );
        }

        res.status(201).json({
            message: matchCount > 0
                ? `Item reported! ${matchCount} potential match${matchCount > 1 ? 'es' : ''} found.`
                : 'Item reported successfully!',
            item_id: newItemId,
            match_count: matchCount
        });
    } catch (err) {
        console.error('Create item error:', err.message);
        res.status(500).json({ message: 'Database error saving item' });
    }
};

// PATCH /api/items/:id
exports.updateItem = async (req, res) => {
    try {
        const itemId = Number(req.params.id);
        if (Number.isNaN(itemId)) {
            return res.status(400).json({ message: 'Invalid item ID' });
        }

        const p = db.promise();
        const [rows] = await p.query('SELECT * FROM items WHERE item_id = ?', [itemId]);
        if (rows.length === 0) {
            return res.status(404).json({ message: 'Item not found' });
        }
        const existing = rows[0];
        const isOwner = existing.user_id === req.session.user.user_id;
        const isAdmin = req.session.user.role === 'ADMIN';
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ message: 'Not authorized to edit this item' });
        }

        const updates = [];
        const params = [];

        if (req.body.title && req.body.title.trim()) {
            updates.push('title = ?');
            params.push(req.body.title.trim().slice(0, 150));
        }
        if (typeof req.body.description === 'string') {
            updates.push('description = ?');
            params.push(req.body.description.trim());
        }
        const allowedStatuses = isAdmin
            ? ['OPEN', 'MATCHED', 'CLAIM_PENDING', 'RETURNED', 'CLOSED']
            : ['OPEN', 'RETURNED', 'CLOSED'];
        if (req.body.status && allowedStatuses.includes(req.body.status)) {
            updates.push('status = ?');
            params.push(req.body.status);
        }

        if (updates.length === 0) {
            return res.status(400).json({ message: 'No valid updates provided' });
        }

        params.push(itemId);
        await p.query(`UPDATE items SET ${updates.join(', ')} WHERE item_id = ?`, params);

        res.json({ message: 'Item updated successfully' });
    } catch (err) {
        console.error('Update item error:', err.message);
        res.status(500).json({ message: 'Database error updating item' });
    }
};

// DELETE /api/items/:id
exports.deleteItem = async (req, res) => {
    const conn = await db.promise().getConnection();
    try {
        const itemId = Number(req.params.id);
        if (Number.isNaN(itemId)) {
            conn.release();
            return res.status(400).json({ message: 'Invalid item ID' });
        }

        await conn.beginTransaction();
        const [rows] = await conn.query('SELECT * FROM items WHERE item_id = ?', [itemId]);
        if (rows.length === 0) {
            await conn.rollback();
            return res.status(404).json({ message: 'Item not found' });
        }
        const existing = rows[0];
        const isOwner = existing.user_id === req.session.user.user_id;
        const isAdmin = req.session.user.role === 'ADMIN';
        if (!isOwner && !isAdmin) {
            await conn.rollback();
            return res.status(403).json({ message: 'Not authorized to delete this item' });
        }

        await conn.query('DELETE FROM claims WHERE item_id = ?', [itemId]);
        await conn.query('DELETE FROM items WHERE item_id = ?', [itemId]);
        await conn.commit();

        res.json({ message: 'Item deleted successfully' });
    } catch (err) {
        await conn.rollback();
        console.error('Delete item error:', err.message);
        res.status(500).json({ message: 'Database error deleting item' });
    } finally {
        conn.release();
    }
};
