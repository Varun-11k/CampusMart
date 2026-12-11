import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { dailyQuizApi, engagementApi, streakApi } from '../services/api'
import './CampusDaily.css'

function CampusDaily() {
  const { token } = useAuth()
  const now = new Date()
  const [month, setMonth] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 })
  const [status, setStatus] = useState(null)
  const [calendar, setCalendar] = useState(null)
  const [rewards, setRewards] = useState([])
  const [leaderboard, setLeaderboard] = useState([])
  const [polls, setPolls] = useState([])
  const [deals, setDeals] = useState([])
  const [trending, setTrending] = useState([])
  const [quiz, setQuiz] = useState(null)
  const [quizAnswers, setQuizAnswers] = useState({})
  const [quizResult, setQuizResult] = useState(null)
  const [quizSeconds, setQuizSeconds] = useState(0)
  const [submittingQuiz, setSubmittingQuiz] = useState(false)
  const [loading, setLoading] = useState(true)
  const [checkingIn, setCheckingIn] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [trendData, dealData, pollData, quizData] = await Promise.all([
        engagementApi.trending(),
        engagementApi.deals({ page: 1, limit: 6 }),
        engagementApi.polls(token),
        dailyQuizApi.today(token),
      ])
      setTrending(trendData.products || [])
      setDeals(dealData.deals || [])
      setPolls(pollData.polls || [])
      setQuiz(quizData.quiz)
      if (quizData.quiz && !quizResult) setQuizSeconds(quizData.quiz.durationSeconds)

      if (token) {
        const [statusData, calendarData, rewardData, leaderboardData] = await Promise.all([
          streakApi.status(token),
          streakApi.calendar(token, month.year, month.month),
          streakApi.rewards(token),
          streakApi.leaderboard(token, 'all'),
        ])
        setStatus(statusData)
        setCalendar(calendarData)
        setRewards(rewardData.rewards || [])
        setLeaderboard(leaderboardData.leaderboard || [])
      }
    } catch (requestError) {
      setError(requestError.message || 'Campus Mart Daily could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [token, month.year, month.month])

  useEffect(() => { load() }, [load])

  const checkIn = async () => {
    if (!token) return
    setCheckingIn(true)
    setMessage('')
    setError('')
    try {
      const result = await streakApi.checkIn(token)
      setStatus((current) => ({ ...current, ...result.streak, checkedInToday: result.alreadyCheckedIn || !result.alreadyCheckedIn, today: result.today, timezone: result.timezone }))
      setMessage(result.alreadyCheckedIn
        ? 'You already checked in today. See you tomorrow!'
        : result.awarded?.length
          ? `Checked in! ${result.awarded.map((award) => award.rewardCoins ? `${award.rewardCoins} Campus Coins` : award.badge).join(' and ')} unlocked.`
          : `Checked in! Your streak is now ${result.streak.currentStreak} day${result.streak.currentStreak === 1 ? '' : 's'}.`)
      await load()
    } catch (requestError) {
      setError(requestError.message || 'Check-in could not be recorded.')
    } finally {
      setCheckingIn(false)
    }
  }

  const submitQuiz = useCallback(async (automatic = false) => {
    if (!token || !quiz || quiz.attempted || submittingQuiz) return
    const answers = quiz.questions.map((question) => ({
      questionId: question._id,
      selectedIndex: quizAnswers[question._id] ?? -1,
    }))
    if (!automatic && answers.some((answer) => answer.selectedIndex < 0)) {
      setError('Answer every quiz question before submitting.')
      return
    }
    setSubmittingQuiz(true)
    setError('')
    try {
      const result = await dailyQuizApi.submit(token, quiz._id, { answers: answers.map((answer) => ({
        questionId: answer.questionId,
        selectedIndex: answer.selectedIndex < 0 ? 0 : answer.selectedIndex,
      })), startedAt: new Date().toISOString() })
      setQuizResult(result)
      setQuiz((current) => current ? { ...current, attempted: true } : current)
    } catch (requestError) {
      setError(requestError.message || 'Quiz submission could not be completed.')
    } finally {
      setSubmittingQuiz(false)
    }
  }, [token, quiz, quizAnswers, submittingQuiz])

  useEffect(() => {
    if (!quiz || quiz.attempted || quizResult || !token || quizSeconds <= 0) return undefined
    const timer = window.setInterval(() => {
      setQuizSeconds((current) => {
        if (current <= 1) {
          window.clearInterval(timer)
          submitQuiz(true)
          return 0
        }
        return current - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [quiz, quizResult, token, submitQuiz])

  const calendarDays = useMemo(() => {
    const first = new Date(Date.UTC(month.year, month.month - 1, 1))
    const last = new Date(Date.UTC(month.year, month.month, 0))
    const offset = first.getUTCDay()
    const todayKey = status?.today
    const checkIns = new Set(calendar?.checkInDates || [])
    const freezes = new Set(calendar?.freezeDates || [])
    const milestoneDays = new Set((calendar?.milestones || []).map((item) => item.milestoneDays))
    const cells = []
    for (let index = 0; index < offset; index++) cells.push(<span className="daily-calendar-empty" key={`empty-${index}`} />)
    for (let day = 1; day <= last.getUTCDate(); day++) {
      const key = `${month.year}-${String(month.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      const milestone = milestoneDays.has(status?.currentStreak) && key === todayKey
      cells.push(
        <div className={`daily-calendar-day ${checkIns.has(key) ? 'is-checked' : ''} ${freezes.has(key) ? 'is-frozen' : ''} ${key === todayKey ? 'is-today' : ''} ${milestone ? 'is-milestone' : ''}`} key={key}>
          <span>{day}</span>
          {checkIns.has(key) && <b aria-label="Checked in">✓</b>}
          {freezes.has(key) && <b aria-label="Freeze used">❄</b>}
        </div>
      )
    }
    return cells
  }, [month, status, calendar])

  const changeMonth = (offset) => {
    const date = new Date(Date.UTC(month.year, month.month - 1 + offset, 1))
    setMonth({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 })
  }

  if (loading) return <section className="daily-page"><div className="daily-loading" role="status">Loading Campus Mart Daily...</div></section>

  const nextMilestone = status?.nextMilestone
  const progress = nextMilestone ? Math.min(100, Math.round(((status.currentStreak || 0) / nextMilestone) * 100)) : 100

  return <section className="daily-page">
    <header className="daily-hero">
      <div><p className="eyebrow">One campus. Every day.</p><h1>Campus Mart Daily</h1><p>Check in, discover what matters, and keep your campus streak alive.</p></div>
      {token ? <button className={`daily-checkin ${status?.checkedInToday ? 'is-checked' : ''}`} type="button" onClick={checkIn} disabled={checkingIn || status?.checkedInToday}>
        <span aria-hidden="true">{status?.checkedInToday ? '✓' : '🔥'}</span>
        {checkingIn ? 'Checking in...' : status?.checkedInToday ? 'Checked in today' : 'Check in today'}
      </button> : <Link className="daily-checkin" to="/login" state={{ from: '/daily' }}>Log in to check in</Link>}
    </header>
    {message && <p className="daily-success" role="status">{message}</p>}
    {error && <p className="daily-error" role="alert">{error}</p>}

    <div className="daily-grid">
      <article className="daily-card streak-card">
        <div className="daily-card-heading"><div><p className="eyebrow">Daily streak</p><h2>🔥 Your streak</h2></div><span className="daily-badge">Campus Coins</span></div>
        {token && status ? <>
          <div className="streak-stats">
            <div><strong>{status.currentStreak}</strong><span>Current</span></div>
            <div><strong>{status.longestStreak}</strong><span>Longest</span></div>
            <div><strong>{status.totalCheckIns}</strong><span>Check-ins</span></div>
          </div>
          <div className="streak-progress"><div><span>{nextMilestone ? `Next milestone: ${nextMilestone} days` : 'Highest configured milestone reached'}</span><span>{status.currentStreak}{nextMilestone ? ` / ${nextMilestone}` : ''}</span></div><progress max="100" value={progress} /></div>
        </> : <p className="daily-empty">Log in to start building your streak.</p>}
        {rewards.length > 0 && <div className="reward-chips">{rewards.filter((reward) => reward.milestoneDays <= 30).map((reward) => <span key={reward.milestoneDays}>Day {reward.milestoneDays}: {reward.rewardCoins ? `${reward.rewardCoins} coins` : reward.badgeName}</span>)}</div>}
      </article>

      <article className="daily-card poll-card">
        <div className="daily-card-heading"><div><p className="eyebrow">Community pulse</p><h2>Poll of the Day</h2></div><Link to="/campus-voices#polls">View polls</Link></div>
        {polls.length ? <><h3>{polls[0].question}</h3>{polls[0].voted ? polls[0].options.map((option, index) => {
          const percent = polls[0].totalVotes ? Math.round(polls[0].counts[index] / polls[0].totalVotes * 100) : 0
          return <div className="daily-poll-result" key={option}><div><span>{option}</span><strong>{percent}%</strong></div><progress max="100" value={percent} /></div>
        }) : <p>{polls[0].totalVotes} student{polls[0].totalVotes === 1 ? '' : 's'} have voted.</p>}<small>{polls[0].totalVotes} total votes</small></> : <p className="daily-empty">No active poll right now.</p>}
      </article>

      <article className="daily-card quiz-card">
        <div className="daily-card-heading"><div><p className="eyebrow">Daily quiz</p><h2>{quiz?.title || 'Quiz'}</h2></div>{quiz && <span>⏱ {quizSeconds}s</span>}</div>
        {!quiz ? <p className="daily-empty">No daily quiz is scheduled right now.</p>
          : quiz.attempted || quizResult ? <div className="quiz-result">
              <strong>{quizResult?.score ?? quiz.attempt?.score ?? 0} / {quizResult?.totalQuestions ?? quiz.attempt?.totalQuestions ?? quiz.questionCount}</strong>
              <span>{quizResult ? `${quizResult.awardedPoints} Campus Points earned` : 'Already attempted today'}</span>
            </div>
          : !token ? <><p className="daily-empty">Log in to take today&apos;s quiz.</p><Link className="secondary-button" to="/login" state={{ from: '/daily' }}>Log in</Link></>
          : <div className="quiz-questions">{quiz.questions.map((question, questionIndex) => <fieldset key={question._id}><legend>{questionIndex + 1}. {question.prompt}</legend>{question.options.map((option, optionIndex) => <label key={`${question._id}-${optionIndex}`}><input type="radio" name={question._id} checked={quizAnswers[question._id] === optionIndex} onChange={() => setQuizAnswers((current) => ({ ...current, [question._id]: optionIndex }))}/><span>{option}</span></label>)}</fieldset>)}<button className="primary-button" type="button" disabled={submittingQuiz} onClick={() => submitQuiz(false)}>{submittingQuiz ? 'Submitting...' : 'Submit quiz'}</button></div>}
      </article>

      <article className="daily-card calendar-card">
        <div className="daily-card-heading"><div><p className="eyebrow">Check-in history</p><h2>{new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(Date.UTC(month.year, month.month - 1, 1)))}</h2></div><div className="calendar-controls"><button type="button" onClick={() => changeMonth(-1)} aria-label="Previous month">‹</button><button type="button" onClick={() => changeMonth(1)} aria-label="Next month">›</button></div></div>
        <div className="daily-calendar-weekdays">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <b key={`${day}-${index}`}>{day}</b>)}</div>
        <div className="daily-calendar-grid">{calendarDays}</div>
      </article>

      <article className="daily-card leaderboard-card">
        <div className="daily-card-heading"><div><p className="eyebrow">Campus leaderboard</p><h2>Streak leaders</h2></div><span>All-time</span></div>
        {leaderboard.length ? <ol>{leaderboard.slice(0, 5).map((row) => <li key={row.user?._id || row.rank}><span className="leaderboard-rank">#{row.rank}</span><span className="leaderboard-avatar">{row.user?.profileImage ? <img src={row.user.profileImage} alt="" /> : (row.user?.name || 'S').slice(0, 1).toUpperCase()}</span><span><strong>{row.user?.name || 'Campus Student'}</strong><small>{row.totalCheckIns} check-ins</small></span><b>🔥 {row.currentStreak}</b></li>)}</ol> : <p className="daily-empty">No check-in leaderboard activity yet.</p>}
      </article>

      <article className="daily-card trending-card">
        <div className="daily-card-heading"><div><p className="eyebrow">Trending today</p><h2>Popular on campus</h2></div><Link to="/marketplace">Browse</Link></div>
        {trending.length ? <div className="daily-list">{trending.slice(0, 4).map((product) => <Link key={product._id} to={`/products/${product._id}`}><strong>{product.title}</strong><span>{product.category} · ₹{Number(product.price).toLocaleString('en-IN')}</span></Link>)}</div> : <p className="daily-empty">No ranked activity yet.</p>}
      </article>

      <article className="daily-card deals-card">
        <div className="daily-card-heading"><div><p className="eyebrow">Today&apos;s deals</p><h2>Active offers</h2></div><Link to="/deals">All deals</Link></div>
        {deals.length ? <div className="daily-deals">{deals.slice(0, 4).map((deal) => <Link key={deal._id} to={`/products/${deal._id}`}><span>₹{Number(deal.offer.offerPrice).toLocaleString('en-IN')}</span><strong>{deal.title}</strong>{deal.discountPercent > 0 && <small>{deal.discountPercent}% off</small>}</Link>)}</div> : <p className="daily-empty">No active deals today.</p>}
      </article>
    </div>
  </section>
}

export default CampusDaily
