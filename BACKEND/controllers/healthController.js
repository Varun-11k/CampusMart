const mongoose = require('mongoose')

function getHealth(req, res) {
    const readyState = mongoose.connection.readyState
    const databaseStatuses = ['disconnected', 'connected', 'connecting', 'disconnecting']
    const database = databaseStatuses[readyState] || 'unknown'
    res.status(database === 'connected' ? 200 : 503).json({
        success: database === 'connected',
        message: database === 'connected' ? 'CampusMart API is running' : 'CampusMart API is running, but MongoDB is unavailable',
        database,
    })
}

module.exports = { getHealth }