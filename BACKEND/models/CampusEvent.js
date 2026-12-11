const mongoose = require('mongoose')

const campusEventSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 3000 },
    category: { type: String, required: true, enum: ['College Festival', 'Workshop', 'Hackathon', 'Competition', 'Sports', 'Seminar', 'Club Activity', 'Cultural'] },
    venue: { type: String, required: true, trim: true, maxlength: 200 },
    bannerUrl: { type: String, trim: true, maxlength: 1000, default: '' },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    registrationDeadline: { type: Date, required: true },
    capacity: { type: Number, min: 1, max: 100000, default: 100 },
    status: { type: String, enum: ['draft', 'published', 'cancelled'], default: 'published', index: true },
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true })

campusEventSchema.index({ status: 1, startAt: 1 })
campusEventSchema.index({ category: 1, startAt: 1 })

module.exports = mongoose.model('CampusEvent', campusEventSchema)
