import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  AlertTriangle, Check, CheckCircle2, Code2, Copy, GitPullRequest,
  Globe, LayoutDashboard, LogIn, LogOut, Mail, Moon, Play,
  Settings, Shield, Sun, Terminal, User, X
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

function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem("reviewpilot_theme") || "dark");
  const [activeTab, setActiveTab] = useState("overview");
  const [apiStatus, setApiStatus] = useState("Checking");
  const [pulls, setPulls] = useState([]);
  const [metrics, setMetrics] = useState({
    total_prs: 0,
    issues_caught: 0,
    critical_blocked: 0,
    accuracy: 95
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
        safeFetchJson(API_BASE + "/api/v1/pull-requests")
          .then(data => { if (Array.isArray(data)) setPulls(data); })
          .catch(() => {});

        safeFetchJson(API_BASE + "/api/v1/metrics")
          .then(m => {
            setMetrics({
              total_prs: m.total_pull_requests || 0,
              issues_caught: m.total_findings || 0,
              critical_blocked: m.critical_issues_blocked || 0,
              accuracy: m.average_quality_score || 95,
            });
          })
          .catch(() => {});
      })
      .catch(() => setApiStatus("Offline"));
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    setAuthSuccess("");

    try {
      if (authMode === "config") {
        setCustomSupabaseConfig(sbUrl, sbKey);
        setAuthSuccess("Supabase configuration saved for this session.");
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
    overview: "Overview",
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
      {/* Left Navigation Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-left">
            <div className="brand-mark"><Shield size={15}/></div>
            <span>ReviewPilot</span>
          </div>
          <span className="brand-version">v0.2</span>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-group-label">Workspace</div>
          <button className={"nav-link " + (activeTab === "overview" ? "active" : "")} onClick={() => setActiveTab("overview")}>
            <LayoutDashboard size={16}/><span>Overview</span>
          </button>
          <button className={"nav-link " + (activeTab === "repo" ? "active" : "")} onClick={() => setActiveTab("repo")}>
            <Globe size={16}/><span>Repository Audit</span>
          </button>
          <button className={"nav-link " + (activeTab === "code" ? "active" : "")} onClick={() => setActiveTab("code")}>
            <Code2 size={16}/><span>Code Runner</span>
          </button>
          <button className={"nav-link " + (activeTab === "prs" ? "active" : "")} onClick={() => setActiveTab("prs")}>
            <GitPullRequest size={16}/><span>Pull Requests</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="health-panel">
            <div className="health-row">
              <span className="health-label">
                <span className={"dot " + (apiStatus === "Online" ? "online" : "offline")}/>
                Review Engine
              </span>
              <span style={{ fontWeight: 600, color: apiStatus === "Online" ? "var(--success)" : "var(--danger)" }}>
                {apiStatus}
              </span>
            </div>
            <div className="health-row">
              <span className="health-label">
                <span className="dot online"/>
                {isSupabaseConfigured() ? "Supabase Auth" : "PBKDF2 Auth"}
              </span>
              <span style={{ fontWeight: 600, color: "var(--success)" }}>Active</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-breadcrumb">
            <span>ReviewPilot</span>
            <span>/</span>
            <strong>{tabTitles[activeTab]}</strong>
          </div>

          <div className="topbar-actions">
            <div className="status-chip" onClick={fetchLiveState} title="Refresh API status">
              <span className={"dot " + (apiStatus === "Online" ? "online" : "offline")}/>
              <span>{apiStatus === "Online" ? "API Online" : "Connecting"}</span>
            </div>

            <button
              className="btn btn-ghost btn-icon"
              title={theme === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme"}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun size={15}/> : <Moon size={15}/>}
            </button>

            <button
              className="btn btn-ghost btn-icon"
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
                  <div className="dropdown">
                    <div style={{ padding: "8px 10px", borderBottom: "1px solid var(--border-subtle)", marginBottom: "4px" }}>
                      <div style={{ fontWeight: 600, fontSize: "12.5px" }}>{user.full_name || user.username}</div>
                      <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>{user.email}</div>
                    </div>
                    <button className="dropdown-btn" onClick={() => { setUserMenuOpen(false); loadEmails(); }}>
                      <Mail size={14}/><span>Confirmation Emails</span>
                    </button>
                    <button className="dropdown-btn danger" onClick={handleSignOut}>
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
          {/* TAB 1: OVERVIEW */}
          {activeTab === "overview" && (
            <div>
              <div className="page-head">
                <div>
                  <h1 className="page-title">Code Review Dashboard</h1>
                  <p className="page-subtitle">Automated security scanning, static analysis, and pull request quality tracking.</p>
                </div>
                <button className="btn btn-primary" onClick={() => setActiveTab("code")}>
                  <Play size={13}/><span>Open Code Runner</span>
                </button>
              </div>

              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-top"><span>Pull Requests Audited</span><GitPullRequest size={15}/></div>
                  <div className="kpi-value">{metrics.total_prs}</div>
                  <div className="kpi-foot">Persisted in SQLite</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-top"><span>Total Findings</span><AlertTriangle size={15}/></div>
                  <div className="kpi-value">{metrics.issues_caught}</div>
                  <div className="kpi-foot">Across 4 review agents</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-top"><span>Critical & High Blocked</span><Shield size={15}/></div>
                  <div className="kpi-value">{metrics.critical_blocked}</div>
                  <div className="kpi-foot">OWASP & secret checks</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-top"><span>Avg Quality Score</span><CheckCircle2 size={15}/></div>
                  <div className="kpi-value">{metrics.accuracy}%</div>
                  <div className="kpi-foot">Target threshold ≥80%</div>
                </div>
              </div>

              <div className="overview-grid">
                <div className="surface-card no-mb">
                  <div className="card-head">
                    <div>
                      <div className="card-title">Quick Repository Audit</div>
                      <div className="card-subtitle">Enter any public GitHub repo slug, PR URL, or commit URL</div>
                    </div>
                    <button className="btn btn-ghost btn-sm" onClick={() => setActiveTab("repo")}>Full View →</button>
                  </div>
                  <div className="input-group">
                    <input
                      type="text"
                      className="input"
                      placeholder="owner/repo or https://github.com/owner/repo"
                      value={repoInput}
                      onChange={e => setRepoInput(e.target.value)}
                    />
                    <button className="btn btn-primary" disabled={repoBusy || !repoInput.trim()} onClick={runRepoReview}>
                      {repoBusy ? "Auditing..." : "Audit"}
                    </button>
                  </div>
                  <div className="chip-row">
                    <span style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>Presets:</span>
                    <button className="chip-btn" onClick={() => setRepoInput("pallets/flask")}>pallets/flask</button>
                    <button className="chip-btn" onClick={() => setRepoInput("fastapi/fastapi")}>fastapi/fastapi</button>
                    <button className="chip-btn" onClick={() => setRepoInput("Mahirlokare/ai-code-reviewer")}>Mahirlokare/ai-code-reviewer</button>
                  </div>
                  {repoError && <div className="alert alert-error"><AlertTriangle size={14}/><span>{repoError}</span></div>}
                  {repoResult && (
                    <div className="alert alert-success" style={{ justifyContent: "space-between" }}>
                      <span><strong>{repoResult.pull_request}</strong> — Score {repoResult.score}/100 ({repoResult.findings?.length || 0} findings)</span>
                      <button className="btn btn-secondary btn-sm" onClick={() => setActiveTab("repo")}>Inspect</button>
                    </div>
                  )}
                </div>

                <div className="surface-card no-mb">
                  <div className="card-head">
                    <div>
                      <div className="card-title">Active Review Pipeline</div>
                      <div className="card-subtitle">Security & encryption controls</div>
                    </div>
                  </div>
                  <div className="pipeline-list">
                    <div className="pipeline-row"><span>OWASP Security Agent</span><span className="tag-active">ENFORCING</span></div>
                    <div className="pipeline-row"><span>Static & AST Analysis</span><span className="tag-active">ACTIVE</span></div>
                    <div className="pipeline-row"><span>Style & Architecture</span><span className="tag-active">ACTIVE</span></div>
                    <div className="pipeline-row"><span>AES-256-GCM Storage</span><span className="tag-active">ENCRYPTED</span></div>
                  </div>
                </div>
              </div>

              <div className="surface-card no-mb">
                <div className="card-head">
                  <div>
                    <div className="card-title">Recent Pull Requests</div>
                    <div className="card-subtitle">Click any row to inspect findings and remediation patches</div>
                  </div>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    <input
                      type="text"
                      className="input"
                      style={{ width: "210px", height: "30px", fontSize: "12px" }}
                      placeholder="Filter PR or repo..."
                      value={prSearchQuery}
                      onChange={e => setPrSearchQuery(e.target.value)}
                    />
                    <button className="btn btn-ghost btn-sm" onClick={() => setActiveTab("prs")}>View All →</button>
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Pull Request</th>
                        <th>Repository</th>
                        <th>Author</th>
                        <th>Findings</th>
                        <th>Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPulls.slice(0, 5).map((p, idx) => (
                        <tr key={idx} style={{ cursor: "pointer" }} onClick={() => setSelectedPr(p)}>
                          <td style={{ fontWeight: 600 }}>{p.id} {p.title}</td>
                          <td style={{ fontFamily: "var(--font-mono)", fontSize: "12px", color: "var(--text-secondary)" }}>{p.repo}</td>
                          <td style={{ color: "var(--text-muted)" }}>@{p.author}</td>
                          <td><span className="sev-pill sev-low">{p.findings?.length || 0} issues</span></td>
                          <td style={{ fontFamily: "var(--font-mono)", fontWeight: 700, color: p.score >= 80 ? "var(--success)" : p.score >= 60 ? "var(--warning)" : "var(--danger)" }}>
                            {p.score}/100
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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
                  <p className="page-subtitle">Analyze any public GitHub repository, pull request, commit, or file.</p>
                </div>
              </div>

              <div className="surface-card">
                <div className="input-group">
                  <input
                    type="text"
                    className="input"
                    placeholder="https://github.com/owner/repo, owner/repo#12, or commit URL"
                    value={repoInput}
                    onChange={e => setRepoInput(e.target.value)}
                  />
                  <button className="btn btn-primary" disabled={repoBusy || !repoInput.trim()} onClick={runRepoReview}>
                    {repoBusy ? "Auditing..." : "Audit Repository"}
                  </button>
                </div>
                <div className="chip-row">
                  <span style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>Quick targets:</span>
                  <button className="chip-btn" onClick={() => setRepoInput("pallets/flask")}>pallets/flask</button>
                  <button className="chip-btn" onClick={() => setRepoInput("fastapi/fastapi")}>fastapi/fastapi</button>
                  <button className="chip-btn" onClick={() => setRepoInput("Mahirlokare/ai-code-reviewer")}>Mahirlokare/ai-code-reviewer</button>
                </div>
                {repoError && <div className="alert alert-error"><AlertTriangle size={14}/><span>{repoError}</span></div>}
                {repoSuccess && <div className="alert alert-success"><CheckCircle2 size={14}/><span>{repoSuccess}</span></div>}
              </div>

              {repoResult && (
                <div className="surface-card no-mb">
                  <div className="card-head">
                    <div>
                      <div className="card-title">{repoResult.title || repoResult.pull_request}</div>
                      <div className="card-subtitle">{repoResult.pull_request} · {repoResult.analyzed_lines} lines analyzed</div>
                    </div>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: "18px", fontWeight: 700, color: repoResult.score >= 80 ? "var(--success)" : "var(--warning)" }}>
                      {repoResult.score}/100
                    </span>
                  </div>

                  {repoResult.findings?.length > 0 && (
                    <div className="filter-row">
                      {["all", "critical", "high", "medium", "low"].map(sev => (
                        <button
                          key={sev}
                          className={"lang-tab " + (repoSeverityFilter === sev ? "active" : "")}
                          onClick={() => setRepoSeverityFilter(sev)}
                        >
                          {sev.toUpperCase()} ({sev === "all" ? repoResult.findings.length : repoResult.findings.filter(f => f.severity === sev).length})
                        </button>
                      ))}
                    </div>
                  )}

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
                                <span style={{ fontSize: "11px", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>Remediation</span>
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
                  <p className="page-subtitle">Run multi-agent security, correctness, and style checks on any snippet.</p>
                </div>
              </div>

              <div className="ide-grid">
                <div className="surface-card no-mb">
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

                <div className="surface-card no-mb">
                  {codeResult ? (
                    <div>
                      <div className="card-head">
                        <div>
                          <div className="card-title">Analysis Findings</div>
                          <div className="card-subtitle">{codeResult.findings?.length || 0} issue(s) in {selectedLang}</div>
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
                      <Terminal size={28}/>
                      <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>Ready for Inspection</div>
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
                  <p className="page-subtitle">Encrypted audit records stored in SQLite. Click any row for full findings.</p>
                </div>
                <input
                  type="text"
                  className="input"
                  style={{ width: "240px" }}
                  placeholder="Filter pull requests..."
                  value={prSearchQuery}
                  onChange={e => setPrSearchQuery(e.target.value)}
                />
              </div>

              <div className="surface-card no-mb" style={{ padding: 0, overflow: "hidden" }}>
                <div className="table-wrap" style={{ border: "none" }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Pull Request</th>
                        <th>Repository</th>
                        <th>Author</th>
                        <th>Findings</th>
                        <th>Quality Score</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPulls.map((p, idx) => (
                        <tr key={idx} style={{ cursor: "pointer" }} onClick={() => setSelectedPr(p)}>
                          <td style={{ fontWeight: 600 }}>{p.id} {p.title}</td>
                          <td style={{ fontFamily: "var(--font-mono)", fontSize: "12px", color: "var(--text-secondary)" }}>{p.repo}</td>
                          <td style={{ color: "var(--text-muted)" }}>@{p.author}</td>
                          <td><span className="sev-pill sev-low">{p.findings?.length || 0} findings</span></td>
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
      </div>

      {/* PR Inspection Modal */}
      {selectedPr && (
        <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) setSelectedPr(null); }}>
          <div className="modal" style={{ width: "min(680px, 100%)" }}>
            <div className="card-head">
              <div>
                <div className="card-title">{selectedPr.id}: {selectedPr.title}</div>
                <div className="card-subtitle">{selectedPr.repo} · @{selectedPr.author} · Score {selectedPr.score}/100</div>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setSelectedPr(null)}><X size={16}/></button>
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
        <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) setAuthModalOpen(false); }}>
          <div className="modal" style={{ width: "min(440px, 100%)" }}>
            <div className="card-head">
              <div>
                <div className="card-title">
                  {authMode === "signup" && "Create Account"}
                  {authMode === "signin" && "Sign In"}
                  {authMode === "config" && "Supabase Settings"}
                </div>
                <div className="card-subtitle">
                  {isSupabaseConfigured() ? "Managed by Supabase Auth" : "PBKDF2 600k + AES-256-GCM Protected"}
                </div>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setAuthModalOpen(false)}><X size={16}/></button>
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
        <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) setEmailModalOpen(false); }}>
          <div className="modal" style={{ width: "min(640px, 100%)" }}>
            <div className="card-head">
              <div>
                <div className="card-title">Confirmation Emails</div>
                <div className="card-subtitle">Decrypted notification log for your authenticated account</div>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setEmailModalOpen(false)}><X size={16}/></button>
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
                    <pre style={{ background: "var(--bg-input)", padding: "10px", borderRadius: "6px", border: "1px solid var(--border-subtle)", fontSize: "12px", fontFamily: "var(--font-sans)", whiteSpace: "pre-wrap", margin: 0 }}>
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
