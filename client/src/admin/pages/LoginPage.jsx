import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext.jsx';
import { Icon } from '../components/icons.jsx';

export default function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'Sign in | SMMCaptain Admin';
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email.trim(), password);
    } catch (loginError) {
      setError(loginError.message);
      setBusy(false);
    }
  }

  return (
    <div className="admin-login">
      <section className="admin-login-main">
        <div className="login-card">
          <span className="lock-icon"><Icon name="lock" size={22} /></span>
          <h1>Admin sign in</h1>
          <form onSubmit={handleSubmit}>
            <label htmlFor="email">Admin email</label>
            <div className="admin-input">
              <Icon name="mail" size={17} />
              <input id="email" type="email" autoComplete="username" required autoFocus placeholder="you@example.com"
                value={email} onChange={e => setEmail(e.target.value)} />
            </div>
            <label htmlFor="password" className="password-label">Password</label>
            <div className="admin-input">
              <Icon name="lock" size={17} />
              <input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required placeholder="Your password"
                value={password} onChange={e => setPassword(e.target.value)} />
              <button type="button" className="admin-input-toggle" onClick={() => setShowPassword(value => !value)}
                aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={17} />
              </button>
            </div>
            <p className="error" role="alert">{error}</p>
            <button className="button primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <span>→</span></button>
          </form>
        </div>
      </section>
    </div>
  );
}
