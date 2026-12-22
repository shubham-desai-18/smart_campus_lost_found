const db = require('../config/db');

// POST /api/claims
exports.createClaim = async (req, res) => {
    try {
        const claimantId = req.session.user.user_id;
        const claimantName = req.session.user.name;
        const itemId = Number(req.body.item_id);
        const proof = (req.body.proof_description || '').trim();

        if (Number.isNaN(itemId)) {
            return res.status(400).json({ message: 'Valid item ID is required' });
        }
        if (proof.length < 10) {
            return res.status(400).json({ message: 'Please provide at least 10 characters of proof or identifying details.' });
        }

        const p = db.promise();
        const [items] = await p.query('SELECT * FROM items WHERE item_id = ?', [itemId]);
        if (items.length === 0) {
            return res.status(404).json({ message: 'Item not found' });
        }
        const item = items[0];

        if (item.user_id === claimantId) {
            return res.status(400).json({ message: 'You cannot submit a claim on your own report.' });
        }
        if (item.status === 'RETURNED' || item.status === 'CLOSED') {
            return res.status(400).json({ message: 'This item is already closed or returned.' });
        }

        const [existing] = await p.query(
            `SELECT claim_id FROM claims WHERE item_id = ? AND claimant_id = ? AND status = 'PENDING'`,
            [itemId, claimantId]
        );
        if (existing.length > 0) {
            return res.status(409).json({ message: 'You already have a pending claim for this item.' });
        }

        const [result] = await p.query(
            `INSERT INTO claims (item_id, claimant_id, proof_description, status)
             VALUES (?, ?, ?, 'PENDING')`,
            [itemId, claimantId, proof]
        );

        await p.query(
            `UPDATE items SET status = 'CLAIM_PENDING' WHERE item_id = ? AND status IN ('OPEN', 'MATCHED')`,
            [itemId]
        );

        // Notify item reporter
        const ownerMsg = `${claimantName} submitted a claim on your ${item.item_type.toLowerCase()} item "${item.title}".`;
        await p.query(
            `INSERT INTO notifications (user_id, message) VALUES (?, ?)`,
            [item.user_id, ownerMsg.slice(0, 255)]
        );

        // Notify admins
        const [admins] = await p.query(`SELECT user_id FROM users WHERE role = 'ADMIN' AND user_id <> ?`, [item.user_id]);
        for (const admin of admins) {
            await p.query(
                `INSERT INTO notifications (user_id, message) VALUES (?, ?)`,
                [admin.user_id, `New claim pending review for "${item.title}" by ${claimantName}.`.slice(0, 255)]
            );
        }

        res.status(201).json({
            message: 'Claim submitted! The reporter or campus admin will review it soon.',
            claim_id: result.insertId
        });
    } catch (err) {
        console.error('Create claim error:', err.message);
        res.status(500).json({ message: 'Database error submitting claim' });
    }
};

// GET /api/claims/mine
exports.myClaims = async (req, res) => {
    try {
        const userId = req.session.user.user_id;
        const [rows] = await db.promise().query(
            `SELECT
                cl.claim_id, cl.item_id, cl.proof_description, cl.status,
                cl.reviewed_at, cl.created_at,
                i.title AS item_title, i.item_type, i.status AS item_status, i.image_url,
                c.category_name, l.location_name,
                u.name AS owner_name,
                CASE WHEN cl.status = 'APPROVED' THEN u.email ELSE NULL END AS owner_email
             FROM claims cl
             JOIN items i ON cl.item_id = i.item_id
             JOIN categories c ON i.category_id = c.category_id
             JOIN locations l ON i.location_id = l.location_id
             JOIN users u ON i.user_id = u.user_id
             WHERE cl.claimant_id = ?
             ORDER BY cl.created_at DESC`,
            [userId]
        );
        res.json({ claims: rows });
    } catch (err) {
        console.error('My claims error:', err.message);
        res.status(500).json({ message: 'Database error loading claims' });
    }
};

// GET /api/claims/incoming (owner's items or all claims for ADMIN)
exports.incomingClaims = async (req, res) => {
    try {
        const user = req.session.user;
        const isAdmin = user.role === 'ADMIN';
        const statusFilter = req.query.status;
        const conditions = [];
        const params = [];

        if (!isAdmin) {
            conditions.push('i.user_id = ?');
            params.push(user.user_id);
        }
        if (statusFilter && ['PENDING', 'APPROVED', 'REJECTED'].includes(statusFilter)) {
            conditions.push('cl.status = ?');
            params.push(statusFilter);
        }

        const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const [rows] = await db.promise().query(
            `SELECT
                cl.claim_id, cl.item_id, cl.claimant_id, cl.proof_description,
                cl.status, cl.reviewed_by, cl.reviewed_at, cl.created_at,
                i.title AS item_title, i.item_type, i.status AS item_status,
                i.user_id AS owner_id, owner.name AS owner_name,
                c.category_name, l.location_name,
                claimant.name AS claimant_name, claimant.email AS claimant_email,
                reviewer.name AS reviewer_name
             FROM claims cl
             JOIN items i ON cl.item_id = i.item_id
             JOIN categories c ON i.category_id = c.category_id
             JOIN locations l ON i.location_id = l.location_id
             JOIN users owner ON i.user_id = owner.user_id
             JOIN users claimant ON cl.claimant_id = claimant.user_id
             LEFT JOIN users reviewer ON cl.reviewed_by = reviewer.user_id
             ${whereClause}
             ORDER BY FIELD(cl.status, 'PENDING', 'APPROVED', 'REJECTED'), cl.created_at DESC`,
            params
        );
        res.json({ claims: rows });
    } catch (err) {
        console.error('Incoming claims error:', err.message);
        res.status(500).json({ message: 'Database error loading claims' });
    }
};

// PATCH /api/claims/:id/review
exports.reviewClaim = async (req, res) => {
    const conn = await db.promise().getConnection();
    try {
        const claimId = Number(req.params.id);
        const decision = req.body.status;
        if (Number.isNaN(claimId)) {
            conn.release();
            return res.status(400).json({ message: 'Invalid claim ID' });
        }
        if (!['APPROVED', 'REJECTED'].includes(decision)) {
            conn.release();
            return res.status(400).json({ message: 'Status must be APPROVED or REJECTED' });
        }

        await conn.beginTransaction();
        const [rows] = await conn.query(
            `SELECT cl.*, i.user_id AS owner_id, i.title AS item_title
             FROM claims cl
             JOIN items i ON cl.item_id = i.item_id
             WHERE cl.claim_id = ?`,
            [claimId]
        );
        if (rows.length === 0) {
            await conn.rollback();
            return res.status(404).json({ message: 'Claim not found' });
        }

        const claim = rows[0];
        const isOwner = claim.owner_id === req.session.user.user_id;
        const isAdmin = req.session.user.role === 'ADMIN';
        if (!isOwner && !isAdmin) {
            await conn.rollback();
            return res.status(403).json({ message: 'Not authorized to review this claim' });
        }
        if (claim.status !== 'PENDING') {
            await conn.rollback();
            return res.status(400).json({ message: `This claim has already been ${claim.status.toLowerCase()}.` });
        }

        await conn.query(
            `UPDATE claims SET status = ?, reviewed_by = ?, reviewed_at = NOW() WHERE claim_id = ?`,
            [decision, req.session.user.user_id, claimId]
        );

        if (decision === 'APPROVED') {
            await conn.query(
                `UPDATE items SET status = 'RETURNED' WHERE item_id = ?`,
                [claim.item_id]
            );
            // Notify approved claimant
            await conn.query(
                `INSERT INTO notifications (user_id, message) VALUES (?, ?)`,
                [claim.claimant_id, `Your claim for "${claim.item_title}" was approved! Contact the reporter to arrange pickup.`.slice(0, 255)]
            );
            // Reject any other pending claims on the same item
            const [others] = await conn.query(
                `SELECT claim_id, claimant_id FROM claims WHERE item_id = ? AND claim_id <> ? AND status = 'PENDING'`,
                [claim.item_id, claimId]
            );
            if (others.length > 0) {
                await conn.query(
                    `UPDATE claims SET status = 'REJECTED', reviewed_by = ?, reviewed_at = NOW()
                     WHERE item_id = ? AND claim_id <> ? AND status = 'PENDING'`,
                    [req.session.user.user_id, claim.item_id, claimId]
                );
                for (const other of others) {
                    await conn.query(
                        `INSERT INTO notifications (user_id, message) VALUES (?, ?)`,
                        [other.claimant_id, `Another claim for "${claim.item_title}" was approved and your claim was closed.`.slice(0, 255)]
                    );
                }
            }
        } else {
            // If no more pending claims remain, restore item status to OPEN
            const [remaining] = await conn.query(
                `SELECT COUNT(*) AS cnt FROM claims WHERE item_id = ? AND status = 'PENDING'`,
                [claim.item_id]
            );
            if (remaining[0].cnt === 0) {
                await conn.query(
                    `UPDATE items SET status = 'OPEN' WHERE item_id = ? AND status = 'CLAIM_PENDING'`,
                    [claim.item_id]
                );
            }
            await conn.query(
                `INSERT INTO notifications (user_id, message) VALUES (?, ?)`,
                [claim.claimant_id, `Your claim for "${claim.item_title}" was rejected.`.slice(0, 255)]
            );
        }

        await conn.commit();
        res.json({ message: `Claim ${decision.toLowerCase()} successfully.` });
    } catch (err) {
        await conn.rollback();
        console.error('Review claim error:', err.message);
        res.status(500).json({ message: 'Database error reviewing claim' });
    } finally {
        conn.release();
    }
};
