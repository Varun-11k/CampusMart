const mongoose = require('mongoose')

const studentOpportunitySchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 3000 },
    organization: { type: String, required: true, trim: true, maxlength: 160 },
    eligibility: { type: String, trim: true, maxlength: 1000, default: '' },
    applicationUrl: { type: String, required: true, trim: true, maxlength: 1000 },
    category: { type: String, required: true, enum: ['Internship', 'Part-time Job', 'Scholarship', 'Hackathon', 'Freelance', 'Placement', 'Competition'] },
    deadline: { type: Date, required: true },
    status: { type: String, enum: ['draft', 'approved', 'rejected', 'expired'], default: 'approved', index: true },
    views: { type: Number, default: 0, min: 0 },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true })

studentOpportunitySchema.index({ status: 1, deadline: 1 })
studentOpportunitySchema.index({ category: 1, deadline: 1 })

module.exports = mongoose.model('StudentOpportunity', studentOpportunitySchema)
