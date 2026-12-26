import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { getAuthErrorMessage } from '../lib/api.js';
import { BrandMark } from './BrandMark.jsx';

const INITIAL_FORM = { name: '', email: '', password: '' };

const COPY = {
  login: {
    title: 'Sign in to your centre',
    subtitle: 'Your live cricket dashboard is waiting.',
    submit: 'Enter live centre',
    switchLabel: 'New to Krikbuzz?',
    switchAction: 'Create an account',
  },
  signup: {
    title: 'Create your fan account',
    subtitle: 'Join the conversation around every delivery.',
    submit: 'Create fan account',
    switchLabel: 'Already have an account?',
    switchAction: 'Sign in',
  },
};

function TextField({ label, name, value, onChange, ...props }) {
  return (
    <label>
      {label}
      <input name={name} value={value} onChange={onChange} {...props} />
    </label>
  );
}

function AuthPanel({ mode, form, error, isSubmitting, onChange, onSubmit, onModeChange }) {
  const copy = COPY[mode];
  const isSignup = mode === 'signup';

  return (
    <section className="form-panel">
      <div className="form-card">
        <div className="form-heading">
          <p className="eyebrow">WELCOME TO KRIKBUZZ</p>
          <h2>{copy.title}</h2>
          <p>{copy.subtitle}</p>
        </div>

        <form onSubmit={onSubmit} noValidate>
          {isSignup && (
            <TextField
              label="YOUR NAME"
              name="name"
              value={form.name}
              onChange={onChange}
              placeholder="e.g. Ananya Sharma"
              required
            />
          )}
          <TextField
            label="EMAIL ADDRESS"
            name="email"
            value={form.email}
            onChange={onChange}
            type="email"
            placeholder="you@example.com"
            required
          />
          <TextField
            label="PASSWORD"
            name="password"
            value={form.password}
            onChange={onChange}
            type="password"
            placeholder={isSignup ? 'At least 8 characters' : 'Enter your password'}
            minLength={isSignup ? 8 : undefined}
            required
          />

          {error && <div className="error-banner" role="alert">{error}</div>}
          <button className="primary-button" disabled={isSubmitting} type="submit">
            {isSubmitting ? 'Connecting…' : copy.submit}
            <span>→</span>
          </button>
        </form>

        <p className="switch-copy">
          {copy.switchLabel}{' '}
          <button className="text-button" onClick={onModeChange} type="button">
            {copy.switchAction}
          </button>
        </p>
      </div>
    </section>
  );
}

/** @returns {JSX.Element} */
export function AuthForm() {
  const { login, signup } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState(INITIAL_FORM);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm(currentForm => ({ ...currentForm, [name]: value }));
    if (error) setError('');
  }

  function switchMode() {
    setMode(currentMode => currentMode === 'login' ? 'signup' : 'login');
    setForm(INITIAL_FORM);
    setError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      await (mode === 'login' ? login(form) : signup(form));
      const destination = location.state?.from;
      const pathname = destination?.pathname;
      const nextPath = typeof pathname === 'string' && pathname.startsWith('/') && !pathname.startsWith('//')
        ? `${pathname}${destination.search ?? ''}${destination.hash ?? ''}`
        : '/';
      navigate(nextPath, { replace: true });
    } catch (submissionError) {
      setError(getAuthErrorMessage(submissionError));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="hero-panel">
        <BrandMark />
        <div className="hero-copy">
          <p className="eyebrow">THE MATCH CENTRE FOR EVERY FAN</p>
          <h1>Every ball.<br /><em>One live pulse.</em></h1>
          <p>Follow the score, read the moment, and make every over count.</p>
        </div>
        <div className="hero-score">
          <span className="live-dot" /> LIVE CENTRE <strong>·</strong> T20 CRICKET
        </div>
      </section>
      <AuthPanel
        mode={mode}
        form={form}
        error={error}
        isSubmitting={isSubmitting}
        onChange={handleChange}
        onSubmit={handleSubmit}
        onModeChange={switchMode}
      />
    </main>
  );
}
