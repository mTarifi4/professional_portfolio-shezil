import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Route, Switch, Router as WouterRouter, useLocation } from 'wouter';
import {
  Activity, Bell, BookHeart, CalendarDays, CircleHelp,
  Download, Droplets, Heart, Home, Leaf, MessageCircle,
  Mic, Plus, Printer, Search, Settings as SettingsIcon, ShieldAlert, Sparkles,
  Utensils, Wind, X,
} from 'lucide-react';
import { VoiceAssistant } from './VoiceAssistant';
import { PwaInstallCard } from './components/PwaInstallCard';
import { getScriptedCompanionReply, type InterfaceLanguage } from './lib/companion';
import {
  disableBackgroundReminders,
  enableBackgroundReminders,
  loadBackgroundReminders,
  syncBackgroundReminders,
  type ReminderKind,
} from './lib/reminder-notifications';
import './index.css';

type LogType = 'glucose' | 'meal' | 'insulin' | 'ketone' | 'activity' | 'mood';
type Log = { id: string; type: LogType; timestamp: string; value: string; unit: string; notes: string; tag: string };
type CBTRecord = { id: string; trigger: string; thought: string; emotion: string; intensity: number; distortion: string; evidenceFor: string; evidenceAgainst: string; alternative: string; reRatedIntensity: number; createdAt: string };
type Reminder = { id: string; title: string; time?: string; scheduledAt?: string; lastSentAt?: string | null; kind?: ReminderKind; enabled: boolean };
type Settings = { language: InterfaceLanguage; targetLow: number; targetHigh: number; postMealTarget: number; icrByMeal: { breakfast: number; lunch: number; dinner: number }; isf: number; voiceEnabled: boolean; wakeEnabled: boolean; speechSpeed: number; notifications: boolean };
type ChatMessage = { role: 'user' | 'companion'; text: string };
type Store = { logs: Log[]; journal: CBTRecord[]; reminders: Reminder[]; settings: Settings };

const KEYS = { logs: 'shezil.logs.v1', journal: 'shezil.journal.v1', reminders: 'shezil.reminders.v1', settings: 'shezil.settings.v1' };
const defaultSettings: Settings = { language: 'en', targetLow: 70, targetHigh: 180, postMealTarget: 180, icrByMeal: { breakfast: 12, lunch: 14, dinner: 13 }, isf: 50, voiceEnabled: false, wakeEnabled: false, speechSpeed: 1, notifications: false };
const starterReminders: Reminder[] = [
  { id: 'r1', title: 'Morning check-in', kind: 'custom', time: '08:00', enabled: true },
  { id: 'r2', title: 'Pause for lunch', kind: 'custom', time: '12:30', enabled: true },
  { id: 'r3', title: 'Evening reflection', kind: 'custom', time: '20:30', enabled: false },
];
const toDateTimeLocal = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const hoursBack = (n: number) => new Date(Date.now() - n * 3600000).toISOString();
const demoLogs: Log[] = [
  { id: 'l1', type: 'glucose', timestamp: hoursBack(0.3), value: '124', unit: 'mg/dL', notes: 'Steady trend', tag: 'in range' },
  { id: 'l2', type: 'meal', timestamp: hoursBack(1.8), value: 'Avocado toast', unit: '', notes: 'Sourdough, egg, avocado', tag: 'lunch' },
  { id: 'l3', type: 'glucose', timestamp: hoursBack(2), value: '148', unit: 'mg/dL', notes: 'After lunch', tag: 'in range' },
  { id: 'l4', type: 'insulin', timestamp: hoursBack(2.1), value: 'As entered: 3 units', unit: '', notes: 'User-entered record; not a recommendation', tag: 'rapid-acting' },
  { id: 'l5', type: 'mood', timestamp: hoursBack(4.2), value: 'A little overwhelmed', unit: '', notes: 'Taking things one step at a time', tag: 'okay' },
  { id: 'l6', type: 'activity', timestamp: hoursBack(6), value: 'Walk', unit: '24 min', notes: 'Easy pace', tag: 'movement' },
  { id: 'l7', type: 'glucose', timestamp: hoursBack(7), value: '102', unit: 'mg/dL', notes: 'Before breakfast', tag: 'in range' },
  { id: 'l8', type: 'meal', timestamp: hoursBack(7.3), value: 'Yogurt & berries', unit: '', notes: 'Breakfast', tag: 'breakfast' },
  { id: 'l9', type: 'glucose', timestamp: hoursBack(16), value: '176', unit: 'mg/dL', notes: 'Evening check', tag: 'in range' },
  { id: 'l10', type: 'ketone', timestamp: hoursBack(24), value: '0.1', unit: 'mmol/L', notes: 'Demo reading', tag: 'blood' },
  { id: 'l11', type: 'glucose', timestamp: hoursBack(27), value: '198', unit: 'mg/dL', notes: 'After dinner', tag: 'above range' },
  { id: 'l12', type: 'glucose', timestamp: hoursBack(31), value: '86', unit: 'mg/dL', notes: 'Morning', tag: 'in range' },
  { id: 'l13', type: 'glucose', timestamp: hoursBack(38), value: '134', unit: 'mg/dL', notes: 'Afternoon', tag: 'in range' },
  { id: 'l14', type: 'glucose', timestamp: hoursBack(49), value: '166', unit: 'mg/dL', notes: 'Before meal', tag: 'in range' },
  { id: 'l15', type: 'glucose', timestamp: hoursBack(61), value: '108', unit: 'mg/dL', notes: 'Morning', tag: 'in range' },
];
const seed = <T,>(key: string, fallback: T): T => {
  try { const saved = localStorage.getItem(key); return saved ? JSON.parse(saved) as T : fallback; } catch { return fallback; }
};
const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const icons: Record<string, ReactNode> = {
  '/': <Home size={18} />, '/logbook': <Activity size={18} />, '/journal': <BookHeart size={18} />,
  '/planner': <CalendarDays size={18} />, '/settings': <SettingsIcon size={18} />,
};
const routeNames = { '/': 'Today', '/logbook': 'Logbook', '/journal': 'Journal', '/planner': 'Planner', '/settings': 'Settings' };
const arNames: Record<string, string> = { '/': 'اليوم', '/logbook': 'السجل', '/journal': 'اليوميات', '/planner': 'المخطط', '/settings': 'الإعدادات' };
const niceDate = (s: string) => new Date(s).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const typeLabels: Record<LogType, string> = { glucose: 'Glucose', meal: 'Meal', insulin: 'Insulin · as entered', ketone: 'Ketone', activity: 'Activity', mood: 'Mood' };

function App() {
  const [logs, setLogs] = useState<Log[]>(() => seed(KEYS.logs, demoLogs));
  const [journal, setJournal] = useState<CBTRecord[]>(() => seed(KEYS.journal, []));
  const [reminders, setReminders] = useState<Reminder[]>(() => seed(KEYS.reminders, starterReminders));
  const [settings, setSettings] = useState<Settings>(() => seed(KEYS.settings, defaultSettings));
  const [location, setLocation] = useLocation();
  const [toast, setToast] = useState('');
  const [modal, setModal] = useState<LogType | 'bolus' | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([
    { role: 'companion', text: getScriptedCompanionReply(settings.language, 0) },
  ]);
  const [chatText, setChatText] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const isArabic = settings.language === 'ar';
  const notify = (message: string) => setToast(message);
  useEffect(() => { localStorage.setItem(KEYS.logs, JSON.stringify(logs)); }, [logs]);
  useEffect(() => { localStorage.setItem(KEYS.journal, JSON.stringify(journal)); }, [journal]);
  useEffect(() => { localStorage.setItem(KEYS.reminders, JSON.stringify(reminders)); }, [reminders]);
  useEffect(() => { localStorage.setItem(KEYS.settings, JSON.stringify(settings)); }, [settings]);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(''), 2600); return () => window.clearTimeout(timer); }, [toast]);
  useEffect(() => {
    if (!settings.notifications) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const remote = await loadBackgroundReminders();
          if (cancelled) return;
          const remoteById = new Map(remote.reminders.map((reminder) => [reminder.id, reminder]));
          const reconciled = reminders.map((reminder) => {
            const serverReminder = remoteById.get(reminder.id);
            return serverReminder?.scheduledAt
              && !serverReminder.enabled
              && Date.parse(serverReminder.scheduledAt) <= Date.now()
              ? { ...reminder, enabled: false, lastSentAt: serverReminder.lastSentAt }
              : reminder;
          });
          const synced = await syncBackgroundReminders(reconciled);
          if (cancelled) return;
          const sentById = new Map(synced.map((reminder) => [reminder.id, reminder]));
          setReminders((current) => {
            let changed = false;
            const next = current.map((reminder) => {
              const serverReminder = sentById.get(reminder.id);
              if (serverReminder?.scheduledAt
                && !serverReminder.enabled
                && Date.parse(serverReminder.scheduledAt) <= Date.now()
                && reminder.enabled) {
                changed = true;
                return { ...reminder, enabled: false, lastSentAt: serverReminder.lastSentAt };
              }
              return reminder;
            });
            return changed ? next : current;
          });
        } catch (error) {
          if (!cancelled && error instanceof Error && error.message.includes('no active push subscription')) {
            setSettings((old) => ({ ...old, notifications: false }));
            void navigator.serviceWorker?.ready
              .then((registration) => registration.pushManager.getSubscription())
              .then((subscription) => subscription?.unsubscribe())
              .catch(() => undefined);
            notify('The browser push subscription expired. Enable Reminders again to renew it.');
          } else if (!cancelled) {
            notify(error instanceof Error ? error.message : 'Could not sync background reminders.');
          }
        }
      })();
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [settings.notifications, reminders]);
  const sortedLogs = useMemo(() => [...logs].sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp)), [logs]);
  const glucoseLogs = useMemo(() => logs.filter((log) => log.type === 'glucose').map((log) => Number(log.value)).filter(Number.isFinite), [logs]);
  const average = glucoseLogs.length ? Math.round(glucoseLogs.reduce((a, b) => a + b, 0) / glucoseLogs.length) : 0;
  const tir = glucoseLogs.length ? Math.round(glucoseLogs.filter((value) => value >= settings.targetLow && value <= settings.targetHigh).length / glucoseLogs.length * 100) : 0;
  const estimatedA1c = average ? ((average + 46.7) / 28.7).toFixed(1) : '—';
  const currentGlucose = sortedLogs.find((log) => log.type === 'glucose')?.value ?? '124';
  const rangeFlag = Number(currentGlucose) < settings.targetLow ? 'below' : Number(currentGlucose) > settings.targetHigh ? 'above' : 'in range';
  const updateSetting = <K extends keyof Settings>(key: K, value: Settings[K]) => setSettings((old) => ({ ...old, [key]: value }));
  const saveLog = (data: Omit<Log, 'id' | 'timestamp'> & { timestamp?: string }) => {
    const timestamp = data.timestamp ?? new Date().toISOString();
    setLogs((old) => [{ ...data, id: makeId(), timestamp }, ...old]);
    if (data.type === 'meal' && !data.timestamp) {
      const scheduledAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
      setReminders((old) => [...old, {
        id: makeId(),
        title: 'Post-meal glucose re-check',
        kind: 'post-meal',
        scheduledAt: scheduledAt.toISOString(),
        enabled: true,
      }]);
    }
    setModal(null); notify('Saved on this device.');
  };
  const removeLog = (id: string) => { setLogs((old) => old.filter((log) => log.id !== id)); notify('Entry removed.'); };
  const resetDemo = async () => {
    if (!window.confirm('Reset this local demo to its original sample data? Your current local edits will be removed.')) return;
    if (settings.notifications) {
      try {
        await disableBackgroundReminders();
      } catch {
        notify('Could not remove the background notification subscription. Reset was cancelled.');
        return;
      }
    }
    setLogs(demoLogs); setJournal([]); setReminders(starterReminders); setSettings(defaultSettings);
    notify('Demo reset on this device.');
  };
  const exportCsv = () => {
    const headers = ['id', 'type', 'timestamp', 'value', 'unit', 'notes', 'tag'];
    const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const csv = [headers.join(','), ...sortedLogs.map((row) => headers.map((key) => quote(String(row[key as keyof Log] ?? ''))).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'shezil-logbook.csv'; anchor.click(); URL.revokeObjectURL(url);
    notify('CSV exported from this browser.');
  };
  const sendChat = (event: FormEvent) => {
    event.preventDefault(); const text = chatText.trim(); if (!text) return;
    const response = getScriptedCompanionReply(settings.language, chat.filter((item) => item.role === 'user').length + 1);
    setChat((old) => [...old, { role: 'user', text }, { role: 'companion', text: response }]); setChatText('');
  };
  const path = location.startsWith('/logbook') ? '/logbook' : location.startsWith('/journal') ? '/journal' : location.startsWith('/planner') ? '/planner' : location.startsWith('/settings') ? '/settings' : '/';
  const pageTitle = isArabic ? arNames[path] : routeNames[path];
  return (
    <div className={`app-shell ${isArabic ? 'rtl' : ''}`} lang={isArabic ? 'ar' : 'en'} dir={isArabic ? 'rtl' : 'ltr'}>
      <div className="layout">
        <aside className="sidebar" aria-label="Main navigation">
          <div className="brand"><span className="brand-mark"><Heart size={19} /></span><span className="brand-name">shezil</span></div>
          <nav className="nav-list">
            {Object.entries(routeNames).map(([href, label]) => <Link key={href} href={href} className={`nav-link ${path === href ? 'active' : ''}`} data-testid={`link-nav-${href === '/' ? 'home' : href.slice(1)}`}><span className="nav-icon">{icons[href]}</span><span className="nav-label">{isArabic ? arNames[href] : label}</span></Link>)}
          </nav>
          <div className="sidebar-note"><strong>A softer space to check in.</strong><br />Your entries stay in this browser. This demo is not a medical device or care service.</div>
          <div className="side-bottom"><span>LOCAL PREVIEW</span><span>v1.0</span></div>
        </aside>
        <main className="main">
          <header className="topbar">
            <div><div className="eyebrow">YOUR PERSONAL COMPANION</div><h1 className="page-title">{pageTitle}</h1></div>
            <div className="top-actions"><span className="date-chip">{new Date().toLocaleDateString(isArabic ? 'ar' : 'en', { weekday: 'short', month: 'short', day: 'numeric' })}</span><span className="avatar-chip" aria-label="Your space">S</span></div>
          </header>
          <Switch>
            <Route path="/"><Dashboard currentGlucose={currentGlucose} rangeFlag={rangeFlag} average={average} tir={tir} a1c={estimatedA1c} logs={sortedLogs} targetLow={settings.targetLow} targetHigh={settings.targetHigh} onQuick={setModal} chat={chat} chatText={chatText} setChatText={setChatText} sendChat={sendChat} /></Route>
            <Route path="/logbook"><Logbook logs={sortedLogs} filter={filter} setFilter={setFilter} query={query} setQuery={setQuery} onAdd={setModal} onDelete={removeLog} onExport={exportCsv} /></Route>
            <Route path="/journal"><Journal journal={journal} setJournal={setJournal} notify={notify} /></Route>
            <Route path="/planner"><Planner reminders={reminders} setReminders={setReminders} notify={notify} notificationsEnabled={settings.notifications} /></Route>
            <Route path="/settings"><SettingsPage settings={settings} updateSetting={updateSetting} onReset={resetDemo} logs={logs} journal={journal} reminders={reminders} notify={notify} /></Route>
            <Route><NotFound navigate={() => setLocation('/')} /></Route>
          </Switch>
        </main>
        <nav className="bottom-nav" aria-label="Mobile navigation">
          {Object.entries(routeNames).map(([href, label]) => <Link key={href} href={href} className={`bottom-link ${path === href ? 'active' : ''}`} data-testid={`mobile-nav-${href === '/' ? 'home' : href.slice(1)}`}><span>{icons[href]}</span><span>{isArabic ? arNames[href] : label}</span></Link>)}
        </nav>
      </div>
      <VoiceAssistant language={settings.language} voiceEnabled={settings.voiceEnabled} speechSpeed={settings.speechSpeed} wakeEnabled={settings.wakeEnabled} onSaveLog={saveLog} notify={notify} />
      {modal && <LogModal type={modal} onClose={() => setModal(null)} onSave={saveLog} />}
      {toast && <div className="toast" role="status" data-testid="status-toast">{toast}</div>}
    </div>
  );
}

function Dashboard({ currentGlucose, rangeFlag, average, tir, a1c, logs, targetLow, targetHigh, onQuick, chat, chatText, setChatText, sendChat }: {
  currentGlucose: string; rangeFlag: string; average: number; tir: number; a1c: string; logs: Log[]; targetLow: number; targetHigh: number; onQuick: (type: LogType | 'bolus') => void; chat: ChatMessage[]; chatText: string; setChatText: (text: string) => void; sendChat: (event: FormEvent) => void;
}) {
  const recentGlucose = logs.filter((log) => log.type === 'glucose').slice(0, 8).reverse();
  const chartValues = recentGlucose.length ? recentGlucose.map((log) => Number(log.value)) : [115, 138, 127, 158, 121, 145];
  const min = Math.min(50, ...chartValues); const max = Math.max(220, ...chartValues); const width = 640; const height = 140;
  const points = chartValues.map((value, i) => `${30 + i * (580 / Math.max(1, chartValues.length - 1))},${height - 15 - ((value - min) / (max - min || 1)) * 110}`).join(' ');
  const yFor = (value: number) => height - 15 - ((value - min) / (max - min || 1)) * 110;
  const current = Number(currentGlucose);
  return <div className="dashboard-grid">
    <section className="hero-panel glass">
      <div className="hero-copy"><div className="eyebrow">A CHECK-IN, NOT A SCORECARD</div><h2>One moment at a time.</h2><p>Your demo snapshot is ready. Notice how you feel, too.</p></div>
      <div className="glucose-readout"><span className="status-dot" style={{ background: rangeFlag === 'in range' ? '#70c89a' : '#ff8b94' }} /><div><div style={{ display: 'flex', alignItems: 'baseline', gap: 7 }}><span className="glucose-num" data-testid="text-glucose-current">{currentGlucose}</span><span className="glucose-unit">mg/dL</span></div><span className="glucose-unit">{rangeFlag} · demo reading</span></div><Activity size={19} color="#a56a80" /></div>
    </section>
    {rangeFlag !== 'in range' && <div className="notice warn" style={{ gridColumn: '1/-1' }}><ShieldAlert size={18} /><span>This demo reading is outside your saved target. Follow your personal care plan. For severe symptoms or an emergency, contact local emergency services.</span></div>}
    <section className="page-stack">
      <div>
        <div className="section-heading"><h2>Today at a glance</h2><span className="eyebrow">MOCK LOGS</span></div>
        <div className="stat-row">
          <article className="stat-tile glass"><div className="stat-label"><Activity size={14} /> Average glucose</div><div className="stat-value">{average || '—'} <small style={{ fontSize: 11, fontWeight: 500 }}>mg/dL</small></div><div className="stat-caption">From demo log entries</div></article>
          <article className="stat-tile glass"><div className="stat-label"><Leaf size={14} /> Time in range</div><div className="stat-value">{tir}<small style={{ fontSize: 13 }}>%</small></div><div className="stat-caption">Saved range {targetLow}–{targetHigh}</div></article>
          <article className="stat-tile glass"><div className="stat-label"><Sparkles size={14} /> Est. A1C</div><div className="stat-value">{a1c}<small style={{ fontSize: 12 }}>%</small></div><div className="stat-caption">Rough estimate from mock average</div></article>
        </div>
      </div>
      <section className="card glass trend-card">
        <div className="section-heading"><h2>Glucose trend</h2><div className="legend"><span><i /> Glucose</span><span>— target band</span></div></div>
        <div className="chart-wrap" role="img" aria-label="Demo glucose trend chart with target band">
          <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
            <rect x="22" y={yFor(targetHigh)} width="596" height={Math.max(3, yFor(targetLow) - yFor(targetHigh))} rx="8" fill="#a8e6cf" opacity=".24" />
            {[0, 1, 2, 3].map((i) => <line key={i} x1="22" x2="618" y1={20 + i * 34} y2={20 + i * 34} stroke="#f1e2e7" strokeDasharray="4 5" />)}
            <polyline points={points} fill="none" stroke="#ff8b94" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            {points.split(' ').map((p, i) => { const [x, y] = p.split(','); return <circle key={i} cx={x} cy={y} r="4.5" fill="#fff" stroke="#ff8b94" strokeWidth="2.5" />; })}
          </svg>
        </div>
        <div className="chart-labels"><span>2 days ago</span><span>Yesterday</span><span>Today</span></div>
      </section>
      <section className="card glass">
        <div className="section-heading"><h2>Quick log</h2><span className="eyebrow">ADD A MOMENT</span></div>
        <div className="quick-actions">
          <QuickButton label="Glucose" icon={<Droplets size={17} />} onClick={() => onQuick('glucose')} />
          <QuickButton label="Meal" icon={<Utensils size={17} />} onClick={() => onQuick('meal')} />
          <QuickButton label="Mood" icon={<Heart size={17} />} onClick={() => onQuick('mood')} />
          <QuickButton label="More" icon={<Plus size={17} />} onClick={() => onQuick('activity')} />
        </div>
      </section>
    </section>
    <section className="page-stack">
      <section className="card glass chat-card">
        <div className="chat-top"><div className="chat-avatar"><MessageCircle size={17} /></div><div><h2 className="card-title">A little check-in</h2><div className="chat-sub">Scripted demo replies · not a clinician</div></div></div>
        <div className="chat-messages" aria-live="polite">{chat.map((message, index) => <div key={`${index}-${message.role}`} className={`bubble ${message.role === 'user' ? 'user' : ''}`}>{message.text}</div>)}</div>
        <form className="chat-form" onSubmit={sendChat}><label className="sr-only" htmlFor="chat-message">Write a check-in</label><input id="chat-message" value={chatText} onChange={(event) => setChatText(event.target.value)} placeholder="What’s on your mind?" /><button className="send-btn" type="submit" data-testid="button-send-chat">Send</button></form>
      </section>
      <section className="card glass">
        <div className="section-heading"><h2>Approximate IOB</h2><span className="eyebrow">DEMO VISUAL</span></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 15 }}>
          <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'conic-gradient(#d8bfd8 0 36%,#f6eaf0 36% 100%)', display: 'grid', placeItems: 'center', flexShrink: 0 }}><div style={{ width: 60, height: 60, background: '#fffafd', borderRadius: '50%', display: 'grid', placeItems: 'center', font: '800 15px var(--app-font-serif)', color: '#80627b' }}>~0.8</div></div>
          <div style={{ fontSize: 11, color: '#927e86', lineHeight: 1.6 }}>A fictional, approximate visualization only. Not an instruction, not connected to a device, and not for dosing decisions.</div>
        </div>
        <button className="secondary-btn" style={{ marginTop: 13, width: '100%' }} onClick={() => onQuick('bolus')} data-testid="button-open-simulator">Open testing simulator</button>
      </section>
      <section className="notice info"><CircleHelp size={18} /><span>This is a local-only demo, not medical advice. Follow your personal care plan; seek emergency help for severe symptoms.</span></section>
    </section>
  </div>;
}
function QuickButton({ label, icon, onClick }: { label: string; icon: ReactNode; onClick: () => void }) {
  return <button className="quick-btn" onClick={onClick} data-testid={`button-quick-${label.toLowerCase()}`}><span className="quick-icon">{icon}</span>{label}</button>;
}

function Logbook({ logs, filter, setFilter, query, setQuery, onAdd, onDelete, onExport }: {
  logs: Log[]; filter: string; setFilter: (value: string) => void; query: string; setQuery: (value: string) => void;
  onAdd: (type: LogType | 'bolus') => void; onDelete: (id: string) => void; onExport: () => void;
}) {
  const filtered = logs.filter((log) => (filter === 'all' || log.type === filter) && `${log.value} ${log.notes} ${log.tag}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="page-stack">
    <p className="page-intro">A chronological view of your entries. Search or filter to find a moment; insulin is recorded only as entered.</p>
    <section className="card glass">
      <div className="section-heading"><h2>Entries <span style={{ color: '#ad8f99', fontSize: 12, fontWeight: 500 }}>({filtered.length})</span></h2><div className="toolbar"><button className="secondary-btn" onClick={onExport} data-testid="button-export-csv"><Download size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />CSV</button><button className="secondary-btn" onClick={() => window.print()} data-testid="button-print-logbook"><Printer size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />Print</button><button className="primary-btn" onClick={() => onAdd('glucose')} data-testid="button-add-log"><Plus size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />Add entry</button></div></div>
      <div className="toolbar" style={{ marginBottom: 15 }}>
        <label style={{ position: 'relative', flex: '1 1 190px' }}><Search size={15} style={{ position: 'absolute', top: 12, left: 12, color: '#a58d96' }} /><input className="field" style={{ width: '100%', paddingLeft: 35 }} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search notes or values" aria-label="Search logbook" data-testid="input-search-logbook" /></label>
        <select className="select-field" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter by type" data-testid="select-log-filter"><option value="all">All entries</option>{Object.entries(typeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}</select>
      </div>
      <div className="table-wrap">
        <table className="log-table"><thead><tr><th>Entry</th><th>When</th><th>Value</th><th>Details</th><th aria-label="Actions" /></tr></thead>
          <tbody>{filtered.map((log) => <tr key={log.id} data-testid={`row-log-${log.id}`}><td><span className="type-pill">{typeLabels[log.type]}</span></td><td>{niceDate(log.timestamp)}</td><td className="log-value">{log.value}{log.unit && <span style={{ color: '#a28d95', fontWeight: 500 }}> {log.unit}</span>}</td><td>{log.notes || log.tag}</td><td className="row-actions"><button onClick={() => onDelete(log.id)} aria-label={`Delete ${typeLabels[log.type]} entry`} data-testid={`button-delete-log-${log.id}`}>Remove</button></td></tr>)}</tbody>
        </table>
        {!filtered.length && <div className="empty-state"><Activity size={22} style={{ marginBottom: 8, color: '#bd8a9a' }} /><div>No entries match that search.</div><span>Try another filter or add a new log.</span></div>}
      </div>
      <div style={{ color: '#a28c95', fontSize: 10, marginTop: 12 }}>Only stored in this browser. “Insulin · as entered” is a personal record, not a dose suggestion.</div>
    </section>
  </div>;
}

function LogModal({ type, onClose, onSave }: { type: LogType | 'bolus'; onClose: () => void; onSave: (data: Omit<Log, 'id' | 'timestamp'> & { timestamp?: string }) => void }) {
  const [selected, setSelected] = useState<LogType>(type === 'bolus' ? 'glucose' : type);
  const [value, setValue] = useState(type === 'bolus' ? '35' : '');
  const [unit, setUnit] = useState(type === 'bolus' ? 'g carbs' : selected === 'glucose' ? 'mg/dL' : '');
  const [notes, setNotes] = useState('');
  const [tag, setTag] = useState('');
  const [carbs, setCarbs] = useState('45');
  const [ratio, setRatio] = useState('12');
  const [simGlucose, setSimGlucose] = useState('145');
  const [target, setTarget] = useState('110');
  const [factor, setFactor] = useState('50');
  const [simResult, setSimResult] = useState<number | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (type === 'bolus') return;
    const cleaned = value.trim(); if (!cleaned) return;
    onSave({ type: selected, value: cleaned, unit: selected === 'glucose' && !unit ? 'mg/dL' : unit, notes: notes.trim(), tag: tag.trim() });
  };
  const changeType = (next: LogType) => { setSelected(next); setUnit(next === 'glucose' ? 'mg/dL' : next === 'ketone' ? 'mmol/L' : next === 'activity' ? 'min' : ''); };
  const runSimulation = () => {
    const carbMath = Number(carbs) / Math.max(1, Number(ratio));
    const correctionMath = Math.max(0, (Number(simGlucose) - Number(target)) / Math.max(1, Number(factor)));
    setSimResult(Math.round((carbMath + correctionMath) * 10) / 10);
  };
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal glass" role="dialog" aria-modal="true" aria-labelledby="log-modal-title">
      <div className="modal-head"><h2 id="log-modal-title">{type === 'bolus' ? 'Testing simulator' : 'Add a log entry'}</h2><button className="icon-button" onClick={onClose} aria-label="Close dialog" data-testid="button-close-modal"><X size={17} /></button></div>
      {type === 'bolus' ? <div className="page-stack">
        <div className="simulation"><div className="simulation-label">Simulation only · not a recommendation</div><p style={{ color: '#826b75', fontSize: 12, lineHeight: 1.6 }}>For interface testing with fictional demo inputs. Not for administering insulin. Always follow your clinician’s prescribed plan. This does not account for active insulin, activity, or other personal factors.</p>
          <div className="form-grid">
            <div className="form-group"><label htmlFor="sim-carbs">Demo carbs (g)</label><input id="sim-carbs" className="field" type="number" value={carbs} onChange={(event) => setCarbs(event.target.value)} /></div>
            <div className="form-group"><label htmlFor="sim-ratio">Demo ratio (g/unit)</label><input id="sim-ratio" className="field" type="number" value={ratio} onChange={(event) => setRatio(event.target.value)} /></div>
            <div className="form-group"><label htmlFor="sim-current">Demo glucose (mg/dL)</label><input id="sim-current" className="field" type="number" value={simGlucose} onChange={(event) => setSimGlucose(event.target.value)} /></div>
            <div className="form-group"><label htmlFor="sim-target">Demo target (mg/dL)</label><input id="sim-target" className="field" type="number" value={target} onChange={(event) => setTarget(event.target.value)} /></div>
            <div className="form-group"><label htmlFor="sim-factor">Demo correction factor</label><input id="sim-factor" className="field" type="number" value={factor} onChange={(event) => setFactor(event.target.value)} /></div>
          </div>
          <button className="primary-btn" style={{ marginTop: 13 }} onClick={runSimulation} data-testid="button-run-simulation">Run demo math</button>
          {simResult !== null && <div className="sim-result" aria-live="polite">~{simResult} demo units</div>}
          <div className="sim-caption">Illustrative arithmetic output only—not advice, a prescription, or an amount to administer. Do not use this result to make treatment decisions.</div>
        </div>
        <button className="secondary-btn" onClick={onClose}>Close simulator</button>
      </div> : <form onSubmit={submit}>
        <div className="form-grid">
          <div className="form-group"><label htmlFor="log-type">Entry type</label><select id="log-type" className="select-field" value={selected} onChange={(event) => changeType(event.target.value as LogType)}>{Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          <div className="form-group"><label htmlFor="log-value">{selected === 'glucose' ? 'Reading' : selected === 'mood' ? 'Mood' : selected === 'insulin' ? 'As entered' : 'Entry'}</label><input id="log-value" autoFocus className="field" value={value} onChange={(event) => setValue(event.target.value)} placeholder={selected === 'glucose' ? 'e.g. 124' : selected === 'meal' ? 'e.g. Avocado toast' : selected === 'insulin' ? 'e.g. 2 units (as entered)' : 'Add a note'} required data-testid="input-log-value" /></div>
          <div className="form-group"><label htmlFor="log-unit">Unit / label</label><input id="log-unit" className="field" value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="Optional" /></div>
          <div className="form-group"><label htmlFor="log-tag">Tag</label><input id="log-tag" className="field" value={tag} onChange={(event) => setTag(event.target.value)} placeholder="Optional" /></div>
          <div className="form-group" style={{ gridColumn: '1/-1' }}><label htmlFor="log-notes">Notes</label><textarea id="log-notes" className="textarea-field" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Anything you want to remember?" /></div>
        </div>
        <div className="form-actions"><button type="button" className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" type="submit" data-testid="button-save-log">Save entry</button></div>
      </form>}
    </section>
  </div>;
}

const emptyCBT = { trigger: '', thought: '', emotion: '', intensity: 5, distortion: '', evidenceFor: '', evidenceAgainst: '', alternative: '', reRatedIntensity: 3 };
function Journal({ journal, setJournal, notify }: { journal: CBTRecord[]; setJournal: (updater: (old: CBTRecord[]) => CBTRecord[]) => void; notify: (message: string) => void }) {
  const [form, setForm] = useState(emptyCBT);
  const [exercise, setExercise] = useState('STOP');
  const update = (key: keyof typeof emptyCBT, value: string | number) => setForm((old) => ({ ...old, [key]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.trigger.trim() || !form.thought.trim()) return;
    const record: CBTRecord = { ...form, id: makeId(), createdAt: new Date().toISOString() };
    setJournal((old) => [record, ...old]); setForm(emptyCBT); notify('Reflection saved on this device.');
  };
  const deleteRecord = (id: string) => { setJournal((old) => old.filter((item) => item.id !== id)); notify('Reflection removed.'); };
  return <div className="page-stack">
    <p className="page-intro">A private space to notice thoughts and feelings with curiosity. You can skip any prompt that does not feel right.</p>
    <section className="card glass">
      <div className="section-heading"><h2>Thought record</h2><span className="eyebrow">7-STEP CBT REFLECTION</span></div>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="form-group"><label htmlFor="cbt-trigger">1 · Situation / trigger</label><textarea className="textarea-field" id="cbt-trigger" value={form.trigger} onChange={(event) => update('trigger', event.target.value)} placeholder="What happened?" required /></div>
          <div className="form-group"><label htmlFor="cbt-thought">2 · Automatic thought</label><textarea className="textarea-field" id="cbt-thought" value={form.thought} onChange={(event) => update('thought', event.target.value)} placeholder="What went through your mind?" required /></div>
          <div className="form-group"><label htmlFor="cbt-emotion">3 · Emotion</label><input className="field" id="cbt-emotion" value={form.emotion} onChange={(event) => update('emotion', event.target.value)} placeholder="Name it" /></div>
          <div className="form-group"><label htmlFor="cbt-intensity">4 · Intensity before · {form.intensity}/10</label><input id="cbt-intensity" type="range" min="0" max="10" value={form.intensity} onChange={(event) => update('intensity', Number(event.target.value))} /></div>
          <div className="form-group"><label htmlFor="cbt-distortion">5 · Thinking pattern (if any)</label><input className="field" id="cbt-distortion" value={form.distortion} onChange={(event) => update('distortion', event.target.value)} placeholder="Optional, e.g. all-or-nothing" /></div>
          <div className="form-group"><label htmlFor="cbt-for">6 · Evidence for this thought</label><textarea className="textarea-field" id="cbt-for" value={form.evidenceFor} onChange={(event) => update('evidenceFor', event.target.value)} placeholder="What supports it?" /></div>
          <div className="form-group"><label htmlFor="cbt-against">7 · Evidence against / another view</label><textarea className="textarea-field" id="cbt-against" value={form.evidenceAgainst} onChange={(event) => update('evidenceAgainst', event.target.value)} placeholder="What else could be true?" /></div>
          <div className="form-group"><label htmlFor="cbt-alternative">A kinder, balanced thought</label><textarea className="textarea-field" id="cbt-alternative" value={form.alternative} onChange={(event) => update('alternative', event.target.value)} placeholder="What would you say to a friend?" /></div>
          <div className="form-group"><label htmlFor="cbt-rerate">Re-rate emotion · {form.reRatedIntensity}/10</label><input id="cbt-rerate" type="range" min="0" max="10" value={form.reRatedIntensity} onChange={(event) => update('reRatedIntensity', Number(event.target.value))} /></div>
        </div>
        <div className="form-actions"><button className="primary-btn" type="submit" data-testid="button-save-thought-record">Save reflection</button></div>
      </form>
    </section>
    <section className="card glass">
      <div className="section-heading"><h2>Grounding tools</h2><span className="eyebrow">GENTLE PRACTICE</span></div>
      <div className="exercise-tabs" role="tablist">{['STOP', 'TIPP', 'ACT grounding'].map((name) => <button key={name} role="tab" aria-selected={exercise === name} className={`tab-btn ${exercise === name ? 'active' : ''}`} onClick={() => setExercise(name)}>{name}</button>)}</div>
      <div className="exercise-body" style={{ marginTop: 13 }} role="tabpanel">
        {exercise === 'STOP' && <><h3>Stop, then make room</h3><p><strong>S</strong>top for a beat. <strong>T</strong>ake a step back and let your breath be natural. <strong>O</strong>bserve what is happening inside and around you, without needing to fix it. <strong>P</strong>roceed with care and choose what fits your own plan.</p></>}
        {exercise === 'TIPP' && <><h3>Return to the present</h3><p>Try one gentle sensory reset: notice the coolness of a glass in your hands, relax your shoulders, or breathe out slowly for a little longer than you breathe in. Choose what feels comfortable for your body; skip anything that does not.</p></>}
        {exercise === 'ACT grounding' && <><h3>Five senses, right here</h3><p>Silently notice five things you can see, four sensations you can feel, three sounds, two scents, and one taste. Then name one value you want to carry into the next small moment.</p></>}
      </div>
    </section>
    <section className="page-stack"><div className="section-heading"><h2>Saved reflections</h2><span className="eyebrow">{journal.length} ENTRIES</span></div>
      {journal.length === 0 ? <div className="empty-state glass">Your reflections will live here, on this device only.</div> : journal.map((entry) => <article className="entry-card" key={entry.id}><div className="entry-date">{niceDate(entry.createdAt)}</div><div className="entry-content"><strong>{entry.trigger}</strong><p>Thought: {entry.thought}{entry.alternative ? ` · A balanced view: ${entry.alternative}` : ''}</p><p>Intensity {entry.intensity}/10 → {entry.reRatedIntensity}/10</p></div><button className="secondary-btn" onClick={() => deleteRecord(entry.id)} aria-label="Delete reflection">Remove</button></article>)}
    </section>
  </div>;
}

function Planner({ reminders, setReminders, notify, notificationsEnabled }: {
  reminders: Reminder[];
  setReminders: (updater: (old: Reminder[]) => Reminder[]) => void;
  notify: (message: string) => void;
  notificationsEnabled: boolean;
}) {
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('09:00');
  const [category, setCategory] = useState<'custom' | 'medication'>('custom');
  const [oneTime, setOneTime] = useState(false);
  const [scheduledAt, setScheduledAt] = useState(() => toDateTimeLocal(new Date(Date.now() + 60_000)));
  const [editing, setEditing] = useState<string | null>(null);
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    let schedule: Pick<Reminder, 'time' | 'scheduledAt'>;
    if (oneTime) {
      const chosenTime = new Date(scheduledAt);
      if (!scheduledAt || !Number.isFinite(chosenTime.getTime()) || chosenTime <= new Date()) {
        notify('Choose a future time for this one-time reminder.');
        return;
      }
      schedule = { scheduledAt: chosenTime.toISOString(), time: undefined };
    } else {
      schedule = { time, scheduledAt: undefined };
    }
    if (editing) {
      setReminders((old) => old.map((reminder) => reminder.id === editing
        ? { ...reminder, title: title.trim(), kind: category, enabled: true, lastSentAt: null, ...schedule }
        : reminder));
      notify(notificationsEnabled ? 'Reminder updated; syncing the background schedule.' : 'Reminder updated on this device.');
    } else {
      setReminders((old) => [...old, { id: makeId(), title: title.trim(), kind: category, enabled: true, ...schedule }]);
      notify(notificationsEnabled ? 'Reminder added; syncing the background schedule.' : 'Reminder added on this device.');
    }
    setTitle('');
    setTime('09:00');
    setCategory('custom');
    setOneTime(false);
    setScheduledAt(toDateTimeLocal(new Date(Date.now() + 60_000)));
    setEditing(null);
  };
  const edit = (reminder: Reminder) => {
    setEditing(reminder.id);
    setTitle(reminder.title);
    setTime(reminder.time ?? '09:00');
    setCategory(reminder.kind === 'medication' ? 'medication' : 'custom');
    setOneTime(Boolean(reminder.scheduledAt));
    setScheduledAt(reminder.scheduledAt
      ? toDateTimeLocal(new Date(reminder.scheduledAt))
      : toDateTimeLocal(new Date(Date.now() + 60_000)));
  };
  const cancel = () => {
    setEditing(null);
    setTitle('');
    setTime('09:00');
    setCategory('custom');
    setOneTime(false);
    setScheduledAt(toDateTimeLocal(new Date(Date.now() + 60_000)));
  };
  return <div className="page-stack">
    <p className="page-intro">{notificationsEnabled
      ? 'Background reminders are enabled for this browser. Schedules sync to the notification server; delivery still depends on internet access and device notification settings.'
      : 'Build gentle anchors into your day. Schedules stay on this device until you enable Reminders in Settings.'}</p>
    <section className="card glass">
      <div className="section-heading"><h2>{editing ? 'Edit reminder' : 'Add a reminder'}</h2><span className="eyebrow">YOUR RHYTHM</span></div>
      <form className="toolbar" onSubmit={save}>
        <div className="form-group" style={{ flex: '1 1 220px' }}><label htmlFor="reminder-title">Reminder title</label><input id="reminder-title" className="field" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Pause and check in" maxLength={120} required data-testid="input-reminder-title" /></div>
        <div className="form-group"><label htmlFor="reminder-category">Reminder type</label><select id="reminder-category" className="select-field" value={category} onChange={(event) => setCategory(event.target.value as 'custom' | 'medication')}><option value="custom">Custom schedule</option><option value="medication">Medication / insulin</option></select></div>
        <div className="form-group"><label htmlFor="reminder-repeat">Schedule</label><select id="reminder-repeat" className="select-field" value={oneTime ? 'once' : 'daily'} onChange={(event) => setOneTime(event.target.value === 'once')}><option value="daily">Daily</option><option value="once">One time</option></select></div>
        {oneTime
          ? <div className="form-group"><label htmlFor="reminder-datetime">Date and time</label><input id="reminder-datetime" className="field" type="datetime-local" min={toDateTimeLocal(new Date(Date.now() + 60_000))} value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} required /></div>
          : <div className="form-group"><label htmlFor="reminder-time">Time</label><input id="reminder-time" className="field" type="time" value={time} onChange={(event) => setTime(event.target.value)} required /></div>}
        <button type="submit" className="primary-btn" style={{ alignSelf: 'end' }} data-testid="button-save-reminder">{editing ? 'Save changes' : 'Add reminder'}</button>
        {editing && <button type="button" className="secondary-btn" style={{ alignSelf: 'end' }} onClick={cancel}>Cancel</button>}
      </form>
    </section>
    <section className="card glass">
      <div className="section-heading"><h2>Your reminders</h2><span className="eyebrow">{reminders.filter((reminder) => reminder.enabled).length} ACTIVE</span></div>
      {reminders.length === 0 ? <div className="empty-state">No reminders yet. Add one that fits your day.</div> : <div className="entry-list">{[...reminders].sort((a, b) => (a.scheduledAt ?? a.time ?? '').localeCompare(b.scheduledAt ?? b.time ?? '')).map((reminder) => <article className="entry-card" key={reminder.id}>
        <div className="entry-date" style={{ fontSize: 13, fontWeight: 800, color: '#977080' }}>{reminder.scheduledAt ? new Date(reminder.scheduledAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : reminder.time}</div>
        <div className="entry-content"><strong>{reminder.title}</strong><p>{reminder.enabled ? (notificationsEnabled ? 'On · server scheduled' : 'On · stored locally') : reminder.lastSentAt ? 'Delivered · one time' : 'Paused'} · {reminder.kind === 'post-meal' ? 'Post-meal re-check' : reminder.kind === 'medication' ? 'Medication / insulin' : reminder.scheduledAt ? 'One time' : 'Daily'}</p></div>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          <button className={`toggle ${reminder.enabled ? 'on' : ''}`} aria-label={`${reminder.enabled ? 'Pause' : 'Enable'} ${reminder.title}`} aria-pressed={reminder.enabled} disabled={Boolean(reminder.scheduledAt && Date.parse(reminder.scheduledAt) <= Date.now())} onClick={() => setReminders((old) => old.map((item) => item.id === reminder.id ? { ...item, enabled: !item.enabled } : item))} />
          <button className="secondary-btn" onClick={() => edit(reminder)} aria-label={`Edit ${reminder.title}`}>Edit</button>
          <button className="danger-btn" onClick={() => { setReminders((old) => old.filter((item) => item.id !== reminder.id)); if (editing === reminder.id) cancel(); notify('Reminder removed.'); }} aria-label={`Delete ${reminder.title}`}>Remove</button>
        </div>
      </article>)}</div>}
    </section>
    <div className="notice info"><Bell size={17} /><span>Logging a meal adds a one-time post-meal glucose re-check reminder for two hours later. Medication and insulin schedules are user-entered reminders, not dosing instructions.</span></div>
  </div>;
}

function SettingsPage({ settings, updateSetting, onReset, logs, journal, reminders, notify }: {
  settings: Settings; updateSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void; onReset: () => void;
  logs: Log[]; journal: CBTRecord[]; reminders: Reminder[]; notify: (message: string) => void;
}) {
  const [layout, setLayout] = useState(() => localStorage.getItem('shezil.layout') ?? 'comfortable');
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderError, setReminderError] = useState('');
  useEffect(() => { document.documentElement.dataset.layout = layout; }, [layout]);
  const setLayoutChoice = (value: string) => { setLayout(value); localStorage.setItem('shezil.layout', value); document.documentElement.dataset.layout = value; notify('Layout preference saved locally.'); };
  const pushSupported = typeof window !== 'undefined'
    && 'Notification' in window
    && 'serviceWorker' in navigator
    && 'PushManager' in window;
  const toggle = (label: string, description: string, value: boolean, onChange: () => void, icon: ReactNode, disabled = false) => <div className="setting-row"><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><span className="quick-icon">{icon}</span><div className="setting-label"><strong>{label}</strong><span>{description}</span></div></div><button className={`toggle ${value ? 'on' : ''}`} onClick={onChange} aria-label={label} aria-pressed={value} disabled={disabled} data-testid={`toggle-${label.toLowerCase().replaceAll(' ', '-')}`} /></div>;
  const toggleReminders = async () => {
    if (reminderBusy) return;
    setReminderBusy(true);
    setReminderError('');
    try {
      if (settings.notifications) {
        await disableBackgroundReminders();
        updateSetting('notifications', false);
        notify('Background reminder subscription removed from this device.');
      } else {
        await enableBackgroundReminders(reminders);
        updateSetting('notifications', true);
        notify('Background reminders are active on this device.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not update background reminders.';
      setReminderError(message);
      notify(message);
    } finally {
      setReminderBusy(false);
    }
  };
  const exportAll = () => {
    const payload = { exportedAt: new Date().toISOString(), logs, journal, reminders, settings };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'shezil-local-export.json'; link.click(); URL.revokeObjectURL(url); notify('Your local data export is ready.');
  };
  const numeric = (label: string, value: number, onChange: (value: number) => void, unit: string, testId: string) => <div className="form-group"><label htmlFor={testId}>{label}</label><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input id={testId} className="field" type="number" min="1" value={value} onChange={(event) => onChange(Number(event.target.value))} data-testid={testId} /><small>{unit}</small></div></div>;
  return <div className="page-stack">
    <p className="page-intro">Most Shezil data stays in this browser. Enabling background alerts syncs reminder schedules and a browser push subscription to the notification server.</p>
    <section className="card glass">
      <div className="section-heading"><h2>Language & layout</h2><span className="eyebrow">PERSONALIZE</span></div>
      <div className="form-grid">
        <div className="form-group"><label htmlFor="language-select">Interface language</label><select id="language-select" className="select-field" value={settings.language} onChange={(event) => updateSetting('language', event.target.value as Settings['language'])} data-testid="select-language"><option value="en">English · LTR</option><option value="ar">العربية · RTL</option><option value="bi">Bilingual (عربي + English)</option></select><small>{settings.language === 'bi' ? 'Companion text and speech blend conversational Arabic with English clinical terms; layout stays LTR.' : 'Navigation supports English and Arabic direction.'}</small></div>
        <div className="form-group"><label htmlFor="layout-select">Page density</label><select id="layout-select" className="select-field" value={layout} onChange={(event) => setLayoutChoice(event.target.value)} data-testid="select-layout"><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select><small>Choose a roomier or more condensed layout.</small></div>
      </div>
    </section>
    <PwaInstallCard />
    <section className="card glass">
      <div className="section-heading"><h2>Personal targets</h2><span className="eyebrow">SET WITH YOUR CLINICIAN</span></div>
      <p style={{ color: '#9a858d', fontSize: 11, lineHeight: 1.6, marginTop: -4 }}>Demo display preferences only. Use values from your clinician; these settings do not provide medical guidance.</p>
      <div className="form-grid">
        {numeric('Target range · low', settings.targetLow, (value) => updateSetting('targetLow', value), 'mg/dL', 'setting-target-low')}
        {numeric('Target range · high', settings.targetHigh, (value) => updateSetting('targetHigh', value), 'mg/dL', 'setting-target-high')}
        {numeric('Post-meal target', settings.postMealTarget, (value) => updateSetting('postMealTarget', value), 'mg/dL', 'setting-post-meal')}
      </div>
    </section>
    <section className="card glass">
      <div className="section-heading"><h2>Clinician-entered values</h2><span className="eyebrow">YOUR PLAN ONLY</span></div>
      <p style={{ color: '#9a858d', fontSize: 11, lineHeight: 1.6, marginTop: -4 }}>Enter only values your own clinician has already prescribed. Shezil will not calculate or recommend doses using these settings.</p>
      <div className="form-grid">
        {(['breakfast', 'lunch', 'dinner'] as const).map((meal) => <div key={meal}>{numeric(`${meal[0].toUpperCase()}${meal.slice(1)} ICR`, settings.icrByMeal[meal], (value) => updateSetting('icrByMeal', { ...settings.icrByMeal, [meal]: value }), 'g/unit', `setting-icr-${meal}`)}</div>)}
        {numeric('ISF', settings.isf, (value) => updateSetting('isf', value), 'mg/dL per unit', 'setting-isf')}
      </div>
    </section>
    <section className="card glass">
      <div className="section-heading"><h2>Preferences</h2><span className="eyebrow">ON THIS DEVICE</span></div>
      {toggle('Voice playback', 'Use browser text-to-speech for brief acknowledgements; available voices depend on your device.', settings.voiceEnabled, () => updateSetting('voiceEnabled', !settings.voiceEnabled), <Wind size={16} />)}
      {settings.voiceEnabled && <div className="form-group" style={{ padding: '12px 0' }}><label htmlFor="speech-speed">Speech speed · {settings.speechSpeed.toFixed(1)}×</label><input id="speech-speed" type="range" min=".7" max="1.4" step=".1" value={settings.speechSpeed} onChange={(event) => updateSetting('speechSpeed', Number(event.target.value))} /></div>}
      {toggle('Ambient wake word', 'Optional browser speech recognition while this page is open and visible. Audio may be processed by your browser’s speech provider. Say “Hey Shezil” or “هاي شيزيل”.', settings.wakeEnabled, () => updateSetting('wakeEnabled', !settings.wakeEnabled), <Mic size={16} />)}
      {toggle('Reminders', settings.notifications
        ? 'Background alerts are active for this browser. Reminder titles, times, and a push subscription are on the notification server; glucose logs and CBT entries stay local.'
        : pushSupported
          ? 'Enable server-scheduled alerts for medication/insulin, post-meal re-checks, and custom reminders—even when Shezil is closed. Reminder titles/times and a push subscription sync; glucose logs and CBT entries stay local.'
          : 'Background push is not supported in this browser context. Install Shezil to the Home Screen on supported iPhones or try a supported browser.',
      settings.notifications, () => void toggleReminders(), <Bell size={16} />, (!pushSupported && !settings.notifications) || reminderBusy)}
      {reminderError && <div className="notice warn" role="status">{reminderError}</div>}
      {reminderBusy && <p className="page-intro" role="status">Updating notification permission and schedule…</p>}
      {settings.notifications && <p className="page-intro">Delivery is best-effort and requires internet access, notification permission, an installed/eligible browser, and the notification server to be online. These alerts are reminders, not medical monitoring.</p>}
    </section>
    <section className="card glass">
      <div className="section-heading"><h2>Your local data</h2><span className="eyebrow">PRIVATE BY DESIGN</span></div>
      <p style={{ color: '#8e7982', fontSize: 12, lineHeight: 1.65 }}>Glucose logs and CBT reflections stay in this browser. If Reminders is enabled, only reminder titles, schedules, and the browser push subscription sync to the notification server. Export a copy or reset the sample demo.</p>
      <div className="toolbar"><button className="primary-btn" onClick={exportAll} data-testid="button-export-data"><Download size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />Export all data</button><button className="danger-btn" onClick={onReset} data-testid="button-reset-demo">Reset demo data</button></div>
    </section>
  </div>;
}

function NotFound({ navigate }: { navigate: () => void }) {
  return <section className="card glass" style={{ textAlign: 'center', padding: 45 }}><div className="quick-icon" style={{ margin: '0 auto 15px' }}><CircleHelp size={20} /></div><h2 className="card-title" style={{ fontSize: 22 }}>This page wandered off.</h2><p style={{ color: '#8c7880', fontSize: 13 }}>Let's head back to your home space.</p><button className="primary-btn" onClick={navigate}>Go to today</button></section>;
}

function Router() {
  return <WouterRouter><App /></WouterRouter>;
}

export default Router;
