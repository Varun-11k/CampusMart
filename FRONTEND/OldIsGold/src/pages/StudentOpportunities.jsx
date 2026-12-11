import { useEffect, useState } from 'react'
import { campusDiscoveryApi } from '../services/api'

function StudentOpportunities() {
  const [opportunities, setOpportunities] = useState([])
  const [category, setCategory] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    campusDiscoveryApi.opportunities({ category, limit: 50 })
      .then((data) => { if (active) setOpportunities(data.opportunities || []) })
      .catch((requestError) => { if (active) setError(requestError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [category])

  return <section className="resources-page">
    <div className="resources-heading"><div><p className="eyebrow">Build what comes next</p><h1>Student opportunities</h1><p>Internships, placements, scholarships, competitions and more.</p></div></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{['Internship','Part-time Job','Scholarship','Hackathon','Freelance','Placement','Competition'].map((item) => <option key={item}>{item}</option>)}</select></label>
    {loading ? <div className="empty-state">Loading opportunities...</div> : opportunities.length ? <div className="resource-grid">{opportunities.map((item) => <article className="resource-card" key={item._id}><span className="resource-type">{item.category}</span><h2>{item.title}</h2><p>{item.description}</p><p><strong>{item.organization}</strong></p>{item.eligibility && <p>{item.eligibility}</p>}<p>Deadline: {new Intl.DateTimeFormat('en-IN', { dateStyle:'medium' }).format(new Date(item.deadline))}</p><a className="primary-button" href={item.applicationUrl} target="_blank" rel="noopener noreferrer" onClick={() => campusDiscoveryApi.opportunity(item._id)}>Apply</a></article>)}</div> : <div className="empty-state">No approved opportunities are open right now.</div>}
  </section>
}

export default StudentOpportunities
