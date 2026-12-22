import { BrandMark } from './BrandMark.jsx';

const UPCOMING_FEATURES = [
  { number: '01', title: 'Live scoreboard', description: 'Real-time scores, overs and ball-by-ball commentary.', phase: 'PHASE 2' },
  { number: '02', title: 'Fan predictions', description: 'Call the over, climb the leaderboard and share the moment.', phase: 'PHASE 4' },
  { number: '03', title: 'Match chat', description: 'Talk cricket with a moderated live fan community.', phase: 'PHASE 5' },
];

function FeatureCard({ number, title, description, phase }) {
  return (
    <article>
      <span className="card-icon">{number}</span>
      <h3>{title}</h3>
      <p>{description}</p>
      <b>{phase}</b>
    </article>
  );
}

function AccountDetail({ label, value }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

/** @param {{ user: object, onSignOut: () => void }} props @returns {JSX.Element} */
export function Dashboard({ user, onSignOut }) {
  const firstName = user.name.split(' ')[0];

  return (
    <main className="dashboard">
      <header className="topbar">
        <BrandMark />
        <div className="top-actions">
          <button className="signout" onClick={onSignOut} type="button">Sign out</button>
        </div>
      </header>
      <section className="dashboard-content">
        <div className="welcome">
          <p className="eyebrow">YOUR LIVE CENTRE</p>
          <h1>Good to have you, {firstName}.</h1>
          <p>Phase 1 auth is ready. The live match feed, scorecard and fan tools are coming next.</p>
        </div>
        <div className="coming-grid">
          {UPCOMING_FEATURES.map(feature => <FeatureCard key={feature.number} {...feature} />)}
        </div>
        <div className="account-strip">
          <AccountDetail label="ACCOUNT STATUS" value="Authenticated" />
          <AccountDetail label="EMAIL" value={user.email} />
        </div>
      </section>
    </main>
  );
}
