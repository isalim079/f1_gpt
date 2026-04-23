'use client';

import { useEffect, useState } from 'react';

type AppSidebarProps = {
  onNewChat: () => void;
};

const AppSidebar = ({ onNewChat }: AppSidebarProps) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) {
      return;
    }
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  return (
    <div className={`sidebar-mount${mobileOpen ? ' sidebar-mount--open' : ''}`}>
      <button
        type="button"
        className="sidebar-fab"
        aria-label="Open navigation"
        aria-expanded={mobileOpen}
        onClick={() => setMobileOpen(true)}
      >
        <span className="sidebar-fab-icon" aria-hidden />
      </button>

      <button
        type="button"
        className="sidebar-backdrop"
        aria-label="Close navigation"
        onClick={() => setMobileOpen(false)}
      />

      <aside
        className={`sidebar ${mobileOpen ? 'sidebar--open' : ''}`}
        aria-label="Application"
      >
        <div className="sidebar-brand">
          <div className="sidebar-logo" aria-hidden>
            <span className="sidebar-logo-mark" />
          </div>
          <div className="sidebar-brand-text">
            <span className="sidebar-brand-name">BTMS</span>
            <span className="sidebar-brand-tag">Intelligence</span>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Primary">
          <p className="sidebar-nav-label">Workspace</p>
          <button type="button" className="sidebar-link sidebar-link--active">
            <span className="sidebar-link-icon sidebar-link-icon--chat" aria-hidden />
            Assistant
          </button>
          <span className="sidebar-link sidebar-link--muted" title="Coming soon">
            <span className="sidebar-link-icon sidebar-link-icon--doc" aria-hidden />
            Trip insights
          </span>
        </nav>

        <div className="sidebar-card">
          <p className="sidebar-card-title">Quick tip</p>
          <p className="sidebar-card-body">
            Ask about booking flows, POS, inspectors, or admin roles — answers
            come from your indexed knowledge base.
          </p>
        </div>

        <div className="sidebar-footer">
          <button type="button" className="sidebar-new-chat" onClick={onNewChat}>
            New conversation
          </button>
          <p className="sidebar-meta">Bus Transport Management System</p>
        </div>

        <button
          type="button"
          className="sidebar-close"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      </aside>
    </div>
  );
};

export default AppSidebar;
