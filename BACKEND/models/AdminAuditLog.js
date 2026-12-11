const mongoose = require('mongoose')

const adminAuditLogSchema = new mongoose.Schema({
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    targetUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    action: { type: String, enum: ['suspend_user', 'restore_user', 'verify_user'], required: true },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    outcome: { type: String, enum: ['initiated', 'succeeded', 'failed'], required: true, default: 'initiated' },
}, { timestamps: true })

adminAuditLogSchema.index({ createdAt: -1 })
adminAuditLogSchema.index({ targetUser: 1, createdAt: -1 })

module.exports = mongoose.model('AdminAuditLog', adminAuditLogSchema)
