import React from 'react';
import { useNavigate } from 'react-router-dom';
import LandingHero from '../components/landing/LandingHero';

const PREVIEW_COMPANIES = [
  { rank: 1, name: 'Nova Insights', sector: 'Analytics', collaborations: 5, partners: 4, tier: 'Illustrative example' },
  { rank: 2, name: 'Alpha Labs', sector: 'SaaS', collaborations: 3, partners: 3, tier: 'Illustrative example' },
  { rank: 3, name: 'Pulse Commerce', sector: 'E-commerce', collaborations: 2, partners: 2, tier: 'Illustrative example' },
];

const MEMBERSHIP_TIERS = [
  {
    name: 'Starter',
    price: 'Free',
    badge: 'tier-free',
    description: 'Get your profile on the network and start building credibility.',
    features: ['Company profile & collaboration track record', 'Network feed access', '3 metric uploads / month', 'Marketplace browse'],
  },
  {
    name: 'Growth',
    price: '$49 / mo',
    badge: 'tier-growth',
    highlight: true,
    description: 'Full visibility controls, richer metrics, and warm partner introductions.',
    features: ['Unlimited metric uploads', 'Selective sharing controls', 'Collaboration analytics', 'Vendor match recommendations', 'HubSpot & Stripe integrations'],
  },
  {
    name: 'Partner',
    price: '$149 / mo',
    badge: 'tier-partner',
    description: 'Featured placement, deal tracking, and full analytics for serious operators.',
    features: ['Clearly labeled sponsored placement', 'Deal & intro tracking', 'Advanced network analytics', 'Custom cohort access', 'Dedicated network manager'],
  },
];

function LandingPage({ heroStats, previewFeedItems }) {
  const navigate = useNavigate();

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <LandingHero
        heroStats={heroStats}
        onSignupClick={() => navigate('/signup')}
        onSigninClick={() => navigate('/login')}
      />

      <main id="main-content">

      {/* Profile card preview — community forward */}
      <section className="panel" aria-label="Ranked company profiles">
        <div className="section-header">
          <div>
            <p className="eyebrow">Network rankings</p>
            <h2 className="section-title">See what a collaboration track record looks like</h2>
          </div>
          <span className="section-meta">Illustrative examples, not live rankings</span>
        </div>
        <div className="lp-company-grid">
          {PREVIEW_COMPANIES.map((c) => (
            <article key={c.rank} className="lp-company-card">
              <div className="lp-card-top">
                <span className="lp-rank">#{c.rank}</span>
                <span className={`lp-tier-badge ${c.badge || ''}`}>{c.tier}</span>
              </div>
              <h3 className="lp-company-name">{c.name}</h3>
              <p className="lp-sector">{c.sector}</p>
              <div className="lp-metrics-row">
                <div className="lp-metric">
                  <span className="lp-metric-value">{c.collaborations}</span>
                  <span className="lp-metric-label">Confirmed collaborations</span>
                </div>
                <div className="lp-metric">
                  <span className="lp-metric-value">{c.partners}</span>
                  <span className="lp-metric-label">Distinct partners</span>
                </div>
                <div className="lp-metric">
                  <span className="lp-metric-value">✓</span>
                  <span className="lp-metric-label">Partner-confirmed</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Live network feed */}
      <section className="panel preview-shell" aria-label="Network activity">
        <div className="preview-snapshot">
          <p className="eyebrow">Live activity</p>
          <h2 className="section-title">What the network is doing right now</h2>
          <p>Members share milestones, open meetings, and selective metrics in real time. You control what you see and who sees you.</p>
        </div>
        <div className="preview-feed">
          {previewFeedItems.map((item) => (
            <article key={item.id} className="mini-feed-item">
              <div>
                <strong>{item.author}</strong>
                <p>{item.detail}</p>
              </div>
              <span>{item.time}</span>
            </article>
          ))}
        </div>
      </section>

      {/* Vision narrative */}
      <section className="panel narrative-grid" aria-label="Why PulseBoard">
        <article className="narrative-card">
          <p className="eyebrow">The problem</p>
          <h3>Most business networks reward noise, not a track record.</h3>
          <p>
            Founders and operators are forced to choose between oversharing publicly or staying invisible.
            PulseBoard keeps high-signal collaboration private until trust is established.
          </p>
        </article>
        <article className="narrative-card">
          <p className="eyebrow">The shift</p>
          <h3>Partner-confirmed work turns reputation into a compounding advantage.</h3>
          <p>
            Record projects, referrals, and partnerships, ask the other company to confirm, and earn a reputation
            based on real collaboration — not follower count or paid ranking.
          </p>
        </article>
      </section>

      {/* Proof strip */}
      <section className="panel proof-strip" aria-label="Network trust indicators">
        <div className="proof-item">
          <strong>70</strong>
          <span>Maximum reputation points from distinct confirmed partners</span>
        </div>
        <div className="proof-item">
          <strong>30</strong>
          <span>Maximum points from partner ratings</span>
        </div>
        <div className="proof-item">
          <strong>0</strong>
          <span>Reputation points for paid placement</span>
        </div>
      </section>

      {/* Membership tiers */}
      <section className="panel" aria-label="Membership plans">
        <div className="section-header">
          <div>
            <p className="eyebrow">Membership</p>
            <h2 className="section-title">Choose how you show up</h2>
          </div>
          <span className="section-meta">Upgrade or downgrade at any time</span>
        </div>
        <div className="membership-grid">
          {MEMBERSHIP_TIERS.map((tier) => (
            <article key={tier.name} className={`membership-card${tier.highlight ? ' membership-card-highlight' : ''}`}>
              <div className="membership-card-top">
                <span className={`membership-badge ${tier.badge}`}>{tier.name}</span>
                <strong className="membership-price">{tier.price}</strong>
              </div>
              <p className="membership-desc">{tier.description}</p>
              <ul className="membership-features">
                {tier.features.map((f) => (
                  <li key={f}><span className="feature-check" aria-hidden="true">✓</span>{f}</li>
                ))}
              </ul>
              <button
                type="button"
                className={tier.highlight ? 'cta-primary membership-cta' : 'cta-ghost membership-cta'}
                onClick={() => navigate('/signup')}
              >
                Get started
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="panel steps-grid" aria-label="How PulseBoard works">
        <article className="step-card">
          <span className="step-index">01</span>
          <h3>Build your profile</h3>
          <p>Add company context, growth priorities, and optional benchmark metrics to establish your presence.</p>
        </article>
        <article className="step-card">
          <span className="step-index">02</span>
          <h3>Control your visibility</h3>
          <p>Decide exactly when your performance data is visible to peers, vendors, and the wider network.</p>
        </article>
        <article className="step-card">
          <span className="step-index">03</span>
          <h3>Unlock partnerships</h3>
          <p>Get matched with execution partners and advisors based on confirmed collaboration history, not cold outreach.</p>
        </article>
      </section>

      {/* Final CTA */}
      <section className="panel final-cta" aria-label="Call to action">
        <div>
          <p className="eyebrow">Ready to join?</p>
          <h3>Build your trusted profile and access the private growth network.</h3>
          <p>Start free. Upgrade your visibility and partner access as your profile matures.</p>
        </div>
        <div className="hero-actions">
          <button type="button" className="cta-primary" onClick={() => navigate('/signup')}>Join the network</button>
          <button type="button" className="cta-ghost" onClick={() => navigate('/login')}>Sign in</button>
        </div>
      </section>
      </main>
    </div>
  );
}

export default LandingPage;
