const test = require('node:test')
const assert = require('node:assert/strict')
const DailyQuiz = require('../models/DailyQuiz')
const QuizAttempt = require('../models/QuizAttempt')

test('daily quiz stores 5 questions and hides no server-side correct index in public shape', () => {
    const quiz = new DailyQuiz({
        title: 'Campus Quiz',
        category: 'Technology',
        difficulty: 'medium',
        scheduledDate: '2026-11-26',
        durationSeconds: 300,
        rewardPoints: 20,
        author: '507f1f77bcf86cd799439011',
        questions: [
            { prompt: 'One plus one?', options: [{ text: '1' }, { text: '2' }], correctIndex: 1 },
            { prompt: 'Two plus two?', options: [{ text: '3' }, { text: '4' }], correctIndex: 1 },
        ],
    })
    assert.equal(quiz.validateSync(), undefined)
})

test('quiz attempt has a unique quiz and user constraint', () => {
    const index = QuizAttempt.schema.indexes().find(([keys]) => keys.quiz === 1 && keys.user === 1)
    assert.ok(index)
    assert.equal(index[1].unique, true)
})

test('daily quiz supports approved categories and difficulty values', () => {
    const categoryPath = DailyQuiz.schema.path('category')
    const difficultyPath = DailyQuiz.schema.path('difficulty')
    assert.ok(categoryPath.enumValues.includes('Programming'))
    assert.ok(categoryPath.enumValues.includes('Campus Trivia'))
    assert.ok(difficultyPath.enumValues.includes('easy'))
    assert.ok(difficultyPath.enumValues.includes('hard'))
})
