import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { campusDiscoveryApi } from '../services/api'

function CampusEvents() {
  const { token } = useAuth()
  const [events, setEvents] = useState([])
  const [category, setCategory] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    campusDiscoveryApi.events({ category, limit: 50 })
      .then((data) => { if (active) setEvents(data.events || []) })
      .catch((requestError) => { if (active) setError(requestError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [category])

  const register = async (event) => {
    setMessage('')
    setError('')
    if (!token) {
      setError('Log in to register for campus events.')
      return
    }
    try {
      await campusDiscoveryApi.registerEvent(token, event._id)
      setMessage(`Registered for ${event.title}.`)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return <section className="resources-page">
    <div className="resources-heading"><div><p className="eyebrow">Happening around campus</p><h1>Upcoming events</h1><p>Discover workshops, festivals, hackathons and more.</p></div></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p className="form-success" role="status">{message}</p>}
    <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{['College Festival','Workshop','Hackathon','Competition','Sports','Seminar','Club Activity','Cultural'].map((item) => <option key={item}>{item}</option>)}</select></label>
    {loading ? <div className="empty-state">Loading events...</div> : events.length ? <div className="resource-grid">{events.map((event) => <article className="resource-card" key={event._id}>{event.bannerUrl && <img src={event.bannerUrl} alt="" style={{width:'100%', maxHeight:180, objectFit:'cover', borderRadius:12}} />}<span className="resource-type">{event.category}</span><h2>{event.title}</h2><p>{event.description}</p><p><strong>Venue:</strong> {event.venue}</p><p>{new Intl.DateTimeFormat('en-IN', { dateStyle:'medium', timeStyle:'short' }).format(new Date(event.startAt))}</p><button className="primary-button" type="button" onClick={() => register(event)}>Register</button></article>)}</div> : <div className="empty-state">No upcoming campus events right now.</div>}
  </section>
}

export default CampusEvents
