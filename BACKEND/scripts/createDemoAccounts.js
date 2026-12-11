require('dotenv').config()
const crypto = require('node:crypto')
const bcrypt = require('bcryptjs')
const mongoose = require('mongoose')
const User = require('../models/User')
const Product = require('../models/Product')
const DailyQuiz = require('../models/DailyQuiz')
const CampusEvent = require('../models/CampusEvent')
const StudentOpportunity = require('../models/StudentOpportunity')

function randomPassword(label) {
    return `${label}-${crypto.randomBytes(12).toString('base64url')}-CampusMart`
}

async function upsertUser({ name, email, college, course, branch, academicYear, role, password }) {
    const existing = await User.findOne({ email }).select('+password +authProviders +tokenVersion')
    if (existing) {
        existing.name = name
        existing.college = college
        existing.course = course
        existing.branch = branch
        existing.academicYear = academicYear
        existing.role = role
        existing.isVerified = true
        existing.password = await bcrypt.hash(password, 12)
        existing.authProviders = ['password']
        existing.tokenVersion = (existing.tokenVersion || 0) + 1
        await existing.save()
        return existing
    }

    return User.create({
        name,
        email,
        college,
        course,
        branch,
        academicYear,
        role,
        isVerified: true,
        password: await bcrypt.hash(password, 12),
        authProviders: ['password'],
    })
}

async function main() {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('Demo accounts must not be created in production')
    }
    const mongoUri = process.env.MONGO_URI
    if (!mongoUri) throw new Error('MONGO_URI is required')

    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 })

    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
    if (!adminEmail) throw new Error('ADMIN_EMAIL is required')

    const accounts = [
        {
            name: 'CampusMart Demo Admin',
            email: adminEmail,
            college: 'Demo Central Campus',
            course: 'Administration',
            branch: 'Platform',
            academicYear: 'graduate',
            role: 'admin',
            password: process.env.DEMO_ADMIN_PASSWORD || 'CampusMart-Admin-Dev-47x!',
        },
        {
            name: 'Aarav Student Seller',
            email: 'aarav.seller@campusmart.local',
            college: 'CGC Landran',
            course: 'B.Tech',
            branch: 'Computer Science',
            academicYear: '3',
            role: 'student',
            password: process.env.DEMO_SELLER_PASSWORD || 'CampusMart-Seller-Dev-47x!',
        },
        {
            name: 'Meera Student Buyer',
            email: 'meera.buyer@campusmart.local',
            college: 'CGC Landran',
            course: 'BCA',
            branch: 'Computer Applications',
            academicYear: '2',
            role: 'student',
            password: process.env.DEMO_BUYER_PASSWORD || 'CampusMart-Buyer-Dev-47x!',
        },
    ]

    const created = []
    for (const account of accounts) {
        const user = await upsertUser(account)
        created.push({ ...account, id: user._id.toString() })
    }

    const seller = created.find((account) => account.email === 'aarav.seller@campusmart.local')
    const sellerUser = await User.findById(seller.id)
    const existingProduct = await Product.findOne({
        seller: sellerUser._id,
        title: 'CampusMart Demo Engineering Calculator',
    })

    if (!existingProduct) {
        await Product.create({
            title: 'CampusMart Demo Engineering Calculator',
            description: 'A realistic local-demo scientific calculator for marketplace testing.',
            price: 650,
            category: 'Stationery and Art Supplies',
            subcategory: 'Calculators',
            condition: 'Like New',
            images: [],
            college: sellerUser.college,
            seller: sellerUser._id,
            status: 'available',
            quantity: 1,
            brand: 'Campus Demo',
            specifications: 'Scientific calculator, 12-digit display',
            negotiable: true,
            salePreference: 'sale',
            location: 'Main campus library',
        })
    }

    const today = new Date().toISOString().slice(0, 10)
    const existingQuiz = await DailyQuiz.findOne({ scheduledDate: today, status: 'active' })
    if (!existingQuiz) {
        const admin = created.find((account) => account.role === 'admin')
        await DailyQuiz.create({
            title: 'Campus Brain Booster',
            category: 'Campus Trivia',
            difficulty: 'medium',
            scheduledDate: today,
            durationSeconds: 300,
            rewardPoints: 20,
            author: admin.id,
            questions: [
                { prompt: 'Which data structure follows First In, First Out?', options: [{ text: 'Queue' }, { text: 'Stack' }, { text: 'Tree' }, { text: 'Graph' }], correctIndex: 0, explanation: 'A queue processes items in FIFO order.' },
                { prompt: 'Which HTTP method is commonly used to create a resource?', options: [{ text: 'GET' }, { text: 'POST' }, { text: 'DELETE' }, { text: 'HEAD' }], correctIndex: 1, explanation: 'POST commonly creates resources.' },
                { prompt: 'What is 15 percent of 200?', options: [{ text: '15' }, { text: '20' }, { text: '30' }, { text: '35' }], correctIndex: 2, explanation: '200 × 0.15 = 30.' },
                { prompt: 'Which planet is known as the Red Planet?', options: [{ text: 'Venus' }, { text: 'Mars' }, { text: 'Jupiter' }, { text: 'Mercury' }], correctIndex: 1, explanation: 'Mars appears red because of iron oxide.' },
                { prompt: 'A bit represents which of these values?', options: [{ text: 'One character' }, { text: 'One byte' }, { text: '0 or 1' }, { text: 'One kilobyte' }], correctIndex: 2, explanation: 'A bit is binary and stores 0 or 1.' },
            ],
        })
    }

    const admin = created.find((account) => account.role === 'admin')
    const future = new Date(Date.now() + 7 * 86400000)
    const deadline = new Date(Date.now() + 5 * 86400000)
    if (!await CampusEvent.exists({ title: 'CampusMart Demo Innovation Workshop' })) {
        await CampusEvent.create({
            title: 'CampusMart Demo Innovation Workshop',
            description: 'A local development workshop about building and pitching student projects.',
            category: 'Workshop',
            venue: 'Innovation Lab',
            bannerUrl: '',
            startAt: future,
            endAt: new Date(future.getTime() + 2 * 3600000),
            registrationDeadline: deadline,
            capacity: 100,
            status: 'published',
            author: admin.id,
        })
    }
    if (!await StudentOpportunity.exists({ title: 'CampusMart Demo Student Internship' })) {
        await StudentOpportunity.create({
            title: 'CampusMart Demo Student Internship',
            description: 'A realistic local-demo internship record for end-to-end testing.',
            organization: 'CampusMart Learning Lab',
            eligibility: 'Students in their second year or above.',
            applicationUrl: 'https://example.com/campusmart-demo-internship',
            category: 'Internship',
            deadline: deadline,
            status: 'approved',
            views: 0,
            author: admin.id,
        })
    }

    const lines = [
        '# CampusMart Demo Accounts',
        '',
        'These accounts are intended only for local development and staging. They must not be used in production.',
        '',
        '| Role | Email | Password | Test scenario |',
        '|---|---|---|---|',
    ]

    for (const account of created) {
        const scenario = account.role === 'admin'
            ? 'Moderation, categories, reports, product oversight'
            : account.email.includes('seller')
                ? 'Create/edit/listings, receive chats'
                : 'Browse, wishlist, messaging, student dashboard'
        lines.push(`| ${account.role === 'admin' ? 'Campus Admin' : account.email.includes('seller') ? 'Student/Seller' : 'Student/Buyer'} | ${account.email} | ${account.password} | ${scenario} |`)
    }

    lines.push('', '## Login', '', 'Open `http://127.0.0.1:5173/login` and sign in with an account above.', '', 'The Student role owns all marketplace listings and seller actions; CampusMart does not currently implement separate seller or delivery-role records.', '')
    require('node:fs').writeFileSync(require('node:path').join(__dirname, '..', '..', 'DEMO_ACCOUNTS.md'), lines.join('\n'))

    console.log(`Created or updated ${created.length} demo accounts and 1 local sample listing`)
}

main()
    .catch((error) => {
        console.error(error.message)
        process.exitCode = 1
    })
    .finally(async () => {
        await mongoose.disconnect()
    })
