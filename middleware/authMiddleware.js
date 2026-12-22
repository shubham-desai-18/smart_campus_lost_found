
exports.isAuthenticated = (req, res, next) => {

    if (!req.session.user) {
        return res.status(401).json({
            message: 'Please login first'
        });
    }

    next();
};


exports.isAdmin = (req, res, next) => {

    if (!req.session.user ||
        req.session.user.role !== 'ADMIN') {

        return res.status(403).json({
            message: 'Admin access required'
        });
    }

    next();
};
