import { useEffect, useState } from 'react';
import { Download, Share2 } from 'lucide-react';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

function isAppleMobile() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function PwaInstallCard() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(() => isStandalone());
  const [appleMobile] = useState(() => isAppleMobile());

  useEffect(() => {
    const onInstallPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onInstallPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setPrompt(null);
  };

  return (
    <section className="card glass install-card" aria-labelledby="install-title">
      <div className="section-heading">
        <h2 id="install-title">Install Shezil</h2>
        <span className="eyebrow">HOME SCREEN</span>
      </div>
      {installed ? (
        <p className="install-copy" role="status">Shezil is installed on this device.</p>
      ) : appleMobile ? (
        <div className="install-copy">
          <p>In Safari, tap Share, then choose “Add to Home Screen.”</p>
          <p className="install-hint"><Share2 size={15} /> The Share button is in Safari’s toolbar.</p>
        </div>
      ) : prompt ? (
        <div className="install-actions">
          <p className="install-copy">Add Shezil to your home screen for a standalone app view.</p>
          <button type="button" className="primary-btn" onClick={install} data-testid="button-install-app">
            <Download size={15} /> Install Shezil
          </button>
        </div>
      ) : (
        <p className="install-copy">Open your browser menu and choose “Install app” or “Add to Home Screen” when available.</p>
      )}
      <p className="install-note">Installation saves the app shell for offline opening. Browser speech recognition may require an internet connection.</p>
    </section>
  );
}
