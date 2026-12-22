
const db = require('../config/db');
const bcrypt = require('bcryptjs');

// STUDENT REGISTRATION
exports.register = async (req, res) => {
    try {
        const { name, email, password } = req.body;

        // Validate input
        if (!name || !email || !password) {
            return res.status(400).json({
                message: 'All fields are required'
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                message: 'Password must contain at least 8 characters'
            });
        }

        // Check if email already exists
        db.query(
            'SELECT user_id FROM users WHERE email = ?',
            [email],
            async (err, result) => {

                if (err) {
                    console.error('Registration lookup error:', err.message);
                    return res.status(500).json({
                        message: 'Database error'
                    });
                }

                if (result.length > 0) {
                    return res.status(409).json({
                        message: 'Email already registered'
                    });
                }

                // Hash password
                const hashedPassword =
                    await bcrypt.hash(password, 10);

                // Insert student
                db.query(
                    `INSERT INTO users (name, email, password, role)
                     VALUES (?, ?, ?, 'STUDENT')`,
                    [name, email, hashedPassword],
                    (err, result) => {

                        if (err) {
                            console.error('Registration insert error:', err.message);
                            return res.status(500).json({
                                message: 'Registration failed'
                            });
                        }

                        res.status(201).json({
                            message: 'Registration successful!',
                            user_id: result.insertId
                        });
                    }
                );
            }
        );

    } catch (error) {
        res.status(500).json({
            message: 'Server error'
        });
    }
};


// STUDENT LOGIN
exports.login = (req, res) => {

    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            message: 'Email and password are required'
        });
    }

    db.query(
        'SELECT * FROM users WHERE email = ?',
        [email],
        async (err, result) => {

            if (err) {
                console.error('Login lookup error:', err.message);
                return res.status(500).json({
                    message: 'Database error'
                });
            }

            if (result.length === 0) {
                return res.status(401).json({
                    message: 'Invalid email or password'
                });
            }

            const user = result[0];

            // Compare password
            const isMatch = await bcrypt.compare(
                password,
                user.password
            );

            if (!isMatch) {
                return res.status(401).json({
                    message: 'Invalid email or password'
                });
            }

            // Create session
            req.session.user = {
                user_id: user.user_id,
                name: user.name,
                email: user.email,
                role: user.role
            };

            res.json({
                message: 'Login successful!',
                user: req.session.user
            });
        }
    );
};


// CHECK CURRENT LOGIN
exports.me = (req, res) => {
    res.json({
        user: req.session.user
    });
};


// LOGOUT
exports.logout = (req, res) => {

    req.session.destroy((err) => {

        if (err) {
            return res.status(500).json({
                message: 'Logout failed'
            });
        }

        res.clearCookie('connect.sid');

        res.json({
            message: 'Logged out successfully'
        });
    });
};
