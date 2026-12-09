import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  AlertTriangle, ArrowRight, Check, CheckCircle2, Code2, Copy,
  GitPullRequest, Github, Globe, Home, LayoutDashboard, LogIn,
  LogOut, Mail, Menu, Moon, Play, Settings, Shield, Sun, Terminal, User, X
} from "lucide-react";
import "./styles.css";
import {
  isSupabaseConfigured,
  getSupabaseConfig,
  setCustomSupabaseConfig,
  supabaseSignUp,
  supabaseSignIn,
  supabaseSignOut,
  getSupabaseCurrentUser
} from "./supabase.js";

const formatApiBase = (raw) => {
  if (!raw) return "https://ai-code-reviewer-api-z7hr.onrender.com";
  let base = raw.trim();
  if (base.startsWith("/")) return base;
  if (!base.startsWith("http://") && !base.startsWith("https://")) {
    base = base.includes(".") ? `https://${base}` : `https://${base}.onrender.com`;
  }
  return base.replace(/\/+$/, "");
};

const API_BASE = formatApiBase(import.meta.env.VITE_API_BASE);

const safeFetchJson = async (url, options = {}) => {
  const res = await fetch(url, options);
  let text = "";
  try {
    text = await res.text();
  } catch (err) {
    throw new Error(`Failed to read response: ${err.message}`);
  }
  let data = null;
  if (text && text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text.length > 300 ? text.slice(0, 300) + "..." : text };
    }
  }
  if (!res.ok) {
    const errorMsg = data?.detail || data?.message || `Request failed with HTTP ${res.status}`;
    const error = new Error(errorMsg);
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data || {};
};

const MULTI_LANG_PRESETS = {
  python: {
    label: "Python",
    ext: "py",
    sample: `def query_user_records(user_id, status_filter=[]):
    # Potential SQL injection via string formatting
    query = f"SELECT id, name, role FROM users WHERE id = '{user_id}'"
    print("Executing query for user: " + str(user_id))
    try:
        results = db.cursor.execute(query)
        return results.fetchall()
    except:
        pass`
  },
  javascript: {
    label: "JavaScript",
    ext: "js",
    sample: `function authenticateUser(req, res) {
    const { token, role } = req.body;
    if (token == "demo-token") {
        console.log("Logged in as: " + role);
        return res.json({ success: true });
    }
    const child = require("child_process");
    child.exec("ping -c 1 " + req.query.host);
}`
  },
  go: {
    label: "Go",
    ext: "go",
    sample: `package main

import (
    "fmt"
    "os"
)

func ReadConfig(path string) error {
    file, _ := os.Open(path)
    _, _ = file.Stat()
    fmt.Println("Config loaded")
    return nil
}`
  },
  rust: {
    label: "Rust",
    ext: "rs",
    sample: `pub fn process_order(order_id: Option<u64>) -> u64 {
    let id = order_id.unwrap();
    println!("Processing order: {}", id);
    id * 2
}`
  },
  java: {
    label: "Java",
    ext: "java",
    sample: `public class UserService {
    public boolean checkRole(String role) {
        if (role == "ADMIN") {
            System.out.println("Admin access granted");
        }
        return true;
    }
}`
  },
  c_cpp: {
    label: "C / C++",
    ext: "cpp",
    sample: `void copy_buffer(const char *untrusted_input) {
    char local_buffer[32];
    strcpy(local_buffer, untrusted_input);
    printf("Copied buffer: %s\\n", local_buffer);
}`
  }
};

const pluralize = (count, singular, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;

function App() {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("reviewpilot_theme");
    return saved === "light" ? "light" : "dark";
  });
  const [activeTab, setActiveTab] = useState("home"); // home | overview | repo | code | prs
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [apiStatus, setApiStatus] = useState("Checking");
  const [metricsLoaded, setMetricsLoaded] = useState(false);
  const [pulls, setPulls] = useState([]);
  const [metrics, setMetrics] = useState({
    total_prs: 0,
    issues_caught: 0,
    critical_blocked: 0,
    accuracy: 0
  });

  // Auth State
  const [user, setUser] = useState(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState("signin");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authFullName, setAuthFullName] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authSuccess, setAuthSuccess] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  // Supabase Config
  const [sbUrl, setSbUrl] = useState(getSupabaseConfig().url);
  const [sbKey, setSbKey] = useState(getSupabaseConfig().anonKey);

  // Email Log Modal
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [sentEmails, setSentEmails] = useState([]);
  const [emailLoading, setEmailLoading] = useState(false);

  // Code Runner
  const [selectedLang, setSelectedLang] = useState("python");
  const [codeSnippet, setCodeSnippet] = useState(MULTI_LANG_PRESETS.python.sample);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState("");
  const [codeResult, setCodeResult] = useState(null);

  // Repo Audit
  const [repoInput, setRepoInput] = useState("https://github.com/Mahirlokare/ai-code-reviewer");
  const [repoBusy, setRepoBusy] = useState(false);
  const [repoError, setRepoError] = useState("");
  const [repoSuccess, setRepoSuccess] = useState("");
  const [repoResult, setRepoResult] = useState(null);
  const [repoSeverityFilter, setRepoSeverityFilter] = useState("all");

  // Modals & Filters
  const [selectedPr, setSelectedPr] = useState(null);
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [prSearchQuery, setPrSearchQuery] = useState("");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("reviewpilot_theme", theme);
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setSelectedPr(null);
        setAuthModalOpen(false);
        setEmailModalOpen(false);
        setUserMenuOpen(false);
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    getSupabaseCurrentUser().then((sbUser) => {
      if (sbUser) {
        setUser(sbUser);
        fetch(API_BASE + "/api/v1/auth/supabase-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: sbUser.id,
            email: sbUser.email,
            username: sbUser.username,
            full_name: sbUser.full_name,
          }),
        }).catch(() => {});
      } else {
        const stored = localStorage.getItem("reviewpilot_user");
        if (stored) {
          try { setUser(JSON.parse(stored)); } catch {}
        }
      }
    });

    fetchLiveState();
    const timer = setInterval(fetchLiveState, 20000);
    return () => clearInterval(timer);
  }, []);

  const fetchLiveState = () => {
    safeFetchJson(API_BASE + "/health")
      .then(() => {
        setApiStatus("Online");
        Promise.all([
          safeFetchJson(API_BASE + "/api/v1/pull-requests").catch(() => []),
          safeFetchJson(API_BASE + "/api/v1/metrics").catch(() => ({}))
        ]).then(([prList, m]) => {
          if (Array.isArray(prList)) setPulls(prList);
          setMetrics({
            total_prs: m.total_pull_requests ?? 0,
            issues_caught: m.total_findings ?? 0,
            critical_blocked: m.critical_issues_blocked ?? 0,
            accuracy: m.average_quality_score ?? 0,
          });
          setMetricsLoaded(true);
        });
      })
      .catch(() => setApiStatus("Offline"));
  };

  const navigateTo = (tab) => {
    setActiveTab(tab);
    setMobileNavOpen(false);
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    setAuthSuccess("");

    try {
      if (authMode === "config") {
        setCustomSupabaseConfig(sbUrl, sbKey);
        setAuthSuccess("Supabase configuration saved for this browser session.");
        setTimeout(() => setAuthModalOpen(false), 900);
        return;
      }

      if (isSupabaseConfigured()) {
        if (authMode === "signup") {
          const res = await supabaseSignUp(authEmail, authPassword, {
            fullName: authFullName,
            username: authEmail.split("@")[0]
          });
          setAuthSuccess("Registration initiated. Check your inbox for the Supabase confirmation email.");
          if (res.user) {
            const u = {
              id: res.user.id,
              email: res.user.email,
              username: authEmail.split("@")[0],
              full_name: authFullName,
              provider: "supabase",
            };
            setUser(u);
            localStorage.setItem("reviewpilot_user", JSON.stringify(u));
          }
        } else {
          const res = await supabaseSignIn(authEmail, authPassword);
          if (res.user) {
            const u = {
              id: res.user.id,
              email: res.user.email,
              username: res.user.user_metadata?.username || authEmail.split("@")[0],
              full_name: res.user.user_metadata?.full_name || "",
              provider: "supabase",
              token: res.session?.access_token,
            };
            setUser(u);
            localStorage.setItem("reviewpilot_user", JSON.stringify(u));
            setAuthSuccess("Signed in via Supabase Auth.");
            setTimeout(() => setAuthModalOpen(false), 900);
          }
        }
      } else {
        const endpoint = authMode === "signup" ? "/api/v1/auth/signup" : "/api/v1/auth/signin";
        const payload = authMode === "signup"
          ? { username: authEmail.split("@")[0], email: authEmail, password: authPassword, full_name: authFullName }
          : { username_or_email: authEmail, password: authPassword };

        const data = await safeFetchJson(API_BASE + endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });

        setUser(data.user);
        localStorage.setItem("reviewpilot_user", JSON.stringify(data.user));
        localStorage.setItem("reviewpilot_token", data.token);
        setAuthSuccess(data.message || "Authenticated successfully.");
        setTimeout(() => setAuthModalOpen(false), 1000);
      }
    } catch (err) {
      setAuthError(err.message || "Authentication failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await supabaseSignOut();
    setUser(null);
    localStorage.removeItem("reviewpilot_user");
    localStorage.removeItem("reviewpilot_token");
    setUserMenuOpen(false);
  };

  const loadEmails = async () => {
    setEmailLoading(true);
    setEmailModalOpen(true);
    try {
      const token = user?.token || localStorage.getItem("reviewpilot_token") || "";
      if (!token) {
        setSentEmails([]);
        return;
      }
      const q = user?.email ? `?recipient=${encodeURIComponent(user.email)}` : "";
      const data = await safeFetchJson(API_BASE + "/api/v1/auth/emails" + q, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (Array.isArray(data)) setSentEmails(data);
    } catch {
      setSentEmails([]);
    } finally {
      setEmailLoading(false);
    }
  };

  const runCodeReview = async () => {
    setCodeBusy(true);
    setCodeError("");
    setCodeResult(null);
    try {
      const data = await safeFetchJson(API_BASE + "/api/v1/code/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: codeSnippet,
          language: selectedLang,
          filename: `snippet.${MULTI_LANG_PRESETS[selectedLang].ext}`
        })
      });
      setCodeResult(data);
    } catch (e) {
      setCodeError(e.message || "Failed to analyze code snippet.");
    } finally {
      setCodeBusy(false);
    }
  };

  const runRepoReview = async () => {
    if (!repoInput.trim()) return;
    setRepoBusy(true);
    setRepoError("");
    setRepoSuccess("");
    setRepoResult(null);
    setRepoSeverityFilter("all");
    try {
      const data = await safeFetchJson(API_BASE + "/api/v1/repos/fetch-and-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repo_url_or_slug: repoInput.trim() })
      });
      setRepoResult(data);
      setRepoSuccess(`Audit complete for ${data.pull_request} — Score ${data.score}/100`);
      fetchLiveState();
    } catch (e) {
      setRepoError(e.message || "Failed to audit repository.");
    } finally {
      setRepoBusy(false);
    }
  };

  const copyPatch = (patchText, idx) => {
    navigator.clipboard.writeText(patchText);
    setCopiedIndex(idx);
    setTimeout(() => setCopiedIndex(null), 1800);
  };

  const renderDiffLines = (patchText) => {
    if (!patchText) return null;
    return (
      <div className="diff-box">
        {patchText.split("\n").map((line, i) => {
          let cls = "diff-line ctx";
          if (line.startsWith("+") && !line.startsWith("+++")) cls = "diff-line add";
          else if (line.startsWith("-") && !line.startsWith("---")) cls = "diff-line del";
          return <div key={i} className={cls}>{line || " "}</div>;
        })}
      </div>
    );
  };

  const tabTitles = {
    home: "Home",
    overview: "Dashboard",
    repo: "Repository Audit",
    code: "Code Runner",
    prs: "Pull Requests"
  };

  const filteredPulls = pulls.filter(
    p => !prSearchQuery ||
      p.title.toLowerCase().includes(prSearchQuery.toLowerCase()) ||
      p.repo.toLowerCase().includes(prSearchQuery.toLowerCase())
  );

  return (
    <div className="app-shell">
      <div
        className={"mobile-backdrop " + (mobileNavOpen ? "open" : "")}
        onClick={() => setMobileNavOpen(false)}
        aria-hidden="true"
      />

      {/* Left Navigation Sidebar */}
      <aside className={"sidebar " + (mobileNavOpen ? "open" : "")} aria-label="Primary Navigation">
        <div style={{ display: "flex", alignItems: "center", borderBottom: "1px solid var(--border-hairline)" }}>
          <button className="brand-btn" style={{ borderBottom: "none" }} onClick={() => navigateTo("home")} aria-label="ReviewPilot Home">
            <div className="brand-left">
              <div className="brand-mark"><Shield size={14}/></div>
              <span>ReviewPilot</span>
            </div>
            <span className="brand-tag">v0.2</span>
          </button>
          <button
            className="btn btn-ghost btn-icon mobile-close-btn"
            style={{ marginRight: "8px" }}
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={15}/>
          </button>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-label">Workbench</div>
          <button
            className={"nav-link " + (activeTab === "home" ? "active" : "")}
            aria-current={activeTab === "home" ? "page" : undefined}
            onClick={() => navigateTo("home")}
          >
            <Home size={15}/><span>Overview & Guide</span>
          </button>
          <button
            className={"nav-link " + (activeTab === "overview" ? "active" : "")}
            aria-current={activeTab === "overview" ? "page" : undefined}
            onClick={() => navigateTo("overview")}
          >
            <LayoutDashboard size={15}/><span>Dashboard</span>
          </button>
          <button
            className={"nav-link " + (activeTab === "repo" ? "active" : "")}
            aria-current={activeTab === "repo" ? "page" : undefined}
            onClick={() => navigateTo("repo")}
          >
            <Globe size={15}/><span>Repository Audit</span>
          </button>
          <button
            className={"nav-link " + (activeTab === "code" ? "active" : "")}
            aria-current={activeTab === "code" ? "page" : undefined}
            onClick={() => navigateTo("code")}
          >
            <Code2 size={15}/><span>Code Runner</span>
          </button>
          <button
            className={"nav-link " + (activeTab === "prs" ? "active" : "")}
            aria-current={activeTab === "prs" ? "page" : undefined}
            onClick={() => navigateTo("prs")}
          >
            <GitPullRequest size={15}/><span>Pull Requests</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="footer-status-row">
            <span className="footer-status-left">
              <span className={"dot " + (apiStatus === "Online" ? "online" : "offline")}/>
              Review Engine
            </span>
            <span style={{ fontWeight: 600, color: apiStatus === "Online" ? "var(--success)" : "var(--danger)" }}>
              {apiStatus}
            </span>
          </div>
          <div className="footer-status-row">
            <span className="footer-status-left">
              <span className="dot online"/>
              {isSupabaseConfigured() ? "Supabase Auth" : "PBKDF2 600k"}
            </span>
            <span style={{ fontWeight: 600, color: "var(--success)" }}>Active</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="btn btn-ghost btn-icon mobile-menu-btn"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
            >
              <Menu size={16}/>
            </button>
            <div className="breadcrumb">
              <span className="breadcrumb-root">ReviewPilot</span>
              <span className="breadcrumb-sep">/</span>
              <strong>{tabTitles[activeTab]}</strong>
            </div>
          </div>

          <div className="topbar-actions">
            <button className="status-chip" onClick={fetchLiveState} title="Refresh API health">
              <span className={"dot " + (apiStatus === "Online" ? "online" : "offline")}/>
              <span className="status-chip-text">{apiStatus === "Online" ? "API Online" : apiStatus}</span>
            </button>

            <button
              className="btn btn-ghost btn-icon"
              aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun size={15}/> : <Moon size={15}/>}
            </button>

            <button
              className="btn btn-ghost btn-icon"
              aria-label="Supabase Settings"
              title="Supabase Settings"
              onClick={() => { setAuthMode("config"); setAuthError(""); setAuthSuccess(""); setAuthModalOpen(true); }}
            >
              <Settings size={15}/>
            </button>

            {user ? (
              <div style={{ position: "relative" }}>
                <button className="btn btn-secondary" onClick={() => setUserMenuOpen(!userMenuOpen)}>
                  <User size={14}/>
                  <span>@{user.username}</span>
                </button>
                {userMenuOpen && (
                  <div className="dropdown" role="menu">
                    <div style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-hairline)", marginBottom: "4px" }}>
                      <div style={{ fontWeight: 600, fontSize: "12.5px" }}>{user.full_name || user.username}</div>
                      <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>{user.email}</div>
                    </div>
                    <button className="dropdown-btn" role="menuitem" onClick={() => { setUserMenuOpen(false); loadEmails(); }}>
                      <Mail size={14}/><span>Confirmation Emails</span>
                    </button>
                    <button className="dropdown-btn danger" role="menuitem" onClick={handleSignOut}>
                      <LogOut size={14}/><span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                className="btn btn-primary"
                onClick={() => { setAuthMode("signin"); setAuthError(""); setAuthSuccess(""); setAuthModalOpen(true); }}
              >
                <LogIn size={14}/><span>Sign in</span>
              </button>
            )}
          </div>
        </header>

        <main className="page-container">
          {/* LANDING / HOME VIEW */}
          {activeTab === "home" && (
            <div>
              <section className="hero-split">
                <div>
                  <div className="hero-eyebrow">
                    <Shield size={13}/>
                    <span>Multi-Agent Pull Request Auditor</span>
                  </div>
                  <h1 className="hero-title">Catch injection flaws, leaked credentials, and logic bugs before merge.</h1>
                  <p className="hero-desc">
                    ReviewPilot parses unified Git diffs and raw source code across Python, JavaScript, Go, Rust, Java, and C/C++.
                    Four specialized agents flag OWASP risks, resource leaks, and layer violations with concrete unified patches.
                  </p>
                  <div className="hero-cta-row">
                    <button className="btn btn-primary" onClick={() => navigateTo("repo")}>
                      <Globe size={14}/><span>Audit a Repository</span>
                    </button>
                    <button className="btn btn-secondary" onClick={() => navigateTo("code")}>
                      <Code2 size={14}/><span>Open Code Runner</span>
                    </button>
                    <button className="btn btn-ghost" onClick={() => navigateTo("overview")}>
                      <span>View Dashboard</span><ArrowRight size={13}/>
                    </button>
                  </div>
                </div>

                {/* Live Diff Preview Workbench */}
                <div className="hero-preview" aria-label="Sample Security Finding Preview">
                  <div className="hero-preview-bar">
                    <span>db.py · Line 3 · SecurityAgent</span>
                    <span className="sev-pill sev-critical">Critical</span>
                  </div>
                  <div className="hero-preview-body">
                    <div style={{ fontWeight: 600, fontSize: "13.5px" }}>Potential SQL Injection vulnerability</div>
                    <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                      Query string constructed via f-string interpolation instead of parameterized placeholders.
                    </div>
                    {renderDiffLines(
                      `- query = f"SELECT id, name FROM users WHERE id = '{user_id}'"\n` +
                      `- cursor.execute(query)\n` +
                      `+ cursor.execute("SELECT id, name FROM users WHERE id = ?", [user_id])`
                    )}
                  </div>
                </div>
              </section>

              <section className="pipeline-strip" aria-label="Review Pipeline Stages">
                <div className="pipeline-step">
                  <div className="step-num">01 / DIFF PARSER</div>
                  <div className="step-title">Line-Accurate Hunk Mapping</div>
                  <div className="step-desc">Indexes only added lines in non-binary patches so comments land on exact PR coordinates.</div>
                </div>
                <div className="pipeline-step">
                  <div className="step-num">02 / FOUR AGENTS</div>
                  <div className="step-title">Security, Static, Style & Arch</div>
                  <div className="step-desc">Scans for AWS/GitHub tokens, SQLi, command injection, bare excepts, and layer leaks.</div>
                </div>
                <div className="pipeline-step">
                  <div className="step-num">03 / REDUCER</div>
                  <div className="step-title">Severity-First Deduplication</div>
                  <div className="step-desc">Filters low-confidence noise (&lt;0.60) and keeps the highest-impact finding per line.</div>
                </div>
                <div className="pipeline-step">
                  <div className="step-num">04 / ENCRYPTED LOG</div>
                  <div className="step-title">AES-256-GCM Persistence</div>
                  <div className="step-desc">Stores findings, summaries, and auth email logs encrypted at rest inside SQLite.</div>
                </div>
              </section>

              <section className="surface">
                <div className="surface-head" style={{ marginBottom: 0 }}>
                  <div>
                    <div className="surface-title">Ready to inspect a live repository or snippet?</div>
                    <div className="surface-desc">
                      {metricsLoaded
                        ? `Currently tracking ${pluralize(metrics.total_prs, "audited pull request")} with an average score of ${metrics.accuracy}/100.`
                        : "Connect to the live FastAPI engine to inspect pull requests or audit any public GitHub target."}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button className="btn btn-secondary" onClick={() => window.open("https://github.com/Mahirlokare/ai-code-reviewer", "_blank", "noopener,noreferrer")}>
                      <Github size={14}/><span>Source on GitHub</span>
                    </button>
                    <button className="btn btn-primary" onClick={() => navigateTo("overview")}>
                      <span>Open Dashboard</span><ArrowRight size={13}/>
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* TAB 1: DASHBOARD OVERVIEW */}
          {activeTab === "overview" && (
            <div>
              <div className="page-head">
                <div>
                  <h1 className="page-title">Dashboard</h1>
                  <p className="page-subtitle">Real-time review telemetry, pull request ledger, and quick repository audit.</p>
                </div>
                <button className="btn btn-primary" onClick={() => navigateTo("code")}>
                  <Play size={13}/><span>Open Code Runner</span>
                </button>
              </div>

              {/* Single Cohesive Metric Ledger Strip */}
              <div className="metric-ledger">
                <div className="metric-cell">
                  <div className="metric-label"><span>Pull Requests Audited</span><GitPullRequest size={14}/></div>
                  <div className="metric-val">{metricsLoaded ? metrics.total_prs : <span className="skeleton-line"/>}</div>
                  <div className="metric-hint">Persisted in SQLite</div>
                </div>
                <div className="metric-cell">
                  <div className="metric-label"><span>Total Findings</span><AlertTriangle size={14}/></div>
                  <div className="metric-val">{metricsLoaded ? metrics.issues_caught : <span className="skeleton-line"/>}</div>
                  <div className="metric-hint">Across 4 review agents</div>
                </div>
                <div className="metric-cell">
                  <div className="metric-label"><span>Critical &amp; High Blocked</span><Shield size={14}/></div>
                  <div className="metric-val">{metricsLoaded ? metrics.critical_blocked : <span className="skeleton-line"/>}</div>
                  <div className="metric-hint">OWASP &amp; credential rules</div>
                </div>
                <div className="metric-cell">
                  <div className="metric-label"><span>Avg Quality Score</span><CheckCircle2 size={14}/></div>
                  <div className="metric-val">{metricsLoaded ? `${metrics.accuracy}%` : <span className="skeleton-line"/>}</div>
                  <div className="metric-hint">Passing threshold ≥80%</div>
                </div>
              </div>

              {/* Asymmetric 7:5 Split: Recent PRs Table on Left, Quick Audit + Security Posture on Right */}
              <div className="overview-split">
                <div className="surface">
                  <div className="surface-head">
                    <div>
                      <div className="surface-title">Recent Pull Requests</div>
                      <div className="surface-desc">Click any row to inspect findings and patches</div>
                    </div>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <input
                        type="text"
                        className="input"
                        style={{ width: "180px", height: "30px", fontSize: "12px" }}
                        placeholder="Filter PR or repo..."
                        aria-label="Filter pull requests"
                        value={prSearchQuery}
                        onChange={e => setPrSearchQuery(e.target.value)}
                      />
                      <button className="btn btn-ghost btn-sm" onClick={() => navigateTo("prs")}>All →</button>
                    </div>
                  </div>

                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Pull Request</th>
                          <th>Repository</th>
                          <th>Findings</th>
                          <th>Score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredPulls.length === 0 ? (
                          <tr>
                            <td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)", padding: "24px" }}>
                              {metricsLoaded ? "No matching pull requests found." : "Loading pull requests..."}
                            </td>
                          </tr>
                        ) : (
                          filteredPulls.slice(0, 6).map((p, idx) => (
                            <tr key={idx} style={{ cursor: "pointer" }} onClick={() => setSelectedPr(p)}>
                              <td>
                                <div style={{ fontWeight: 600 }}>{p.id} {p.title}</div>
                                <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>@{p.author}</div>
                              </td>
                              <td style={{ fontFamily: "var(--font-mono)", fontSize: "12px", color: "var(--text-secondary)" }}>{p.repo}</td>
                              <td><span className="sev-pill sev-low">{pluralize(p.findings?.length || 0, "issue")}</span></td>
                              <td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, color: p.score >= 80 ? "var(--success)" : p.score >= 60 ? "var(--warning)" : "var(--danger)" }}>
                                {p.score}/100
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  <div className="surface">
                    <div className="surface-head">
                      <div>
                        <div className="surface-title">Quick Repository Audit</div>
                        <div className="surface-desc">Audit any public GitHub repo, PR, or commit</div>
                      </div>
                      <button className="btn btn-ghost btn-sm" onClick={() => navigateTo("repo")}>Expand →</button>
                    </div>
                    <div className="input-row">
                      <input
                        type="text"
                        className="input"
                        aria-label="GitHub repository URL or slug"
                        placeholder="owner/repo or PR URL"
                        value={repoInput}
                        onChange={e => setRepoInput(e.target.value)}
                      />
                      <button className="btn btn-primary" disabled={repoBusy || !repoInput.trim()} onClick={runRepoReview}>
                        {repoBusy ? "Auditing..." : "Audit"}
                      </button>
                    </div>
                    <div className="chip-row">
                      <button className="chip" onClick={() => setRepoInput("pallets/flask")}>pallets/flask</button>
                      <button className="chip" onClick={() => setRepoInput("fastapi/fastapi")}>fastapi/fastapi</button>
                      <button className="chip" onClick={() => setRepoInput("Mahirlokare/ai-code-reviewer")}>ai-code-reviewer</button>
                    </div>
                    {repoError && <div className="alert alert-error"><AlertTriangle size={14}/><span>{repoError}</span></div>}
                    {repoResult && (
                      <div className="alert alert-success" style={{ justifyContent: "space-between" }}>
                        <span><strong>{repoResult.pull_request}</strong> · {repoResult.score}/100</span>
                        <button className="btn btn-secondary btn-sm" onClick={() => navigateTo("repo")}>Inspect</button>
                      </div>
                    )}
                  </div>

                  <div className="surface">
                    <div className="surface-head" style={{ marginBottom: "10px" }}>
                      <div className="surface-title">Security &amp; Pipeline Posture</div>
                      <span className="tag-active">Hardened</span>
                    </div>
                    <div className="footer-status-row"><span>OWASP &amp; Secret Scanner</span><span style={{ color: "var(--success)", fontWeight: 600 }}>Enforcing</span></div>
                    <div className="footer-status-row"><span>At-Rest Storage</span><span style={{ color: "var(--success)", fontWeight: 600 }}>AES-256-GCM</span></div>
                    <div className="footer-status-row"><span>Auth Hashing</span><span style={{ color: "var(--success)", fontWeight: 600 }}>PBKDF2 600k</span></div>
                    <div className="footer-status-row"><span>External Font CDNs</span><span style={{ color: "var(--success)", fontWeight: 600 }}>Blocked (CSP)</span></div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: REPOSITORY AUDIT */}
          {activeTab === "repo" && (
            <div>
              <div className="page-head">
                <div>
                  <h1 className="page-title">Repository Audit</h1>
                  <p className="page-subtitle">Analyze any public GitHub repository, pull request, commit, or file URL.</p>
                </div>
              </div>

              <div className="surface" style={{ marginBottom: "20px" }}>
                <div className="input-row">
                  <input
                    type="text"
                    className="input"
                    aria-label="GitHub target URL or slug"
                    placeholder="https://github.com/owner/repo, owner/repo#12, or commit URL"
                    value={repoInput}
                    onChange={e => setRepoInput(e.target.value)}
                  />
                  <button className="btn btn-primary" disabled={repoBusy || !repoInput.trim()} onClick={runRepoReview}>
                    {repoBusy ? "Auditing..." : "Audit Repository"}
                  </button>
                </div>
                <div className="chip-row">
                  <span style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>Presets:</span>
                  <button className="chip" onClick={() => setRepoInput("pallets/flask")}>pallets/flask</button>
                  <button className="chip" onClick={() => setRepoInput("fastapi/fastapi")}>fastapi/fastapi</button>
                  <button className="chip" onClick={() => setRepoInput("Mahirlokare/ai-code-reviewer")}>Mahirlokare/ai-code-reviewer</button>
                </div>
                {repoError && <div className="alert alert-error"><AlertTriangle size={14}/><span>{repoError}</span></div>}
                {repoSuccess && <div className="alert alert-success"><CheckCircle2 size={14}/><span>{repoSuccess}</span></div>}
              </div>

              {repoResult && (
                <div className="audit-split">
                  <div className="surface">
                    <div className="surface-desc">Quality Score</div>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: "34px", fontWeight: 700, margin: "4px 0 8px", color: repoResult.score >= 80 ? "var(--success)" : "var(--warning)" }}>
                      {repoResult.score}/100
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--text-secondary)", marginBottom: "16px" }}>
                      {repoResult.pull_request} · {pluralize(repoResult.analyzed_lines, "line")} analyzed
                    </div>
                    <div className="nav-section-label" style={{ paddingLeft: 0 }}>Filter by Severity</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "6px" }}>
                      {["all", "critical", "high", "medium", "low"].map(sev => (
                        <button
                          key={sev}
                          className={"nav-link " + (repoSeverityFilter === sev ? "active" : "")}
                          style={{ justifyContent: "space-between", padding: "6px 10px" }}
                          onClick={() => setRepoSeverityFilter(sev)}
                        >
                          <span style={{ textTransform: "capitalize" }}>{sev}</span>
                          <span style={{ fontFamily: "var(--font-mono)", fontSize: "11.5px" }}>
                            {sev === "all" ? repoResult.findings?.length || 0 : repoResult.findings?.filter(f => f.severity === sev).length || 0}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                    {repoResult.findings
                      ?.filter(f => repoSeverityFilter === "all" || f.severity === repoSeverityFilter)
                      .map((f, i) => (
                        <div key={i} className={"finding-card " + (f.severity || "medium")}>
                          <div className="finding-top">
                            <span className="finding-title">{f.title}</span>
                            <span className={"sev-pill sev-" + (f.severity || "medium")}>{f.severity}</span>
                          </div>
                          <div style={{ fontFamily: "var(--font-mono)", fontSize: "11px", color: "var(--text-muted)", marginBottom: "6px" }}>
                            {f.file_path || "file"} : Line {f.line || "—"} · {f.agent || "security"}
                          </div>
                          <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>{f.description}</div>
                          {f.suggestion && (
                            <div>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "8px" }}>
                                <span style={{ fontSize: "11px", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>Remediation Patch</span>
                                <button className="btn btn-ghost btn-sm" onClick={() => copyPatch(f.suggestion, i)}>
                                  {copiedIndex === i ? <Check size={12}/> : <Copy size={12}/>}
                                  {copiedIndex === i ? "Copied" : "Copy"}
                                </button>
                              </div>
                              {renderDiffLines(f.suggestion)}
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CODE RUNNER */}
          {activeTab === "code" && (
            <div>
              <div className="page-head">
                <div>
                  <h1 className="page-title">Code Runner</h1>
                  <p className="page-subtitle">Test multi-language snippets against security, static analysis, and style rules.</p>
                </div>
              </div>

              <div className="ide-split">
                <div className="surface">
                  <div className="lang-tabs">
                    {Object.entries(MULTI_LANG_PRESETS).map(([k, p]) => (
                      <button
                        key={k}
                        className={"lang-tab " + (selectedLang === k ? "active" : "")}
                        onClick={() => {
                          setSelectedLang(k);
                          setCodeSnippet(p.sample);
                          setCodeResult(null);
                          setCodeError("");
                        }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "var(--text-muted)", fontFamily: "var(--font-mono)", marginBottom: "8px" }}>
                    <span>snippet.{MULTI_LANG_PRESETS[selectedLang].ext}</span>
                    <span>{codeSnippet.split("\n").length} lines · {codeSnippet.length} chars</span>
                  </div>

                  <textarea
                    className="code-editor"
                    aria-label="Source code snippet editor"
                    value={codeSnippet}
                    onChange={e => setCodeSnippet(e.target.value)}
                    placeholder="Paste your source code here..."
                  />

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "12px" }}>
                    <span style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>OWASP Top 10 · AST · Style</span>
                    <button className="btn btn-primary" disabled={codeBusy || !codeSnippet.trim()} onClick={runCodeReview}>
                      <Play size={13}/><span>{codeBusy ? "Analyzing..." : "Run Analysis"}</span>
                    </button>
                  </div>
                  {codeError && <div className="alert alert-error"><AlertTriangle size={14}/><span>{codeError}</span></div>}
                </div>

                <div className="surface">
                  {codeResult ? (
                    <div>
                      <div className="surface-head">
                        <div>
                          <div className="surface-title">Analysis Findings</div>
                          <div className="surface-desc">{pluralize(codeResult.findings?.length || 0, "issue")} in {selectedLang}</div>
                        </div>
                        <span className="tag-active">{codeResult.engine}</span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                        {codeResult.findings?.length === 0 ? (
                          <div className="alert alert-success"><CheckCircle2 size={15}/><span>No issues detected in this snippet.</span></div>
                        ) : (
                          codeResult.findings?.map((f, i) => (
                            <div key={i} className={"finding-card " + (f.severity || "medium")}>
                              <div className="finding-top">
                                <span className="finding-title">{f.title}</span>
                                <span className={"sev-pill sev-" + (f.severity || "medium")}>{f.severity}</span>
                              </div>
                              <div style={{ fontFamily: "var(--font-mono)", fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                                Line {f.line || "—"} · {f.agent}
                              </div>
                              <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>{f.description}</div>
                              {f.suggestion && renderDiffLines(f.suggestion)}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ) : (
                    <div style={{ height: "100%", minHeight: "320px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", gap: "10px", color: "var(--text-muted)" }}>
                      <Terminal size={26}/>
                      <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>Inspection Output</div>
                      <div style={{ fontSize: "12.5px", maxWidth: "300px" }}>
                        Select a language preset or paste code on the left, then click <strong>Run Analysis</strong>.
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: PULL REQUESTS */}
          {activeTab === "prs" && (
            <div>
              <div className="page-head">
                <div>
                  <h1 className="page-title">Pull Requests History</h1>
                  <p className="page-subtitle">Encrypted audit records stored in SQLite. Select any row to inspect findings.</p>
                </div>
                <input
                  type="text"
                  className="input"
                  style={{ width: "240px" }}
                  aria-label="Filter pull requests"
                  placeholder="Filter pull requests..."
                  value={prSearchQuery}
                  onChange={e => setPrSearchQuery(e.target.value)}
                />
              </div>

              <div className="surface" style={{ padding: 0, overflow: "hidden" }}>
                <div className="table-wrap" style={{ border: "none" }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Pull Request</th>
                        <th>Repository</th>
                        <th>Author</th>
                        <th>Findings</th>
                        <th>Score</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPulls.map((p, idx) => (
                        <tr key={idx} style={{ cursor: "pointer" }} onClick={() => setSelectedPr(p)}>
                          <td style={{ fontWeight: 600 }}>{p.id} {p.title}</td>
                          <td style={{ fontFamily: "var(--font-mono)", fontSize: "12px", color: "var(--text-secondary)" }}>{p.repo}</td>
                          <td style={{ color: "var(--text-muted)" }}>@{p.author}</td>
                          <td><span className="sev-pill sev-low">{pluralize(p.findings?.length || 0, "finding")}</span></td>
                          <td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, color: p.score >= 80 ? "var(--success)" : p.score >= 60 ? "var(--warning)" : "var(--danger)" }}>
                            {p.score}/100
                          </td>
                          <td style={{ fontSize: "12px", color: "var(--text-secondary)" }}>{p.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>

        <footer className="site-footer">
          <span>ReviewPilot · Automated Multi-Agent Code Review Workbench</span>
          <span>Advisory analysis · Zero Google Fonts · AES-256-GCM at rest</span>
        </footer>
      </div>

      {/* PR Inspection Modal */}
      {selectedPr && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Pull Request Inspection" onClick={e => { if (e.target === e.currentTarget) setSelectedPr(null); }}>
          <div className="modal" style={{ width: "min(680px, 100%)" }}>
            <div className="surface-head">
              <div>
                <div className="surface-title">{selectedPr.id}: {selectedPr.title}</div>
                <div className="surface-desc">{selectedPr.repo} · @{selectedPr.author} · Score {selectedPr.score}/100</div>
              </div>
              <button className="btn btn-ghost btn-icon" aria-label="Close modal" onClick={() => setSelectedPr(null)}><X size={16}/></button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {selectedPr.findings?.map((f, i) => (
                <div key={i} className={"finding-card " + (f.severity || "medium")}>
                  <div className="finding-top">
                    <span className="finding-title">{f.title}</span>
                    <span className={"sev-pill sev-" + (f.severity || "medium")}>{f.severity}</span>
                  </div>
                  <div style={{ fontFamily: "var(--font-mono)", fontSize: "11px", color: "var(--text-muted)", marginBottom: "4px" }}>
                    {f.file_path || "source.py"} : Line {f.line || "—"}
                  </div>
                  <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>{f.description}</div>
                  {f.suggestion && renderDiffLines(f.suggestion)}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Auth & Supabase Modal */}
      {authModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Authentication" onClick={e => { if (e.target === e.currentTarget) setAuthModalOpen(false); }}>
          <div className="modal" style={{ width: "min(440px, 100%)" }}>
            <div className="surface-head">
              <div>
                <div className="surface-title">
                  {authMode === "signup" && "Create Account"}
                  {authMode === "signin" && "Sign In"}
                  {authMode === "config" && "Supabase Settings"}
                </div>
                <div className="surface-desc">
                  {isSupabaseConfigured() ? "Managed by Supabase Auth" : "PBKDF2 600k + AES-256-GCM Protected"}
                </div>
              </div>
              <button className="btn btn-ghost btn-icon" aria-label="Close modal" onClick={() => setAuthModalOpen(false)}><X size={16}/></button>
            </div>

            <div className="segmented">
              <button type="button" className={"seg-btn " + (authMode === "signin" ? "active" : "")} onClick={() => { setAuthMode("signin"); setAuthError(""); setAuthSuccess(""); }}>Sign In</button>
              <button type="button" className={"seg-btn " + (authMode === "signup" ? "active" : "")} onClick={() => { setAuthMode("signup"); setAuthError(""); setAuthSuccess(""); }}>Sign Up</button>
              <button type="button" className={"seg-btn " + (authMode === "config" ? "active" : "")} onClick={() => { setAuthMode("config"); setAuthError(""); setAuthSuccess(""); }}>Supabase</button>
            </div>

            <form onSubmit={handleAuth} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {authMode === "config" ? (
                <>
                  <div>
                    <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--text-muted)", marginBottom: "4px" }}>SUPABASE PROJECT URL</label>
                    <input type="url" className="input" placeholder="https://your-project.supabase.co" value={sbUrl} onChange={e => setSbUrl(e.target.value)}/>
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--text-muted)", marginBottom: "4px" }}>SUPABASE ANON KEY</label>
                    <input type="password" className="input" placeholder="eyJ..." value={sbKey} onChange={e => setSbKey(e.target.value)}/>
                  </div>
                  <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>Save Configuration</button>
                </>
              ) : (
                <>
                  {authMode === "signup" && (
                    <div>
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--text-muted)", marginBottom: "4px" }}>FULL NAME (OPTIONAL)</label>
                      <input type="text" className="input" placeholder="Alex Mercer" value={authFullName} onChange={e => setAuthFullName(e.target.value)}/>
                    </div>
                  )}
                  <div>
                    <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--text-muted)", marginBottom: "4px" }}>EMAIL ADDRESS</label>
                    <input type="email" required className="input" placeholder="developer@company.com" value={authEmail} onChange={e => setAuthEmail(e.target.value)}/>
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "var(--text-muted)", marginBottom: "4px" }}>PASSWORD</label>
                    <input type="password" required className="input" placeholder="Minimum 6 characters" value={authPassword} onChange={e => setAuthPassword(e.target.value)}/>
                  </div>
                  {authError && <div className="alert alert-error" style={{ marginTop: 0 }}><span>{authError}</span></div>}
                  {authSuccess && <div className="alert alert-success" style={{ marginTop: 0 }}><CheckCircle2 size={14}/><span>{authSuccess}</span></div>}
                  <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={authBusy}>
                    {authBusy ? "Processing..." : authMode === "signup" ? "Create Account" : "Sign In"}
                  </button>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Email Log Modal */}
      {emailModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirmation Emails" onClick={e => { if (e.target === e.currentTarget) setEmailModalOpen(false); }}>
          <div className="modal" style={{ width: "min(640px, 100%)" }}>
            <div className="surface-head">
              <div>
                <div className="surface-title">Confirmation Emails</div>
                <div className="surface-desc">Decrypted notification log for your authenticated account</div>
              </div>
              <button className="btn btn-ghost btn-icon" aria-label="Close modal" onClick={() => setEmailModalOpen(false)}><X size={16}/></button>
            </div>
            {emailLoading ? (
              <div style={{ padding: "20px", textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
            ) : sentEmails.length === 0 ? (
              <div style={{ padding: "20px", textAlign: "center", color: "var(--text-muted)" }}>No email records found for your session.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {sentEmails.map(eml => (
                  <div key={eml.id} className="finding-card info">
                    <div className="finding-top">
                      <span className="finding-title">{eml.subject}</span>
                      <span className="tag-active">{eml.status}</span>
                    </div>
                    <div style={{ fontSize: "11.5px", color: "var(--text-muted)", marginBottom: "8px" }}>
                      To: {eml.recipient} · {new Date(eml.created_at * 1000).toLocaleString()}
                    </div>
                    <pre style={{ background: "var(--bg-input)", padding: "10px", borderRadius: "6px", border: "1px solid var(--border-hairline)", fontSize: "12px", fontFamily: "var(--font-sans)", whiteSpace: "pre-wrap", margin: 0 }}>
                      {eml.body_text}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
