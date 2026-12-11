require('dotenv').config()

const mongoose = require('mongoose')
const connectDatabase = require('../config/database')

async function testDatabaseConnection() {
    let lastError
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            await connectDatabase()
            console.log(`MongoDB connection test passed (attempt ${attempt})`)
            await mongoose.disconnect()
            return
        } catch (error) {
            lastError = error
            console.error(`MongoDB connection test attempt ${attempt}/3 failed: ${error.message}`)
            await mongoose.disconnect()
            if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
        }
    }
    console.error('MongoDB connection test failed:', lastError?.message || 'Unknown database error')
    process.exitCode = 1
}

testDatabaseConnection()