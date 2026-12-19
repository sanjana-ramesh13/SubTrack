const errorMiddleware = (err, req, res, next) => {
    void req;
    void next;

    if (err.name === 'CastError') {
        err = new Error(`Resource not found with id of ${err.value}`);
        err.statusCode = 404;
    } else if (err.code === 11000) {
        err = new Error('Duplicate field value entered');
        err.statusCode = 400;
    } else if (err.name === 'ValidationError') {
        err = new Error(Object.values(err.errors).map(value => value.message).join(', '));
        err.statusCode = 400;
    } else if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
        err = new Error(err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token');
        err.statusCode = 401;
    }

    res.status(err.statusCode || 500).json({
        success: false,
        error: err.message || 'Server Error',
    });
};

export default errorMiddleware;
