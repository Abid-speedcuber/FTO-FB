import React from 'react';
import { useAccount } from './account.js';

export default function AccountButton() {
  const { account, profile, error } = useAccount();
  return <button type="button" className="planner-account" disabled={!account} onClick={() => account.openAccount()}>
    {error ? 'Account unavailable' : profile?.username ?? 'Sign in'}
  </button>;
}
