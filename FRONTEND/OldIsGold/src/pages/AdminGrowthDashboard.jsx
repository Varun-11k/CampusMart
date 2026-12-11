import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { adminApi } from '../services/api'
import { useAuth } from '../context/useAuth'
import './AdminGrowthDashboard.css'

const numberFormat = new Intl.NumberFormat('en-IN')
const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function formatNumber(value) {
  if (value === null || value === undefined) return '—'
  return typeof value === 'number' ? numberFormat.format(value) : value
}

function formatDate(value) {
  if (!value) return 'Not tracked'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not tracked' : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(date)
}

function safeCsvCell(value) {
  const text = String(value ?? '')
  const protectedText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${protectedText.replaceAll('"', '""')}"`
}

function downloadCsv(analytics) {
  if (!analytics) return
  const rows = [
    ['CampusMart Growth Analytics', 'Value'],
    ['Range', `${analytics.range.from} to ${analytics.range.to} UTC`],
    ['Total registered students', analytics.users.total],
    ['New registrations', analytics.users.newInPeriod],
    ['Daily active users (final day in range)', analytics.users.activeToday],
    ['DAU', analytics.users.dau],
    ['WAU', analytics.users.wau],
    ['MAU', analytics.users.mau],
    ['Returning users', analytics.users.returningInPeriod],
    ['Returning user percent', analytics.users.returningPercent ?? 'Unavailable'],
    ['Total listings', analytics.marketplace.totalListings],
    ['Active listings', analytics.marketplace.activeListings],
    ['Seller-marked sold listings (not verified orders)', analytics.marketplace.sellerMarkedSoldListings],
    ['Active sellers', analytics.marketplace.activeSellers],
    ['Average active asking price (not revenue)', analytics.marketplace.averageActiveAskingPrice ?? 'Unavailable'],
    ['Tracked unique product-view records', analytics.marketplace.uniqueProductViewRecords],
    ['Wishlist additions', analytics.marketplace.wishlistAdds],
    ['Messages sent (content excluded)', analytics.marketplace.messagesSent],
    [],
    ['Daily trends (UTC)', 'Registrations', 'Listings', 'Active users'],
    ...analytics.trends.registrations.map((item, index) => [
      item.date,
      item.count,
      analytics.trends.listings[index]?.count || 0,
      analytics.trends.activeUsers[index]?.count || 0,
    ]),
    [],
    ['Retention cohorts', 'Cohort size', 'Day 1 retained', 'Day 7 retained', 'Day 14 retained', 'Day 30 retained'],
    ...analytics.cohorts.map((item) => [item.date, item.size, item.day1 ?? '', item.day7 ?? '', item.day14 ?? '', item.day30 ?? '']),
  ]
  const content = rows.map((row) => row.map(safeCsvCell).join(',')).join('\r\n')
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `campusmart-growth-${analytics.range.from}-to-${analytics.range.to}.csv`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function MetricCard({ label, value, comparison, detail }) {
  return <article className="growth-metric-card" title={detail}>
    <div><span>{label}</span><span className="growth-info" aria-label={detail}>i</span></div>
    <strong>{formatNumber(value)}</strong>
    {comparison && <small className={comparison.change >= 0 ? 'growth-positive' : 'growth-negative'}>
      {comparison.change > 0 ? '+' : ''}{formatNumber(comparison.change)} vs prior period
      {comparison.percent !== null ? ` · ${comparison.percent > 0 ? '+' : ''}${comparison.percent}%` : ''}
    </small>}
    {detail && <p>{detail}</p>}
  </article>
}

function TrendChart({ title, data, color, explanation }) {
  const points = useMemo(() => {
    if (!data?.length) return []
    const max = Math.max(...data.map((item) => item.count), 1)
    return data.map((item, index) => ({
      ...item,
      x: data.length === 1 ? 50 : 8 + (index / (data.length - 1)) * 84,
      y: 88 - (item.count / max) * 72,
    }))
  }, [data])
  const path = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')

  return <section className="growth-chart-card">
    <div className="growth-card-heading"><div><h3>{title}</h3><p>{explanation}</p></div></div>
    {points.length ? <div className="growth-chart-scroll">
      <svg className="growth-line-chart" viewBox="0 0 100 100" role="img" aria-label={title}>
        <title>{title}</title>
        <path d="M 8 88 H 92" className="growth-chart-axis" />
        <path d={path} className="growth-chart-line" fill="none" stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        {points.map((point) => <circle key={point.date} cx={point.x} cy={point.y} r="1.7" fill={color}>
          <title>{`${point.date}: ${numberFormat.format(point.count)}`}</title>
        </circle>)}
      </svg>
      <div className="growth-chart-endpoints"><span>{dateFormat.format(new Date(`${points[0].date}T00:00:00Z`))}</span><span>{dateFormat.format(new Date(`${points.at(-1).date}T00:00:00Z`))}</span></div>
    </div> : <div className="growth-empty">No activity recorded in this period.</div>}
  </section>
}

function BarList({ title, rows, labelKey, valueKey, emptyMessage }) {
  const max = Math.max(...(rows || []).map((item) => item[valueKey] || 0), 1)
  return <section className="growth-chart-card">
    <div className="growth-card-heading"><h3>{title}</h3></div>
    {rows?.length ? <div className="growth-bar-list">
      {rows.map((item) => <div className="growth-bar-row" key={item[labelKey]}>
        <div><span title={item[labelKey]}>{item[labelKey]}</span><strong>{formatNumber(item[valueKey])}</strong></div>
        <div className="growth-bar-track"><i style={{ width: `${Math.max((item[valueKey] / max) * 100, item[valueKey] ? 3 : 0)}%` }} /></div>
      </div>)}
    </div> : <div className="growth-empty">{emptyMessage}</div>}
  </section>
}

function periodComparison(current, previous) {
  return {
    change: current - previous,
    percent: previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null,
  }
}

function AdminGrowthDashboard() {
  const { user, token } = useAuth()
  const { theme, toggleTheme, themeError, themeSaving } = useOutletContext()
  const [filters, setFilters] = useState({ range: '30d', from: '', to: '', college: '' })
  const [analytics, setAnalytics] = useState(null)
  const [analyticsLoading, setAnalyticsLoading] = useState(true)
  const [analyticsError, setAnalyticsError] = useState('')
  const [userRows, setUserRows] = useState([])
  const [userPagination, setUserPagination] = useState({ page: 1, pages: 1, total: 0 })
  const [userFilters, setUserFilters] = useState({ search: '', college: '', role: 'student', provider: '', verified: '', status: 'active', from: '', to: '', page: 1 })
  const [userLoading, setUserLoading] = useState(false)
  const [userError, setUserError] = useState('')
  const [actionId, setActionId] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!token || user?.role !== 'admin' || (filters.range === 'custom' && (!filters.from || !filters.to))) return undefined
    let active = true
    adminApi.growthAnalytics(token, filters)
      .then((result) => {
        if (!active) return
        setAnalytics(result.analytics)
        setAnalyticsError('')
      })
      .catch((error) => { if (active) setAnalyticsError(error.message || 'Growth analytics could not be loaded.') })
      .finally(() => { if (active) setAnalyticsLoading(false) })
    return () => { active = false }
  }, [filters, token, user?.role])

  const updateAnalyticsFilters = (update, ready = true) => {
    setAnalyticsLoading(ready)
    if (ready) setAnalyticsError('')
    setFilters(update)
  }

  const loadUsers = useCallback(async (nextFilters = userFilters) => {
    if (!token || user?.role !== 'admin') return
    setUserLoading(true)
    setUserError('')
    try {
      const requestFilters = { ...nextFilters }
      if (!requestFilters.from || !requestFilters.to) {
        delete requestFilters.from
        delete requestFilters.to
      }
      const result = await adminApi.growthUsers(token, requestFilters)
      setUserRows(result.users || [])
      setUserPagination(result.pagination || { page: 1, pages: 1, total: 0 })
    } catch (error) {
      setUserError(error.message || 'Users could not be loaded.')
    } finally {
      setUserLoading(false)
    }
  }, [token, user?.role, userFilters])

  useEffect(() => {
    const timer = window.setTimeout(() => { loadUsers() }, 250)
    return () => window.clearTimeout(timer)
  }, [loadUsers])

  const updateUserFilter = (key, value) => {
    setUserFilters((current) => ({ ...current, [key]: value, page: 1 }))
  }

  const changeUserPage = (page) => {
    const next = { ...userFilters, page }
    setUserFilters(next)
  }

  const handleAccountAction = async (target) => {
    let payload
    if (!target.verified) {
      if (!window.confirm(`Verify ${target.name}'s email address? Only do this when you have confirmed it.`)) return
      payload = { verified: true, reason: 'Admin verified the account after manual review.' }
    } else {
      const suspending = !target.suspended
      if (!window.confirm(`${suspending ? 'Suspend' : 'Restore'} ${target.name}'s account?`)) return
      const reason = window.prompt('Enter the administrative reason (at least 8 characters).')
      if (reason === null) return
      if (reason.trim().length < 8) {
        setUserError('Enter a reason of at least 8 characters.')
        return
      }
      payload = { status: suspending ? 'suspended' : 'active', reason: reason.trim() }
    }
    setActionId(target.id)
    setUserError('')
    setNotice('')
    try {
      await adminApi.updateGrowthUser(token, target.id, payload)
      setNotice(`${target.name}'s account was updated.`)
      await loadUsers()
    } catch (error) {
      setUserError(error.message || 'The account could not be updated.')
    } finally {
      setActionId('')
    }
  }

  const colleges = analytics?.colleges || []
  const userCollegeOptions = analytics?.collegeGrowth || []
  const userGrowthSelectOptions = userCollegeOptions.length ? userCollegeOptions : colleges
  const activePeriod = analytics?.users?.activeInPeriod ?? 0
  const returnPercent = analytics?.users?.returningPercent
  const rangeReady = filters.range !== 'custom' || Boolean(filters.from && filters.to)

  if (user && user.role !== 'admin') {
    return <section className="growth-page" role="alert"><h1>Admin access required</h1><p>This area is only available to CampusMart admins.</p><Link className="secondary-button" to="/marketplace">Return to marketplace</Link></section>
  }

  return <main className="growth-page">
    <header className="growth-page-header">
      <div><p className="eyebrow">CampusMart · Admin intelligence</p><h1>Growth dashboard</h1><p>Measure real student activity, marketplace supply, and campus adoption.</p></div>
      <div className="growth-header-actions">
        <Link className="secondary-button" to="/admin">Operations dashboard</Link>
        <button className="secondary-button growth-theme-toggle" type="button" onClick={toggleTheme} disabled={themeSaving} aria-busy={themeSaving} aria-pressed={theme === 'dark'} aria-label={`Dashboard theme: switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
          <span aria-hidden="true">{theme === 'dark' ? '☼' : '☾'}</span><span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
        <button className="primary-button" type="button" onClick={() => downloadCsv(analytics)} disabled={!analytics}>Export CSV</button>
      </div>
    </header>
    {themeError && <p className="growth-theme-error" role="alert">{themeError}</p>}

    <nav className="growth-quick-nav" aria-label="Dashboard sections">
      <a href="#growth-overview">Overview</a>
      <a href="#growth-activity">Activity</a>
      <a href="#growth-campus">Campus</a>
      <a href="#growth-retention">Retention</a>
      <a href="#growth-insights">Insights</a>
      <a href="#growth-users">Students</a>
    </nav>

    <section className="growth-filter-panel" aria-label="Analytics filters">
      <label>Reporting period<select value={filters.range} onChange={(event) => updateAnalyticsFilters((current) => ({ ...current, range: event.target.value, from: '', to: '' }), event.target.value !== 'custom')}>
        <option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="90d">Last 90 days</option><option value="365d">Last 365 days</option><option value="year">This year</option><option value="custom">Custom range</option>
      </select></label>
      {filters.range === 'custom' && <>
        <label>From<input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => updateAnalyticsFilters((current) => ({ ...current, from: event.target.value }), Boolean(event.target.value && filters.to))} /></label>
        <label>To<input type="date" value={filters.to} min={filters.from || undefined} max={new Date().toISOString().slice(0, 10)} onChange={(event) => updateAnalyticsFilters((current) => ({ ...current, to: event.target.value }), Boolean(filters.from && event.target.value))} /></label>
      </>}
      <label>College<select value={filters.college} onChange={(event) => updateAnalyticsFilters((current) => ({ ...current, college: event.target.value }), rangeReady)}>
        <option value="">All colleges</option>{colleges.map((college) => <option key={college.name} value={college.name}>{college.name}</option>)}
      </select></label>
      <span className="growth-period-caption">{analyticsLoading && analytics ? 'Refreshing metrics…' : analytics?.range ? `${analytics.range.from} – ${analytics.range.to} · UTC` : 'Data is grouped by UTC calendar day'}</span>
    </section>

    {!rangeReady && <p className="growth-coverage-note">Choose both custom dates to refresh the analytics.</p>}
    {analyticsError && <p className="form-error" role="alert">{analyticsError}</p>}
    {!rangeReady ? null : analyticsLoading && !analytics ? <div className="growth-loading" role="status"><i /><i /><i /><span>Loading real platform metrics…</span></div> : analytics ? <>
      <section className="growth-metric-grid" id="growth-overview" aria-label="Key performance indicators">
        <MetricCard label="Registered students" value={analytics.users.total} detail="Student accounts. Suspended accounts remain in the lifetime total." />
        <MetricCard label="New registrations" value={analytics.users.newInPeriod} comparison={periodComparison(analytics.users.newInPeriod, analytics.users.newPreviousPeriod)} detail="Registrations in selected range compared with the immediately preceding range." />
        <MetricCard label="Daily active users" value={analytics.users.dau} detail="Distinct non-suspended students with a recorded meaningful action on the final UTC day in the selected range." />
        <MetricCard label="Weekly active users" value={analytics.users.wau} detail="Distinct active students with meaningful activity in the rolling 7-day window." />
        <MetricCard label="Monthly active users" value={analytics.users.mau} detail="Distinct active students with meaningful activity in the rolling 30-day window." />
        <MetricCard label="Returning users" value={analytics.users.returningInPeriod} detail={`${returnPercent === null ? 'No active users in range' : `${returnPercent}% of active users were registered before the selected period.`}`} />
        <MetricCard label="Active listings" value={analytics.marketplace.activeListings} detail="Available or reserved listings with active moderation status." />
        <MetricCard label="Active sellers" value={analytics.marketplace.activeSellers} detail="Unique accounts currently associated with active listings." />
        <MetricCard label="Tracked product views" value={analytics.marketplace.uniqueProductViewRecords} detail="Unique user-listing records updated in this range, not raw impressions." />
        <MetricCard label="Wishlist additions" value={analytics.marketplace.wishlistAdds} detail="Wishlist records created during the selected range." />
        <MetricCard label="Buyer-seller messages" value={analytics.marketplace.messagesSent} detail="Message count only; private message contents are never included." />
        <MetricCard label="Daily check-ins" value={analytics.marketplace.dailyCheckIns} detail="Recorded check-ins during the selected range." />
        <MetricCard label="Quiz attempts" value={analytics.marketplace.quizAttempts} detail="Recorded quiz submissions during the selected range." />
        <MetricCard label="Verified students" value={analytics.users.verified} detail="Student accounts marked verified in the database." />
        <MetricCard label="Active asking price average" value={analytics.marketplace.averageActiveAskingPrice === null ? '—' : `₹${numberFormat.format(Math.round(analytics.marketplace.averageActiveAskingPrice))}`} detail="Average asking price of active listings; not order value or platform revenue." />
      </section>

      <section className="growth-section" id="growth-activity">
        <div className="growth-section-heading"><div><p className="eyebrow">Acquisition &amp; engagement</p><h2>User growth</h2></div><span>Current active users: {formatNumber(activePeriod)}</span></div>
        <div className="growth-chart-grid">
          <TrendChart title="Registrations" data={analytics.trends.registrations} color="#6757d9" explanation="New student accounts created per UTC day." />
          <TrendChart title="Marketplace listings" data={analytics.trends.listings} color="#1e8a65" explanation="New product listings created per UTC day." />
          <TrendChart title="Meaningful active users" data={analytics.trends.activeUsers} color="#dd8a27" explanation={analytics.definitions.activeUsers} />
        </div>
      </section>

      <section className="growth-section" id="growth-campus">
        <div className="growth-section-heading"><div><p className="eyebrow">Campus adoption</p><h2>College growth &amp; marketplace mix</h2></div></div>
        <div className="growth-chart-grid">
          <BarList title="Most active colleges" rows={analytics.marketplace.collegeActivity.map((item) => ({ college: item._id, activeUsers: item.activeUsers }))} labelKey="college" valueKey="activeUsers" emptyMessage="No college activity recorded for this period." />
          <BarList title="New registrations by college" rows={analytics.collegeGrowth.map((item) => ({ college: item.name, registrations: item.registrations }))} labelKey="college" valueKey="registrations" emptyMessage="No registrations by college in this period." />
          <BarList title="Sign-in providers" rows={(analytics.users.providers || []).map((item) => ({ provider: item.provider === 'password' ? 'Email/password' : item.provider === 'google' ? 'Google' : 'Unknown', users: item.users }))} labelKey="provider" valueKey="users" emptyMessage="No provider data is available." />
          <BarList title="New listing categories" rows={analytics.marketplace.categories.map((item) => ({ category: item.category || 'Uncategorized', listings: item.listings }))} labelKey="category" valueKey="listings" emptyMessage="No listings were created in this period." />
          <BarList title="Most-viewed listings" rows={analytics.marketplace.mostViewedProducts.map((item) => ({ title: item.title, views: item.uniqueViewRecords }))} labelKey="title" valueKey="views" emptyMessage="No tracked product views in this period." />
        </div>
      </section>

      <section className="growth-section" id="growth-retention">
        <div className="growth-section-heading"><div><p className="eyebrow">Retention</p><h2>Signup cohort retention</h2><p>UTC signup-day cohorts; retained means a meaningful recorded action on that calendar day after signup.</p></div></div>
        {analytics.cohorts.length ? <div className="growth-table-wrap"><table className="growth-table"><thead><tr><th>Signup cohort</th><th>Users</th><th>Day 1</th><th>Day 7</th><th>Day 14</th><th>Day 30</th></tr></thead><tbody>
          {[...analytics.cohorts].reverse().map((cohort) => <tr key={cohort.date}><td>{cohort.date}</td><td>{formatNumber(cohort.size)}</td>{[cohort.day1, cohort.day7, cohort.day14, cohort.day30].map((value, index) => <td key={index}>{value === null ? 'Not mature' : `${value} · ${cohort.size ? Math.round((value / cohort.size) * 100) : 0}%`}</td>)}</tr>)}
        </tbody></table></div> : <div className="growth-empty">No signup cohorts are available yet.</div>}
      </section>

      <section className="growth-section" id="growth-insights">
        <div className="growth-section-heading"><div><p className="eyebrow">Deterministic analysis</p><h2>Growth insights</h2></div></div>
        <div className="growth-insights-grid">{analytics.insights.map((insight) => <article className="growth-insight" key={insight.title}><span>INSIGHT</span><h3>{insight.title}</h3><p>{insight.supportingMetric}</p><small>{insight.comparison}</small><p><strong>Suggested action:</strong> {insight.suggestedAction}</p></article>)}</div>
      </section>

      <section className="growth-section" id="growth-coverage">
        <div className="growth-section-heading"><div><p className="eyebrow">Privacy-aware operations</p><h2>Platform health &amp; metric coverage</h2></div><span className={`growth-health-chip ${analytics.platformHealth.database === 'connected' ? 'is-healthy' : 'is-unavailable'}`}>Database {analytics.platformHealth.database}</span></div>
        <p className="growth-coverage-note">The current platform does not record paid orders, referrals, sessions, search events, acquisition sources, email delivery telemetry, or API error analytics. Revenue, order conversion, session duration, and referral metrics are therefore unavailable and are not estimated.</p>
        <details className="growth-definitions"><summary>How active users and product views are defined</summary><p>{analytics.definitions.activeUsers}</p><p>{analytics.definitions.productViews}</p><p>{analytics.definitions.retention}</p><p>{analytics.definitions.transactionValue}</p></details>
      </section>
    </> : <section className="growth-empty growth-error-state"><h2>Analytics unavailable</h2><p>Metrics could not be loaded. Try again after checking the connection.</p><button className="secondary-button" type="button" onClick={() => updateAnalyticsFilters((current) => ({ ...current }))}>Retry</button></section>}

    <section className="growth-section growth-users-section" id="growth-users">
      <div className="growth-section-heading"><div><p className="eyebrow">Access-controlled user management</p><h2>Students</h2><p>Search and manage student accounts. Private messages and credentials are never shown.</p></div><span>{formatNumber(userPagination.total)} matching accounts</span></div>
      <div className="growth-user-filters">
        <label>Search name or exact email<input value={userFilters.search} onChange={(event) => updateUserFilter('search', event.target.value)} placeholder="Search students…" maxLength={100} /></label>
        <label>Account type<select value={userFilters.role} onChange={(event) => updateUserFilter('role', event.target.value)}><option value="student">Students</option><option value="admin">Administrators</option></select></label>
        <label>College<select value={userFilters.college} onChange={(event) => updateUserFilter('college', event.target.value)}><option value="">All colleges</option>{userGrowthSelectOptions.map((item) => { const name = item.name || item.college; return name ? <option value={name} key={name}>{name}</option> : null })}</select></label>
        <label>Sign-in provider<select value={userFilters.provider} onChange={(event) => updateUserFilter('provider', event.target.value)}><option value="">All providers</option><option value="password">Email/password</option><option value="google">Google</option></select></label>
        <label>Verification<select value={userFilters.verified} onChange={(event) => updateUserFilter('verified', event.target.value)}><option value="">All</option><option value="true">Verified</option><option value="false">Unverified</option></select></label>
        <label>Account status<select value={userFilters.status} onChange={(event) => updateUserFilter('status', event.target.value)}><option value="active">Active</option><option value="suspended">Suspended</option><option value="all">All statuses</option></select></label>
        <label>Signup from<input type="date" value={userFilters.from} max={userFilters.to || undefined} onChange={(event) => updateUserFilter('from', event.target.value)} /></label>
        <label>Signup to<input type="date" value={userFilters.to} min={userFilters.from || undefined} max={new Date().toISOString().slice(0, 10)} onChange={(event) => updateUserFilter('to', event.target.value)} /></label>
      </div>
      {userError && <p className="form-error" role="alert">{userError}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {userLoading ? <div className="growth-empty" role="status">Loading accounts…</div> : userRows.length ? <div className="growth-table-wrap"><table className="growth-table growth-user-table"><thead><tr><th>Account</th><th>College</th><th>Provider</th><th>Verified</th><th>Listings</th><th>Joined</th><th>Last tracked activity</th><th>Account action</th></tr></thead><tbody>
        {userRows.map((row) => <tr key={row.id}><td><strong>{row.name}</strong><small>{row.email}</small></td><td>{row.college || '—'}</td><td>{row.signInProviders.join(', ') || 'Unknown'}</td><td>{row.verified ? 'Yes' : 'No'}</td><td>{formatNumber(row.listingCount)}</td><td>{formatDate(row.createdAt)}</td><td>{formatDate(row.lastActiveAt)}</td><td><div className="growth-user-actions">
          {row.role === 'student' && !row.verified && <button className="growth-text-action" type="button" disabled={actionId === row.id} onClick={() => handleAccountAction(row)}>Verify</button>}
          {row.role === 'student' && <button className={`growth-text-action${row.suspended ? '' : ' is-danger'}`} type="button" disabled={actionId === row.id} onClick={() => handleAccountAction({ ...row, verified: true })}>{row.suspended ? 'Restore' : 'Suspend'}</button>}
          {row.role === 'admin' && <span>Protected</span>}
        </div></td></tr>)}
      </tbody></table></div> : <div className="growth-empty">{userError ? 'Unable to load users.' : 'No students match these filters.'}</div>}
      <div className="growth-pagination"><button className="secondary-button" type="button" onClick={() => changeUserPage(Math.max(userPagination.page - 1, 1))} disabled={userLoading || userPagination.page <= 1}>Previous</button><span>Page {userPagination.page} of {Math.max(userPagination.pages, 1)}</span><button className="secondary-button" type="button" onClick={() => changeUserPage(Math.min(userPagination.page + 1, userPagination.pages))} disabled={userLoading || userPagination.page >= userPagination.pages}>Next</button></div>
      <p className="growth-coverage-note">Suspending disables sign-in and invalidates existing sessions. Account state changes are recorded in the admin audit log. Admin accounts cannot be changed here.</p>
    </section>
  </main>
}

export default AdminGrowthDashboard
