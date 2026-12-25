import { useEffect, useState } from 'react';

let pending;
export function loadAccount() {
  if (!pending) {
    if (!document.getElementById('ftoers-account-css')) {
      const css = document.createElement('link'); css.id = 'ftoers-account-css'; css.rel = 'stylesheet'; css.href = '/shared/account.css'; document.head.append(css);
    }
    const modulePath = '/shared/account.js';
    pending = import(/* @vite-ignore */ modulePath).then(async (account) => { await account.ready; return account; })
      .catch((error) => { pending = null; throw new Error(`FTOers accounts unavailable: ${error.message}`); });
  }
  return pending;
}
export function useAccount() {
  const [state, setState] = useState({ account: null, profile: null, error: '' });
  useEffect(() => {
    let cancelled = false, unsubscribe;
    loadAccount().then((account) => {
      if (cancelled) return;
      const update = () => setState({ account, profile: account.profile, error: '' });
      unsubscribe = account.onAccountChange(update); update();
    }).catch((error) => { if (!cancelled) setState({ account: null, profile: null, error: error.message }); });
    return () => { cancelled = true; unsubscribe?.(); };
  }, []);
  return state;
}
